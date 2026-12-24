import Anthropic from "@anthropic-ai/sdk";
import { toChatError } from "./anthropic-chat";

/** Kết quả kiểm một khóa Anthropic: dùng được (kèm các model đang đặt mà Anthropic không có), hoặc không (kèm lý do đã Việt hóa). */
export type AnthropicKeyCheck = { ok: true; missing: string[] } | { ok: false; error: string; code: number };

type ModelsClient = { models: Pick<Anthropic["models"], "list" | "retrieve"> };

/**
 * Hỏi Anthropic xem một khóa có dùng được không TRƯỚC khi lưu (D201): gọi danh sách model, là lệnh đọc, không tính tiền, khóa sai
 * thì Anthropic trả 401. Kèm theo đó hỏi từng model đang được chọn trong hệ thống (`models`): model nào Anthropic báo không có
 * (404) thì trả về ở `missing` để nhắc quản trị viên sửa tên, không coi là khóa hỏng. Không ném lỗi.
 *
 * Việc này không thay cho nút Thử AI: Thử AI gửi một câu thật nên bắt được cả tài khoản hết tiền, còn ở đây chỉ biết khóa có thật.
 */
export async function verifyAnthropicKey(key: string, models: string[] = [], opts: { client?: ModelsClient } = {}): Promise<AnthropicKeyCheck> {
  const client: ModelsClient = opts.client ?? new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 });
  try {
    await client.models.list({ limit: 1 });
  } catch (e) {
    const err = toChatError(e);
    return { ok: false, error: err.message, code: err.code };
  }
  const missing: string[] = [];
  for (const model of [...new Set(models.map((m) => m.trim()).filter(Boolean))]) {
    try {
      await client.models.retrieve(model);
    } catch (e) {
      // chỉ kết luận khi Anthropic nói rõ "không có model này"; lỗi khác (mạng chập chờn, giới hạn tốc độ) thì không nói gì
      if (e instanceof Anthropic.NotFoundError) missing.push(model);
    }
  }
  return { ok: true, missing };
}
