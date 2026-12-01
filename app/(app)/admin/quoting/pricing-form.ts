import { rollWidthText } from "@/lib/quoting/roll";
import { complexityTimesSchema, materialPricingSchema, minuteRatesSchema, type ComplexityTimesInput, type MaterialPricingInput, type MinuteRatesInput } from "@/lib/quoting/schemas";
import {
  COMPLEXITY_LEVELS,
  PROCESSES,
  PROCESS_LABEL,
  SIZE_CLASSES,
  SIZE_CLASS_LABEL,
  COMPLEXITY_LABEL,
  type ComplexityLevel,
  type ComplexityTable,
  type MinuteRates,
  type Process,
  type RollWidth,
  type SizeClass,
  type StockForm,
} from "@/lib/quoting/types";
import { groupDigits, mmToCm, numToText } from "./format";
import { parseCmToMm, parseGrouped, parsePlain } from "./parse";

/**
 * Ô nhập (chữ) của các thông số báo giá theo nghiệp vụ xưởng (D135): dạng vật liệu, khổ cuộn và giá 1 mét, hao hụt, công đoạn;
 * đơn giá 1 phút; bảng mức phức tạp. Đổi sang dữ liệu đúng schema của lib/quoting. Thuần, có test.
 * Khổ cuộn nhập và hiển thị bằng cm (45, 67), lưu bằng mm.
 */

/* ---------- Vật liệu: dạng, hao hụt, công đoạn, khổ cuộn ---------- */

/** AUTO = theo công nghệ của chất liệu (cắt laser: chỉ cắt; khắc laser: khắc + cắt). */
export const PROCESS_MODES = ["AUTO", "CUT", "ENGRAVE_CUT", "ENGRAVE", "NONE"] as const;
export type ProcessMode = (typeof PROCESS_MODES)[number];
export const PROCESS_MODE_LABEL: Record<ProcessMode, string> = {
  AUTO: "Theo công nghệ của chất liệu",
  CUT: "Chỉ cắt",
  ENGRAVE_CUT: "Khắc + cắt",
  ENGRAVE: "Chỉ khắc",
  NONE: "Không có công đoạn máy",
};

export function processMode(set: Process[] | null): ProcessMode {
  if (set === null) return "AUTO";
  const c = set.includes("CUT");
  const e = set.includes("ENGRAVE");
  return c && e ? "ENGRAVE_CUT" : c ? "CUT" : e ? "ENGRAVE" : "NONE";
}

const MODE_PROCESSES: Record<ProcessMode, Process[] | null> = { AUTO: null, CUT: ["CUT"], ENGRAVE_CUT: ["ENGRAVE", "CUT"], ENGRAVE: ["ENGRAVE"], NONE: [] };

/** "Khắc + cắt", "Chỉ cắt", "không có", hoặc "chưa rõ" khi chưa xác định được. */
export function processesText(list: Process[] | null): string {
  if (list === null) return "chưa rõ";
  if (list.length === 0) return "không có công đoạn máy";
  return list.map((p) => PROCESS_LABEL[p].toLowerCase().replace(" laser", "")).join(" + ");
}

/** Một khổ trong form: khổ gõ bằng cm ("45"), giá 1 mét bằng đồng ("100.000"). */
export type WidthRaw = { widthCm: string; pricePerMeter: string };
export type PricingRaw = { stockForm: StockForm; wastePct: string; processMode: ProcessMode; widths: WidthRaw[] };

export const MAX_WIDTHS = 10;

/** Khổ (mm) → chữ cm để điền ô nhập: 450 → "45", 455 → "45,5". */
export const widthCmText = (widthMm: number): string => numToText(mmToCm(widthMm));

export function pricingToRaw(v: { form: StockForm; wastePct: number | null; processesSet: Process[] | null; rollWidths: RollWidth[] }): PricingRaw {
  return {
    stockForm: v.form,
    wastePct: numToText(v.wastePct),
    processMode: processMode(v.processesSet),
    widths: v.rollWidths.map((w) => ({ widthCm: widthCmText(w.widthMm), pricePerMeter: w.pricePerMeter === null ? "" : groupDigits(w.pricePerMeter, 2) })),
  };
}

/** Các khổ phổ biến của xưởng thành dòng trống giá, để điền sẵn cho vật liệu cuộn chưa có khổ nào. */
export const commonWidthRows = (commonWidthsMm: readonly number[]): WidthRaw[] => commonWidthsMm.map((w) => ({ widthCm: widthCmText(w), pricePerMeter: "" }));

export function pricingRawToInput(raw: PricingRaw): { ok: true; input: MaterialPricingInput } | { error: string } {
  if (raw.stockForm !== "SHEET" && raw.stockForm !== "ROLL") return { error: "Dạng vật liệu không hợp lệ." };
  if (!(PROCESS_MODES as readonly string[]).includes(raw.processMode)) return { error: "Công đoạn không hợp lệ." };
  const waste = parsePlain(raw.wastePct);
  if (waste === "invalid") return { error: "Hao hụt (%) không phải số hợp lệ." };

  const rows = raw.widths.filter((w) => w.widthCm.trim() !== "" || w.pricePerMeter.trim() !== "");
  if (rows.length > MAX_WIDTHS) return { error: `Tối đa ${MAX_WIDTHS} khổ cho một vật liệu.` };
  const widths: { widthMm: number; pricePerMeter: number | null }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const w = parseCmToMm(rows[i].widthCm);
    if (typeof w !== "number") return { error: `Khổ thứ ${i + 1}: ${w === null ? "chưa nhập khổ (cm)." : "khổ (cm) không phải số hợp lệ."}` };
    const p = parseGrouped(rows[i].pricePerMeter);
    if (p === "invalid") return { error: `Khổ ${rollWidthText(w)}: giá 1 mét không phải số hợp lệ.` };
    widths.push({ widthMm: w, pricePerMeter: p });
  }
  // đổi sang dạng tấm vẫn giữ danh sách khổ đã nhập (không dùng tới khi là tấm) để đổi lại không phải gõ lại
  const parsed = materialPricingSchema.safeParse({ stockForm: raw.stockForm, wastePct: waste, processes: MODE_PROCESSES[raw.processMode], rollWidths: widths });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  return { ok: true, input: parsed.data };
}

/** Tóm tắt các khổ cuộn để hiện trong bảng: "45 cm: 100.000 đ/m · 67 cm: chưa có giá". */
export function rollSummary(widths: RollWidth[]): string {
  if (widths.length === 0) return "Chưa có khổ nào";
  return widths.map((w) => `${rollWidthText(w.widthMm)}: ${w.pricePerMeter === null ? "chưa có giá" : `${groupDigits(w.pricePerMeter, 2)} đ/m`}`).join(" · ");
}

/* ----- Nhập giá 1 mét ngay trên bảng vật liệu ----- */

/**
 * Các khổ hiện ô nhập giá trên một dòng của bảng: khổ của chính vật liệu; vật liệu chưa có khổ nào thì hiện các khổ phổ biến
 * của xưởng (45, 67 cm) để gõ giá luôn. `explicit` = vật liệu đã có khổ riêng.
 */
export function inlineWidths(rollWidths: RollWidth[], commonWidthsMm: readonly number[]): { explicit: boolean; widths: RollWidth[] } {
  if (rollWidths.length > 0) return { explicit: true, widths: rollWidths };
  return { explicit: false, widths: commonWidthsMm.map((w) => ({ widthMm: w, pricePerMeter: null })) };
}

/** Giá đang lưu của từng khổ thành chữ, khóa là khổ tính bằng mm. */
export function inlinePriceText(widths: RollWidth[]): Record<string, string> {
  return Object.fromEntries(widths.map((w) => [String(w.widthMm), w.pricePerMeter === null ? "" : groupDigits(w.pricePerMeter, 2)]));
}

/**
 * Danh sách khổ để lưu khi sửa giá ngay trên bảng. Vật liệu đã có khổ riêng: giữ đủ các khổ (ô trống = chưa có giá).
 * Vật liệu đang hiện khổ phổ biến gợi ý: chỉ lưu các khổ đã gõ giá (khổ để trống coi như vật liệu không có khổ đó).
 */
export function inlineWidthRows(shown: { explicit: boolean; widths: RollWidth[] }, prices: Record<string, string>): WidthRaw[] {
  return shown.widths.map((w) => ({ widthCm: widthCmText(w.widthMm), pricePerMeter: prices[String(w.widthMm)] ?? "" })).filter((w) => shown.explicit || w.pricePerMeter.trim() !== "");
}

/* ---------- Đơn giá 1 phút và bảng mức phức tạp ---------- */

export const rateKey = (process: Process, sizeClass: SizeClass): string => `${process}:${sizeClass}`;
export const cellKey = (process: Process, sizeClass: SizeClass, level: ComplexityLevel): string => `${process}:${sizeClass}:${level}`;

/** Ô nhập theo khóa "CUT:LOGO" (đơn giá phút) và "CUT:LOGO:VUA" (giây/cái). */
export type RatesRaw = Record<string, string>;
export type ComplexityRaw = Record<string, string>;

export function ratesToRaw(rates: MinuteRates): RatesRaw {
  const out: RatesRaw = {};
  for (const p of PROCESSES) for (const s of SIZE_CLASSES) out[rateKey(p, s)] = rates[p]?.[s] ? groupDigits(rates[p]![s] as number, 2) : "";
  return out;
}

export function complexityToRaw(table: ComplexityTable): ComplexityRaw {
  const out: ComplexityRaw = {};
  for (const p of PROCESSES) for (const s of SIZE_CLASSES) for (const l of COMPLEXITY_LEVELS) out[cellKey(p, s, l)] = numToText(table[p]?.[s]?.[l] ?? null);
  return out;
}

export function ratesRawToInput(raw: RatesRaw): { ok: true; input: MinuteRatesInput } | { error: string } {
  const rows: { process: Process; sizeClass: SizeClass; pricePerMinute: number | null }[] = [];
  for (const p of PROCESSES) {
    for (const s of SIZE_CLASSES) {
      const v = parseGrouped(raw[rateKey(p, s)] ?? "");
      if (v === "invalid") return { error: `Đơn giá 1 phút (${PROCESS_LABEL[p]}, ${SIZE_CLASS_LABEL[s]}) không phải số hợp lệ.` };
      rows.push({ process: p, sizeClass: s, pricePerMinute: v });
    }
  }
  const parsed = minuteRatesSchema.safeParse(rows);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  return { ok: true, input: parsed.data };
}

export function complexityRawToInput(raw: ComplexityRaw): { ok: true; input: ComplexityTimesInput } | { error: string } {
  const rows: { process: Process; sizeClass: SizeClass; level: ComplexityLevel; secondsPerPiece: number | null }[] = [];
  for (const p of PROCESSES) {
    for (const s of SIZE_CLASSES) {
      for (const l of COMPLEXITY_LEVELS) {
        const v = parsePlain(raw[cellKey(p, s, l)] ?? "");
        if (v === "invalid") return { error: `Giây/cái (${PROCESS_LABEL[p]}, ${SIZE_CLASS_LABEL[s]}, ${COMPLEXITY_LABEL[l]}) không phải số hợp lệ.` };
        rows.push({ process: p, sizeClass: s, level: l, secondsPerPiece: v });
      }
    }
  }
  const parsed = complexityTimesSchema.safeParse(rows);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  return { ok: true, input: parsed.data };
}
