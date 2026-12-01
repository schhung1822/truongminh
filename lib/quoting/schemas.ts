import { z } from "zod";
import { validateAdjustTiers } from "./config";
import { rollWidthText } from "./roll";
import { COMPLEXITY_LEVELS, LAST_SHEET_POLICIES, PROCESSES, SIZE_CLASSES, STOCK_FORMS } from "./types";

/**
 * Kiểm tra dữ liệu admin nhập cho các thông số báo giá (dùng ở máy chủ và để dựng form).
 * Ô để trống = null = "chưa có dữ liệu" (chưa tính được giá), không phải số 0.
 */

/** Chữ hoặc số trong form → số hoặc null. Cho phép dấu phẩy thập phân kiểu Việt Nam ("1,5"); từ chối "1.500" mơ hồ nếu có cả hai dấu. */
export function parseNumberInput(v: unknown): number | null | "invalid" {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : "invalid";
  const s = String(v).trim();
  if (s === "") return null;
  if (s.includes(",") && s.includes(".")) return "invalid";
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : "invalid";
}

const optNumber = (label: string, opts: { min?: number; max?: number; int?: boolean; gt0?: boolean } = {}) =>
  z.unknown().transform((v, ctx) => {
    const n = parseNumberInput(v);
    if (n === "invalid") {
      ctx.addIssue({ code: "custom", message: `${label}: không phải số hợp lệ.` });
      return z.NEVER;
    }
    if (n === null) return null;
    if (opts.gt0 && n <= 0) ctx.addIssue({ code: "custom", message: `${label}: phải lớn hơn 0.` });
    if (opts.min !== undefined && n < opts.min) ctx.addIssue({ code: "custom", message: `${label}: tối thiểu ${opts.min}.` });
    if (opts.max !== undefined && n > opts.max) ctx.addIssue({ code: "custom", message: `${label}: tối đa ${opts.max}.` });
    if (opts.int && !Number.isInteger(n)) ctx.addIssue({ code: "custom", message: `${label}: phải là số nguyên.` });
    return n;
  });

/** Thông số tấm của một chất liệu (mm, đồng). */
export const materialStockSchema = z.object({
  stockWidthMm: optNumber("Chiều rộng tấm", { gt0: true, max: 100_000 }),
  stockHeightMm: optNumber("Chiều cao tấm", { gt0: true, max: 100_000 }),
  stockPrice: optNumber("Giá một tấm", { gt0: true, max: 1_000_000_000_000 }),
  edgeMarginMm: optNumber("Lề tấm", { min: 0, max: 10_000 }),
  gapMm: optNumber("Khoảng cách giữa logo", { min: 0, max: 10_000 }),
  allowRotate: z.boolean(),
});
export type MaterialStockInput = z.infer<typeof materialStockSchema>;

export const machineProfileSchema = z.object({
  cutSpeedMmPerSec: optNumber("Tốc độ cắt", { gt0: true, max: 100_000 }),
  engraveSpeedMm2PerSec: optNumber("Tốc độ khắc", { gt0: true, max: 1_000_000 }),
  setupMinutesPerJob: optNumber("Thời gian cài đặt mỗi đơn", { min: 0, max: 100_000 }),
  sheetChangeMinutes: optNumber("Thời gian đổi tấm", { min: 0, max: 100_000 }),
  machineCostPerHour: optNumber("Chi phí máy mỗi giờ", { min: 0, max: 1_000_000_000 }),
  laborSecondsPerPiece: optNumber("Công mỗi sản phẩm", { min: 0, max: 1_000_000 }),
  laborCostPerHour: optNumber("Chi phí công mỗi giờ", { min: 0, max: 1_000_000_000 }),
  consumableCostPerM2: optNumber("Chi phí vật tư mỗi m2", { min: 0, max: 1_000_000_000_000 }),
});
export type MachineProfileInput = z.infer<typeof machineProfileSchema>;

const tierSchema = z.object({
  fromQty: z.number().int().min(1),
  toQty: z.number().int().min(1).nullable(),
  pct: z.number().gt(-100).max(1000),
});

/** Cấu hình giá. Ô để trống (null) ở các mục có mặc định nghĩa là "dùng mặc định của xưởng". */
export const quoteSettingsSchema = z
  .object({
    defaultGapMm: optNumber("Khe mặc định giữa hai logo", { min: 0, max: 10_000 }),
    defaultEdgeMarginMm: optNumber("Lề mặc định", { min: 0, max: 10_000 }),
    lastSheetPolicy: z.enum(LAST_SHEET_POLICIES).nullable(),
    adjustTiers: z.array(tierSchema).max(20, "Tối đa 20 bậc."),
    displayQuantities: z.array(z.number().int().min(1).max(10_000_000)).max(12, "Tối đa 12 mốc số lượng."),
    roundTo: optNumber("Làm tròn giá", { min: 1, max: 1_000_000, int: true }),
    sizeClassMaxMm: optNumber("Ngưỡng logo", { gt0: true, max: 100_000 }),
    priceTolerancePct: optNumber("Dung sai giữ giá", { min: 0, max: 100 }),
    measureDeadlineMinutes: optNumber("Hạn đo", { min: 1, max: 10_000, int: true }),
    machineWorkWidthMm: optNumber("Bề ngang vùng làm việc của máy", { gt0: true, max: 100_000 }),
    machineWorkHeightMm: optNumber("Chiều dài vùng làm việc của máy", { gt0: true, max: 100_000 }),
    workStartMinute: optNumber("Giờ bắt đầu làm", { min: 0, max: 1439, int: true }),
    workEndMinute: optNumber("Giờ kết thúc làm", { min: 1, max: 1440, int: true }),
    workDays: z.array(z.number().int().min(0).max(6)).max(7).nullable(),
    /** các khổ cuộn phổ biến (mm); null = dùng mặc định của xưởng */
    commonRollWidthsMm: z.array(z.number().positive().max(100_000)).max(12, "Tối đa 12 khổ phổ biến.").nullable(),
  })
  .superRefine((v, ctx) => {
    const err = validateAdjustTiers(v.adjustTiers);
    if (err) ctx.addIssue({ code: "custom", message: err, path: ["adjustTiers"] });
    if (v.workStartMinute !== null && v.workEndMinute !== null && v.workEndMinute <= v.workStartMinute) {
      ctx.addIssue({ code: "custom", message: "Giờ kết thúc làm phải sau giờ bắt đầu.", path: ["workEndMinute"] });
    }
    if (v.workDays !== null && v.workDays.length === 0) ctx.addIssue({ code: "custom", message: "Chọn ít nhất một ngày làm việc.", path: ["workDays"] });
  });
export type QuoteSettingsInput = z.infer<typeof quoteSettingsSchema>;

/** Dạng vật liệu, hao hụt, công đoạn và các khổ cuộn của một vật liệu (D135). */
export const materialPricingSchema = z
  .object({
    stockForm: z.enum(STOCK_FORMS),
    wastePct: optNumber("Hao hụt", { min: 0, max: 100 }),
    /** null = suy từ công nghệ của chất liệu; [] = không có công đoạn máy */
    processes: z.array(z.enum(PROCESSES)).max(PROCESSES.length).nullable(),
    rollWidths: z
      .array(
        z.object({
          widthMm: z.number().positive("Khổ cuộn phải lớn hơn 0.").max(100_000),
          pricePerMeter: optNumber("Giá 1 mét", { gt0: true, max: 1_000_000_000_000 }),
        }),
      )
      .max(10, "Tối đa 10 khổ cho một vật liệu."),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<number>();
    for (const w of v.rollWidths) {
      if (seen.has(w.widthMm)) ctx.addIssue({ code: "custom", message: `Khổ ${rollWidthText(w.widthMm)} bị nhập hai lần.`, path: ["rollWidths"] });
      seen.add(w.widthMm);
    }
  });
export type MaterialPricingInput = z.infer<typeof materialPricingSchema>;

/** Đơn giá 1 phút máy theo công đoạn và nhóm kích thước. Trống = chưa có. */
export const minuteRatesSchema = z
  .array(z.object({ process: z.enum(PROCESSES), sizeClass: z.enum(SIZE_CLASSES), pricePerMinute: optNumber("Đơn giá 1 phút", { gt0: true, max: 1_000_000_000 }) }))
  .max(PROCESSES.length * SIZE_CLASSES.length);
export type MinuteRatesInput = z.infer<typeof minuteRatesSchema>;

/** Bảng mức phức tạp: giây/cái. Trống = bắt buộc đo. */
export const complexityTimesSchema = z
  .array(
    z.object({
      process: z.enum(PROCESSES),
      sizeClass: z.enum(SIZE_CLASSES),
      level: z.enum(COMPLEXITY_LEVELS),
      secondsPerPiece: optNumber("Giây/cái", { gt0: true, max: 100_000 }),
    }),
  )
  .max(PROCESSES.length * SIZE_CLASSES.length * COMPLEXITY_LEVELS.length);
export type ComplexityTimesInput = z.infer<typeof complexityTimesSchema>;
