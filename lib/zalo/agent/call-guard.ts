import { CREATE_TOOLS } from "../access";
import { approvalRequested, generatedImagesRequested } from "./care-text";
import { PRICE_ONLY_BLOCK, priceOnlyQuestion } from "./quote-text";

/**
 * Ba chốt xét LỜI CỦA NGƯỜI RA LỆNH trước khi chạy một lệnh AI chọn. Dùng chung cho vòng lệnh (loop.ts) và chế độ trò chuyện
 * (converse/run.ts), để đổi cách hỏi AI không làm mất chốt nào. Thuần.
 *  - Tin chỉ hỏi giá mà AI chọn lệnh tạo ảnh (D137): không chạy. Lệnh tạo ảnh tốn lượt và tiền AI, lại có lệnh chạy ngay không hỏi.
 *  - Kịch bản chăm sóc (D139): ảnh xưởng đã tạo là mẫu làm riêng cho từng khách, chỉ đưa vào bài đăng nhóm khi CHÍNH người ra lệnh nói
 *    tới (tin này, hoặc tin ngay trước khi tin này chỉ trả lời câu bot hỏi lại). AI tự bật cờ thì bỏ cờ, kịch bản vẫn lên bình thường.
 *  - Duyệt bài (D180) là cho bài tự đăng vào nhóm khách: chỉ khi họ nói "duyệt", không để AI hiểu "ok" thành duyệt.
 */
export function guardCall(tool: string, args: Record<string, unknown>, said: { command: string; before: string | null }): { block: string } | { args: Record<string, unknown> } {
  if (CREATE_TOOLS.has(tool) && priceOnlyQuestion(said.command)) return { block: PRICE_ONLY_BLOCK };
  if (tool === "len_kich_ban" && args.anh_da_tao != null && !generatedImagesRequested(said.command, said.before)) return { args: { ...args, anh_da_tao: false } };
  if (tool === "duyet_bai" && !approvalRequested(said.command, said.before, /^(true|1|co|có|yes)$/i.test(String(args.bo_duyet ?? "")))) {
    return { block: 'Người ra lệnh chưa nói rõ là duyệt bài nên chưa duyệt. Hỏi lại họ, ví dụ: anh/chị muốn duyệt thì nhắn "duyệt B1 B2".' };
  }
  return { args };
}
