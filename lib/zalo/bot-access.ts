import type { Role, ZaloBotAccess } from "@/generated/prisma/enums";

/**
 * Ai được quản lý bot Zalo nào (docs/DECISIONS.md D150). File thuần, dùng được ở cả máy chủ lẫn trình duyệt.
 *
 * Mỗi bot có một chủ (người thêm nó, cột zalo_bots.ownerId). Chủ bot tự quản lý bot của mình: đổi tên, vai trò, token, bật/tắt,
 * nhóm của bot, gỡ bot. Quản lý (ADMIN) thấy và quản lý được mọi bot, và là người duy nhất khóa được bot của người khác.
 * Bot không có chủ (ownerId trống: bot có từ trước D150, bot của tài khoản đã bị xóa, bot đặt trong .env) là "bot chung của
 * xưởng", chỉ quản lý sửa được.
 */

export type BotActor = { id: string; role: Role };
export type BotOwnership = { ownerId: string | null };

/** Số bot tối đa một nhân viên (không phải quản lý) tự thêm: đủ dùng thoải mái mà không ai lỡ tay thêm vô hạn. */
export const MAX_BOTS_PER_USER = 10;

export function isBotAdmin(user: BotActor): boolean {
  return user.role === "ADMIN";
}

/** Bot này có phải của chính người đó không. */
export function ownsBot(user: BotActor, bot: BotOwnership): boolean {
  return bot.ownerId !== null && bot.ownerId === user.id;
}

/** Được sửa bot này không: quản lý, hoặc chủ bot. */
export function canManageBot(user: BotActor, bot: BotOwnership): boolean {
  return isBotAdmin(user) || ownsBot(user, bot);
}

/**
 * Được tự thêm bot không: quản lý luôn được; người khác cần đang được dùng bot Zalo (quyền khác "Không dùng bot") và chưa
 * chạm giới hạn số bot. Trả về lý do bằng tiếng Việt khi không được, null khi được.
 */
export function whyCannotAddBot(user: BotActor, access: ZaloBotAccess, ownedCount: number): string | null {
  if (isBotAdmin(user)) return null;
  if (access === "NONE") return "Tài khoản của bạn chưa được cấp quyền dùng bot Zalo. Cần dùng thì báo quản lý.";
  if (ownedCount >= MAX_BOTS_PER_USER) return `Mỗi người tự thêm tối đa ${MAX_BOTS_PER_USER} bot. Hãy gỡ bớt bot không dùng nữa.`;
  return null;
}

/**
 * Bật/tắt bot nghĩa là gì với người bấm (D150):
 * - "toggle": bật/tắt thường (chủ bot với bot của mình, quản lý với bot chung và bot của chính quản lý);
 * - "lock": quản lý tắt bot của người khác = khóa, chủ bot không tự bật lại được; quản lý bật lại = mở khóa;
 * - "locked": chủ bot muốn bật một bot đang bị quản lý khóa: không được;
 * - "denied": không có quyền với bot này.
 */
export function toggleKind(user: BotActor, bot: BotOwnership & { lockedAt: Date | string | null }, turnOn: boolean): "toggle" | "lock" | "locked" | "denied" {
  if (isBotAdmin(user)) return bot.ownerId !== null && bot.ownerId !== user.id ? "lock" : "toggle";
  if (!ownsBot(user, bot)) return "denied";
  return turnOn && bot.lockedAt ? "locked" : "toggle";
}

/** Bot xếp vào nhóm nào trên trang Kết nối > Zalo của người đang xem. */
export function botBucket(user: BotActor, bot: BotOwnership): "mine" | "shared" | "others" {
  if (bot.ownerId === null) return "shared";
  return bot.ownerId === user.id ? "mine" : "others";
}
