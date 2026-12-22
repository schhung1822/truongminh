import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { deleteMessagesWithMedia, startPurge } from "../message-purge";
import { getZaloSettings } from "../settings";

/**
 * Dọn tin và ảnh ĐÃ LƯU TỪ TRƯỚC của các cuộc chat Zalo cá nhân không còn được lưu (D196): nhóm chưa bật trợ lý, và chat riêng khi
 * Hộp thư tắt. Từ D196 các cuộc chat này không ghi thêm gì; phần đã ghi trước đó nằm lại cho tới khi quản trị viên bấm dọn ở
 * Kết nối > Zalo > Cài đặt chung > Dọn dữ liệu. Chạy nền trong tiến trình máy chủ (có thể mất vài phút), trang hỏi tiến độ định kỳ.
 * Dòng hội thoại (tên nhóm, ghép nối nhân viên) được giữ nguyên.
 */

const ENABLED_MODES = ["CUSTOMER", "INTERNAL"];

/** Các hội thoại Zalo cá nhân KHÔNG được lưu tin. `inboxOn` = Hộp thư đang bật (khi đó chat riêng vẫn được lưu nên không dọn). */
export function unkeptWhere(inboxOn: boolean): Prisma.ZaloContactWhereInput {
  // so sánh với null phải viết riêng: "NOT IN" của SQL bỏ sót dòng trống
  const offGroup: Prisma.ZaloContactWhereInput = { chatType: "GROUP", OR: [{ agentMode: null }, { agentMode: { notIn: ENABLED_MODES } }] };
  return { accountId: { not: null }, OR: inboxOn ? [offGroup] : [offGroup, { chatType: { not: "GROUP" } }] };
}

export type UnkeptStats = { contacts: number; messages: number; images: number };

async function inboxOn(): Promise<boolean> {
  const s = await getZaloSettings();
  return s.enabled && s.inbox;
}

/** Còn bao nhiêu thứ dọn được: số hội thoại đang có tin, số tin, số ảnh đã tải về kho. */
export async function unkeptStats(): Promise<UnkeptStats> {
  const contact = unkeptWhere(await inboxOn());
  const [contacts, messages, images] = await Promise.all([
    db.zaloContact.count({ where: { AND: [contact, { messages: { some: {} } }] } }),
    db.zaloMessage.count({ where: { contact } }),
    db.zaloMessage.count({ where: { contact, mediaPath: { startsWith: "zalo/" } } }),
  ]);
  return { contacts, messages, images };
}

export const UNKEPT_PURGE_LABEL = "Dọn tin của hội thoại Zalo cá nhân chưa bật";

/** Bắt đầu dọn ở nền. Trả false nếu một lượt dọn khác còn đang chạy. */
export function startUnkeptPurge(): boolean {
  return startPurge(UNKEPT_PURGE_LABEL, async (report) => {
    const contact = unkeptWhere(await inboxOn());
    await deleteMessagesWithMedia({ contact }, report);
    // hội thoại không còn tin nào: bỏ dòng xem trước và số chưa đọc cũ, kẻo danh sách nhóm vẫn hiện một câu đã bị xóa
    await db.zaloContact.updateMany({ where: contact, data: { lastMessageAt: null, lastMessageText: null, unreadCount: 0, needsHuman: false } });
  });
}
