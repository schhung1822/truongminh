import "server-only";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { fetchInboundImage, type InboundImage } from "../inbound-image";

/**
 * THỬ TẢI LẠI ảnh gửi vào nhóm của tài khoản Zalo cá nhân mà lúc nhận tải hỏng (docs/DECISIONS.md D208).
 *
 * Lúc nhận tin, ảnh được tải ngay (ingest.ts); hỏng thì dòng tin được lưu không có ảnh kèm lý do. Trước D208 ảnh đó hỏng luôn: lệnh
 * tới sau chỉ còn biết báo "em không tải được". Phần lớn lỗi là tạm thời (quá giờ, lỗi mạng, máy chủ ảnh của Zalo trục trặc), nên
 * link ảnh được NHỚ TẠM ở đây và khi có lệnh cần ảnh (tools.ts) thì thử tải lại. Được thì ảnh vào kho, dòng tin được sửa lại như
 * chưa từng hỏng.
 *
 * Chỉ nằm trong bộ nhớ của tiến trình: máy chủ khởi động lại thì không còn link để thử (link ảnh của Zalo cũng chỉ sống một thời gian).
 */

const MAX_ENTRIES = 200;
/** Link ảnh cũ hơn ngần này thì thôi không thử nữa. */
const TTL_MS = 24 * 3600_000;
/** Mỗi ảnh thử lại tối đa ngần này lần, hai lần cách nhau ít nhất RETRY_GAP_MS. */
const MAX_TRIES = 2;
const RETRY_GAP_MS = 20_000;

type Entry = { contactId: string; msgId: string; url: string; at: number; tries: number; lastTryAt: number };

export type RetryDeps = {
  fetchImage: (url: string) => Promise<InboundImage>;
  /** lưu ảnh vào kho, trả về khóa */
  save: (key: string, data: Buffer) => Promise<void>;
  /** ghi khóa ảnh vào dòng tin và xóa lý do hỏng */
  markLoaded: (messageId: string, key: string) => Promise<void>;
  now: () => number;
};

const REAL: RetryDeps = {
  fetchImage: (url) => fetchInboundImage(url),
  save: async (key, data) => {
    await getStorage().put(key, data);
  },
  markLoaded: async (messageId, key) => {
    await db.zaloMessage.update({ where: { id: messageId }, data: { mediaPath: key, error: null } });
  },
  now: () => Date.now(),
};

const g = globalThis as unknown as { __zaloLostImages?: { entries: Map<string, Entry>; running: Map<string, Promise<string | null>> } };
const memory = () => (g.__zaloLostImages ??= { entries: new Map(), running: new Map() });

/** Ghi nhớ link của một ảnh vừa tải hỏng. `messageId` = mã dòng tin trong CSDL (ZaloMessage.id). */
export function rememberLostImage(messageId: string, input: { contactId: string; msgId: string; url: string }, now = Date.now()): void {
  const { entries } = memory();
  entries.delete(messageId);
  entries.set(messageId, { ...input, at: now, tries: 0, lastTryAt: 0 });
  for (const key of entries.keys()) {
    if (entries.size <= MAX_ENTRIES) break;
    entries.delete(key);
  }
}

/**
 * Thử tải lại ảnh của dòng tin `messageId`. Trả về khóa ảnh trong kho khi tải được; null khi không còn nhớ link, đã thử đủ số lần,
 * vừa mới thử, hoặc vẫn hỏng. Không bao giờ ném lỗi.
 */
export function retryLostImage(messageId: string, deps: RetryDeps = REAL): Promise<string | null> {
  const { entries, running } = memory();
  const busy = running.get(messageId);
  if (busy) return busy;
  const entry = entries.get(messageId);
  if (!entry) return Promise.resolve(null);
  const now = deps.now();
  if (now - entry.at > TTL_MS || entry.tries >= MAX_TRIES) {
    entries.delete(messageId);
    return Promise.resolve(null);
  }
  if (entry.tries > 0 && now - entry.lastTryAt < RETRY_GAP_MS) return Promise.resolve(null);
  entry.tries++;
  entry.lastTryAt = now;
  const job = (async (): Promise<string | null> => {
    try {
      const got = await deps.fetchImage(entry.url);
      if (!got.ok) return null;
      const key = `zalo/${entry.contactId}/${entry.msgId.replace(/[^\w.-]/g, "_")}.${got.ext}`;
      await deps.save(key, got.data);
      await deps.markLoaded(messageId, key);
      entries.delete(messageId);
      return key;
    } catch (e) {
      console.error("Zalo cá nhân: thử tải lại ảnh lỗi:", e instanceof Error ? e.message : e);
      return null;
    } finally {
      running.delete(messageId);
    }
  })();
  running.set(messageId, job);
  return job;
}

/** Chỉ dùng trong test. */
export function resetLostImages(): void {
  g.__zaloLostImages = undefined;
}
