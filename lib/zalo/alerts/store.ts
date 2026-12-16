import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import type { AlertLogEntry } from "./engine";
import type { AlertSlots } from "./rules";

/**
 * Trạng thái cảnh báo nằm trong bảng settings (khóa "alerts.state" và "alerts.heartbeat"), nên không cần chuyển CSDL. Bản trên
 * bộ nhớ là bản chính: CSDL hỏng thì cảnh báo "không nối được CSDL" vẫn chạy được; bản trong CSDL để sống sót qua lần khởi động lại.
 */

const STATE_KEY = "alerts.state";
const HEARTBEAT_KEY = "alerts.heartbeat";
export const ALERT_LOG_MAX = 40;

const group = z.enum(["credits", "accounts", "kie", "system"]);
const slotSchema = z.object({
  group,
  title: z.string(),
  detail: z.string(),
  since: z.number(),
  alertedAt: z.number().nullable(),
  sentAt: z.number().nullable(),
  failedAt: z.number().nullable(),
  repeats: z.number(),
});
const logSchema = z.object({ at: z.number(), action: z.enum(["alert", "repeat", "recovered"]), key: z.string(), title: z.string(), delivered: z.boolean() });
const stateSchema = z.object({ slots: z.record(z.string(), slotSchema), log: z.array(logSchema) });
const heartbeatSchema = z.object({ at: z.number(), boots: z.array(z.number()) });

export type AlertState = { slots: AlertSlots; log: AlertLogEntry[] };
export type Heartbeat = z.infer<typeof heartbeatSchema>;

const g = globalThis as unknown as { __alertState?: AlertState };

export async function loadState(): Promise<AlertState> {
  if (g.__alertState) return g.__alertState;
  let state: AlertState = { slots: {}, log: [] };
  try {
    const row = await db.setting.findUnique({ where: { key: STATE_KEY } });
    const parsed = row ? stateSchema.safeParse(row.value) : null;
    if (parsed?.success) state = parsed.data;
  } catch {
    // CSDL chưa đọc được: bắt đầu từ trống, vòng sau vẫn dùng bản trên bộ nhớ
  }
  g.__alertState = state;
  return state;
}

export async function saveState(state: AlertState): Promise<void> {
  g.__alertState = state;
  try {
    await db.setting.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value: state as never }, update: { value: state as never } });
  } catch (e) {
    console.error("Cảnh báo: không lưu được trạng thái vào CSDL:", e instanceof Error ? e.message.replace(/\s+/g, " ").slice(0, 200) : e);
  }
}

export async function readHeartbeat(): Promise<Heartbeat | null> {
  const row = await db.setting.findUnique({ where: { key: HEARTBEAT_KEY } });
  const parsed = row ? heartbeatSchema.safeParse(row.value) : null;
  return parsed?.success ? parsed.data : null;
}

export async function writeHeartbeat(hb: Heartbeat): Promise<void> {
  await db.setting.upsert({ where: { key: HEARTBEAT_KEY }, create: { key: HEARTBEAT_KEY, value: hb as never }, update: { value: hb as never } });
}
