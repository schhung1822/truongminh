import type { ChatClient } from "../chat-client";
import { ZaloError } from "../client";
import { chunkAlbums } from "../personal/client-core";

/**
 * Giao một loạt ảnh vào cuộc chat (D169). Tài khoản Zalo cá nhân gửi được ALBUM (nhiều ảnh trong một tin, hiện thành lưới ảnh);
 * bot Zalo chỉ gửi từng ảnh một. Hàm này chọn đường phù hợp với bộ gửi đang dùng:
 * - bộ gửi có `sendPhotos` và có từ 2 ảnh trở lên: chia thành các album, mỗi album một lượt gửi;
 * - album lỗi (không phải lỗi "dừng hẳn" như mất kết nối) thì gửi lẻ từng ảnh của album đó, để người nhận vẫn có đủ ảnh;
 * - còn lại gửi lẻ từng ảnh như trước.
 * Phần thuần: bộ gửi, hàng đợi gửi, đồng hồ đều nhận từ ngoài nên kiểm thử được; tasks.ts nối với đồ thật.
 */

export type DeliveryImage = {
  id: string;
  /** đọc ảnh đã chuyển sang JPEG; lỗi thì ảnh này được tính là chưa gửi, các ảnh còn lại vẫn đi tiếp */
  load: () => Promise<Buffer>;
};

export type DeliveryDeps = {
  client: Pick<ChatClient, "sendPhoto"> & Partial<Pick<ChatClient, "sendPhotos">>;
  chatId: string;
  /** hàng đợi gửi ảnh vào Zalo (mỗi lượt gửi một lần, không dồn dập) */
  gate: <T>(fn: () => Promise<T>) => Promise<T>;
  sleep: (ms: number) => Promise<unknown>;
  /** nghỉ giữa hai lượt gửi */
  gapMs: number;
  /** thử lại lỗi tạm thời: chờ bấy nhiêu ms trước mỗi lần thử lại */
  retryDelaysMs: number[];
  /** mã lỗi nghĩa là gửi tiếp cũng vô ích (mất kết nối, bị chặn...) */
  stopCodes: Set<number>;
};

/** `messageIds`: mã các tin ảnh đã gửi mà bộ gửi cho biết (tài khoản Zalo cá nhân), để nơi gọi ghi nhãn từng ảnh (D208). */
export type DeliveryResult = { sent: number; lastError: string | null; albums: number; messageIds: string[] };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** Chạy `attempt` với thử lại khi lỗi tạm thời (ZaloError.retryable). Trả lỗi cuối cùng, hoặc undefined nếu thành công. */
async function withRetry(deps: DeliveryDeps, attempt: () => Promise<unknown>): Promise<Error | undefined> {
  let error: Error | undefined;
  for (let n = 0; ; n++) {
    try {
      await attempt();
      return undefined;
    } catch (e) {
      error = asError(e);
      if (!(e instanceof ZaloError && e.retryable) || n >= deps.retryDelaysMs.length) return error;
      await deps.sleep(deps.retryDelaysMs[n]);
    }
  }
}

const mustStop = (e: Error | undefined, deps: DeliveryDeps) => e instanceof ZaloError && deps.stopCodes.has(e.code);

export async function deliverPhotos(images: DeliveryImage[], deps: DeliveryDeps): Promise<DeliveryResult> {
  const out: DeliveryResult = { sent: 0, lastError: null, albums: 0, messageIds: [] };
  const note = (r: unknown) => {
    const m = r as { message_id?: string; message_ids?: string[] } | undefined;
    const ids = m?.message_ids?.length ? m.message_ids : m?.message_id ? [m.message_id] : [];
    out.messageIds.push(...ids);
  };
  const fail = (e: Error) => {
    out.lastError = errText(e);
  };

  /** gửi lẻ một ảnh: một lượt trong hàng đợi, có thử lại. Trả lỗi nếu không gửi được. */
  const sendOne = (img: DeliveryImage, preloaded?: Buffer): Promise<Error | undefined> =>
    deps.gate(async () => {
      let error: Error | undefined;
      try {
        const image = preloaded ?? (await img.load());
        // chỉ ảnh, không kèm chữ: thông tin đã nằm trong tin "Xong rồi"
        error = await withRetry(deps, async () => note(await deps.client.sendPhoto({ chatId: deps.chatId, image, fileName: `${img.id}.jpg` })));
      } catch (e) {
        error = asError(e);
      }
      await deps.sleep(deps.gapMs);
      return error;
    });

  const sendAlbum = deps.client.sendPhotos?.bind(deps.client);
  const groups = sendAlbum && images.length >= 2 ? chunkAlbums(images) : images.map((x) => [x]);

  for (const group of groups) {
    if (!sendAlbum || group.length < 2) {
      const e = await sendOne(group[0]);
      if (e) {
        fail(e);
        if (mustStop(e, deps)) break;
      } else out.sent++;
      continue;
    }

    // một album: đọc đủ ảnh rồi gửi trong MỘT lượt của hàng đợi
    const result = await deps.gate(async () => {
      const loaded = await Promise.all(
        group.map(async (img) => {
          try {
            return { img, image: await img.load() };
          } catch (e) {
            return { img, error: asError(e) };
          }
        }),
      );
      const ready: { img: DeliveryImage; image: Buffer }[] = [];
      let loadError: Error | undefined;
      for (const l of loaded) {
        if (l.image) ready.push({ img: l.img, image: l.image });
        else loadError = l.error;
      }
      let error: Error | undefined;
      let delivered = 0;
      if (ready.length >= 2) {
        error = await withRetry(deps, async () => note(await sendAlbum({ chatId: deps.chatId, images: ready.map((r) => ({ image: r.image, fileName: `${r.img.id}.jpg` })) })));
        if (!error) delivered = ready.length;
      }
      await deps.sleep(deps.gapMs);
      return { ready, delivered, error, loadError };
    });

    if (result.loadError) fail(result.loadError);
    if (result.delivered > 0) {
      out.sent += result.delivered;
      out.albums++;
      continue;
    }
    if (result.ready.length === 0) continue;
    if (result.error) {
      fail(result.error);
      if (mustStop(result.error, deps)) break;
    }
    // album không gửi được (hoặc chỉ còn 1 ảnh đọc được): gửi lẻ từng ảnh để người nhận vẫn có đủ ảnh
    let stop = false;
    for (const r of result.ready) {
      const e = await sendOne(r.img, r.image);
      if (e) {
        fail(e);
        if (mustStop(e, deps)) {
          stop = true;
          break;
        }
      } else out.sent++;
    }
    if (stop) break;
  }
  return out;
}
