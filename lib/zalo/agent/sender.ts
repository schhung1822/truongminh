/**
 * Người ra lệnh trong nhóm được ghi nhận bằng mã nào trên tin nhắn của họ (cột senderId). Phần thuần, có test.
 *
 * - Bot Zalo: tin nhóm mang mã người dùng của bot, chính là chatId của hội thoại riêng (nhân viên) với bot.
 * - Tài khoản Zalo cá nhân (D165): tin nhóm mang mã người dùng thật của Zalo; hội thoại riêng của nhân viên có chatId dạng
 *   "p:<tài khoản>:<mã>" nên mã đó nằm ở cột threadId.
 */
export type SenderRef = { chatId: string; accountId: string | null; threadId: string | null };

export function senderIdOf(person: SenderRef): string {
  return person.accountId ? (person.threadId ?? person.chatId) : person.chatId;
}

/**
 * Điều kiện lọc ảnh dùng được làm logo, mẫu trong một cuộc chat (D166). Nhóm của bot chỉ thấy tin có tag nên mọi ảnh đều là ảnh
 * người ra lệnh đưa, không cần lọc. Nhóm của tài khoản cá nhân thấy mọi tin của mọi người (khách, đồng nghiệp): CHỈ lấy ảnh do
 * chính người ra lệnh gửi, để không làm theo ảnh của người khác vừa gửi chen vào.
 */
export function askerImageFilter(chat: { accountId: string | null; chatType: string }, asker: SenderRef): { senderId?: string } {
  return chat.accountId && chat.chatType === "GROUP" ? { senderId: senderIdOf(asker) } : {};
}

/** Ảnh người ra lệnh chỉ đích danh bằng cách trả lời (reply) vào tin ảnh đó (D168). */
export type PinnedImage = { id: string; mediaPath: string | null; createdAt: Date };

/**
 * Xếp ảnh được chỉ đích danh lên ĐẦU danh sách ảnh gần đây (mới nhất trước), bỏ bản trùng, cắt còn `take`. Người ra lệnh đã chỉ
 * đúng tin ảnh nên nó thắng mọi ảnh khác, kể cả ảnh của người khác bị lọc ở nhóm (askerImageFilter). Không có thì giữ nguyên.
 */
export function withPinnedImage<T extends { id: string }>(rows: T[], pinned: (T & { id: string }) | null | undefined, take: number): T[] {
  if (!pinned) return rows;
  return [pinned, ...rows.filter((r) => r.id !== pinned.id)].slice(0, take);
}
