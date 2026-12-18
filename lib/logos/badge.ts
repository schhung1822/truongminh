/**
 * Logo có phải DẠNG NHÃN / HUY HIỆU không (D191). Phép tính thuần: lời hỏi AI và bộ đọc câu trả lời.
 *
 * Vì sao cần: logo dạng nhãn (biểu tượng và chữ nằm trên một tấm nền có hình riêng) mà không được đánh dấu `Logo.isBadge` thì
 * lời dặn tạo ảnh bảo AI "cắt theo hình của logo" (lib/prompts/finish.ts), và ảnh ra một miếng viền ôm theo chữ thay vì tấm
 * nhãn của khách. Logo do trợ lý Zalo lưu không có ai tick ô "dạng huy hiệu", nên hệ thống tự hỏi AI một lần cho mỗi logo
 * (lib/logos/shape.ts).
 */

/** Dấu hiệu ở đầu lời hệ thống để MockChat nhận ra lượt hỏi này. */
export const LOGO_SHAPE_MARKER = "[[HINH_DANG_LOGO]]";

/**
 * Thế nào là logo dạng nhãn / huy hiệu. Dùng chung cho lượt hỏi riêng ở đây và cho lượt AI chọn chất liệu
 * (lib/materials/suggest.ts) để hai nơi không hiểu khác nhau.
 */
export const BADGE_DEFINITION = [
  "Logo DẠNG NHÃN / HUY HIỆU là logo mà biểu tượng và chữ nằm trên MỘT TẤM NỀN riêng có hình rõ ràng (chữ nhật, chữ nhật bo góc, vuông, tròn, bầu dục, khiên...), và tấm nền đó là một phần của thiết kế: nhãn mác, tem, patch, huy hiệu, thẻ. Tấm có đường viền hay không đều tính. Ảnh chụp một tấm nhãn, patch thật cũng tính.",
  "KHÔNG phải dạng nhãn khi logo chỉ gồm biểu tượng và chữ đặt trên nền trống; khi mảng màu nền chỉ là nền của cả tấm ảnh, phủ kín tới bốn mép ảnh mà không có hình riêng; hoặc khi quanh biểu tượng chỉ có một dải viền chạy ôm sát theo đúng hình biểu tượng (viền kiểu sticker), vì dải viền đó không phải tấm nền.",
  "Ảnh có thể là bản duyệt mẫu gồm nhiều hình (ảnh chụp mẫu thật đặt cạnh bản vẽ) kèm ghi chú kích thước: chỉ xét chính cái logo trong đó, bỏ qua ghi chú.",
].join(" ");

/** Lời hỏi AI cho một ảnh logo (ảnh đính kèm theo sau phần chữ của tin người dùng). */
export function buildBadgeMessages(): { system: string; user: string } {
  return {
    system: `${LOGO_SHAPE_MARKER} Bạn là thợ dựng mẫu của một xưởng làm logo decal bằng khắc laser và cắt laser. Nhiệm vụ: xem ảnh logo của khách và cho biết logo có phải dạng nhãn / huy hiệu không. Chỉ trả về JSON hợp lệ, không thêm chữ nào khác.`,
    user: [
      "Ảnh đính kèm là logo của khách.",
      "",
      BADGE_DEFINITION,
      "",
      "Chỉ trả về MỘT đối tượng JSON hợp lệ đúng dạng dưới đây: tên khóa đặt trong dấu nháy kép, không bọc trong thẻ, hàm (ví dụ JSON.stringify) hay khối mã, không thêm chữ nào trước và sau.",
      '{"isBadge":true hoặc false,"reason":"lý do ngắn bằng tiếng Việt, tối đa 20 từ"}',
    ].join("\n"),
  };
}

export type BadgeAnswer = { isBadge: boolean; reason: string };

/**
 * Đọc câu trả lời. Thử JSON chuẩn trước; không được thì vớt riêng khóa `isBadge`, vì model chat hay bọc câu trả lời trong thẻ
 * hoặc viết kiểu đối tượng JavaScript (tên khóa không nháy) mà JSON.parse từ chối (D121). Không thấy true/false thì trả null
 * để nơi gọi hỏi lại, không tự đoán.
 */
export function parseBadgeResponse(text: string): BadgeAnswer | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1)) as { isBadge?: unknown; reason?: unknown };
      if (typeof obj.isBadge === "boolean") return { isBadge: obj.isBadge, reason: cleanReason(obj.reason) };
    } catch {
      /* rơi xuống bước vớt */
    }
  }
  const flag = /["']?isBadge["']?\s*:\s*["']?(true|false)\b/i.exec(text);
  if (!flag) return null;
  const reason = /["']?reason["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(text);
  return { isBadge: flag[1].toLowerCase() === "true", reason: cleanReason(reason?.[1] ?? reason?.[2]) };
}

function cleanReason(v: unknown): string {
  return typeof v === "string" ? v.replace(/\\(["'\\])/g, "$1").replace(/\s+/g, " ").trim().slice(0, 300) : "";
}
