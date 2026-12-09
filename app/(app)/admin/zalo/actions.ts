"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser, type SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { pinFeedEnabled } from "@/lib/pinterest/feed-queue";
import { deliverPendingPins } from "@/lib/pinterest/zalo-feed";
import { getBotClient, NO_BOT_MESSAGE } from "@/lib/zalo";
import { isBotAdmin } from "@/lib/zalo/bot-access";
import { managedBot, managedGroup } from "@/lib/zalo/bot-guard";
import { ZaloError } from "@/lib/zalo/client";

// Quản lý nhóm Zalo. Nhóm đi theo bot đang ở trong nó (D150): chủ bot tự quản lý nhóm của bot mình, quản lý sửa được mọi nhóm.
// Nhóm chưa gắn bot nào (bot trong .env / bot mặc định) thuộc về xưởng nên chỉ quản lý sửa. Thao tác với từng bot nằm ở
// app/(app)/admin/connections/zalo/bot-actions.ts.

function refresh() {
  revalidatePath("/admin/connections", "layout");
}

export type ActionResult = { error?: string; ok?: string };

function msg(e: unknown): string {
  return e instanceof ZaloError ? e.message : e instanceof Error ? e.message : "Có lỗi không xác định.";
}

/**
 * Bot gán cho nhóm: chuỗi rỗng / null = bot trong .env (hoặc bot mặc định), chỉ quản lý chọn được; còn lại phải là một bot
 * có thật mà người này được sửa.
 */
async function resolveBotId(user: SessionUser, raw: string | null | undefined): Promise<{ botId: string | null } | { error: string }> {
  if (!raw) return isBotAdmin(user) ? { botId: null } : { error: "Hãy chọn bot của bạn đang ở trong nhóm này." };
  const r = await managedBot(user, raw);
  return "error" in r ? { error: r.error } : { botId: r.bot.id };
}

const groupSchema = z.object({
  name: z.string().trim().min(1, "Vui lòng nhập tên nhóm.").max(100),
  chatId: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập mã nhóm (chat id).")
    .max(100)
    .regex(/^[\w.-]+$/, "Mã nhóm chỉ gồm chữ, số, dấu chấm, gạch dưới và gạch ngang."),
});

/** Thêm nhóm bằng tay (khi chưa dùng webhook): dán chat.id của nhóm và chọn bot đang ở trong nhóm đó. */
export async function addGroupAction(input: { name: string; chatId: string; botId?: string | null }): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (await db.zaloGroup.findUnique({ where: { chatId: parsed.data.chatId }, select: { id: true } })) {
    return { error: "Mã nhóm này đã có trong danh sách." };
  }
  const bot = await resolveBotId(user, input.botId);
  if ("error" in bot) return bot;
  await db.zaloGroup.create({ data: { ...parsed.data, botId: bot.botId } });
  refresh();
  return { ok: "Đã thêm nhóm." };
}

const patchSchema = z.object({
  name: z.string().trim().min(1, "Tên nhóm không được để trống.").max(100).optional(),
  isActive: z.boolean().optional(),
  /** nhóm nhận mẫu Pinterest mới (D127): nhóm vừa bật chỉ nhận các pin phát hiện từ lúc bật trở đi */
  pinFeed: z.boolean().optional(),
  /** nhóm nội bộ của xưởng (D151): không có khách đọc, trợ lý trả lời đầy đủ như ở chat riêng */
  isInternal: z.boolean().optional(),
});

/** Sửa tên, bật/tắt, bật/tắt nhận mẫu Pinterest, đánh dấu nhóm nội bộ, hoặc đổi bot của nhóm (`botId` rỗng = bot trong .env / bot mặc định). */
export async function updateGroupAction(id: string, patch: z.input<typeof patchSchema> & { botId?: string | null }): Promise<ActionResult> {
  const user = await requireUser();
  const found = await managedGroup(user, id);
  if ("error" in found) return found;
  const parsed = patchSchema.safeParse(patch);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const data: { name?: string; isActive?: boolean; pinFeed?: boolean; isInternal?: boolean; botId?: string | null } = { ...parsed.data };
  if (patch.botId !== undefined) {
    const bot = await resolveBotId(user, patch.botId);
    if ("error" in bot) return bot;
    data.botId = bot.botId;
  }
  try {
    await db.zaloGroup.update({ where: { id }, data });
  } catch {
    return { error: "Không tìm thấy nhóm." };
  }
  refresh();
  if (data.isInternal !== undefined) {
    return { ok: data.isInternal ? "Đã đánh dấu nhóm nội bộ: trong nhóm này bot trả lời đầy đủ như ở chat riêng." : "Nhóm này trở lại là nhóm có khách: bot giấu thông tin nội bộ khi trả lời trong nhóm." };
  }
  if (data.pinFeed !== undefined) return { ok: data.pinFeed ? "Nhóm này sẽ nhận mẫu Pinterest mới từ bây giờ." : "Nhóm này không nhận mẫu Pinterest nữa." };
  return { ok: "Đã lưu." };
}

export async function deleteGroupAction(id: string): Promise<ActionResult> {
  const found = await managedGroup(await requireUser(), id);
  if ("error" in found) return found;
  try {
    await db.zaloGroup.delete({ where: { id } }); // lịch sử gửi của nhóm này cũng bị xóa theo
  } catch {
    return { error: "Không tìm thấy nhóm." };
  }
  refresh();
  return { ok: "Đã xóa nhóm khỏi danh sách (bot vẫn còn trong nhóm Zalo nếu chưa bị mời ra)." };
}

/**
 * Gửi lại một mẫu Pinterest đã gửi lỗi vào nhóm (D127). Xếp lại vào hàng đợi rồi gửi ngay; nếu đang có một đợt gửi khác
 * chạy dở thì lượt này được vòng theo dõi nhặt ở nhịp kế tiếp (vài giây sau).
 */
export async function retryPinDeliveryAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!(await pinFeedEnabled())) return { error: "Chức năng gửi mẫu Pinterest mới đang tắt (hoặc Zalo đang tắt)." };
  const claimed = await db.pinterestPinDelivery.updateMany({ where: { id, status: "FAILED" }, data: { status: "PENDING", error: null, queuedAt: new Date() } });
  if (claimed.count === 0) return { error: "Lượt gửi này không còn ở trạng thái lỗi (đã gửi, đang chờ hoặc đã bị xóa)." };
  await deliverPendingPins();
  refresh();
  const row = await db.pinterestPinDelivery.findUnique({ where: { id }, select: { status: true, error: true } });
  if (row?.status === "SENT") return { ok: "Đã gửi vào nhóm." };
  if (row?.status === "FAILED") return { error: row.error ?? "Gửi lại vẫn lỗi." };
  return { ok: "Đã xếp hàng, bot sẽ gửi trong ít giây." };
}

/** Gửi một tin chữ thử vào nhóm (bằng đúng bot của nhóm) để chắc chắn bot gửi được. Tốn 1 tin trong hạn mức tháng của bot. */
export async function testGroupAction(id: string): Promise<ActionResult> {
  const found = await managedGroup(await requireUser(), id);
  if ("error" in found) return found;
  const { group } = found;
  const client = await getBotClient(group.botId);
  if (!client) return { error: NO_BOT_MESSAGE };
  try {
    await client.sendMessage(group.chatId, "Tin nhắn thử từ hệ thống ảnh mẫu in logo. Nếu bạn thấy tin này thì bot gửi được vào nhóm.");
    return { ok: "Đã gửi tin thử, hãy xem trong nhóm Zalo." };
  } catch (e) {
    return { error: msg(e) };
  }
}
