import {
  COMPLEXITY_LEVELS,
  isComplexityLevel,
  isProcess,
  isSizeClass,
  LAST_SHEET_POLICIES,
  PROCESSES,
  QUOTE_DEFAULTS,
  SIZE_CLASSES,
  type AdjustTier,
  type ComplexityLevel,
  type ComplexityTable,
  type LastSheetPolicy,
  type MinuteRates,
  type Process,
  type QuoteConfig,
  type RollWidth,
  type SizeClass,
} from "./types";

/**
 * Đọc và kiểm tra cấu hình báo giá từ dữ liệu thô (cột của CSDL). Thuần, có test.
 * Lề, khe, ngưỡng logo, dung sai giữ giá, hạn đo, vùng máy, giờ làm: trống hoặc hỏng thì dùng mặc định của xưởng (QUOTE_DEFAULTS).
 * Chính sách tấm cuối, bước làm tròn, mốc số lượng: trống thì để trống (bộ tính giá sẽ báo thiếu), không tự bịa.
 */

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(typeof v === "object" ? String(v) : v);
  return Number.isFinite(n) ? n : null;
};

export function parseAdjustTiers(raw: unknown): AdjustTier[] {
  if (!Array.isArray(raw)) return [];
  const out: AdjustTier[] = [];
  for (const t of raw) {
    if (!t || typeof t !== "object") continue;
    const o = t as Record<string, unknown>;
    const from = num(o.fromQty);
    const to = o.toQty === null || o.toQty === undefined || o.toQty === "" ? null : num(o.toQty);
    const pct = num(o.pct);
    if (from === null || pct === null || !Number.isInteger(from) || from < 1) continue;
    if (to !== null && (!Number.isInteger(to) || to < from)) continue;
    if (pct <= -100 || pct > 1000) continue;
    out.push({ fromQty: from, toQty: to, pct });
  }
  return out.sort((a, b) => a.fromQty - b.fromQty);
}

export function parseQuantities(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const v of raw) {
    const n = num(v);
    if (n !== null && Number.isInteger(n) && n >= 1 && n <= 10_000_000) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

function parseWorkDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...QUOTE_DEFAULTS.workDays];
  const days = [...new Set(raw.map(num).filter((d): d is number => d !== null && Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
  return days.length > 0 ? days : [...QUOTE_DEFAULTS.workDays];
}

/** Các khổ cuộn phổ biến (mm): bỏ số sai, bỏ trùng, sắp tăng dần; trống hoặc hỏng thì lấy mặc định của xưởng. */
function parseCommonWidths(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...QUOTE_DEFAULTS.commonRollWidthsMm];
  const list = [...new Set(raw.map(num).filter((w): w is number => w !== null && w > 0 && w <= 100_000))].sort((a, b) => a - b);
  return list.length > 0 ? list : [...QUOTE_DEFAULTS.commonRollWidthsMm];
}

export type RawQuoteConfig = {
  defaultGapMm?: unknown;
  defaultEdgeMarginMm?: unknown;
  lastSheetPolicy?: unknown;
  adjustTiers?: unknown;
  displayQuantities?: unknown;
  roundTo?: unknown;
  sizeClassMaxMm?: unknown;
  priceTolerancePct?: unknown;
  measureDeadlineMinutes?: unknown;
  machineWorkWidthMm?: unknown;
  machineWorkHeightMm?: unknown;
  workStartMinute?: unknown;
  workEndMinute?: unknown;
  workDays?: unknown;
  commonRollWidthsMm?: unknown;
};

/** Số không âm, trống hoặc sai thì lấy mặc định. */
const orDefault = (v: unknown, fallback: number, ok: (n: number) => boolean): number => {
  const n = num(v);
  return n !== null && ok(n) ? n : fallback;
};

export function parseQuoteConfig(raw: RawQuoteConfig | null | undefined): QuoteConfig {
  const r = raw ?? {};
  const round = num(r.roundTo);
  let workStart = orDefault(r.workStartMinute, QUOTE_DEFAULTS.workStartMinute, (n) => Number.isInteger(n) && n >= 0 && n < 1440);
  let workEnd = orDefault(r.workEndMinute, QUOTE_DEFAULTS.workEndMinute, (n) => Number.isInteger(n) && n > 0 && n <= 1440);
  if (workEnd <= workStart) {
    workStart = QUOTE_DEFAULTS.workStartMinute;
    workEnd = QUOTE_DEFAULTS.workEndMinute;
  }
  return {
    defaultGapMm: orDefault(r.defaultGapMm, QUOTE_DEFAULTS.gapMm, (n) => n >= 0),
    defaultEdgeMarginMm: orDefault(r.defaultEdgeMarginMm, QUOTE_DEFAULTS.edgeMarginMm, (n) => n >= 0),
    lastSheetPolicy: (LAST_SHEET_POLICIES as readonly unknown[]).includes(r.lastSheetPolicy) ? (r.lastSheetPolicy as LastSheetPolicy) : null,
    adjustTiers: parseAdjustTiers(r.adjustTiers),
    quantities: parseQuantities(r.displayQuantities),
    roundTo: round !== null && Number.isInteger(round) && round >= 1 ? round : null,
    sizeClassMaxMm: orDefault(r.sizeClassMaxMm, QUOTE_DEFAULTS.sizeClassMaxMm, (n) => n > 0),
    priceTolerancePct: orDefault(r.priceTolerancePct, QUOTE_DEFAULTS.priceTolerancePct, (n) => n >= 0 && n <= 100),
    measureDeadlineMinutes: orDefault(r.measureDeadlineMinutes, QUOTE_DEFAULTS.measureDeadlineMinutes, (n) => n > 0 && n <= 10_000),
    machineWorkWidthMm: orDefault(r.machineWorkWidthMm, QUOTE_DEFAULTS.machineWorkWidthMm, (n) => n > 0),
    machineWorkHeightMm: orDefault(r.machineWorkHeightMm, QUOTE_DEFAULTS.machineWorkHeightMm, (n) => n > 0),
    workStartMinute: workStart,
    workEndMinute: workEnd,
    workDays: parseWorkDays(r.workDays),
    commonRollWidthsMm: parseCommonWidths(r.commonRollWidthsMm),
  };
}

/**
 * Kiểm tra các bậc điều chỉnh: không chồng nhau, chỉ bậc cuối được để trống số lượng kết thúc, % lớn hơn -100.
 * Được phép để hở giữa các bậc: số lượng không thuộc bậc nào thì không điều chỉnh (0%). Trả về lời báo lỗi đầu tiên hoặc null.
 */
export function validateAdjustTiers(tiers: AdjustTier[]): string | null {
  const sorted = [...tiers].sort((a, b) => a.fromQty - b.fromQty);
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    if (!Number.isInteger(t.fromQty) || t.fromQty < 1) return "Số lượng bắt đầu của mỗi bậc phải là số nguyên từ 1.";
    if (t.toQty !== null && (!Number.isInteger(t.toQty) || t.toQty < t.fromQty)) return `Bậc ${t.fromQty}: số lượng kết thúc phải lớn hơn hoặc bằng số lượng bắt đầu.`;
    if (!Number.isFinite(t.pct) || t.pct <= -100 || t.pct > 1000) return `Bậc ${t.fromQty}: % điều chỉnh phải lớn hơn -100 và không quá 1000.`;
    const next = sorted[i + 1];
    if (next) {
      if (t.toQty === null) return "Chỉ bậc cuối cùng mới được để trống số lượng kết thúc.";
      if (next.fromQty <= t.toQty) return `Bậc ${t.fromQty}-${t.toQty} chồng lên bậc bắt đầu từ ${next.fromQty}.`;
    }
  }
  return null;
}

/** % điều chỉnh áp cho một số lượng; không thuộc bậc nào thì 0. */
export function adjustFor(tiers: AdjustTier[], qty: number): number {
  const t = tiers.find((x) => qty >= x.fromQty && (x.toQty === null || qty <= x.toQty));
  return t ? t.pct : 0;
}

/* ---------- Đơn giá phút, bảng mức phức tạp, khổ cuộn, công đoạn ---------- */

/** Đơn giá phút từ các dòng của CSDL. Số không dương coi là trống. */
export function parseMinuteRates(rows: readonly { process: unknown; sizeClass: unknown; pricePerMinute: unknown }[]): MinuteRates {
  const out: MinuteRates = {};
  for (const r of rows) {
    if (!isProcess(r.process) || !isSizeClass(r.sizeClass)) continue;
    const n = num(r.pricePerMinute);
    (out[r.process] ??= {})[r.sizeClass] = n !== null && n > 0 ? n : null;
  }
  return out;
}

/** Bảng mức phức tạp từ các dòng của CSDL. Ô trống hoặc không dương = bắt buộc đo. */
export function parseComplexityTable(rows: readonly { process: unknown; sizeClass: unknown; level: unknown; secondsPerPiece: unknown }[]): ComplexityTable {
  const out: ComplexityTable = {};
  for (const r of rows) {
    if (!isProcess(r.process) || !isSizeClass(r.sizeClass) || !isComplexityLevel(r.level)) continue;
    const n = num(r.secondsPerPiece);
    ((out[r.process] ??= {})[r.sizeClass] ??= {})[r.level] = n !== null && n > 0 ? n : null;
  }
  return out;
}

/** Số khởi điểm của xưởng (mục 2 và 5.2). Dùng để nạp sẵn vào CSDL và làm dữ liệu test. */
export const STARTER_MINUTE_RATES: Record<Process, Record<SizeClass, number>> = {
  CUT: { LOGO: 190_000, HINH_TO: 95_000 },
  ENGRAVE: { LOGO: 45_000, HINH_TO: 40_000 },
};
export const STARTER_COMPLEXITY_SECONDS: Record<ComplexityLevel, number> = { DON_GIAN: 0.5, VUA: 1, PHUC_TAP: 2, RAT_PHUC_TAP: 4 };

/** Bảng mức khởi điểm: nhóm Logo có số, nhóm Hình to để trống (luôn phải đo). */
export function starterComplexityTable(): ComplexityTable {
  const out: ComplexityTable = {};
  for (const p of PROCESSES) out[p] = { LOGO: { ...STARTER_COMPLEXITY_SECONDS }, HINH_TO: {} };
  return out;
}

/** Mọi ô của bảng mức phức tạp theo thứ tự hiển thị. */
export function complexityCells(): { process: Process; sizeClass: SizeClass; complexity: ComplexityLevel }[] {
  const out: { process: Process; sizeClass: SizeClass; complexity: ComplexityLevel }[] = [];
  for (const process of PROCESSES) for (const sizeClass of SIZE_CLASSES) for (const complexity of COMPLEXITY_LEVELS) out.push({ process, sizeClass, complexity });
  return out;
}

/** Các khổ cuộn từ dữ liệu thô: bỏ khổ sai, gộp khổ trùng (giữ khổ có giá), sắp theo khổ tăng dần. */
export function parseRollWidths(rows: readonly { widthMm: unknown; pricePerMeter: unknown }[]): RollWidth[] {
  const by = new Map<number, number | null>();
  for (const r of rows) {
    const w = num(r.widthMm);
    if (w === null || w <= 0) continue;
    const p = num(r.pricePerMeter);
    const price = p !== null && p > 0 ? p : null;
    if (!by.has(w) || (by.get(w) === null && price !== null)) by.set(w, price);
  }
  return [...by].map(([widthMm, pricePerMeter]) => ({ widthMm, pricePerMeter })).sort((a, b) => a.widthMm - b.widthMm);
}

/** Danh sách công đoạn lưu dạng chữ ("ENGRAVE,CUT"; "" = không có công đoạn; null = chưa đặt). Trả về theo thứ tự làm trên máy. */
export function parseProcesses(raw: string | null | undefined): Process[] | null {
  if (raw === null || raw === undefined) return null;
  const set = new Set(raw.split(",").map((s) => s.trim().toUpperCase()).filter(isProcess));
  return PROCESSES.filter((p) => set.has(p));
}

export const formatProcesses = (list: readonly Process[]): string => PROCESSES.filter((p) => list.includes(p)).join(",");

/** Giá 1 mét dài từ giá m2 của khổ K: giá m2 x K / 1000 (mục 4.2). */
export const pricePerMeterFromM2 = (pricePerM2: number, widthMm: number): number => (pricePerM2 * widthMm) / 1000;
