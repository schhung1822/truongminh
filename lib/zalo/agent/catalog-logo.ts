/**
 * Lệnh làm catalog nêu một logo ĐÃ CÓ (tên thương hiệu hoặc mã L) trong khi người ra lệnh có một tấm ảnh chưa lưu thành logo
 * (docs/DECISIONS.md D228): làm theo tấm ảnh đó, tức lưu nó thành logo mới của thương hiệu vừa nêu, hay làm logo đã lưu.
 *
 * Người ra lệnh gửi logo mới rồi nhắn "lên các mẫu decal của mã này, thương hiệu Gió": AI hay điền "Gió" vào ô logo, và trước đây
 * chừng đó đủ để bot lấy logo cũ của Gió, bỏ qua tấm ảnh vừa gửi. File thuần, có test.
 */
import { originalKey, pointsAtSentImage, saysOriginal, saysSentImageIsLogo } from "@/lib/logos/original-name";

export type SentImageFacts = {
  /** ảnh nằm trong chính tin ra lệnh, hoặc lệnh trả lời (reply) vào tấm ảnh đó */
  attached: boolean;
  /** ảnh vừa gửi (image-note.ts: IMAGE_FRESH_MS) */
  fresh: boolean;
  /** từ lúc gửi ảnh tới lệnh này người ra lệnh không nhắn gì khác: tấm ảnh gửi ra là để kèm lệnh này */
  adjacent: boolean;
};

/** Lời họ đòi logo ĐÃ LƯU: "làm lại", "logo cũ", "logo gốc", "logo đã lưu", "như lần trước". */
export function saysSavedLogo(said: string): boolean {
  if (saysOriginal(said)) return true;
  const t = originalKey(said);
  return /\blam lai\b/.test(t) || /\b(logo|ban|file) (cu|da luu|da co|co san|truoc|lan truoc|hom truoc|hom qua|trong he thong|trong thu muc)\b/.test(t) || /\bnhu (cu|truoc|lan truoc|hom truoc)\b/.test(t);
}

/**
 * Lời họ chỉ vào thứ vừa gửi: "mã này", "mẫu này", "logo trên", "ảnh vừa gửi", "cái mới gửi". Rộng hơn pointsAtSentImage, vì lệnh
 * làm catalog chỉ có một thứ để chỉ vào là tấm ảnh logo. "mẫu" phải còn dấu: gõ không dấu thì lẫn với "màu này".
 */
export function pointsAtSentLogo(said: string): boolean {
  if (pointsAtSentImage(said)) return true;
  if (/(?<!\p{L})mẫu (này|trên|ở trên|vừa gửi|mới gửi|bên trên|phía trên)(?!\p{L})/u.test(said.normalize("NFC").toLowerCase())) return true;
  const t = originalKey(said);
  return /\b(ma|logo|anh|hinh|cai|file|tam) (nay|tren|o tren|vua gui|moi gui|vua roi|ben tren|phia tren)\b/.test(t) || /\b(vua|moi) gui\b/.test(t);
}

/** Họ gõ đúng mã logo ("L2") trong lời nhắn: đó là logo đã lưu, không phải tấm ảnh. */
function typedCode(said: string, logoArg: string): boolean {
  const code = logoArg.trim();
  return /^l\d+$/i.test(code) && new RegExp(`(?<![a-z0-9])${code}(?![a-z0-9])`, "i").test(said);
}

/** Họ nói rõ là muốn logo đã lưu (gõ mã, "làm lại", "logo cũ"): khi đó không cần báo lại là bot không dùng tấm ảnh vừa gửi. */
export function wantsSavedLogo(said: string, logoArg: string): boolean {
  return typedCode(said, logoArg) || saysSavedLogo(said);
}

/**
 * true = làm theo tấm ảnh (lưu thành logo mới của thương hiệu vừa nêu); false = làm logo đã lưu như AI đã chọn.
 * - Gọi tấm ảnh là logo ("logo này", "lấy ảnh này làm logo"): theo ảnh.
 * - Đòi logo đã lưu ("làm lại", "logo cũ", "logo gốc"), hoặc gõ đúng mã L: theo logo đã lưu.
 * - Ảnh gửi kèm lệnh hoặc được reply: theo ảnh.
 * - Ảnh vừa gửi: theo ảnh khi họ chỉ vào nó ("mã này", "ảnh trên"), hoặc khi từ lúc gửi ảnh họ chưa nhắn gì khác.
 * - Ảnh gửi đã lâu, hoặc vừa gửi nhưng sau đó họ đã nói sang việc khác: theo logo đã lưu.
 */
export function sentImageWins(said: string, logoArg: string, image: SentImageFacts): boolean {
  if (typedCode(said, logoArg)) return false;
  if (saysSentImageIsLogo(said)) return true;
  if (saysSavedLogo(said)) return false;
  if (image.attached) return true;
  return image.fresh && (image.adjacent || pointsAtSentLogo(said));
}
