import "server-only";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { AnthropicUsage } from "./anthropic-chat";
import { dayKey, mergeLedgers, parseLedger, pruneLedger, summarizeUsage, type UsageLedger, type UsageSummary } from "./anthropic-usage-core";

/**
 * Ghi và đọc sổ mức dùng Claude (D207; phần tính toán ở anthropic-usage-core.ts). Sổ nằm ở dòng "ai.anthropicUsage" của bảng
 * settings, không cần bảng mới.
 *
 * Mỗi lượt gọi Claude chỉ cộng vào bộ nhớ; vài giây sau mới gộp một lần xuống CSDL (đọc dòng cũ, cộng thêm, ghi lại), để lượt chat
 * không phải chờ CSDL và nhiều lượt cùng lúc không ghi đè nhau. Máy chủ tắt đột ngột thì mất tối đa vài giây số liệu chưa ghi; hai
 * tiến trình cùng ghi một lúc có thể làm rơi một lần cộng. Sổ này là ước tính nên chấp nhận được.
 */
const KEY = "ai.anthropicUsage";
const FLUSH_AFTER_MS = 5_000;

type State = { pending: UsageLedger; timer: ReturnType<typeof setTimeout> | null; writing: Promise<void> };
// gắn vào globalThis: trang quản trị và phần nghe Zalo là hai nhóm mã riêng của Next, phải cùng thấy một bộ đang chờ ghi
const g = globalThis as unknown as { __truongminhAnthropicUsage?: State };
const state = (): State => (g.__truongminhAnthropicUsage ??= { pending: { days: {} }, timer: null, writing: Promise.resolve() });

const today = () => dayKey(Date.now(), getEnv().APP_TIMEZONE);

/** Cộng một lượt gọi vào sổ. Không ném lỗi, không chờ CSDL. */
export function recordAnthropicUsage(model: string, usage: AnthropicUsage): void {
  const s = state();
  s.pending = mergeLedgers(s.pending, { days: { [today()]: { [model.trim().slice(0, 100)]: { calls: 1, ...usage } } } });
  if (s.timer) return;
  s.timer = setTimeout(() => {
    s.timer = null;
    void flushAnthropicUsage();
  }, FLUSH_AFTER_MS);
  (s.timer as { unref?: () => void }).unref?.();
}

/** Gộp phần đang chờ xuống CSDL. Ghi hỏng thì giữ lại để lần sau ghi tiếp. */
export function flushAnthropicUsage(): Promise<void> {
  const s = state();
  s.writing = s.writing.then(async () => {
    const add = s.pending;
    if (Object.keys(add.days).length === 0) return;
    s.pending = { days: {} };
    try {
      await db.$transaction(async (tx) => {
        const row = await tx.setting.findUnique({ where: { key: KEY } });
        const value = pruneLedger(mergeLedgers(parseLedger(row?.value), add), today());
        await tx.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
      });
    } catch (e) {
      s.pending = mergeLedgers(add, s.pending);
      console.error("Sổ mức dùng Claude: chưa ghi được:", e instanceof Error ? e.message : e);
    }
  });
  return s.writing;
}

/** Tổng kết mức dùng (hôm nay, 7 ngày, tháng này), gồm cả phần chưa kịp ghi xuống CSDL. null = không đọc được CSDL. */
export async function readAnthropicUsage(): Promise<UsageSummary | null> {
  try {
    const row = await db.setting.findUnique({ where: { key: KEY } });
    return summarizeUsage(mergeLedgers(parseLedger(row?.value), state().pending), today());
  } catch {
    return null;
  }
}
