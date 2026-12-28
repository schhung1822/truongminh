import "server-only";
import type { UsageCell } from "@/lib/ai/anthropic-usage-core";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dayKey, zonedStartOfDay } from "@/lib/time";

/**
 * Sổ chi phí của chế độ trò chuyện (bảng zalo_chat_turns, docs/DECISIONS.md D215): mỗi lượt một dòng, để quản trị viên thấy từng nhóm
 * tốn bao nhiêu trước khi bật rộng. Chỉ số đếm, không chép nội dung tin. Ghi hỏng không được làm hỏng câu trả lời.
 */

const KEEP_DAYS = 90;
const PRUNE_EVERY_MS = 24 * 3600_000;
const DAY = 86400_000;
const g = globalThis as unknown as { __zaloChatTurnPrunedAt?: number };

export async function recordChatTurn(input: { contactId: string; model: string; steps: number; tools: readonly string[]; cell: UsageCell; costUsd: number | null; ms: number }): Promise<void> {
  const { cell } = input;
  try {
    await db.zaloChatTurn.create({
      data: {
        contactId: input.contactId,
        model: input.model.slice(0, 100),
        steps: input.steps,
        tools: input.tools.join(",").slice(0, 300),
        inputTokens: cell.input + cell.cacheWrite5m + cell.cacheWrite1h + cell.cacheRead,
        cachedTokens: cell.cacheRead,
        outputTokens: cell.output,
        costUsd: input.costUsd,
        ms: input.ms,
      },
    });
    if (Date.now() - (g.__zaloChatTurnPrunedAt ?? 0) > PRUNE_EVERY_MS) {
      g.__zaloChatTurnPrunedAt = Date.now();
      await db.zaloChatTurn.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * DAY) } } });
    }
  } catch (e) {
    console.error("Zalo agent (trò chuyện): không ghi được sổ chi phí:", e instanceof Error ? e.message.replace(/\s+/g, " ").slice(0, 300) : e);
  }
}

/** Số nhóm đang bật trò chuyện, tức là đang dùng Claude dù công tắc phân tích ảnh có tắt. */
export function countChatGroups(): Promise<number> {
  return db.zaloContact.count({ where: { chatOn: true, chatType: "GROUP", accountId: { not: null }, agentMode: { in: ["CUSTOMER", "INTERNAL"] } } });
}

/** Mức dùng trò chuyện của một nhóm. `failed` = lần Claude không trả lời được (trợ lý làm theo cách cũ), `blocked` = lần AI nêu giá chưa tra (đã chặn). */
export type ChatUsage = { turns: number; usd: number; avgSec: number; failed: number; blocked: number; today: number };
export const NO_CHAT: ChatUsage = { turns: 0, usd: 0, avgSec: 0, failed: 0, blocked: 0, today: 0 };

const startOfToday = () => {
  const tz = getEnv().APP_TIMEZONE;
  return zonedStartOfDay(dayKey(new Date(), tz), tz)!;
};

/** Số lượt, tiền ước tính và lỗi trong 30 ngày qua của từng nhóm: để quản trị viên xem nhóm nào chạy ổn trước khi bật rộng. */
export async function chatUsage30d(groups: readonly { id: string; chatId: string }[]): Promise<Map<string, ChatUsage>> {
  if (groups.length === 0) return new Map();
  const contactId = { in: groups.map((g) => g.id) };
  const since = new Date(Date.now() - 30 * DAY);
  const [rows, today, issues] = await Promise.all([
    db.zaloChatTurn.groupBy({ by: ["contactId"], where: { contactId, createdAt: { gte: since } }, _count: { _all: true }, _sum: { costUsd: true }, _avg: { ms: true } }),
    db.zaloChatTurn.groupBy({ by: ["contactId"], where: { contactId, createdAt: { gte: startOfToday() } }, _count: { _all: true } }),
    db.zaloAssistantIssue.groupBy({ by: ["chatId", "kind"], where: { chatId: { in: groups.map((g) => g.chatId) }, kind: { in: ["CONVERSE_FAILED", "PRICE_UNSOURCED"] }, createdAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const idOf = new Map(groups.map((g) => [g.chatId, g.id]));
  const out = new Map<string, ChatUsage>();
  const at = (id: string) => {
    if (!out.has(id)) out.set(id, { ...NO_CHAT });
    return out.get(id)!;
  };
  for (const r of rows) Object.assign(at(r.contactId), { turns: r._count._all, usd: r._sum.costUsd ?? 0, avgSec: Math.round((r._avg.ms ?? 0) / 1000) });
  for (const r of today) at(r.contactId).today = r._count._all;
  for (const r of issues) at(idOf.get(r.chatId)!)[r.kind === "CONVERSE_FAILED" ? "failed" : "blocked"] = r._count._all;
  return out;
}

/** Các nhóm nội bộ (của mọi tài khoản) đã trò chuyện bao nhiêu lượt, hỏng bao nhiêu: căn cứ để bật tiếp cho nhóm có khách. */
export async function internalTrial(): Promise<{ turns: number; failed: number }> {
  const groups = await db.zaloContact.findMany({ where: { agentMode: "INTERNAL", accountId: { not: null }, chatType: "GROUP" }, select: { id: true, chatId: true } });
  const all = [...(await chatUsage30d(groups)).values()];
  return { turns: all.reduce((n, u) => n + u.turns, 0), failed: all.reduce((n, u) => n + u.failed, 0) };
}

/**
 * Hôm nay nhóm còn được trò chuyện bằng Claude không (D216). `max` = 0 là không giới hạn. Hết thì trợ lý vẫn trả lời theo kiểu lệnh, nên
 * nhóm không bị im; giới hạn này để một nhóm khách nhắn liên tục không làm tiền Claude tăng ngoài ý muốn.
 */
export async function chatRoomLeft(contactId: string, max: number): Promise<boolean> {
  if (max <= 0) return true;
  const used = await db.zaloChatTurn.count({ where: { contactId, createdAt: { gte: startOfToday() } } }).catch(() => 0);
  return used < max;
}
