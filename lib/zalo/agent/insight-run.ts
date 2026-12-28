import "server-only";
import { getChatProvider, type ChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dayKey } from "@/lib/time";
import { insightDue, insightPrompt, parseInsights } from "./insight";
import { insightFacts, loadInsights, replaceInsights } from "./insight-store";
import { holdGroup } from "./memory-lock";
import { activeNotes, memoryDate } from "./memory-store";

/**
 * Viết lại chân dung một nhóm khách (D216) từ sổ ghi nhớ, nhật ký 45 ngày và lịch sử làm việc. Chạy ngay sau bước ghi nhớ trong cùng lượt
 * quét nền (memory-run.ts), hoặc khi bấm "Viết lại" trên web. Nhóm nội bộ không có chân dung.
 */

const ASK_TIMEOUT_MS = 120_000;
const DIARY_DAYS = 45;
const NOTES_MAX = 120;

export type ReflectResult =
  | "idle"
  | "written"
  /** chưa có điều gì đã nhớ để rút ra */
  | "empty"
  /** AI trả lời không dùng được: giữ chân dung cũ */
  | "unusable"
  | "busy";

type ReflectOptions = { model: string; chat?: ChatProvider; now?: number; /** viết ngay, không chờ tới lúc */ force?: boolean; timeoutMs?: number };

/** Ném lỗi khi không gọi được AI hay CSDL (nơi gọi hẹn lại). */
export function reflectGroup(contactId: string, opts: ReflectOptions): Promise<ReflectResult> {
  return holdGroup(contactId, () => reflect(contactId, opts));
}

async function reflect(contactId: string, opts: ReflectOptions): Promise<ReflectResult> {
  const now = opts.now ?? Date.now();
  const c = await db.zaloContact.findUnique({ where: { id: contactId }, select: { id: true, displayName: true, agentMode: true, memoryOn: true, memoryReadAt: true, insightAt: true, customerId: true } });
  if (!c || !c.memoryOn || c.agentMode !== "CUSTOMER") return "idle";
  const since = { contactId, ...(c.insightAt ? { updatedAt: { gt: c.insightAt } } : {}) };
  const [noteCount, dayCount, newNotes, newDays] = await Promise.all([
    db.zaloMemory.count({ where: { contactId, status: "ACTIVE" } }),
    db.zaloMemoryDay.count({ where: { contactId } }),
    db.zaloMemory.count({ where: since }),
    db.zaloMemoryDay.count({ where: since }),
  ]);
  if (noteCount + dayCount === 0) return "empty";
  if (!opts.force && !insightDue({ notes: noteCount, days: dayCount, changed: newNotes + newDays, at: c.insightAt?.getTime() ?? null, now })) return "idle";

  const startedAt = new Date();
  const [allNotes, days, stored, facts] = await Promise.all([
    activeNotes(contactId),
    db.zaloMemoryDay.findMany({ where: { contactId }, orderBy: { day: "desc" }, take: DIARY_DAYS, select: { day: true, text: true } }),
    loadInsights(contactId),
    insightFacts(c, memoryDate, now),
  ]);
  const notes = allNotes.slice(0, NOTES_MAX);
  const active = stored.filter((x) => !x.rejected);
  const fixed = active.filter((x) => x.source === "STAFF");
  const rejected = stored.filter((x) => x.rejected).map((x) => x.text);
  const ask = insightPrompt({
    groupName: c.displayName,
    notes,
    days,
    facts,
    current: active.filter((x) => x.source !== "STAFF"),
    fixed,
    rejected,
    today: dayKey(new Date(now), getEnv().APP_TIMEZONE),
    day: memoryDate,
  });
  const r = await (opts.chat ?? getChatProvider()).complete({
    model: opts.model,
    messages: [
      { role: "system", content: [{ type: "text", text: ask.system }] },
      { role: "user", content: [{ type: "text", text: ask.user }] },
    ],
    priority: "background",
    signal: AbortSignal.timeout(opts.timeoutMs ?? ASK_TIMEOUT_MS),
  });
  const items = parseInsights(r.text, { codes: ask.codes, skip: [...fixed.map((x) => x.text), ...rejected] });
  // đang có chân dung mà AI trả về trang trắng: coi như đọc hỏng, đừng xóa hết ý cũ
  if (!items || (items.length === 0 && active.some((x) => x.source !== "STAFF"))) {
    console.error(`Chân dung nhóm "${c.displayName}": AI trả lời không dùng được:`, r.text.slice(0, 300));
    return "unusable";
  }
  const done = await replaceInsights({ contactId, items, notes: new Map(notes.map((n) => [n.id, n.text])), seen: { memoryReadAt: c.memoryReadAt, insightAt: c.insightAt }, startedAt });
  if (!done) return "idle"; // trí nhớ vừa bị xóa, tắt hay sửa trên web trong lúc AI viết: bỏ kết quả
  console.info(`Chân dung nhóm "${c.displayName}": ${items.length} ý, thêm ${done.added}, bỏ ${done.removed} | token ${r.promptTokens} + ${r.completionTokens}`);
  return "written";
}
