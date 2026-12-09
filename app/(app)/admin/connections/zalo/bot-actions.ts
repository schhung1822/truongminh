"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { requireAdmin, requireUser } from "@/lib/auth/dal";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientFromEncryptedToken, envBotClient, newWebhookSecret, tokenHint, zaloWebhookUrl } from "@/lib/zalo";
import { isBotAdmin, toggleKind, whyCannotAddBot } from "@/lib/zalo/bot-access";
import { botDenied, managedBot } from "@/lib/zalo/bot-guard";
import { BOT_ROLE_LABEL, isBotRole } from "@/lib/zalo/bot-roles";
import { updateZaloSettings } from "@/lib/zalo/settings";
import { ZaloClient, ZaloError } from "@/lib/zalo/client";

export type BotActionResult = { error?: string; ok?: string };

function msg(e: unknown): string {
  return (e instanceof ZaloError ? e.message : e instanceof Error ? e.message : "Có lỗi không xác định.").slice(0, 500);
}

function refresh() {
  revalidatePath("/admin/connections", "layout");
}

const nameSchema = z.string().trim().min(1, "Vui lòng nhập tên bot.").max(100, "Tên bot tối đa 100 ký tự.");
// Tên bot hiện trên Zalo, thứ người dùng gõ sau dấu @ (D150). Bỏ dấu @ ở đầu nếu người nhập lỡ gõ cả vào.
const tagSchema = z
  .string()
  .trim()
  .max(100, "Tên trên Zalo tối đa 100 ký tự.")
  .transform((v) => v.replace(/^@\s*/, "").trim());
// Token Zalo nằm ngay trong đường dẫn gọi API nên không được chứa khoảng trắng hay dấu "/".
const tokenSchema = z
  .string()
  .trim()
  .min(10, "Token quá ngắn, hãy dán nguyên token lấy ở Zalo Bot Creator.")
  .max(300, "Token quá dài.")
  .regex(/^[^\s/?#]+$/, "Token không được chứa khoảng trắng hay dấu / ? #.");

/** Token này đã có trong hệ thống chưa (bot trong .env hoặc một bot đã kết nối, trừ `exceptId`). */
async function tokenInUse(token: string, exceptId?: string): Promise<string | null> {
  if (getEnv().ZALO_BOT_TOKEN === token) return "Token này đang là bot đặt trong file .env, không cần thêm lần nữa.";
  const rows = await db.zaloBot.findMany({ where: exceptId ? { id: { not: exceptId } } : {}, select: { name: true, tokenEnc: true } });
  for (const r of rows) {
    try {
      if (decryptSecret(r.tokenEnc) === token) return `Token này đã được kết nối với tên "${r.name}".`;
    } catch {
      /* dòng không giải mã được: bỏ qua */
    }
  }
  return null;
}

/**
 * Kết nối thêm một bot: hỏi Zalo (getMe, không tốn hạn mức) để chắc token đúng rồi mới lưu, token lưu mã hóa.
 * Chuỗi bí mật webhook tự sinh riêng cho bot này và webhook được đăng ký luôn.
 *
 * Ai đang được dùng bot Zalo cũng tự thêm được bot của mình (D150): người thêm là chủ bot. Quản lý chọn `shared` thì bot thành
 * bot chung của xưởng (không có chủ). `name` là tên bot hiện trên Zalo: vừa làm tên gợi nhớ, vừa là tên để nhận ra @tag.
 */
export async function addZaloBotAction(input: { name: string; token: string; shared?: boolean }): Promise<BotActionResult & { id?: string }> {
  const admin = await requireUser();
  const me0 = await db.user.findUnique({ where: { id: admin.id }, select: { zaloBotAccess: true, _count: { select: { zaloBots: true } } } });
  if (!me0) return { error: "Không tìm thấy tài khoản của bạn." };
  const denied = whyCannotAddBot(admin, me0.zaloBotAccess, me0._count.zaloBots);
  if (denied) return { error: denied };
  const ownerId = isBotAdmin(admin) && input.shared ? null : admin.id;
  const name = nameSchema.safeParse(input.name);
  if (!name.success) return { error: name.error.issues[0].message };
  const token = tokenSchema.safeParse(input.token);
  if (!token.success) return { error: token.error.issues[0].message };

  const used = await tokenInUse(token.data);
  if (used) return { error: used };

  let me: Awaited<ReturnType<ZaloClient["getMe"]>>;
  try {
    me = await new ZaloClient(token.data, getEnv().ZALO_API_BASE).getMe();
  } catch (e) {
    return { error: `Chưa kết nối được, token chưa được lưu. ${msg(e)}` };
  }
  const zaloId = me?.id ? String(me.id).slice(0, 60) : null;
  if (zaloId && (await db.zaloBot.findUnique({ where: { zaloId }, select: { id: true } }))) {
    return { error: "Bot này đã được kết nối trong hệ thống rồi (có thể bởi người khác). Nếu vừa đổi token trên Zalo, hãy dùng nút \"Đổi token\" của bot đó." };
  }

  const bot = await db.zaloBot.create({
    data: {
      name: name.data,
      tagName: name.data.replace(/^@\s*/, "").trim() || null,
      ownerId,
      tokenEnc: encryptSecret(token.data),
      tokenHint: tokenHint(token.data),
      webhookSecretEnc: encryptSecret(newWebhookSecret()),
      zaloId,
      accountName: me?.account_name?.slice(0, 150) ?? null,
      canJoinGroups: me?.can_join_groups ?? null,
      lastCheckedAt: new Date(),
    },
    select: { id: true },
  });
  await logActivity({ actor: admin, action: "ZALO_BOT_ADD", target: name.data, detail: me?.account_name ? `Tên trên Zalo: ${me.account_name}` : null });

  // Đăng ký webhook luôn (D133): trước đây là một bước bấm riêng, quên bấm thì bot kết nối xong mà không nhận được tin nào.
  const label = name.data;
  const hook = await registerWebhook(bot.id);
  refresh();
  if (hook.ok) return { id: bot.id, ok: `Đã kết nối bot ${label}. Làm tiếp các bước còn lại ở trang của bot.` };
  return { id: bot.id, ok: `Đã kết nối bot ${label}, nhưng chưa đăng ký được webhook nên bot chưa nhận được tin: ${hook.error} Sửa xong thì bấm "Đăng ký webhook" ở trang của bot.` };
}

/**
 * Sửa một bot: tên gợi nhớ, tên trên Zalo (để nhận @tag), bật/tắt. Tắt = bot không gửi, không xử lý tin đến; cấu hình và
 * nhóm vẫn giữ. Quản lý tắt bot của người khác là KHÓA: chủ bot không tự bật lại được cho tới khi quản lý bật (D150).
 */
export async function updateZaloBotAction(id: string, patch: { name?: string; tagName?: string; isActive?: boolean; lockNote?: string }): Promise<BotActionResult> {
  const user = await requireUser();
  const found = await managedBot(user, id);
  if ("error" in found) return found;
  const { bot } = found;

  const data: { name?: string; tagName?: string | null; isActive?: boolean; lockedAt?: Date | null; lockedNote?: string | null } = {};
  if (patch.name !== undefined) {
    const name = nameSchema.safeParse(patch.name);
    if (!name.success) return { error: name.error.issues[0].message };
    data.name = name.data;
  }
  if (patch.tagName !== undefined) {
    const tag = tagSchema.safeParse(patch.tagName);
    if (!tag.success) return { error: tag.error.issues[0].message };
    data.tagName = tag.data || null;
  }
  let toggled: "on" | "off" | "locked" | "unlocked" | null = null;
  if (typeof patch.isActive === "boolean") {
    const kind = toggleKind(user, bot, patch.isActive);
    if (kind === "denied") return { error: "Bạn không có quyền với bot này." };
    if (kind === "locked") return { error: "Bot này đang bị quản lý vô hiệu hóa nên bạn chưa bật lại được. Hãy báo quản lý mở lại." };
    data.isActive = patch.isActive;
    if (kind === "lock" && !patch.isActive) {
      data.lockedAt = new Date();
      data.lockedNote = patch.lockNote?.trim().slice(0, 200) || null;
      toggled = "locked";
    } else {
      // bật lại (ai bật được thì cũng gỡ luôn dấu khóa), hoặc tắt thường
      if (patch.isActive) Object.assign(data, { lockedAt: null, lockedNote: null });
      toggled = patch.isActive ? (bot.lockedAt ? "unlocked" : "on") : "off";
    }
  }
  if (Object.keys(data).length === 0) return { ok: "Không có gì thay đổi." };
  const saved = await db.zaloBot.update({ where: { id }, data, select: { name: true } });
  if (toggled) {
    const detail = { on: "Bật", off: "Tắt", locked: `Quản lý vô hiệu hóa${data.lockedNote ? `: ${data.lockedNote}` : ""}`, unlocked: "Quản lý mở lại" }[toggled];
    await logActivity({ actor: user, action: "ZALO_BOT_TOGGLE", target: saved.name, detail });
  }
  refresh();
  if (toggled === "locked") return { ok: "Đã vô hiệu hóa bot. Chủ bot không tự bật lại được cho tới khi bạn bật." };
  if (toggled === "unlocked") return { ok: "Đã mở lại bot." };
  return { ok: toggled === null ? "Đã lưu." : toggled === "on" ? "Đã bật bot." : "Đã tắt bot." };
}

/**
 * Quản lý đổi chủ của một bot (D150): giao bot cho một nhân viên tự quản lý, hoặc `ownerId` trống = thành bot chung của xưởng.
 */
export async function setZaloBotOwnerAction(id: string, ownerId: string | null): Promise<BotActionResult> {
  const admin = await requireAdmin();
  const owner = ownerId ? await db.user.findFirst({ where: { id: ownerId, isActive: true }, select: { id: true, name: true } }) : null;
  if (ownerId && !owner) return { error: "Không tìm thấy tài khoản này (hoặc tài khoản đã bị khóa)." };
  let botName: string;
  try {
    botName = (await db.zaloBot.update({ where: { id }, data: { ownerId: owner?.id ?? null }, select: { name: true } })).name;
  } catch {
    return { error: "Không tìm thấy bot." };
  }
  await logActivity({ actor: admin, action: "ZALO_BOT_OWNER", target: botName, detail: owner ? `Giao cho ${owner.name}` : "Thành bot chung của xưởng" });
  refresh();
  return { ok: owner ? `Đã giao bot ${botName} cho ${owner.name}.` : `Bot ${botName} giờ là bot chung của xưởng.` };
}

/**
 * Đổi vai trò của một bot (D138): vai trò quyết định bot nhận nhóm việc nào của trợ lý. `id` trống = bot đặt trong .env
 * (vai trò của nó lưu ở cấu hình zalo.envBotRole vì bot đó không có dòng trong bảng zalo_bots). Có hiệu lực ngay từ tin kế tiếp.
 */
export async function setZaloBotRoleAction(id: string | null, role: string): Promise<BotActionResult> {
  const admin = await requireUser();
  const denied = await botDenied(admin, id);
  if (denied) return { error: denied };
  if (!isBotRole(role)) return { error: "Vai trò không hợp lệ." };
  let botName = "Bot trong file .env";
  if (id) {
    try {
      botName = (await db.zaloBot.update({ where: { id }, data: { role }, select: { name: true } })).name;
    } catch {
      return { error: "Không tìm thấy bot." };
    }
  } else {
    const r = await updateZaloSettings({ envBotRole: role });
    if (!r.ok) return { error: r.error };
  }
  await logActivity({ actor: admin, action: "ZALO_BOT_ROLE", target: botName, detail: BOT_ROLE_LABEL[role] });
  refresh();
  return { ok: `Đã đổi vai trò của ${botName} thành "${BOT_ROLE_LABEL[role]}".` };
}

/** Thay token của một bot đã kết nối (khi tạo lại token trên Zalo). Token mới phải là của chính bot đó. */
export async function replaceZaloBotTokenAction(id: string, rawToken: string): Promise<BotActionResult> {
  const admin = await requireUser();
  const denied = await botDenied(admin, id);
  if (denied) return { error: denied };
  const token = tokenSchema.safeParse(rawToken);
  if (!token.success) return { error: token.error.issues[0].message };
  const bot = await db.zaloBot.findUnique({ where: { id }, select: { zaloId: true, name: true } });
  if (!bot) return { error: "Không tìm thấy bot." };
  const used = await tokenInUse(token.data, id);
  if (used) return { error: used };

  let me: Awaited<ReturnType<ZaloClient["getMe"]>>;
  try {
    me = await new ZaloClient(token.data, getEnv().ZALO_API_BASE).getMe();
  } catch (e) {
    return { error: `Token mới chưa dùng được, giữ nguyên token cũ. ${msg(e)}` };
  }
  const zaloId = me?.id ? String(me.id).slice(0, 60) : null;
  if (bot.zaloId && zaloId && bot.zaloId !== zaloId) {
    return { error: "Token này là của một bot khác. Muốn dùng bot đó thì bấm \"Thêm bot\" để kết nối riêng." };
  }

  await db.zaloBot.update({
    where: { id },
    data: {
      tokenEnc: encryptSecret(token.data),
      tokenHint: tokenHint(token.data),
      zaloId: bot.zaloId ?? zaloId,
      accountName: me?.account_name?.slice(0, 150) ?? undefined,
      canJoinGroups: me?.can_join_groups ?? undefined,
      lastCheckedAt: new Date(),
      lastError: null,
    },
  });
  await logActivity({ actor: admin, action: "ZALO_BOT_TOKEN", target: bot.name });
  refresh();
  return { ok: "Đã đổi token." };
}

/** Gỡ một bot khỏi hệ thống. Nhóm và hội thoại của nó được giữ lại nhưng không còn gắn với bot này. */
export async function deleteZaloBotAction(id: string): Promise<BotActionResult> {
  const admin = await requireUser();
  const denied = await botDenied(admin, id);
  if (denied) return { error: denied };
  let botName: string;
  try {
    botName = (await db.zaloBot.delete({ where: { id }, select: { name: true } })).name;
  } catch {
    return { error: "Không tìm thấy bot." };
  }
  await logActivity({ actor: admin, action: "ZALO_BOT_REMOVE", target: botName });
  refresh();
  return { ok: "Đã gỡ bot. Nhóm và hội thoại của bot này vẫn còn trong danh sách nhưng không gửi được cho tới khi gán bot khác." };
}

/** Kiểm tra token của một bot (getMe, không tốn hạn mức). `id` trống = bot đặt trong .env. */
export async function checkZaloBotAction(id: string | null): Promise<BotActionResult> {
  const denied = await botDenied(await requireUser(), id);
  if (denied) return { error: denied };
  const row = id ? await db.zaloBot.findUnique({ where: { id }, select: { tokenEnc: true } }) : null;
  if (id && !row) return { error: "Không tìm thấy bot." };
  const client = row ? clientFromEncryptedToken(row.tokenEnc) : envBotClient();
  if (!client) {
    return { error: id ? "Không giải mã được token đã lưu (khóa mã hóa đã đổi). Hãy bấm \"Đổi token\" và dán lại token." : "Chưa có ZALO_BOT_TOKEN trong .env." };
  }
  try {
    const me = await client.getMe();
    if (id) {
      await db.zaloBot.update({
        where: { id },
        data: { accountName: me?.account_name?.slice(0, 150) ?? undefined, canJoinGroups: me?.can_join_groups ?? undefined, lastCheckedAt: new Date(), lastError: null },
      });
      refresh();
    }
    const canJoin = me?.can_join_groups === false ? " Lưu ý: Zalo báo bot này CHƯA được phép vào nhóm." : "";
    return { ok: `Kết nối được. Bot: ${me?.account_name ?? "(không rõ tên)"}.${canJoin}` };
  } catch (e) {
    if (id) {
      await db.zaloBot.update({ where: { id }, data: { lastCheckedAt: new Date(), lastError: msg(e) } }).catch(() => {});
      refresh();
    }
    return { error: msg(e) };
  }
}

/**
 * Đăng ký địa chỉ webhook của một bot với Zalo để bot nhận tin và tự nhận ra nhóm. Cần APP_URL là https công khai.
 * `id` trống = bot đặt trong .env (dùng ZALO_WEBHOOK_SECRET); bot đã kết nối ở đây dùng chuỗi bí mật tự sinh của nó.
 */
export async function registerZaloWebhookAction(id: string | null): Promise<BotActionResult> {
  const denied = await botDenied(await requireUser(), id);
  if (denied) return { error: denied };
  const r = await registerWebhook(id);
  refresh();
  return r;
}

/** Phần làm việc của việc đăng ký webhook (không kiểm quyền, không làm mới trang): dùng cho nút bấm và cho lúc thêm bot. */
async function registerWebhook(id: string | null): Promise<BotActionResult> {
  const env = getEnv();
  if (!env.APP_URL.startsWith("https://")) {
    return { error: "Webhook cần APP_URL là địa chỉ https công khai. Máy dev (localhost) không dùng được, hãy thêm nhóm bằng tay." };
  }

  let client: ZaloClient | null;
  let secret: string | undefined;
  if (id) {
    const row = await db.zaloBot.findUnique({ where: { id }, select: { tokenEnc: true, webhookSecretEnc: true } });
    if (!row) return { error: "Không tìm thấy bot." };
    client = clientFromEncryptedToken(row.tokenEnc);
    try {
      secret = decryptSecret(row.webhookSecretEnc);
    } catch {
      secret = undefined;
    }
    if (!client || !secret) return { error: "Không giải mã được khóa đã lưu (khóa mã hóa đã đổi). Hãy gỡ bot rồi kết nối lại." };
  } else {
    client = envBotClient();
    if (!client) return { error: "Chưa có ZALO_BOT_TOKEN trong .env." };
    secret = env.ZALO_WEBHOOK_SECRET;
    if (!secret) return { error: "Chưa có ZALO_WEBHOOK_SECRET trong .env (chuỗi tự đặt 8-256 ký tự)." };
  }

  const url = zaloWebhookUrl(id);
  const fail = async (error: string): Promise<BotActionResult> => {
    if (id) await db.zaloBot.update({ where: { id }, data: { lastError: error } }).catch(() => {});
    return { error };
  };
  try {
    const r = await client.setWebhook(url, secret);
    const v = r?.verification;
    if (v && v.ok === false) return fail(`Đã lưu webhook nhưng Zalo không gọi được tới địa chỉ: ${v.hint ?? v.outcome ?? "không rõ lý do"}.`);
  } catch (e) {
    return fail(msg(e));
  }
  if (id) await db.zaloBot.update({ where: { id }, data: { webhookSetAt: new Date(), lastError: null } });
  return { ok: `Đã đăng ký webhook: ${url}` };
}
