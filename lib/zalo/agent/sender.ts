/**
 * Người ra lệnh trong nhóm được ghi nhận bằng mã nào trên tin nhắn của họ (cột senderId). Phần thuần, có test.
 *
 * - Bot Zalo: tin nhóm mang mã người dùng của bot, chính là chatId của hội thoại riêng (nhân viên) với bot.
 * - Tài khoản Zalo cá nhân (D165): tin nhóm mang mã người dùng thật của Zalo; hội thoại riêng của nhân viên có chatId dạng
 *   "p:<tài khoản>:<mã>" nên mã đó nằm ở cột threadId.
 */
export type SenderRef = {
  chatId: string;
  accountId: string | null;
  threadId: string | null;
  /** mã Zalo của những người đang CÙNG ra lệnh trong mạch việc chung của nhóm (D199): ảnh họ gửi cũng dùng được cho lệnh của người này */
  coUids?: readonly string[];
};

export function senderIdOf(person: SenderRef): string {
  return person.accountId ? (person.threadId ?? person.chatId) : person.chatId;
}

/**
 * Điều kiện lọc ảnh dùng được làm logo, mẫu trong một cuộc chat (D166). Nhóm của bot chỉ thấy tin có tag nên mọi ảnh đều là ảnh
 * người ra lệnh đưa, không cần lọc. Nhóm của tài khoản cá nhân thấy mọi tin của mọi người (khách, đồng nghiệp): CHỈ lấy ảnh do
 * chính người ra lệnh gửi, để không làm theo ảnh của người khác vừa gửi chen vào.
 *
 * Cả nhóm dùng chung một mạch việc (D199): người sau nói tiếp việc của người trước ("làm catalog cho logo này" khi ảnh do người
 * trước gửi), nên ảnh của những người đang cùng ra lệnh trong mạch (`asker.coUids`) cũng được lấy. Ảnh của người CHƯA từng ra lệnh
 * (khách gửi ảnh chơi, đồng nghiệp gửi nhầm) vẫn bị loại.
 */
export function askerImageFilter(chat: { accountId: string | null; chatType: string }, asker: SenderRef): { senderId?: string | { in: string[] } } {
  if (!chat.accountId || chat.chatType !== "GROUP") return {};
  const own = senderIdOf(asker);
  const others = (asker.coUids ?? []).filter((u) => u && u !== own);
  return others.length > 0 ? { senderId: { in: [own, ...new Set(others)] } } : { senderId: own };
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
