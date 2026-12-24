import type { SendMessageQuote } from "zca-js";

/**
 * NHỚ TẠM cách trích dẫn các tin ẢNH vừa nhận ở nhóm của tài khoản Zalo cá nhân (docs/DECISIONS.md D202), để tin báo "Xong rồi ạ.
 * Catalog của <logo>..." trích dẫn (reply) đúng tấm ảnh chụp có logo đó: gửi năm ảnh ra bốn catalog thì nhìn vào là biết catalog
 * nào làm từ ảnh nào.
 *
 * Chỉ nằm trong bộ nhớ của tiến trình, không ghi CSDL: muốn trích dẫn một tin, Zalo cần nguyên phần đầu của tin đó (mã tin phía máy
 * gửi, kiểu tin, nội dung đính kèm), mà bảng tin nhắn không lưu những thứ này. Máy chủ khởi động lại, hoặc ảnh gửi đã quá lâu, thì
 * không còn gì để trích dẫn và tin báo được gửi như một tin thường. Phép tính thuần, có test.
 */

const MAX_PHOTOS = 400;
const MAX_TASKS = 400;
/** Ảnh quá ngần này thì không trích dẫn nữa (bằng thời hạn một ảnh còn được lấy làm logo). */
export const PHOTO_QUOTE_TTL_MS = 24 * 3600_000;

const MAX_LOGOS = 400;

type Memory = { photos: Map<string, { quote: SendMessageQuote; at: number }>; tasks: Map<string, string>; logos: Map<string, string> };

const g = globalThis as unknown as { __zaloPhotoQuotes?: Memory };
// trên globalThis để không bị tạo hai bản khi Next nạp lại module lúc phát triển
const memory = (): Memory => {
  const m = (g.__zaloPhotoQuotes ??= { photos: new Map(), tasks: new Map(), logos: new Map() });
  m.logos ??= new Map(); // bản nhớ tạo từ trước khi có mục này (nạp lại module lúc phát triển)
  return m;
};

/** Bỏ bớt mục cũ nhất khi quá đầy (Map giữ thứ tự thêm vào). */
function trim<K, V>(map: Map<K, V>, max: number) {
  for (const key of map.keys()) {
    if (map.size <= max) break;
    map.delete(key);
  }
}

/** Ghi nhớ một tin ảnh vừa nhận. `messageId` = mã dòng tin trong CSDL (ZaloMessage.id). */
export function rememberPhotoQuote(messageId: string, quote: SendMessageQuote, now = Date.now()): void {
  const { photos } = memory();
  photos.delete(messageId);
  photos.set(messageId, { quote, at: now });
  trim(photos, MAX_PHOTOS);
}

/** Cách trích dẫn một tin ảnh, hoặc null khi không còn nhớ (máy chủ đã khởi động lại, ảnh quá cũ). */
export function photoQuoteOf(messageId: string, now = Date.now()): SendMessageQuote | null {
  const { photos } = memory();
  const hit = photos.get(messageId);
  if (!hit) return null;
  if (now - hit.at > PHOTO_QUOTE_TTL_MS) {
    photos.delete(messageId);
    return null;
  }
  return hit.quote;
}

/** Ghi lại: việc `taskId` làm từ tin ảnh `messageId`, để lúc giao kết quả trích dẫn đúng ảnh đó. */
export function linkTaskPhoto(taskId: string, messageId: string): void {
  const { tasks } = memory();
  tasks.set(taskId, messageId);
  trim(tasks, MAX_TASKS);
}

/** Cách trích dẫn tấm ảnh mà việc `taskId` làm từ đó; null khi việc không gắn ảnh nào hoặc không còn nhớ. Lấy xong thì quên việc đó. */
export function takeTaskPhotoQuote(taskId: string, now = Date.now()): SendMessageQuote | null {
  const { tasks } = memory();
  const messageId = tasks.get(taskId);
  if (!messageId) return null;
  tasks.delete(taskId);
  return photoQuoteOf(messageId, now);
}

const logoKey = (chatId: string, logoId: string) => `${chatId}|${logoId}`;

/**
 * Ghi lại: trong cuộc chat `chatId`, logo `logoId` được lưu từ tin ảnh `messageId` (D208). Nhờ vậy MỌI việc sau đó làm cho logo
 * này trong nhóm (catalog làm lại, cách điệu theo số, thiết kế) đều trả lời đúng tấm ảnh gốc của nó khi báo xong, không riêng việc
 * đầu tiên: làm cho hai logo một lúc thì nhìn tin báo là biết album nào của logo nào.
 */
export function rememberLogoPhoto(chatId: string, logoId: string, messageId: string): void {
  const { logos } = memory();
  const key = logoKey(chatId, logoId);
  logos.delete(key);
  logos.set(key, messageId);
  trim(logos, MAX_LOGOS);
}

/** Tin ảnh gốc của một logo trong cuộc chat đó; null khi không còn nhớ. */
export function logoPhotoOf(chatId: string, logoId: string): string | null {
  return memory().logos.get(logoKey(chatId, logoId)) ?? null;
}

/** Chỉ dùng trong test. */
export function resetPhotoQuotes(): void {
  g.__zaloPhotoQuotes = undefined;
}
