import "server-only";
import { getChatProvider, type ChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dayKey } from "@/lib/time";
import { BOT_ROLE_CAPS, isBotRole } from "../bot-roles";
import { getZaloSettings } from "../settings";
import { reflectGroup } from "./insight-run";
import { LEARN_BACKFILL_MS, LEARN_BATCH, learnBatch, learnPrompt, memoryDue, parseLearned } from "./memory";
import { holdGroup } from "./memory-lock";
import { activeNotes, applyLearned } from "./memory-store";

/**
 * Đọc tin mới của các nhóm Zalo cá nhân đã bật trợ lý rồi ghi nhớ (D214, quy tắc ở memory.ts). Chạy nền trong tiến trình máy chủ: cứ 10
 * phút xem nhóm nào tới lúc, đọc lần lượt từng nhóm, ưu tiên thấp nên nhường chỗ cho lệnh của người. Thay cho "bài học về nhóm" của D171
 * (chỉ học khi có lệnh, và mỗi lần viết đè lên một đoạn duy nhất).
 *
 * Riêng tư: tin của nhóm được gửi cho nhà cung cấp AI đang dùng để tóm tắt, như khi đưa bối cảnh nhóm cho AI hiểu lệnh (D168, D171).
 */

const TICK_MS = 10 * 60_000;
const FIRST_TICK_MS = 2 * 60_000;
const ASK_TIMEOUT_MS = 120_000;
/** Mỗi lượt quét nhờ AI đọc tối đa ngần này nhóm. */
const GROUPS_PER_TICK = 12;
/** Mỗi lượt quét viết lại chân dung của tối đa ngần này nhóm khách (D216), làm sau khi đọc tin xong. */
const PORTRAITS_PER_TICK = 4;
/** Lần đọc hỏng (không gọi được AI, hoặc AI trả lời không dùng được): nghỉ rồi mới thử lại nhóm đó. */
const RETRY_AFTER_MS = 60 * 60_000;
/** AI trả lời không dùng được ngần này lần liền cho cùng một phần tin thì bỏ qua phần đó, để nhóm không kẹt mãi ở một chỗ. */
const GIVE_UP_AFTER = 3;

type Fail = { unusable: number; retryAt: number };
const g = globalThis as unknown as { __zaloMemoryTimer?: NodeJS.Timeout; __zaloMemoryBusy?: boolean; __zaloMemoryFails?: Map<string, Fail>; __zaloInsightFails?: Map<string, Fail> };
const fails = () => (g.__zaloMemoryFails ??= new Map());
const insightFails = () => (g.__zaloInsightFails ??= new Map());

export type LearnResult =
  /** chưa tới lúc, không có gì mới, hoặc trí nhớ vừa bị xóa trên web trong lúc đọc */
  | "idle"
  /** chỉ có tin của trợ lý và ảnh: dời mốc, không cần hỏi AI */
  | "skipped"
  | "learned"
  /** AI trả lời không dùng được */
  | "unusable"
  /** nhóm này đang được đọc ở một lượt khác (lượt chạy nền và nút "Đọc ngay" trên web) */
  | "busy";

type LearnOptions = { model: string; chat?: ChatProvider; now?: number; /** đọc ngay, không chờ tới lúc */ force?: boolean; timeoutMs?: number };

/** Đọc một phần tin mới của một nhóm. Ném lỗi khi không gọi được AI hay CSDL (nơi gọi hẹn lại). */
export function learnGroup(contactId: string, opts: LearnOptions): Promise<LearnResult> {
  return holdGroup(contactId, () => readGroup(contactId, opts));
}

async function readGroup(contactId: string, opts: LearnOptions): Promise<LearnResult> {
  const now = opts.now ?? Date.now();
  const c = await db.zaloContact.findUnique({
    where: { id: contactId },
    select: { agentMode: true, memoryOn: true, memoryReadAt: true, memoryRanAt: true, displayName: true },
  });
  if (!c || !c.memoryOn || (c.agentMode !== "CUSTOMER" && c.agentMode !== "INTERNAL")) return "idle";
  const after = c.memoryReadAt ?? new Date(now - LEARN_BACKFILL_MS);
  const where = { contactId, failed: false, kind: { in: ["TEXT" as const, "IMAGE" as const] }, createdAt: { gt: after } };
  const [fresh, last] = await Promise.all([db.zaloMessage.count({ where }), db.zaloMessage.findFirst({ where, orderBy: { createdAt: "desc" }, select: { createdAt: true } })]);
  if (fresh === 0) return "idle";
  if (!opts.force && !memoryDue({ fresh, lastAt: last?.createdAt.getTime() ?? null, ranAt: c.memoryRanAt?.getTime() ?? null, now })) return "idle";

  const rows = await db.zaloMessage.findMany({ where, orderBy: { createdAt: "asc" }, take: LEARN_BATCH, select: { createdAt: true, direction: true, author: true, kind: true, text: true, senderName: true } });
  const tz = getEnv().APP_TIMEZONE;
  const time = new Intl.DateTimeFormat("vi-VN", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  const batch = learnBatch(rows, rows.length === LEARN_BATCH, (d) => `${dayKey(d, tz)} ${time.format(d)}`);
  const cursor = batch.cursor;
  if (!cursor) return "idle";
  const read = rows.filter((r) => r.createdAt.getTime() <= cursor.getTime());
  if (!read.some((r) => r.kind === "TEXT" && r.author !== "BOT" && r.text?.trim())) {
    await db.zaloContact.updateMany({ where: { id: contactId, memoryReadAt: c.memoryReadAt }, data: { memoryReadAt: cursor } });
    return "skipped";
  }

  const days = [...new Set(read.map((r) => dayKey(r.createdAt, tz)))];
  const [notes, diary] = await Promise.all([activeNotes(contactId), db.zaloMemoryDay.findMany({ where: { contactId, day: { in: days } }, orderBy: { day: "asc" }, select: { day: true, text: true } })]);
  const ask = learnPrompt({ groupName: c.displayName, internal: c.agentMode === "INTERNAL", notes, days: diary, lines: batch.lines });
  const r = await (opts.chat ?? getChatProvider()).complete({
    model: opts.model,
    messages: [
      { role: "system", content: [{ type: "text", text: ask.system }] },
      { role: "user", content: [{ type: "text", text: ask.user }] },
    ],
    priority: "background",
    signal: AbortSignal.timeout(opts.timeoutMs ?? ASK_TIMEOUT_MS),
  });
  const learned = parseLearned(r.text, { codes: ask.codes, days: new Set(days) });
  if (!learned) {
    console.error(`Trí nhớ nhóm "${c.displayName}": AI trả lời không dùng được:`, r.text.slice(0, 300));
    return "unusable";
  }
  const done = await applyLearned({ contactId, learned, readFrom: c.memoryReadAt, cursor });
  if (!done) return "idle"; // có người vừa xóa toàn bộ hoặc tắt trí nhớ trên web trong lúc AI đọc: bỏ kết quả
  console.info(`Trí nhớ nhóm "${c.displayName}": đọc ${read.length} tin, thêm ${done.added}, sửa ${done.replaced}, xong ${done.done}, nhật ký ${learned.days.length} ngày | token ${r.promptTokens} + ${r.completionTokens}`);
  return "learned";
}

/** Bỏ qua phần tin mà AI đọc mãi không được: dời mốc tới cuối phần đó. */
async function skipBatch(contactId: string, now: number): Promise<void> {
  const c = await db.zaloContact.findUnique({ where: { id: contactId }, select: { memoryReadAt: true } });
  const rows = await db.zaloMessage.findMany({
    where: { contactId, failed: false, kind: { in: ["TEXT", "IMAGE"] }, createdAt: { gt: c?.memoryReadAt ?? new Date(now - LEARN_BACKFILL_MS) } },
    orderBy: { createdAt: "asc" },
    take: LEARN_BATCH,
    select: { createdAt: true, direction: true, author: true, kind: true, text: true, senderName: true },
  });
  const cursor = learnBatch(rows, rows.length === LEARN_BATCH, () => "").cursor;
  if (cursor) await db.zaloContact.update({ where: { id: contactId }, data: { memoryReadAt: cursor, memoryRanAt: new Date() } });
}

/** Viết lại chân dung các nhóm khách đã tới lúc (D216). Hai nhóm liền không gọi được AI thì để lượt sau. */
async function reflectDue(groups: readonly { id: string; displayName: string }[], opts: { model: string; chat?: ChatProvider; now: number }): Promise<void> {
  let written = 0;
  let broken = 0;
  for (const group of groups) {
    if (written >= PORTRAITS_PER_TICK || broken >= 2) return;
    const fail = insightFails().get(group.id);
    if (fail && fail.retryAt > opts.now) continue;
    try {
      const r = await reflectGroup(group.id, opts);
      if (r === "written") {
        written++;
        insightFails().delete(group.id);
      } else if (r === "unusable") {
        const unusable = (fail?.unusable ?? 0) + 1;
        // hỏng mãi thì để tới kỳ sau (mốc = lúc này), đừng hỏi AI mỗi giờ một lần không ngừng
        if (unusable >= GIVE_UP_AFTER) {
          insightFails().delete(group.id);
          await db.zaloContact.update({ where: { id: group.id }, data: { insightAt: new Date() } });
        } else insightFails().set(group.id, { unusable, retryAt: opts.now + RETRY_AFTER_MS });
      }
    } catch (e) {
      broken++;
      insightFails().set(group.id, { unusable: fail?.unusable ?? 0, retryAt: opts.now + RETRY_AFTER_MS });
      console.error(`Chân dung nhóm "${group.displayName}": chưa viết được:`, e instanceof Error ? e.message : e);
    }
  }
}

/** Một lượt quét mọi nhóm. Không bao giờ ném lỗi; lượt trước chưa xong thì lượt này bỏ qua. */
export async function learnDueGroups(now = Date.now(), chat?: ChatProvider): Promise<number> {
  if (g.__zaloMemoryBusy) return 0;
  g.__zaloMemoryBusy = true;
  let learned = 0;
  try {
    const s = await getZaloSettings();
    if (!s.enabled || !s.agent) return 0;
    const accounts = (await db.zaloAccount.findMany({ where: { agentRole: { not: null } }, select: { id: true, agentRole: true } })).filter((a) => isBotRole(a.agentRole) && BOT_ROLE_CAPS[a.agentRole].length > 0);
    if (accounts.length === 0) return 0;
    const groups = await db.zaloContact.findMany({
      where: { accountId: { in: accounts.map((a) => a.id) }, chatType: "GROUP", agentMode: { in: ["CUSTOMER", "INTERNAL"] }, memoryOn: true, lastMessageAt: { not: null } },
      // nhóm lâu chưa được đọc đứng trước (chưa đọc lần nào thì đứng đầu)
      orderBy: { memoryRanAt: "asc" },
      select: { id: true, displayName: true, agentMode: true },
    });
    let broken = 0;
    for (const group of groups) {
      if (learned >= GROUPS_PER_TICK || broken >= 2) break; // hai nhóm liền không gọi được AI: nhà cung cấp đang hỏng, để lượt sau
      const fail = fails().get(group.id);
      if (fail && fail.retryAt > now) continue;
      try {
        const r = await learnGroup(group.id, { model: s.chatModel, chat, now });
        if (r === "idle" || r === "busy") continue;
        broken = 0;
        if (r !== "unusable") {
          fails().delete(group.id);
          if (r === "learned") learned++;
          continue;
        }
        const unusable = (fail?.unusable ?? 0) + 1;
        if (unusable >= GIVE_UP_AFTER) {
          console.error(`Trí nhớ nhóm "${group.displayName}": bỏ qua một phần tin vì AI đọc ${unusable} lần không ra.`);
          await skipBatch(group.id, now);
          fails().delete(group.id);
        } else fails().set(group.id, { unusable, retryAt: now + RETRY_AFTER_MS });
      } catch (e) {
        broken++;
        fails().set(group.id, { unusable: fail?.unusable ?? 0, retryAt: now + RETRY_AFTER_MS });
        console.error(`Trí nhớ nhóm "${group.displayName}": chưa đọc được tin mới:`, e instanceof Error ? e.message : e);
      }
    }
    if (broken < 2) await reflectDue(groups.filter((x) => x.agentMode === "CUSTOMER"), { model: s.chatModel, chat, now });
  } catch (e) {
    console.error("Trí nhớ nhóm Zalo: lượt quét lỗi:", e instanceof Error ? e.message : e);
  } finally {
    g.__zaloMemoryBusy = false;
  }
  return learned;
}

/** Bật việc đọc tin để ghi nhớ (một lần cho mỗi tiến trình). Gọi từ instrumentation.ts. */
export function startMemoryLearner(): void {
  if (g.__zaloMemoryTimer) return;
  const run = () => void learnDueGroups();
  setTimeout(run, FIRST_TICK_MS).unref();
  g.__zaloMemoryTimer = setInterval(run, TICK_MS);
  g.__zaloMemoryTimer.unref();
}
