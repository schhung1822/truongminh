/**
 * Câu thông báo lỗi AI cho NGƯỜI DÙNG (nhân viên trên web và trong Zalo). Thuần, có test.
 *
 * Câu lỗi gốc của kie.ai (lib/providers/kie.ts, lib/ai/chat.ts) là chi tiết kỹ thuật: vẫn được ghi vào log, vào
 * generated_images.errorMessage (trang Thống kê gom theo đó) và chỉ quản trị viên thấy. Người dùng thì nhận một trong các câu
 * dưới đây: nói rõ lỗi thuộc loại nào, nên làm gì, bằng lời lịch sự, không có mã lỗi hay tiếng Anh của nhà cung cấp.
 */

export type AiIssueKind =
  /** tài khoản AI hết token, hoặc số dư không đủ cho yêu cầu */
  | "tokens"
  /** máy chủ AI lỗi, quá tải, giới hạn tốc độ, mất kết nối, quá thời gian */
  | "busy"
  /** khóa API sai hoặc bị thu hồi, model không tồn tại, cấu hình tạo ảnh không hợp model: quản trị viên phải sửa */
  | "setup"
  /** máy chủ AI từ chối yêu cầu vì thông số */
  | "rejected"
  /** AI từ chối vì nội dung (logo, lời dặn) */
  | "content"
  /** lỗi của chính hệ thống này (CSDL, xử lý ảnh, lỗi lập trình) */
  | "system";

/** web: câu trung tính cho giao diện. zalo: lời của bot (xưng em, gọi anh/chị), đặt sau một câu mở đầu của bot. */
export type NoticeVoice = "web" | "zalo";

const NOTICES: Record<AiIssueKind, Record<NoticeVoice, string>> = {
  tokens: {
    web: "Hệ thống AI đã hết token, hoặc hạn mức token hiện không đủ cho yêu cầu này. Vui lòng báo quản trị viên nạp thêm token rồi thử lại. Xin cảm ơn.",
    zalo: "Hệ thống AI đã hết token, hoặc hạn mức token hiện không đủ cho yêu cầu này ạ. Anh/chị vui lòng báo quản trị viên nạp thêm token rồi thử lại giúp em nhé.",
  },
  busy: {
    web: "Máy chủ AI đang gặp sự cố hoặc quá tải. Vui lòng thử lại sau vài phút. Xin lỗi vì sự bất tiện này.",
    zalo: "Máy chủ AI đang gặp sự cố hoặc quá tải ạ. Anh/chị vui lòng thử lại sau vài phút giúp em nhé.",
  },
  setup: {
    web: "Hệ thống chưa kết nối được với máy chủ AI vì cấu hình cần được kiểm tra lại. Vui lòng báo quản trị viên để được hỗ trợ. Xin cảm ơn.",
    zalo: "Hệ thống chưa kết nối được với máy chủ AI vì cấu hình cần được kiểm tra lại ạ. Anh/chị vui lòng báo quản trị viên giúp em nhé.",
  },
  rejected: {
    web: "Máy chủ AI chưa nhận yêu cầu này, có thể do nội dung hoặc thông số chưa phù hợp. Vui lòng điều chỉnh rồi thử lại; nếu vẫn chưa được, xin báo quản trị viên.",
    zalo: "Máy chủ AI chưa nhận yêu cầu này, có thể do nội dung hoặc thông số chưa phù hợp ạ. Anh/chị vui lòng điều chỉnh rồi thử lại; nếu vẫn chưa được, nhờ anh/chị báo quản trị viên giúp em nhé.",
  },
  content: {
    web: "AI từ chối yêu cầu này vì nội dung (logo hoặc lời dặn có thể chứa hình, chữ nhạy cảm hoặc trùng thương hiệu nổi tiếng). Vui lòng thử với logo hoặc lời dặn khác.",
    zalo: "AI từ chối yêu cầu này vì nội dung ạ (logo hoặc lời dặn có thể chứa hình, chữ nhạy cảm hoặc trùng thương hiệu nổi tiếng). Anh/chị vui lòng thử với logo hoặc lời dặn khác giúp em nhé.",
  },
  system: {
    web: "Hệ thống đang gặp trục trặc. Vui lòng thử lại sau ít phút; nếu vẫn chưa được, xin báo quản trị viên. Xin lỗi vì sự bất tiện này.",
    zalo: "Hệ thống đang gặp trục trặc ạ. Anh/chị vui lòng thử lại sau ít phút; nếu vẫn chưa được, nhờ anh/chị báo quản trị viên giúp em nhé.",
  },
};

export function aiNotice(kind: AiIssueKind, voice: NoticeVoice = "web"): string {
  return NOTICES[kind][voice];
}

/** Câu của nhà cung cấp nói về số dư: có nơi kie.ai trả mã khác 402 nhưng vẫn kèm câu này. */
const TOKEN_RE =
  /(?:credit|balance|fund)s?\b.{0,20}(?:insufficient|not enough|exhausted|used up|run out)|(?:insufficient|not enough|out of)\s+(?:credit|balance|fund)s?|recharge|top[ -]?up|hết (?:credits|token)/i;
const CONTENT_RE = /content polic|safety|moderat|nsfw|sensitive|violat|flagged|prohibited|inappropriate/i;

/**
 * Xếp loại một lỗi chat của kie.ai theo mã (ChatError.code) và câu lỗi gốc.
 * Mã 0 = không kết nối được hoặc quá thời gian; 200 = AI trả về rỗng; 5xx và mã lạ = máy chủ AI.
 */
export function chatIssueKind(code: number, message = ""): AiIssueKind {
  if (code === 402 || TOKEN_RE.test(message)) return "tokens";
  if (code === 401 || code === 403 || code === 404) return "setup";
  if (CONTENT_RE.test(message)) return "content";
  if (code === 400 || code === 422) return "rejected";
  return "busy";
}

/** Thông báo cho quản trị viên ở các màn kiểm tra kết nối: câu lịch sự kèm câu lỗi gốc để tra cứu. */
export function withTechnicalDetail(notice: string, raw: string | null | undefined): string {
  const detail = (raw ?? "").replace(/\s+/g, " ").trim();
  return detail ? `${notice} Chi tiết kỹ thuật: ${detail.slice(0, 300)}` : notice;
}
