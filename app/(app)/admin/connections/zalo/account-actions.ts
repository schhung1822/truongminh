"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { isAnthropicModel } from "@/lib/ai/anthropic-chat";
import { anthropicReady } from "@/lib/ai/chat";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { internalTrial } from "@/lib/zalo/agent/converse/usage";
import { BOT_ROLE_LABEL, isBotRole, type BotRole } from "@/lib/zalo/bot-roles";
import { syncPersonalCareGroups } from "@/lib/zalo/care-personal-load";
import { ensureGroupFolder } from "@/lib/zalo/personal/folder";
import { keepGate } from "@/lib/zalo/personal/keep";
import { connectAccount, disconnectAccount } from "@/lib/zalo/personal/manager";
import { loadAccountGroups } from "@/lib/zalo/personal/overview";
import type { PersonalGroup } from "@/lib/zalo/personal/overview-stats";
import { getZaloSettings } from "@/lib/zalo/settings";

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
  return { ok: role ? `Đã bật trợ lý trên "${name}" với vai trò "${BOT_ROLE_LABEL[role as BotRole]}".` : `Đã tắt trợ lý trên "${name}".` };
}

/**
 * Danh sách nhóm của một tài khoản kèm chi tiết từng nhóm; `careOn` / `autoRun` = kịch bản chăm sóc và tự đăng đang bật,
 * `agentRole` = vai trò trợ lý của tài khoản (trống = đang tắt), `guestAccess` = mức quyền của người chưa ghép nối (D199).
 */
export async function listAccountGroupsAction(accountId: string): Promise<{ error?: string; groups?: PersonalGroup[]; careOn?: boolean; autoRun?: boolean; agentRole?: string | null; guestAccess?: "FULL" | "LOOKUP" | "NONE"; chatDailyMax?: number; chatTrial?: { turns: number; failed: number } }> {
  await requireAdmin();
  const [groups, s, account, chatTrial] = await Promise.all([loadAccountGroups(accountId), getZaloSettings(), db.zaloAccount.findUnique({ where: { id: accountId }, select: { agentRole: true } }), internalTrial()]);
  return { groups, chatDailyMax: s.chatDailyMax, chatTrial, careOn: s.enabled && s.care, autoRun: s.careAutoRun, agentRole: account?.agentRole ?? null, guestAccess: s.groupGuestAccess };
}

/**
 * Bật, đổi loại hoặc tắt trợ lý trong MỘT nhóm của tài khoản cá nhân (D166). `mode` trống = tắt (mặc định của mọi nhóm).
 * CUSTOMER = nhóm có khách (trợ lý giấu thông tin nội bộ); INTERNAL = nhóm nội bộ của xưởng. Có hiệu lực từ tin kế tiếp.
 * Bật cũng là lúc tin và ảnh của nhóm bắt đầu được lưu; tắt thì ngừng lưu (D196), tin đã lưu nằm lại tới khi dọn ở Cài đặt chung.
 * Bật kiểu CUSTOMER thì nhóm có luôn thư mục khách mang tên nhóm (D171): lập mới, hoặc nhận khách có sẵn trùng đúng tên.
 */
export async function setGroupAgentModeAction(contactId: string, mode: string | null): Promise<Result> {
  const admin = await requireAdmin();
  if (mode !== null && mode !== "CUSTOMER" && mode !== "INTERNAL") return { error: "Loại nhóm không hợp lệ." };
  const group = await db.zaloContact.findFirst({ where: { id: contactId, accountId: { not: null }, chatType: "GROUP" }, select: { chatId: true, displayName: true, account: { select: { name: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm này." };
  await db.zaloContact.update({ where: { id: contactId }, data: { agentMode: mode } });
  // nhóm chỉ được lưu tin khi đang bật (D196): quên điều đã nhớ về nhóm để tin kế tiếp theo đúng chế độ mới
  keepGate().forget(group.chatId);
  // nhóm "Có khách" có mặt trong kịch bản chăm sóc (D180); đổi chế độ thì danh sách ở đó đổi ngay
  await syncPersonalCareGroups(contactId).catch((e) => console.error("Không đồng bộ được nhóm vào kịch bản chăm sóc:", e instanceof Error ? e.message : e));
  const folder = mode === "CUSTOMER" ? await ensureGroupFolder(contactId, admin).catch(() => null) : null;
  const folderNote = folder ? (folder.created ? `Thư mục khách "${folder.name}" đã được lập.` : `Nhóm dùng thư mục khách có sẵn "${folder.name}".`) : "";
  await logActivity({
    actor: admin,
    action: "ZALO_GROUP_AGENT",
    target: `${group.displayName} (${group.account?.name ?? "Zalo cá nhân"})`,
    detail: `${mode === "CUSTOMER" ? "Bật: nhóm có khách" : mode === "INTERNAL" ? "Bật: nhóm nội bộ" : "Tắt"}${folder ? `. ${folderNote}` : ""}`,
  });
  refresh();
  const keepNote = " Tin và ảnh của nhóm được lưu từ tin kế tiếp.";
  const warn = mode === "CUSTOMER" && !folder ? " Nhóm chưa có tên thật nên chưa lập thư mục khách; có tin kế tiếp hệ thống sẽ tra tên rồi lập." : "";
  return { ok: mode ? `Đã bật trợ lý trong nhóm "${group.displayName}".${keepNote} ${folderNote}${warn}`.trim() : `Đã tắt trợ lý trong nhóm "${group.displayName}". Từ giờ tin và ảnh của nhóm không được lưu nữa.` };
}

/**
 * Bật/tắt nhận "mẫu mới" cho MỘT nhóm (D172): pin mới ở board bật "Vẽ lại logo khách theo mẫu mới" (Kết nối > Pinterest) được AI vẽ lại logo
 * trong thư mục khách của nhóm rồi gửi vào nhóm; thư mục chưa có logo thì nhóm nhận nguyên ảnh pin (D230). Chỉ có tác dụng khi nhóm đang bật
 * trợ lý "Có khách" và đã có thư mục khách. Tắt thì các lượt đang chờ của nhóm bị bỏ.
 */
export async function setGroupSampleFeedAction(contactId: string, on: boolean): Promise<Result> {
  const admin = await requireAdmin();
  const group = await db.zaloContact.findFirst({ where: { id: contactId, accountId: { not: null }, chatType: "GROUP" }, select: { displayName: true, account: { select: { name: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm này." };
  await db.zaloContact.update({ where: { id: contactId }, data: { sampleFeed: on } });
  if (!on) {
    // cả lượt chưa vẽ (PENDING) lẫn ảnh đã vẽ xong đang chờ giờ gửi (READY, D197)
    await db.pinterestGroupDelivery.updateMany({ where: { contactId, status: { in: ["PENDING", "READY"] } }, data: { status: "SKIPPED", error: "Nhóm đã tắt nhận mẫu mới.", finishedAt: new Date() } });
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

/**
 * Bật tắt chế độ trò chuyện tự nhiên cho một nhóm (D215). Chỉ bật được khi nhóm đang bật trợ lý và hệ thống gọi được Claude: thiếu một
 * trong hai thì công tắc bật cũng không có tác dụng, nên nói ngay lúc bấm.
 */
export async function setGroupChatAction(contactId: string, on: boolean): Promise<Result> {
  const admin = await requireAdmin();
  const group = await db.zaloContact.findFirst({ where: { id: contactId, accountId: { not: null }, chatType: "GROUP" }, select: { displayName: true, agentMode: true, account: { select: { name: true } } } });
  if (!group) return { error: "Không tìm thấy nhóm này." };
  if (on) {
    if (group.agentMode !== "CUSTOMER" && group.agentMode !== "INTERNAL") return { error: "Nhóm chưa bật trợ lý. Chọn Nhóm có khách hoặc Nhóm nội bộ trước." };
    const s = await getZaloSettings();
    if (!isAnthropicModel(s.analysisModel) || !(await anthropicReady())) return { error: "Trò chuyện tự nhiên cần Claude mà hệ thống chưa có khóa. Nhập khóa ở Kết nối > Claude (Anthropic) trước." };
  }
  await db.zaloContact.update({ where: { id: contactId }, data: { chatOn: on } });
  await logActivity({
    actor: admin,
    action: "ZALO_GROUP_AGENT",
    target: `${group.displayName} (${group.account?.name ?? "Zalo cá nhân"})`,
    detail: on ? "Bật trò chuyện tự nhiên" : "Tắt trò chuyện tự nhiên",
  });
  refresh();
  return { ok: on ? `Trợ lý trò chuyện tự nhiên trong nhóm "${group.displayName}".` : `Nhóm "${group.displayName}" về kiểu trả lời theo lệnh.` };
}

export async function renameAccountAction(id: string, name: string): Promise<Result> {
  await requireAdmin();
  const n = name.trim().slice(0, 150);
  if (!n) return { error: "Tên không được để trống." };
  await db.zaloAccount.update({ where: { id }, data: { name: n } });
  refresh();
  return { ok: "Đã đổi tên." };
}
