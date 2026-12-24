import { isAnthropicModel } from "./anthropic-chat";
import { ChatError } from "./chat-error";
import type { ChatInput, ChatProvider, ChatResult } from "./chat";
import { noteVendorFailure, noteVendorSuccess, type ChatVendor, type VendorHold, vendorTrouble } from "./vendor";

export type RoutingHooks = {
  /** Một nhà cung cấp vừa BẮT ĐẦU ngưng vì lỗi tài khoản (hết tiền, chạm trần chi tiêu, khóa sai). Gọi đúng một lần cho mỗi đợt. */
  onVendorDown?: (hold: VendorHold) => void;
  /** Nhà cung cấp đang ngưng vừa trả lời được trở lại. */
  onVendorUp?: (vendor: ChatVendor) => void;
};

/**
 * Chọn nhà cung cấp chat theo TÊN MODEL (D179): "claude-..." đi thẳng Anthropic, còn lại đi kie.ai như cũ. Nhờ vậy ô "Model AI"
 * và "Model dự phòng" ở Admin giữ nguyên cách dùng (gõ tên model), và lớp chịu lỗi (resilient.ts) bọc phía ngoài vẫn đổi được
 * giữa hai nhà cung cấp: model chính là Claude, model dự phòng là gpt-5-2 của kie.ai (hoặc ngược lại).
 */
export class RoutingChat implements ChatProvider {
  constructor(
    private readonly kie: ChatProvider,
    /**
     * Trả null khi hệ thống chưa có khóa Anthropic. Được hỏi ở MỖI lượt gọi (không nhớ lại ở đây): khóa nhập ở Kết nối > Claude
     * (Anthropic) đổi được lúc máy chủ đang chạy (D201).
     */
    private readonly anthropic: () => ChatProvider | null | Promise<ChatProvider | null>,
    private readonly hooks: RoutingHooks = {},
  ) {}

  /**
   * Mọi lượt chat (kể cả lượt gọi thẳng của nút Thử AI và của bước phân tích) đi qua đây, nên đây là nơi ghi sổ tình trạng tài
   * khoản của từng nhà cung cấp (D207): lỗi tài khoản thì ghi "đang ngưng", gọi được thì xóa.
   */
  async complete(input: ChatInput): Promise<ChatResult> {
    const vendor: ChatVendor = isAnthropicModel(input.model) ? "anthropic" : "kie";
    try {
      const r = await this.route(input);
      if (noteVendorSuccess(vendor)) this.hook(() => this.hooks.onVendorUp?.(vendor));
      return r;
    } catch (e) {
      if (e instanceof ChatError && noteVendorFailure(vendor, e.code, e.message)) {
        const hold = vendorTrouble(vendor);
        if (hold) this.hook(() => this.hooks.onVendorDown?.(hold));
      }
      throw e;
    }
  }

  private hook(fn: () => void): void {
    try {
      fn();
    } catch {
      /* ghi nhật ký hỏng không được làm hỏng lượt chat */
    }
  }

  private async route(input: ChatInput): Promise<ChatResult> {
    if (!isAnthropicModel(input.model)) return this.kie.complete(input);
    const provider = await this.anthropic();
    if (!provider) {
      // 401: cùng loại với "khóa sai", người dùng nhận câu "cấu hình cần được kiểm tra lại", quản trị viên đọc chi tiết để biết thiếu khóa
      throw new ChatError(`Model ${input.model} cần khóa Anthropic mà hệ thống chưa có. Nhập khóa ở Hệ thống > Kết nối > Claude (Anthropic).`, 401);
    }
    return provider.complete(input);
  }
}
