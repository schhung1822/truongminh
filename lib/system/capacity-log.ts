import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dayKey } from "@/lib/time";
import { measureDbTables, measureDisk } from "./capacity";
import { addSample, type CapacitySample } from "./capacity-plan";

/**
 * Sổ mẫu dung lượng theo ngày (D198): mỗi giờ máy chủ ghi một mẫu (ổ đĩa đã dùng, dung lượng CSDL), mỗi ngày chỉ giữ mẫu cuối. Nhờ sổ
 * này thẻ "Máy chủ" nói được "7 ngày qua ổ đĩa tăng bao nhiêu, còn khoảng bao nhiêu ngày thì đầy". Lưu trong bảng settings (khóa
 * "system.capacityLog") nên không cần chuyển CSDL. Hai phép đo ở đây rất nhẹ: một lệnh hỏi hệ điều hành và một câu đọc bảng thống kê.
 */

const KEY = "system.capacityLog";
const SAMPLE_EVERY_MS = 3600_000;
/** Chờ web khởi động xong rồi mới ghi mẫu đầu. */
const FIRST_SAMPLE_MS = 90_000;

const sampleSchema = z.object({ day: z.string(), at: z.number(), diskUsed: z.number(), diskTotal: z.number(), dbBytes: z.number().nullable() });
const logSchema = z.array(sampleSchema);

export async function readCapacityLog(): Promise<CapacitySample[]> {
  try {
    const row = await db.setting.findUnique({ where: { key: KEY } });
    const parsed = row ? logSchema.safeParse(row.value) : null;
    return parsed?.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** Đo và ghi một mẫu vào sổ. Không đo được ổ đĩa thì không ghi gì. Trả về sổ sau khi ghi. */
export async function recordCapacitySample(now: number = Date.now()): Promise<CapacitySample[]> {
  const disk = await measureDisk();
  const log = await readCapacityLog();
  if (!disk) return log;
  let dbBytes: number | null = null;
  try {
    dbBytes = (await measureDbTables()).reduce((n, t) => n + t.bytes, 0);
  } catch {
    // CSDL không trả lời: vẫn ghi phần ổ đĩa
  }
  const next = addSample(log, { day: dayKey(new Date(now), getEnv().APP_TIMEZONE), at: now, diskUsed: disk.totalBytes - disk.freeBytes, diskTotal: disk.totalBytes, dbBytes });
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: next as never }, update: { value: next as never } });
  return next;
}

const g = globalThis as unknown as { __capacitySampler?: NodeJS.Timeout };

/** Bật việc ghi mẫu mỗi giờ (một lần cho mỗi tiến trình). Gọi từ instrumentation.ts. Lỗi chỉ ghi nhật ký, không kéo web hỏng theo. */
export function startCapacitySampler(): void {
  if (g.__capacitySampler) return;
  const run = () => void recordCapacitySample().catch((e) => console.error("Máy chủ: không ghi được mẫu dung lượng:", e instanceof Error ? e.message : e));
  const first = setTimeout(run, FIRST_SAMPLE_MS);
  first.unref();
  g.__capacitySampler = setInterval(run, SAMPLE_EVERY_MS);
  g.__capacitySampler.unref();
}
