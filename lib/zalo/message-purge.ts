import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { ownMediaKey } from "./personal/keep";

/**
 * Xóa tin nhắn Zalo KÈM file ảnh riêng của tin trong kho (D196). Trước đây xóa tin chỉ xóa dòng trong CSDL, ảnh tải về từ Zalo nằm
 * lại trong kho mãi mãi. Chỉ xóa file thuộc riêng tin đó ("zalo/<hội thoại>/..."); ảnh dùng chung mà tin gửi đi trỏ tới (ảnh mẫu
 * đã tạo, chất liệu, tư liệu chăm sóc) không bị đụng tới. Làm theo từng lô, file trước dòng sau: dừng giữa chừng thì chạy lại là xong.
 */

export type PurgeCount = { messages: number; files: number };

const BATCH = 500;
const FILE_PARALLEL = 8;

/** Chạy `fn` cho từng phần tử, tối đa `limit` việc cùng lúc. Trả về số việc hỏng và lỗi đầu tiên. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<{ failed: Set<T>; firstError: string | null }> {
  const failed = new Set<T>();
  let firstError: string | null = null;
  let at = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (at < items.length) {
        const item = items[at++];
        try {
          await fn(item);
        } catch (e) {
          failed.add(item);
          firstError ??= (e instanceof Error ? e.message : String(e)).slice(0, 300);
        }
      }
    }),
  );
  return { failed, firstError };
}

/**
 * Xóa mọi tin khớp `where`. File không xóa được (kho đang lỗi) thì tin của nó được GIỮ LẠI và việc dừng với lỗi, để lần chạy sau
 * xóa tiếp chứ không để file mồ côi. `onBatch` nhận tổng số đã xóa sau mỗi lô (để hiện tiến độ).
 */
export async function deleteMessagesWithMedia(where: Prisma.ZaloMessageWhereInput, onBatch?: (done: PurgeCount) => void): Promise<PurgeCount> {
  const done: PurgeCount = { messages: 0, files: 0 };
  const storage = getStorage();
  for (;;) {
    const rows = await db.zaloMessage.findMany({ where, select: { id: true, contactId: true, mediaPath: true }, take: BATCH });
    if (rows.length === 0) return done;
    const withFile = rows.flatMap((r) => {
      const key = ownMediaKey(r.contactId, r.mediaPath);
      return key ? [{ id: r.id, key }] : [];
    });
    const { failed, firstError } = await eachLimit(withFile, FILE_PARALLEL, (f) => storage.delete(f.key));
    const failedIds = new Set([...failed].map((f) => f.id));
    const ids = rows.map((r) => r.id).filter((id) => !failedIds.has(id));
    if (ids.length > 0) done.messages += (await db.zaloMessage.deleteMany({ where: { id: { in: ids } } })).count;
    done.files += withFile.length - failed.size;
    onBatch?.({ ...done });
    if (firstError) throw new Error(`Không xóa được ${failed.size} file ảnh trong kho (${firstError}). Các tin đó được giữ lại, chạy lại sau để xóa tiếp.`);
  }
}

/** Một lượt dọn chạy nền trong tiến trình máy chủ: dọn nhiều tin kèm ảnh mất vài phút, lâu hơn thời gian một lần bấm nút chờ được. */
export type PurgeState = {
  running: boolean;
  /** việc đang / vừa chạy, ví dụ "Dọn hội thoại Zalo cá nhân chưa bật" */
  label: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  done: PurgeCount;
  error: string | null;
};

const g = globalThis as unknown as { __zaloMessagePurge?: PurgeState };
const state = (): PurgeState => (g.__zaloMessagePurge ??= { running: false, label: null, startedAt: null, finishedAt: null, done: { messages: 0, files: 0 }, error: null });

export function purgeState(): PurgeState {
  const s = state();
  return { ...s, done: { ...s.done } };
}

/** Bắt đầu một lượt dọn ở nền; `work` báo tiến độ qua `report`. Trả false nếu một lượt khác còn đang chạy (mỗi lúc chỉ một lượt). */
export function startPurge(label: string, work: (report: (done: PurgeCount) => void) => Promise<unknown>): boolean {
  const s = state();
  if (s.running) return false;
  Object.assign(s, { running: true, label, startedAt: new Date().toISOString(), finishedAt: null, done: { messages: 0, files: 0 }, error: null });
  void work((done) => {
    s.done = done;
  })
    .catch((e) => {
      s.error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`Zalo: "${label}" gặp lỗi:`, s.error);
    })
    .finally(() => {
      s.running = false;
      s.finishedAt = new Date().toISOString();
    });
  return true;
}
