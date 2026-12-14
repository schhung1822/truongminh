/**
 * Lỗi của một lượt gọi AI chat. Tách khỏi chat.ts để lớp chịu lỗi (resilient.ts) dùng được mà không vòng import.
 * `code` là mã của kie.ai (0 = không kết nối được hoặc quá thời gian, 200 = AI trả về rỗng); `retryable` = thử lại có ích
 * (quá tải, lỗi máy chủ, mất mạng), khác với khóa sai, hết token, yêu cầu bị từ chối.
 */
export class ChatError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly retryable = false,
  ) {
    super(message);
  }
}
