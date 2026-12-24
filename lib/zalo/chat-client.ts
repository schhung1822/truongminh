/**
 * Phần trợ lý Zalo cần để NÓI vào một cuộc chat (D165). Trợ lý chỉ dùng đúng bốn việc này, nên chạy được trên cả bot Zalo
 * (ZaloClient, lib/zalo/client.ts) lẫn tài khoản Zalo cá nhân (lib/zalo/personal/client.ts) mà không biết mình đang ở đâu.
 * Hàm gửi trả về mã tin (nếu Zalo cho biết) để lưu vào hội thoại; lỗi ném ra ZaloError (client.ts).
 */
/** `message_ids`: mã của TỪNG ảnh khi gửi một album (tài khoản Zalo cá nhân, D208); bộ gửi khác thì không có. */
export type SentMessage = { message_id?: string; message_ids?: string[] };

/** Tùy chọn của một tin chữ. Bot không dùng (tin của bot trong nhóm không gắn được tag người); tài khoản cá nhân dùng (D166). */
export type SendOptions = {
  /** gắn @tên người nhận việc ở đầu tin, để cả nhóm biết tin này nói với ai (uid = mã người dùng Zalo) */
  mention?: { uid: string; name: string };
};

export interface ChatClient {
  sendMessage(chatId: string, text: string, opts?: SendOptions): Promise<SentMessage | undefined>;
  sendPhoto(input: { chatId: string; image: Buffer; fileName: string; caption?: string }): Promise<SentMessage | undefined>;
  sendFile(input: { chatId: string; data: Buffer; fileName: string; caption?: string }): Promise<SentMessage | undefined>;
  /**
   * Gửi nhiều ảnh thành MỘT album (D169). Chỉ tài khoản Zalo cá nhân làm được; bot Zalo chỉ gửi từng ảnh một nên không có hàm này,
   * nơi gọi phải tự gửi lẻ. Album không kèm chữ (Zalo gắn chữ vào TỪNG ảnh), chữ cần nói thì gửi thành tin riêng.
   */
  sendPhotos?(input: { chatId: string; images: { image: Buffer; fileName: string }[] }): Promise<SentMessage | undefined>;
  /** Hiện "đang soạn tin". Chỉ là hiệu ứng: lỗi thì bỏ qua, không ném ra. */
  sendTyping(chatId: string): Promise<void>;
}
