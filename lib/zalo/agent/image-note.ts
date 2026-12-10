/**
 * Lời bot nói về tấm ảnh nó định dùng, hoặc tấm ảnh nó không tải được (docs/DECISIONS.md D158). File thuần, có test.
 */

/** Ảnh gửi trong ngần này thì gọi là "vừa gửi"; cũ hơn thì bot nói rõ giờ gửi và hỏi lại trước khi dùng. */
export const IMAGE_FRESH_MS = 10 * 60_000;

const TZ = "Asia/Ho_Chi_Minh";
const clockOf = (d: Date) => new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** "gửi lúc 11:40", "gửi lúc 16:48 hôm qua", "gửi lúc 09:00 ngày 07/12". */
export function sentAtText(sentAt: Date, now: Date = new Date()): string {
  const day = dayOf(sentAt);
  if (day === dayOf(now)) return `gửi lúc ${clockOf(sentAt)}`;
  if (day === dayOf(new Date(now.getTime() - 24 * 3600_000))) return `gửi lúc ${clockOf(sentAt)} hôm qua`;
  return `gửi lúc ${clockOf(sentAt)} ngày ${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

export function isStaleImage(sentAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - sentAt.getTime() > IMAGE_FRESH_MS;
}

/** Cách gọi tấm ảnh trong câu của bot: "vừa gửi" khi còn mới, không thì kèm giờ gửi để người ra lệnh biết bot lấy ảnh nào. */
export function imageWhen(sentAt: Date | undefined, now: Date = new Date()): string {
  return !sentAt || !isStaleImage(sentAt, now) ? "vừa gửi" : sentAtText(sentAt, now);
}

const RESEND = "Anh/chị gửi lại ảnh giúp em; nếu vẫn lỗi thì tắt chế độ HD khi gửi, hoặc chụp màn hình tấm ảnh rồi gửi ạ.";

/** Trả lời ngay khi tin vừa gửi có ảnh mà tải hỏng. */
export const LOST_IMAGE_NOW = `Em nhận được tin nhưng KHÔNG tải được tấm ảnh kèm theo, nên em chưa làm gì cả (để khỏi lấy nhầm ảnh cũ). ${RESEND}`;

/** Khi lệnh sau đó cần dùng ảnh, mà tấm mới nhất trong cuộc chat là tấm đã tải hỏng. */
export function lostImageText(sentAt: Date, now: Date = new Date()): string {
  return `Tấm ảnh ${sentAtText(sentAt, now)} em không tải được nên chưa dùng được, và em không lấy ảnh cũ hơn để khỏi làm nhầm. ${RESEND}`;
}
