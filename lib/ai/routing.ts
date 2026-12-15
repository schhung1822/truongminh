import { isAnthropicModel } from "./anthropic-chat";
import { ChatError } from "./chat-error";
import type { ChatInput, ChatProvider, ChatResult } from "./chat";

/**
 * Chọn nhà cung cấp chat theo TÊN MODEL (D179): "claude-..." đi thẳng Anthropic, còn lại đi kie.ai như cũ. Nhờ vậy ô "Model AI"
 * và "Model dự phòng" ở Admin giữ nguyên cách dùng (gõ tên model), và lớp chịu lỗi (resilient.ts) bọc phía ngoài vẫn đổi được
 * giữa hai nhà cung cấp: model chính là Claude, model dự phòng là gpt-5-2 của kie.ai (hoặc ngược lại).
 */
export class RoutingChat implements ChatProvider {
  constructor(
    private readonly kie: ChatProvider,
    /** Trả null khi máy chủ chưa có ANTHROPIC_API_KEY. */
    private readonly anthropic: () => ChatProvider | null,
  ) {}

  complete(input: ChatInput): Promise<ChatResult> {
    if (!isAnthropicModel(input.model)) return this.kie.complete(input);
    const provider = this.anthropic();
    if (!provider) {
      // 401: cùng loại với "khóa sai", người dùng nhận câu "cấu hình cần được kiểm tra lại", quản trị viên đọc chi tiết để biết thiếu khóa
      return Promise.reject(new ChatError(`Model ${input.model} cần ANTHROPIC_API_KEY trong .env của máy chủ (chưa có).`, 401));
    }
    return provider.complete(input);
  }
}
