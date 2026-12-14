"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { BOT_ROLE_LABEL, isBotRole, type BotRole } from "@/lib/zalo/bot-roles";
import { ensureGroupFolder } from "@/lib/zalo/personal/folder";
import { connectAccount, disconnectAccount } from "@/lib/zalo/personal/manager";

type Result = { error?: string; ok?: string };

function refresh() {
  revalidatePath("/admin/connections", "layout");
  revalidatePath("/zalo");
}

/** Kết nối lại một tài khoản bằng cookie đã lưu (không cần quét QR nếu phiên còn hạn). */
export async function connectAccountAction(id: string): Promise<Result> {
  await requireAdmin();
  const r = await connectAccount(id);
  if (r.ok) await db.zaloAccount.update({ where: { id }, data: { autoConnect: true } }).catch(() => {});
  refresh();
  return r.ok ? { ok: "Đã kết nối." } : { error: r.error };
}

export async function disconnectAccountAction(id: string): Promise<Result> {
  await requireAdmin();
  await disconnectAccount(id);
  await db.zaloAccount.update({ where: { id }, data: { autoConnect: false } }).catch(() => {});
  refresh();
  return { ok: "Đã ngắt kết nối. Máy chủ sẽ không tự nối lại tài khoản này cho tới khi bạn kết nối lại." };
}

/** Xóa tài khoản và toàn bộ hội thoại, tin nhắn của nó trong Hộp thư (không thể khôi phục). */
export async function removeAccountAction(id: string): Promise<Result> {
  const admin = await requireAdmin();
  await disconnectAccount(id);
  const removed = await db.zaloAccount.delete({ where: { id }, select: { name: true, phone: true } }).catch(() => null);
  if (removed) await logActivity({ actor: admin, action: "ZALO_ACCOUNT_REMOVE", target: removed.phone ? `${removed.name} (${removed.phone})` : removed.name });
  refresh();
  return { ok: "Đã xóa tài khoản và các hội thoại của nó." };
}

/**
 * Bật, đổi vai trò hoặc tắt trợ lý Zalo trên một tài khoản cá nhân (D165). `role` trống = tắt (mặc định của mọi tài khoản).
 * Có hiệu lực từ tin kế tiếp. Bật thì nhân viên đã ghép nối nhắn riêng, hoặc @tag tài khoản trong nhóm, là ra lệnh được.
 */
export async function setAccountAgentAction(id: string, role: string | null): Promise<Result> {
  const admin = await requireAdmin();
  if (role !== null && !isBotRole(role)) return { error: "Vai trò không hợp lệ." };
  let name: string;
  try {
    name = (await db.zaloAccount.update({ where: { id }, data: { agentRole: role }, select: { name: true } })).name;
  } catch {
    return { error: "Không tìm thấy tài khoản." };
  }
  await logActivity({ actor: admin, action: "ZALO_ACCOUNT_AGENT", target: name, detail: role ? BOT_ROLE_LABEL[role as BotRole] : "Tắt" });
  refresh();
  return { ok: role ? `Đã bật trợ lý trên "${name}" với vai trò "${BOT_ROLE_LABEL[role as BotRole]}".` : `Đã tắt trợ lý trên "${name}". Tin vẫn về Hộp thư như trước.` };
}

/** `folder`: tên thư mục khách của nhóm (D171), null = chưa có. `sampleFeed`: nhóm nhận "mẫu mới" từ Pinterest (D172). */
export type GroupRow = { id: string; name: string; mode: "CUSTOMER" | "INTERNAL" | null; lastMessageAt: string | null; folder: string | null; sampleFeed: boolean };

/** Các nhóm mà tài khoản đã nhận tin (nhóm chưa có tin nào từ lúc kết nối thì chưa hiện), nhóm đang bật xếp trước. */
export async function listAccountGroupsAction(accountId: string): Promise<{ error?: string; groups?: GroupRow[] }> {
  await requireAdmin();
  const rows = await db.zaloContact.findMany({
    where: { accountId, chatType: "GROUP" },
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }],
    take: 1000,
    select: { id: true, displayName: true, agentMode: true, lastMessageAt: true, sampleFeed: true, customer: { select: { name: true } } },
  });
  const groups: GroupRow[] = rows
    .map((r) => ({ id: r.id, name: r.displayName, mode: r.agentMode === "CUSTOMER" || r.agentMode === "INTERNAL" ? r.agentMode : null, lastMessageAt: r.lastMessageAt ? r.lastMessageAt.toISOString() : null, folder: r.customer?.name ?? null, sampleFeed: r.sampleFeed }) satisfies GroupRow)
    .sort((a, b) => Number(!!b.mode) - Number(!!a.mode));
  return { groups };
}

/**
 * Bật, đổi loại hoặc tắt trợ lý trong MỘT nhóm của tài khoản cá nhân (D166). `mode` trống = tắt (mặc định của mọi nhóm).
 * CUSTOMER = nhóm có khách (trợ lý giấu thông tin nội bộ); INTERNAL = nhóm nội bộ của xưởng. Có hiệu lực từ tin kế tiếp.
 * Bật kiểu CUSTOMER thì nhóm có luôn thư mục khách mang tên nhóm (D171): lập mới, hoặc nhận khách có sẵn trùng đúng tên.
 */
export async function setGroupAgentModeAction(contactId: string, mode: string | null): Promise<Result> {
  const admin = await requireAdmin();
  if (mode !== null && mode !== "CUSTOMER" && mode !== "INTERNAL") return { error: "Loại nhóm không hợp lệ." };
  const group = await db.zaloContact.findFirst({ where: { id: contactId, accountId: { not: null }, chatType: "GROUP" }, select: { displayName: true, account: { select: { name: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm này." };
  await db.zaloContact.update({ where: { id: contactId }, data: { agentMode: mode } });
  const folder = mode === "CUSTOMER" ? await ensureGroupFolder(contactId, admin).catch(() => null) : null;
  const folderNote = folder ? (folder.created ? `Thư mục khách "${folder.name}" đã được lập.` : `Nhóm dùng thư mục khách có sẵn "${folder.name}".`) : "";
  await logActivity({
    actor: admin,
    action: "ZALO_GROUP_AGENT",
    target: `${group.displayName} (${group.account?.name ?? "Zalo cá nhân"})`,
    detail: `${mode === "CUSTOMER" ? "Bật: nhóm có khách" : mode === "INTERNAL" ? "Bật: nhóm nội bộ" : "Tắt"}${folder ? `. ${folderNote}` : ""}`,
  });
  refresh();
  const warn = mode === "CUSTOMER" && !folder ? " Nhóm chưa có tên thật nên chưa lập thư mục khách; có tin kế tiếp hệ thống sẽ tra tên rồi lập." : "";
  return { ok: mode ? `Đã bật trợ lý trong nhóm "${group.displayName}". ${folderNote}${warn}`.trim() : `Đã tắt trợ lý trong nhóm "${group.displayName}".` };
}

/**
 * Bật/tắt nhận "mẫu mới" cho MỘT nhóm (D172): pin mới ở board bật "Vẽ lại logo khách theo mẫu mới" (Kết nối > Pinterest) được AI vẽ lại logo
 * trong thư mục khách của nhóm rồi gửi vào nhóm. Chỉ có tác dụng khi nhóm đang bật trợ lý "Có khách" và đã có thư mục khách. Tắt thì các
 * lượt đang chờ của nhóm bị bỏ.
 */
export async function setGroupSampleFeedAction(contactId: string, on: boolean): Promise<Result> {
  const admin = await requireAdmin();
  const group = await db.zaloContact.findFirst({ where: { id: contactId, accountId: { not: null }, chatType: "GROUP" }, select: { displayName: true, account: { select: { name: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm này." };
  await db.zaloContact.update({ where: { id: contactId }, data: { sampleFeed: on } });
  if (!on) {
    await db.pinterestGroupDelivery.updateMany({ where: { contactId, status: "PENDING" }, data: { status: "SKIPPED", error: "Nhóm đã tắt nhận mẫu mới.", finishedAt: new Date() } });
  }
  await logActivity({
    actor: admin,
    action: "ZALO_GROUP_AGENT",
    target: `${group.displayName} (${group.account?.name ?? "Zalo cá nhân"})`,
    detail: on ? "Bật nhận mẫu mới từ Pinterest" : "Tắt nhận mẫu mới từ Pinterest",
  });
  refresh();
  return { ok: on ? `Nhóm "${group.displayName}" sẽ nhận mẫu mới.` : `Nhóm "${group.displayName}" không nhận mẫu mới nữa.` };
}

export async function renameAccountAction(id: string, name: string): Promise<Result> {
  await requireAdmin();
  const n = name.trim().slice(0, 150);
  if (!n) return { error: "Tên không được để trống." };
  await db.zaloAccount.update({ where: { id }, data: { name: n } });
  refresh();
  return { ok: "Đã đổi tên." };
}
