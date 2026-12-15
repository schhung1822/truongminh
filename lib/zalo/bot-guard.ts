import "server-only";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { canManageBot, isBotAdmin } from "./bot-access";

/**
 * Chốt kiểm quyền theo chủ bot cho các Server Action và trang (D150). Mọi thao tác sửa một bot, một nhóm của bot hay gỡ ghép
 * nối đều đi qua đây: quản lý làm được hết, người khác chỉ đụng được bot của chính mình. Bot đặt trong .env (id trống) và
 * nhóm chưa gắn bot nào thuộc về xưởng nên chỉ quản lý sửa.
 */

const NO_RIGHT = "Bạn không có quyền với bot này. Chỉ chủ bot hoặc quản lý mới sửa được.";

export type ManagedBot = { id: string; name: string; ownerId: string | null; isActive: boolean; lockedAt: Date | null };

/** Bot `id` nếu người này được sửa nó; ngược lại trả lý do. */
export async function managedBot(user: SessionUser, id: string): Promise<{ bot: ManagedBot } | { error: string }> {
  const bot = id.length <= 40 ? await db.zaloBot.findUnique({ where: { id }, select: { id: true, name: true, ownerId: true, isActive: true, lockedAt: true } }) : null;
  if (!bot) return { error: "Không tìm thấy bot." };
  if (!canManageBot(user, bot)) return { error: NO_RIGHT };
  return { bot };
}

/** Bot đặt trong .env (id trống) chỉ quản lý sửa; bot thường thì như managedBot. Trả null khi được phép. */
export async function botDenied(user: SessionUser, id: string | null): Promise<string | null> {
  if (id === null) return isBotAdmin(user) ? null : NO_RIGHT;
  const r = await managedBot(user, id);
  return "error" in r ? r.error : null;
}

export type ManagedGroup = { id: string; chatId: string; name: string; botId: string | null };

/** Nhóm `id` nếu người này được sửa nó: quản lý, hoặc chủ của bot đang ở trong nhóm. */
export async function managedGroup(user: SessionUser, id: string): Promise<{ group: ManagedGroup } | { error: string }> {
  const group = await db.zaloGroup.findUnique({ where: { id }, select: { id: true, chatId: true, name: true, botId: true, contactId: true, bot: { select: { ownerId: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm." };
  if (group.contactId) return { error: "Đây là nhóm của Zalo cá nhân, bật tắt ở Kết nối > Zalo > Zalo cá nhân > Nhóm." };
  if (!isBotAdmin(user) && !(group.bot && canManageBot(user, group.bot))) return { error: "Bạn không có quyền với nhóm này. Chỉ chủ của bot trong nhóm hoặc quản lý mới sửa được." };
  return { group: { id: group.id, chatId: group.chatId, name: group.name, botId: group.botId } };
}
