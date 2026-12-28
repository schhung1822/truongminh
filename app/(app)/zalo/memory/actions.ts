"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { requireUser, type SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { dayRef, INSIGHT_ASPECTS } from "@/lib/zalo/agent/insight";
import { reflectGroup } from "@/lib/zalo/agent/insight-run";
import { forgetSource } from "@/lib/zalo/agent/insight-store";
import { learnGroup } from "@/lib/zalo/agent/memory-run";
import { MEMORY_DAY_MAX, MEMORY_KINDS, MEMORY_PERSON_MAX, MEMORY_TEXT_MAX, memoryPerson } from "@/lib/zalo/agent/memory";
import { MEMORY_MAX_ACTIVE, seesMemoryOf } from "@/lib/zalo/agent/memory-store";
import { GROUP_THREAD_KEY } from "@/lib/zalo/personal/commander";
import { getZaloSettings } from "@/lib/zalo/settings";

/**
 * Sửa và xóa trí nhớ (D214) và chân dung khách (D216) của trợ lý Zalo về một nhóm. Đây là nơi DUY NHẤT xóa được: trong nhóm trợ lý chỉ nhận lời nhờ nhớ.
 * Ai đã đăng nhập cũng sửa được trí nhớ của nhóm khách; nhóm nội bộ chỉ quản trị viên (seesMemoryOf).
 */

type Result = { error?: string; ok?: string };

const READ_TIMEOUT_MS = 80_000; // dưới giới hạn 100 giây của Cloudflare cho một yêu cầu

async function open(contactId: string): Promise<{ user: SessionUser; group: { id: string; chatId: string; displayName: string; memoryOn: boolean } }> {
  const user = await requireUser();
  const group = await db.zaloContact.findUnique({ where: { id: String(contactId) }, select: { id: true, chatId: true, displayName: true, memoryOn: true, accountId: true, chatType: true, agentMode: true } });
  if (!group || !group.accountId || group.chatType !== "GROUP" || !seesMemoryOf(user, group)) throw new Error("Không tìm thấy nhóm, hoặc bạn không có quyền xem trí nhớ của nhóm này.");
  return { user, group };
}

async function attempt(contactId: string, run: (x: Awaited<ReturnType<typeof open>>) => Promise<Result>): Promise<Result> {
  const x = await open(contactId).catch((e: unknown) => {
    // requireUser chuyển trang bằng cách ném lỗi riêng của Next: phải để lỗi đó đi tiếp
    if (e instanceof Error && !("digest" in e)) return e;
    throw e;
  });
  if (x instanceof Error) return { error: x.message };
  try {
    const r = await run(x);
    revalidatePath("/zalo/memory");
    return r;
  } catch (e) {
    console.error("Trí nhớ nhóm: thao tác trên web lỗi:", e);
    return { error: "Chưa làm được, thử lại sau ít phút." };
  }
}

const noteSchema = z.object({
  id: z.string().max(60).optional(),
  kind: z.enum(MEMORY_KINDS),
  person: z.string().trim().max(MEMORY_PERSON_MAX, `Tên người tối đa ${MEMORY_PERSON_MAX} ký tự.`),
  text: z.string().trim().min(3, "Viết điều cần nhớ.").max(MEMORY_TEXT_MAX, `Mỗi điều tối đa ${MEMORY_TEXT_MAX} ký tự.`),
});

/** Thêm một điều (không có `id`) hoặc sửa một điều đã nhớ. Điều nhân viên đã ghi hay sửa thì AI không tự thay nữa. */
export async function saveMemoryAction(contactId: string, input: z.input<typeof noteSchema>): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const p = noteSchema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const data = { kind: p.data.kind, person: memoryPerson(p.data.person), text: p.data.text.replace(/\s+/g, " "), source: "STAFF", byName: user.name.slice(0, 150) };
    if (p.data.id) {
      const r = await db.zaloMemory.updateMany({ where: { id: p.data.id, contactId: group.id }, data });
      await forgetSource(group.id, p.data.id);
      return r.count ? { ok: "Đã sửa." } : { error: "Điều này vừa bị xóa hoặc không còn." };
    }
    if ((await db.zaloMemory.count({ where: { contactId: group.id, status: "ACTIVE" } })) >= MEMORY_MAX_ACTIVE) return { error: `Mỗi nhóm nhớ tối đa ${MEMORY_MAX_ACTIVE} điều. Xóa bớt điều cũ rồi thêm.` };
    await db.zaloMemory.create({ data: { ...data, contactId: group.id, saidAt: new Date() } });
    return { ok: "Đã thêm." };
  });
}

/** Đánh dấu một điều là đã xong (trợ lý thôi dùng) hoặc dùng lại. */
export async function setMemoryStatusAction(contactId: string, id: string, status: "ACTIVE" | "DONE"): Promise<Result> {
  return attempt(contactId, async ({ group }) => {
    const r = await db.zaloMemory.updateMany({ where: { id: String(id), contactId: group.id }, data: { status: status === "DONE" ? "DONE" : "ACTIVE" } });
    return r.count ? { ok: status === "DONE" ? "Đã cất đi, trợ lý thôi dùng điều này." : "Trợ lý dùng lại điều này." } : { error: "Điều này không còn nữa." };
  });
}

export async function deleteMemoryAction(contactId: string, id: string): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const r = await db.zaloMemory.deleteMany({ where: { id: String(id), contactId: group.id } });
    await forgetSource(group.id, String(id));
    if (r.count) await logActivity({ actor: user, action: "ZALO_MEMORY_DELETE", target: group.displayName, detail: "Xóa một điều đã nhớ" });
    return { ok: "Đã xóa." };
  });
}

/** Sửa nhật ký một ngày; để trống = xóa ngày đó. */
export async function saveMemoryDayAction(contactId: string, day: string, text: string): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const t = String(text).replace(/\s+/g, " ").trim();
    if (t.length > MEMORY_DAY_MAX) return { error: `Nhật ký một ngày tối đa ${MEMORY_DAY_MAX} ký tự.` };
    const where = { contactId: group.id, day: String(day) };
    if (t) {
      const r = await db.zaloMemoryDay.updateMany({ where, data: { text: t } });
      await forgetSource(group.id, dayRef(where.day));
      return r.count ? { ok: "Đã sửa nhật ký." } : { error: "Nhật ký ngày này không còn nữa." };
    }
    const r = await db.zaloMemoryDay.deleteMany({ where });
    await forgetSource(group.id, dayRef(where.day));
    if (r.count) await logActivity({ actor: user, action: "ZALO_MEMORY_DELETE", target: group.displayName, detail: `Xóa nhật ký ngày ${where.day}`.slice(0, 100) });
    return { ok: "Đã xóa nhật ký ngày này." };
  });
}

/* ---------- Chân dung khách (D216) ---------- */

const insightSchema = z.object({
  id: z.string().max(60).optional(),
  aspect: z.enum(INSIGHT_ASPECTS),
  text: z.string().trim().min(6, "Viết rõ hơn một chút.").max(MEMORY_TEXT_MAX, `Mỗi ý tối đa ${MEMORY_TEXT_MAX} ký tự.`),
});
const INSIGHTS_MAX = 60;
const GONE = "Ý này không còn nữa, có thể AI vừa viết lại chân dung. Tải lại trang để xem.";

/** Thêm một ý, hoặc sửa một ý. Ý nhân viên ghi hay sửa thì AI giữ nguyên. */
export async function saveInsightAction(contactId: string, input: z.input<typeof insightSchema>): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const p = insightSchema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const data = { aspect: p.data.aspect, text: p.data.text.replace(/\s+/g, " "), source: "STAFF", status: "ACTIVE", byName: user.name.slice(0, 150) };
    if (p.data.id) {
      const r = await db.zaloInsight.updateMany({ where: { id: p.data.id, contactId: group.id }, data });
      return r.count ? { ok: "Đã sửa." } : { error: GONE };
    }
    if ((await db.zaloInsight.count({ where: { contactId: group.id, status: "ACTIVE" } })) >= INSIGHTS_MAX) return { error: `Mỗi nhóm tối đa ${INSIGHTS_MAX} ý. Bỏ bớt ý cũ rồi thêm.` };
    await db.zaloInsight.create({ data: { ...data, contactId: group.id, basis: [], saidAt: new Date() } });
    return { ok: "Đã thêm." };
  });
}

/** Nhân viên xác nhận một ý AI viết là đúng: từ đây AI không tự thay. */
export async function confirmInsightAction(contactId: string, id: string): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const r = await db.zaloInsight.updateMany({ where: { id: String(id), contactId: group.id, status: "ACTIVE" }, data: { source: "STAFF", byName: user.name.slice(0, 150) } });
    return r.count ? { ok: "Đã xác nhận, AI sẽ giữ ý này." } : { error: GONE };
  });
}

/** Bỏ một ý sai (AI không viết lại), hoặc dùng lại ý đã bỏ. Dùng lại nghĩa là nhân viên bảo ý đó đúng, nên tính là đã xác nhận. */
export async function setInsightDroppedAction(contactId: string, id: string, dropped: boolean): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const data = dropped ? { status: "REJECTED" } : { status: "ACTIVE", source: "STAFF", byName: user.name.slice(0, 150) };
    const r = await db.zaloInsight.updateMany({ where: { id: String(id), contactId: group.id }, data });
    return r.count ? { ok: dropped ? "Đã bỏ, AI sẽ không viết lại ý này." : "Dùng lại ý này." } : { error: GONE };
  });
}

export async function purgeInsightAction(contactId: string, id: string): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const r = await db.zaloInsight.deleteMany({ where: { id: String(id), contactId: group.id } });
    if (r.count) await logActivity({ actor: user, action: "ZALO_MEMORY_DELETE", target: group.displayName, detail: "Xóa một ý trong chân dung khách" });
    return { ok: "Đã xóa hẳn." };
  });
}

/** Xóa đoạn nhận xét kiểu cũ (trước khi có chân dung). */
export async function clearOldPortraitAction(contactId: string): Promise<Result> {
  return attempt(contactId, async ({ group }) => {
    await db.zaloContact.update({ where: { id: group.id }, data: { learnedInsight: null, learnedAt: null } });
    return { ok: "Đã xóa nhận xét cũ." };
  });
}

/** Viết lại chân dung ngay, không chờ tới lượt. */
export async function writeInsightNowAction(contactId: string): Promise<Result> {
  return attempt(contactId, async ({ group }) => {
    const s = await getZaloSettings();
    if (!s.enabled || !s.agent) return { error: "Trợ lý Zalo đang tắt ở Cài đặt chung." };
    try {
      const r = await reflectGroup(group.id, { model: s.chatModel, force: true, timeoutMs: READ_TIMEOUT_MS });
      if (r === "busy") return { error: "Trợ lý đang đọc tin của nhóm này, chờ một lát rồi bấm lại." };
      if (r === "empty") return { error: "Chưa nhớ được điều gì về nhóm này nên chưa viết được. Bấm Đọc tin mới ngay trước." };
      if (r === "unusable") return { error: "AI viết chưa ra lần này. Bấm lại giúp em." };
      if (r === "idle") return { error: "Trí nhớ của nhóm đang tắt, hoặc vừa có người sửa trong lúc AI viết. Tải lại trang rồi thử lại." };
      return { ok: "Đã viết lại chân dung." };
    } catch (e) {
      console.error("Chân dung nhóm: viết ngay lỗi:", e instanceof Error ? e.message : e);
      return { error: "Chưa gọi được AI, thử lại sau ít phút." };
    }
  });
}

/* ---------- Cả nhóm ---------- */

/**
 * Xóa toàn bộ trí nhớ về nhóm: sổ ghi nhớ, nhật ký, chân dung (kể cả ý nhân viên ghi), và mạch việc đang nhớ. Mốc đã đọc dời tới lúc này để trợ lý không đọc lại
 * tin cũ rồi nhớ lại đúng những điều vừa xóa.
 */
export async function wipeMemoryAction(contactId: string): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    const [notes, days] = await db.$transaction([
      db.zaloMemory.deleteMany({ where: { contactId: group.id } }),
      db.zaloMemoryDay.deleteMany({ where: { contactId: group.id } }),
      db.zaloInsight.deleteMany({ where: { contactId: group.id } }),
      db.zaloAssistantThread.deleteMany({ where: { chatId: group.chatId, staffId: GROUP_THREAD_KEY } }),
      db.zaloContact.update({ where: { id: group.id }, data: { learnedInsight: null, learnedAt: null, memoryReadAt: new Date(), memoryRanAt: null, insightAt: null } }),
    ]);
    await logActivity({ actor: user, action: "ZALO_MEMORY_DELETE", target: group.displayName, detail: `Xóa toàn bộ trí nhớ: ${notes.count} điều, ${days.count} ngày nhật ký` });
    return { ok: "Đã xóa toàn bộ trí nhớ về nhóm này." };
  });
}

/** Bật / tắt trí nhớ của nhóm (quản trị viên). Bật lại thì chỉ nhớ từ lúc này: tin gửi trong lúc tắt không được đọc. */
export async function toggleMemoryAction(contactId: string, on: boolean): Promise<Result> {
  return attempt(contactId, async ({ user, group }) => {
    if (user.role !== "ADMIN") return { error: "Chỉ quản trị viên bật hoặc tắt được trí nhớ của nhóm." };
    if (group.memoryOn === !!on) return {};
    await db.zaloContact.update({ where: { id: group.id }, data: { memoryOn: !!on, ...(on ? { memoryReadAt: new Date() } : {}) } });
    await logActivity({ actor: user, action: "ZALO_MEMORY_TOGGLE", target: group.displayName, detail: on ? "Bật" : "Tắt" });
    return { ok: on ? "Đã bật. Trợ lý nhớ từ lúc này." : "Đã tắt. Trợ lý không đọc thêm và không dùng điều đã nhớ." };
  });
}

/** Đọc ngay các tin chưa đọc, không chờ tới lượt. Mỗi lần bấm đọc tối đa một phần tin. */
export async function readNowAction(contactId: string): Promise<Result> {
  return attempt(contactId, async ({ group }) => {
    const s = await getZaloSettings();
    if (!s.enabled || !s.agent) return { error: "Trợ lý Zalo đang tắt ở Cài đặt chung." };
    try {
      const r = await learnGroup(group.id, { model: s.chatModel, force: true, timeoutMs: READ_TIMEOUT_MS });
      if (r === "busy") return { error: "Trợ lý đang đọc tin của nhóm này, chờ một lát rồi tải lại trang." };
      if (r === "unusable") return { error: "AI đọc chưa ra lần này. Bấm lại giúp em." };
      return { ok: r === "learned" ? "Đã đọc tin mới và ghi nhớ." : "Không có tin mới để đọc." };
    } catch (e) {
      console.error("Trí nhớ nhóm: đọc ngay lỗi:", e instanceof Error ? e.message : e);
      return { error: "Chưa gọi được AI, thử lại sau ít phút." };
    }
  });
}
