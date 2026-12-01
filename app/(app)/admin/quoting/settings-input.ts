import { quoteSettingsSchema, type QuoteSettingsInput } from "@/lib/quoting/schemas";
import { LAST_SHEET_POLICIES, type AdjustTier, type LastSheetPolicy, type QuoteConfig } from "@/lib/quoting/types";
import { groupDigits, mmToCm, numToText } from "./format";
import { parseCmToMm, parseGrouped, parsePlain, type Parsed } from "./parse";

/**
 * Form Cấu hình giá: đổi ô nhập (chữ) sang dữ liệu đúng quoteSettingsSchema, và kiểm tra bảng % điều chỉnh TỪNG DÒNG để báo
 * lỗi đúng dòng. Thuần, có test. Các mục có mặc định của xưởng (lề, khe, ngưỡng logo, dung sai, hạn đo, vùng máy, giờ làm,
 * khổ cuộn phổ biến) hiện sẵn giá trị đang dùng; xóa trống rồi lưu thì quay về mặc định. Bước làm tròn, mốc số lượng, chính
 * sách tấm cuối không có mặc định. Kích thước nhập bằng cm (lưu mm), riêng lề và khe nhập bằng mm.
 */

export type TierRaw = { fromQty: string; toQty: string; pct: string };

export type SettingsRaw = {
  defaultGapMm: string;
  defaultEdgeMarginMm: string;
  lastSheetPolicy: "" | LastSheetPolicy;
  roundTo: string;
  /** "50, 100, 200, 500, 1000" */
  quantities: string;
  /** các khổ cuộn phổ biến, cm: "45, 67" */
  commonWidthsCm: string;
  sizeClassMaxCm: string;
  priceTolerancePct: string;
  measureDeadlineMinutes: string;
  machineWorkWidthCm: string;
  machineWorkHeightCm: string;
  /** "8:00" */
  workStart: string;
  workEnd: string;
  /** 0 = Chủ nhật ... 6 = thứ Bảy */
  workDays: number[];
  tiers: TierRaw[];
};

export const MAX_TIERS = 20;
export const MAX_QUANTITIES = 12;
export const MAX_COMMON_WIDTHS = 12;

export const minuteToClock = (m: number): string => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/** "8:00", "17h30", "8" → phút từ 0:00. Trống = null; sai = "invalid". */
export function clockToMinute(text: string): Parsed {
  const s = text.trim().toLowerCase();
  if (s === "") return null;
  const m = /^(\d{1,2})(?:[:h.](\d{1,2}))?$/.exec(s);
  if (!m) return "invalid";
  const h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return "invalid";
  return h * 60 + min;
}

const cmText = (mm: number): string => numToText(mmToCm(mm));

export function configToRaw(c: QuoteConfig): SettingsRaw {
  return {
    defaultGapMm: numToText(c.defaultGapMm),
    defaultEdgeMarginMm: numToText(c.defaultEdgeMarginMm),
    lastSheetPolicy: c.lastSheetPolicy ?? "",
    roundTo: numToText(c.roundTo),
    quantities: c.quantities.map((q) => String(q)).join(", "),
    commonWidthsCm: c.commonRollWidthsMm.map(cmText).join("; "),
    sizeClassMaxCm: cmText(c.sizeClassMaxMm),
    priceTolerancePct: numToText(c.priceTolerancePct),
    measureDeadlineMinutes: numToText(c.measureDeadlineMinutes),
    machineWorkWidthCm: cmText(c.machineWorkWidthMm),
    machineWorkHeightCm: cmText(c.machineWorkHeightMm),
    workStart: minuteToClock(c.workStartMinute),
    workEnd: minuteToClock(c.workEndMinute),
    workDays: [...c.workDays],
    tiers: c.adjustTiers.map((t) => ({ fromQty: String(t.fromQty), toQty: t.toQty === null ? "" : String(t.toQty), pct: numToText(t.pct) })),
  };
}

/** "50, 100; 200 1.000" → [50, 100, 200, 1000]. Sai thì trả về lỗi. Không sắp xếp và không bỏ trùng (store làm việc đó). */
export function parseQuantityList(text: string): { ok: true; values: number[] } | { error: string } {
  const tokens = text.split(/[,;\s]+/).filter((t) => t !== "");
  const values: number[] = [];
  for (const tok of tokens) {
    const n = parseGrouped(tok);
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 10_000_000) return { error: `Mốc số lượng "${tok}" không hợp lệ: phải là số nguyên từ 1 đến 10.000.000.` };
    values.push(n);
  }
  return { ok: true, values };
}

/**
 * Các khổ cuộn phổ biến gõ bằng cm: "45; 67" hoặc "45 67 100". Ngăn cách bằng chấm phẩy hoặc dấu cách; dấu phẩy là phần lẻ
 * ("45,5" là 45,5 cm), nên "45, 67" (phẩy rồi cách) vẫn đọc được là hai khổ. Trả về mm.
 */
export function parseWidthList(text: string): { ok: true; valuesMm: number[] } | { error: string } {
  const tokens = text
    .split(/[;\s]+/)
    .map((t) => t.replace(/,$/, ""))
    .filter((t) => t !== "");
  const valuesMm: number[] = [];
  for (const tok of tokens) {
    const mm = parseCmToMm(tok);
    if (typeof mm !== "number" || mm <= 0 || mm > 100_000) return { error: `Khổ "${tok}" không hợp lệ: nhập số cm lớn hơn 0, ví dụ 45; 67.` };
    if (!valuesMm.includes(mm)) valuesMm.push(mm);
  }
  if (valuesMm.length > MAX_COMMON_WIDTHS) return { error: `Tối đa ${MAX_COMMON_WIDTHS} khổ phổ biến.` };
  return { ok: true, valuesMm };
}

/* ---------- Bảng % điều chỉnh theo bậc số lượng ---------- */

const isBlankTier = (t: TierRaw) => t.fromQty.trim() === "" && t.toQty.trim() === "" && t.pct.trim() === "";

export type TierCheck = {
  /** lỗi theo từng dòng của form (cùng thứ tự); null = dòng ổn hoặc dòng trống bị bỏ qua */
  rowErrors: (string | null)[];
  /** các bậc đã đọc được, theo thứ tự dòng (bỏ dòng trống); rỗng nếu có lỗi */
  tiers: AdjustTier[];
  ok: boolean;
};

/**
 * Đọc và kiểm tra bảng % điều chỉnh, báo lỗi ĐÚNG DÒNG: thiếu ô, số sai, "đến" nhỏ hơn "từ", chồng bậc, bậc không phải cuối mà
 * bỏ trống "đến". Được phép để hở giữa các bậc (số lượng ở khoảng hở không điều chỉnh). % âm là giảm giá.
 */
export function checkTierRows(rows: TierRaw[]): TierCheck {
  const rowErrors: (string | null)[] = rows.map(() => null);
  type Row = { index: number; fromQty: number; toQty: number | null; pct: number };
  const parsed: Row[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (isBlankTier(r)) continue;
    const from = parseGrouped(r.fromQty);
    if (from === null) {
      rowErrors[i] = 'Chưa nhập "Từ SL".';
      continue;
    }
    if (typeof from !== "number" || !Number.isInteger(from) || from < 1) {
      rowErrors[i] = '"Từ SL" phải là số nguyên từ 1.';
      continue;
    }
    let to: number | null = null;
    if (r.toQty.trim() !== "") {
      const t = parseGrouped(r.toQty);
      if (typeof t !== "number" || !Number.isInteger(t) || t < 1) {
        rowErrors[i] = '"Đến SL" phải là số nguyên từ 1, hoặc để trống nếu không giới hạn.';
        continue;
      }
      if (t < from) {
        rowErrors[i] = `"Đến SL" (${groupDigits(t)}) phải lớn hơn hoặc bằng "Từ SL" (${groupDigits(from)}).`;
        continue;
      }
      to = t;
    }
    const pct = parsePlain(r.pct);
    if (pct === null) {
      rowErrors[i] = "Chưa nhập % điều chỉnh (nhập 0 nếu không điều chỉnh, số âm nếu giảm giá).";
      continue;
    }
    if (typeof pct !== "number") {
      rowErrors[i] = "% điều chỉnh không phải số hợp lệ.";
      continue;
    }
    if (pct <= -100 || pct > 1000) {
      rowErrors[i] = "% điều chỉnh phải lớn hơn -100 và không quá 1000.";
      continue;
    }
    parsed.push({ index: i, fromQty: from, toQty: to, pct });
  }

  const sorted = [...parsed].sort((a, b) => a.fromQty - b.fromQty);
  for (let k = 0; k < sorted.length - 1; k++) {
    const t = sorted[k];
    const next = sorted[k + 1];
    if (t.toQty === null) {
      rowErrors[t.index] ??= `Chỉ dòng cuối cùng mới được để trống "Đến SL". Dòng này bắt đầu từ ${groupDigits(t.fromQty)} nhưng phía sau còn bậc bắt đầu từ ${groupDigits(next.fromQty)}.`;
    } else if (next.fromQty <= t.toQty) {
      rowErrors[next.index] ??= `Chồng lên bậc ${groupDigits(t.fromQty)} đến ${groupDigits(t.toQty)}: bắt đầu từ ${groupDigits(next.fromQty)} nhưng bậc trước đã tới ${groupDigits(t.toQty)}.`;
    }
  }

  const hasError = rowErrors.some((e) => e !== null);
  return { rowErrors, ok: !hasError, tiers: hasError ? [] : parsed.map((p) => ({ fromQty: p.fromQty, toQty: p.toQty, pct: p.pct })) };
}

/* ---------- Toàn form ---------- */

export type SettingsResult = { ok: true; input: QuoteSettingsInput } | { error: string; tierErrors?: (string | null)[] };

export function settingsRawToInput(raw: SettingsRaw): SettingsResult {
  const values: Record<string, Parsed> = {};
  for (const [key, label] of [
    ["defaultGapMm", "Khe mặc định giữa hai logo (mm)"],
    ["defaultEdgeMarginMm", "Lề mặc định (mm)"],
    ["priceTolerancePct", "Dung sai giữ giá (%)"],
    ["measureDeadlineMinutes", "Hạn đo (phút)"],
  ] as const) {
    const v = parsePlain(raw[key]);
    if (v === "invalid") return { error: `${label} không phải số hợp lệ.` };
    values[key] = v;
  }
  // kích thước gõ bằng cm, lưu mm
  for (const [key, target, label] of [
    ["sizeClassMaxCm", "sizeClassMaxMm", "Ngưỡng logo (cm)"],
    ["machineWorkWidthCm", "machineWorkWidthMm", "Bề ngang vùng làm việc của máy (cm)"],
    ["machineWorkHeightCm", "machineWorkHeightMm", "Chiều dài vùng làm việc của máy (cm)"],
  ] as const) {
    const v = parseCmToMm(raw[key]);
    if (v === "invalid") return { error: `${label} không phải số hợp lệ.` };
    values[target] = v;
  }
  const round = parseGrouped(raw.roundTo);
  if (round === "invalid") return { error: "Làm tròn đơn giá (đồng) không phải số hợp lệ." };
  if (raw.lastSheetPolicy !== "" && !(LAST_SHEET_POLICIES as readonly string[]).includes(raw.lastSheetPolicy)) return { error: "Chính sách tấm cuối không hợp lệ." };
  const start = clockToMinute(raw.workStart);
  if (start === "invalid") return { error: 'Giờ bắt đầu làm không hợp lệ. Nhập kiểu "8:00".' };
  const end = clockToMinute(raw.workEnd);
  if (end === "invalid") return { error: 'Giờ kết thúc làm không hợp lệ. Nhập kiểu "17:30".' };

  const q = parseQuantityList(raw.quantities);
  if ("error" in q) return q;
  const widths = parseWidthList(raw.commonWidthsCm);
  if ("error" in widths) return widths;

  if (raw.tiers.length > MAX_TIERS) return { error: `Tối đa ${MAX_TIERS} bậc.` };
  const tc = checkTierRows(raw.tiers);
  if (!tc.ok) {
    const first = tc.rowErrors.findIndex((e) => e !== null);
    return { error: `Bảng % điều chỉnh, dòng ${first + 1}: ${tc.rowErrors[first]}`, tierErrors: tc.rowErrors };
  }
  const days = [...new Set(raw.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);

  const parsed = quoteSettingsSchema.safeParse({
    ...values,
    lastSheetPolicy: raw.lastSheetPolicy === "" ? null : raw.lastSheetPolicy,
    adjustTiers: tc.tiers,
    displayQuantities: q.values,
    roundTo: round,
    workStartMinute: start,
    workEndMinute: end,
    workDays: days,
    // để trống = dùng các khổ mặc định của xưởng
    commonRollWidthsMm: widths.valuesMm.length > 0 ? widths.valuesMm : null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  return { ok: true, input: parsed.data };
}
