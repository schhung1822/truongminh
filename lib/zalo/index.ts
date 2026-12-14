import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { botRoleOf, isBotRole, type BotRole } from "./bot-roles";
import type { ChatClient } from "./chat-client";
import { ZaloClient } from "./client";
import { parsePersonalChatId } from "./personal/classify";
import { meterFor } from "./usage";

/**
 * Các bot Zalo của hệ thống. Chạy được nhiều bot cùng lúc (docs/DECISIONS.md D116):
 * - bot đặt trong .env (ZALO_BOT_TOKEN): "botId" của nó là null, webhook ở /api/webhooks/zalo;
 * - các bot kết nối ở Hệ thống > Kết nối > Zalo (bảng zalo_bots, token lưu mã hóa), webhook ở /api/webhooks/zalo/<id>.
 * Mỗi nhóm và mỗi hội thoại ghi lại bot của nó (cột botId) để tin gửi đi luôn qua đúng bot đang ở trong cuộc chat đó.
 */

/** Thông báo dùng chung khi chưa có bot nào dùng được. */
export const NO_BOT_MESSAGE = "Chưa kết nối bot Zalo nào (Hệ thống > Kết nối > Zalo), hoặc bot của cuộc chat này đang tắt.";

let envClient: ZaloClient | undefined;

/** Bot đặt trong .env, hoặc null nếu không có ZALO_BOT_TOKEN. */
export function envBotClient(): ZaloClient | null {
  const env = getEnv();
  if (!env.ZALO_BOT_TOKEN) return null;
  return (envClient ??= new ZaloClient(env.ZALO_BOT_TOKEN, env.ZALO_API_BASE, meterFor(null)));
}

/**
 * Tạo client từ token đã mã hóa; null nếu không giải mã được (đổi khóa mã hóa, mất file .secret-key).
 * `botId` = bot của token này: tin gửi qua client được đếm vào hạn mức tháng của bot đó (D133). Bỏ trống thì không đếm
 * (chỉ dùng khi kiểm tra token, đăng ký webhook: các lệnh đó không tốn hạn mức).
 */
export function clientFromEncryptedToken(tokenEnc: string, botId?: string): ZaloClient | null {
  try {
    return new ZaloClient(decryptSecret(tokenEnc), getEnv().ZALO_API_BASE, botId ? meterFor(botId) : undefined);
  } catch {
    return null;
  }
}

/**
 * Thứ tự chọn "bot mặc định" khi một nhóm hay hội thoại chưa gắn bot nào: bot chung của xưởng (không có chủ) trước, rồi mới
 * tới bot riêng của nhân viên, trong mỗi loại thì bot kết nối sớm nhất (D150). Nhờ vậy nhân viên tự thêm bot của mình không
 * làm đổi bot mà dữ liệu cũ đang đi qua.
 */
const DEFAULT_BOT_ORDER: Prisma.ZaloBotOrderByWithRelationInput[] = [{ ownerId: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }];

/**
 * Client của một bot. Có botId: đúng bot đó, null nếu bot đang tắt. botId trống: bot trong .env; .env không có token thì
 * lấy bot đang bật được kết nối sớm nhất (để nhóm thêm tay và dữ liệu cũ vẫn có bot dùng khi đã bỏ token khỏi .env).
 */
export async function getBotClient(botId?: string | null): Promise<ZaloClient | null> {
  if (botId) {
    const row = await db.zaloBot.findUnique({ where: { id: botId }, select: { tokenEnc: true, isActive: true } });
    return row?.isActive ? clientFromEncryptedToken(row.tokenEnc, botId) : null;
  }
  const fromEnv = envBotClient();
  if (fromEnv) return fromEnv;
  const first = await db.zaloBot.findFirst({ where: { isActive: true }, orderBy: DEFAULT_BOT_ORDER, select: { id: true, tokenEnc: true } });
  return first ? clientFromEncryptedToken(first.tokenEnc, first.id) : null;
}

/** Bot của một cuộc chat, tra theo chat id của Zalo: hội thoại trước, rồi tới nhóm. null = bot trong .env / bot mặc định. */
export async function botIdOfChat(chatId: string): Promise<string | null> {
  const contact = await db.zaloContact.findUnique({ where: { chatId }, select: { botId: true } });
  if (contact?.botId) return contact.botId;
  const group = await db.zaloGroup.findUnique({ where: { chatId }, select: { botId: true } });
  return group?.botId ?? null;
}

/**
 * Vai trò và tên của bot đang ở một cuộc chat (D138). Bot kết nối ở Hệ thống > Kết nối > Zalo có vai trò riêng trong bảng
 * zalo_bots; bot đặt trong .env không có dòng ở bảng đó nên lấy `envBotRole` (cấu hình zalo.envBotRole). Cách chọn bot giống
 * hệt getBotClient: bot của cuộc chat, không có thì bot .env, không có nữa thì bot mặc định (DEFAULT_BOT_ORDER).
 * `tagName` = tên bot trên Zalo do chủ bot nhập (D150), dùng để nhận ra khi được @tag trong nhóm.
 * Hội thoại của một tài khoản Zalo cá nhân (D165) thì vai trò là vai trò quản trị viên đặt cho tài khoản đó; chưa đặt hoặc giá
 * trị lạ thì "Chỉ gửi tin" (không nhận lệnh): ở đây khác bot, thiếu cấu hình phải là tắt chứ không phải là đầy đủ quyền.
 */
export async function botRoleOfChat(chatId: string, envBotRole: BotRole): Promise<{ role: BotRole; name: string | null; tagName: string | null }> {
  const personal = parsePersonalChatId(chatId);
  if (personal) {
    const acc = await db.zaloAccount.findUnique({ where: { id: personal.accountId }, select: { name: true, agentRole: true } });
    return { role: isBotRole(acc?.agentRole) ? acc.agentRole : "SILENT", name: acc?.name ?? null, tagName: null };
  }
  const select = { role: true, name: true, tagName: true } as const;
  const botId = await botIdOfChat(chatId);
  if (botId) {
    const row = await db.zaloBot.findUnique({ where: { id: botId }, select });
    if (row) return { role: botRoleOf(row.role), name: row.name, tagName: row.tagName };
  }
  if (getEnv().ZALO_BOT_TOKEN) return { role: envBotRole, name: null, tagName: null };
  const first = await db.zaloBot.findFirst({ where: { isActive: true }, orderBy: DEFAULT_BOT_ORDER, select });
  return first ? { role: botRoleOf(first.role), name: first.name, tagName: first.tagName } : { role: envBotRole, name: null, tagName: null };
}

/**
 * Client để gửi tin vào một cuộc chat: đúng bot đang ở trong cuộc chat đó, hoặc (hội thoại của Zalo cá nhân, D165) đúng tài
 * khoản cá nhân sở hữu hội thoại. Nạp bộ gửi Zalo cá nhân khi cần để các nơi chỉ dùng bot không phải kéo cả thư viện zca-js.
 */
export async function getChatClient(chatId: string): Promise<ChatClient | null> {
  if (parsePersonalChatId(chatId)) return (await import("./personal/client")).personalChatClient(chatId);
  return getBotClient(await botIdOfChat(chatId));
}

/** Có ít nhất một bot dùng được: token trong .env hoặc một bot đang bật trong bảng zalo_bots. */
export async function isZaloConfigured(): Promise<boolean> {
  if (getEnv().ZALO_BOT_TOKEN) return true;
  return (await db.zaloBot.count({ where: { isActive: true } })) > 0;
}

/** Địa chỉ webhook của một bot (botId trống = bot trong .env). */
export function zaloWebhookUrl(botId: string | null): string {
  const base = `${getEnv().APP_URL.replace(/\/+$/, "")}/api/webhooks/zalo`;
  return botId ? `${base}/${botId}` : base;
}

/** Chuỗi bí mật webhook tự sinh cho một bot mới (48 ký tự, trong khoảng 8-256 Zalo cho phép). */
export function newWebhookSecret(): string {
  return randomBytes(24).toString("hex");
}

/** Vài ký tự cuối của token để nhận ra key trong danh sách. */
export function tokenHint(token: string): string {
  return token.slice(-4);
}
