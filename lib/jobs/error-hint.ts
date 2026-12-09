import { aiNotice, type AiIssueKind, type NoticeVoice } from "@/lib/ai/notice";
import { classifyFailure, type FailureCauseKey } from "@/lib/stats/failure-causes";

/**
 * Diễn giải lỗi ảnh bằng lời lịch sự, dễ hiểu cho nhân viên, dựa theo câu lỗi gốc hệ thống đã ghi (xem lib/providers/kie.ts,
 * lib/jobs/references.ts, lib/jobs/process.ts). Khác với `errorDetail` (chuỗi lỗi gốc, chỉ admin thấy), hint này hiện
 * cho mọi người xem ảnh lỗi, để biết lỗi thuộc loại nào và có nên bấm "Tạo lại" ngay hay cần chờ/báo quản trị viên trước.
 *
 * Việc nhận ra loại lỗi dùng chung bộ phân loại của trang Thống kê (lib/stats/failure-causes.ts), nên thêm một kiểu câu lỗi
 * mới ở đó là đủ. Lỗi do AI thì lấy câu chung ở lib/ai/notice.ts (hết token, máy chủ AI quá tải, cấu hình, AI từ chối, hệ
 * thống trục trặc) để web và bot Zalo nói cùng một ý.
 */

export type ErrorHintKind = "retry" | "admin" | "unknown";
export type ErrorHint = { kind: ErrorHintKind; message: string };

/** Lỗi về dữ liệu của chính hệ thống: không liên quan máy chủ AI, có câu riêng. */
const DATA_HINTS: Partial<Record<FailureCauseKey, string>> = {
  no_reference: "Một chất liệu trong trang mẫu này chưa có đủ ảnh để AI tham khảo. Vui lòng báo quản trị viên kiểm tra Thư viện mẫu; \"Tạo lại\" sẽ vẫn lỗi tới khi đó.",
  missing_file: "Ảnh của một số chất liệu trong ảnh này không còn trong kho ảnh của hệ thống. Vui lòng báo quản trị viên đồng bộ lại dữ liệu chất liệu; \"Tạo lại\" sẽ vẫn lỗi tới khi đó.",
  input_image: "Ảnh đã tải lên cho lượt này (ảnh mẫu tham chiếu hoặc ảnh sản phẩm), hoặc ảnh logo dùng để gắn lên sản phẩm, không còn dùng được. Vui lòng tạo lượt mới và tải ảnh lên lại; \"Tạo lại\" sẽ vẫn lỗi.",
  pinterest: "Ảnh Pinterest đã chọn không còn trong thư viện. Vui lòng tạo lại lượt thiết kế và chọn một ảnh phong cách khác.",
};

/** Mỗi nguyên nhân của trang Thống kê thuộc loại lỗi AI nào. */
const AI_KINDS: Partial<Record<FailureCauseKey, AiIssueKind>> = {
  credits: "tokens",
  api_key: "setup",
  // lời dặn quá dài, độ phân giải hay số ảnh tham chiếu không hợp model: quản trị viên phải chỉnh cấu hình
  prompt_too_long: "setup",
  resolution: "setup",
  too_many_refs: "setup",
  content: "content",
  queue: "busy",
  timeout: "busy",
  network: "busy",
  provider: "busy",
  rejected: "rejected",
  // AI vẽ xong nhưng bước tải về, ghép hay lưu ảnh của hệ thống hỏng
  result: "system",
  other: "system",
};

const HINT_KIND: Record<AiIssueKind, ErrorHintKind> = { tokens: "admin", setup: "admin", busy: "retry", system: "unknown", rejected: "unknown", content: "unknown" };

/** Câu dặn bấm "Tạo lại" trên web, đặt sau câu báo lỗi. Trong Zalo không có nút này nên bot tự nói cách làm tiếp. */
const RETRY_NOTE: Record<AiIssueKind, string> = {
  tokens: ' Khi quản trị viên xử lý xong, bạn bấm "Tạo lại" để tạo lại ảnh này.',
  setup: ' Khi quản trị viên xử lý xong, bạn bấm "Tạo lại" để tạo lại ảnh này.',
  busy: ' Để thử lại, bạn bấm "Tạo lại" ở ảnh này.',
  system: ' Để thử lại, bạn bấm "Tạo lại" ở ảnh này.',
  rejected: ' Để thử lại, bạn bấm "Tạo lại" ở ảnh này.',
  content: "",
};

/** Loại lỗi AI của một câu lỗi ảnh gốc; null = lỗi dữ liệu của hệ thống (thiếu ảnh chất liệu, ảnh Pinterest, ảnh tải lên). */
export function imageIssueKind(raw: string | null): AiIssueKind | null {
  const key = classifyFailure(raw).key;
  return DATA_HINTS[key] ? null : (AI_KINDS[key] ?? "system");
}

export function hintForError(raw: string | null, voice: NoticeVoice = "web"): ErrorHint {
  const data = DATA_HINTS[classifyFailure(raw).key];
  if (data) return { kind: "admin", message: data };
  const kind = imageIssueKind(raw) ?? "system";
  return { kind: HINT_KIND[kind], message: aiNotice(kind, voice) + (voice === "web" ? RETRY_NOTE[kind] : "") };
}
