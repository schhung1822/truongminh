import { parseProcesses } from "@/lib/quoting/config";
import { rollWidthText } from "@/lib/quoting/roll";
import { ENGRAVE_LEVEL_LABEL, LAST_SHEET_LABEL, PROCESS_LABEL, STOCK_FORM_LABEL, type LastSheetPolicy, type StockForm } from "@/lib/quoting/types";
import { groupDigits, mmToCm, NO_DATA } from "./format";

/**
 * Đọc cột before/after của ConfigChangeLog thành các dòng "tên trường: cũ → mới" bằng tiếng Việt, đúng đơn vị. Thuần, có test.
 * Kích thước tấm lưu mm nhưng hiện bằng cm cho khớp màn hình nhập.
 */

export const ENTITY_LABEL: Record<string, string> = {
  MATERIAL_STOCK: "Vật liệu",
  MINUTE_RATE: "Đơn giá phút",
  COMPLEXITY_TIME: "Bảng mức phức tạp",
  QUOTE_SETTINGS: "Cấu hình giá",
  MACHINE_PROFILE: "Máy",
};

export const ENTITY_FILTERS = ["MATERIAL_STOCK", "MINUTE_RATE", "COMPLEXITY_TIME", "QUOTE_SETTINGS", "MACHINE_PROFILE"] as const;

export type HistoryChange = { field: string; label: string; before: string; after: string };

type Fmt = (v: unknown) => string;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const numUnit =
  (unit: string): Fmt =>
  (v) =>
    isNum(v) ? `${groupDigits(v)} ${unit}` : NO_DATA;

const money: Fmt = (v) => (isNum(v) ? `${groupDigits(v, 2)} đ` : NO_DATA);
const cm: Fmt = (v) => (isNum(v) ? `${groupDigits(mmToCm(v))} cm` : NO_DATA);
const yesNo: Fmt = (v) => (v === true ? "Có" : v === false ? "Không" : NO_DATA);
const policy: Fmt = (v) => (typeof v === "string" && v in LAST_SHEET_LABEL ? LAST_SHEET_LABEL[v as LastSheetPolicy] : NO_DATA);
const intList: Fmt = (v) => (Array.isArray(v) && v.length > 0 ? v.map((x) => (isNum(x) ? groupDigits(x) : String(x))).join(", ") : NO_DATA);

/** Bảng theo bậc số lượng → "1 đến 49: 40%; 50 đến 99: 30%; từ 100: 20%". `key` là tên trường chứa số % của từng bậc. */
const tiersOf =
  (key: "markupPct" | "pct", empty: string): Fmt =>
  (v) => {
    if (!Array.isArray(v) || v.length === 0) return empty;
    const parts = v.map((t) => {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      const from = isNum(o.fromQty) ? groupDigits(o.fromQty) : "?";
      const range = o.toQty === null || o.toQty === undefined ? `từ ${from}` : `${from} đến ${isNum(o.toQty) ? groupDigits(o.toQty) : "?"}`;
      return `${range}: ${isNum(o[key]) ? groupDigits(o[key] as number) : "?"}%`;
    });
    return parts.join("; ");
  };
const tiers = tiersOf("markupPct", NO_DATA);
const adjustTiers = tiersOf("pct", "Không điều chỉnh");

const stockForm: Fmt = (v) => (typeof v === "string" && v in STOCK_FORM_LABEL ? STOCK_FORM_LABEL[v as StockForm] : NO_DATA);
/** Công đoạn lưu dạng "ENGRAVE,CUT"; trống = theo công nghệ của chất liệu. */
const processes: Fmt = (v) => {
  if (typeof v !== "string") return "Theo công nghệ của chất liệu";
  const list = parseProcesses(v) ?? [];
  return list.length === 0 ? "Không có công đoạn máy" : list.map((p) => PROCESS_LABEL[p]).join(" + ");
};
/** Các khổ cuộn → "45 cm: 100.000 đ/m; 67 cm: chưa có giá" (lưu mm, hiện cm). */
const rollWidths: Fmt = (v) => {
  if (!Array.isArray(v) || v.length === 0) return "Chưa có khổ nào";
  return v
    .map((w) => {
      const o = (w && typeof w === "object" ? w : {}) as Record<string, unknown>;
      return `${isNum(o.widthMm) ? rollWidthText(o.widthMm) : "? cm"}: ${isNum(o.pricePerMeter) ? `${groupDigits(o.pricePerMeter, 2)} đ/m` : "chưa có giá"}`;
    })
    .join("; ");
};
const clock: Fmt = (v) => (isNum(v) ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}` : "Mặc định");
const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const days: Fmt = (v) => (Array.isArray(v) && v.length > 0 ? v.map((d) => (isNum(d) ? (DAY_NAMES[d] ?? String(d)) : String(d))).join(" ") : "Mặc định");
/** Kích thước lưu mm, hiện cm; trống nghĩa là đang dùng mặc định. */
const cmOrDefault: Fmt = (v) => (isNum(v) ? rollWidthText(v) : "Mặc định");
const widthList: Fmt = (v) => (Array.isArray(v) && v.length > 0 ? v.map((w) => (isNum(w) ? rollWidthText(w) : String(w))).join(", ") : "Mặc định");
/** Mục có mặc định của xưởng: trống nghĩa là đang dùng mặc định. */
const orDefault =
  (unit: string): Fmt =>
  (v) =>
    isNum(v) ? `${groupDigits(v)} ${unit}` : "Mặc định";

type FieldDef = { label: string; fmt: Fmt };

const MATERIAL_FIELDS: Record<string, FieldDef> = {
  stockWidthMm: { label: "Rộng tấm", fmt: cm },
  stockHeightMm: { label: "Cao tấm", fmt: cm },
  stockPrice: { label: "Giá một tấm", fmt: money },
  edgeMarginMm: { label: "Lề tấm", fmt: numUnit("mm") },
  gapMm: { label: "Khoảng cách giữa logo", fmt: numUnit("mm") },
  allowRotate: { label: "Cho xoay logo", fmt: yesNo },
  stockForm: { label: "Dạng vật liệu", fmt: stockForm },
  wastePct: { label: "Hao hụt vật liệu", fmt: numUnit("%") },
  processes: { label: "Công đoạn", fmt: processes },
  rollWidths: { label: "Khổ cuộn và giá 1 mét", fmt: rollWidths },
};

const RATE_FIELDS: Record<string, FieldDef> = {
  pricePerMinute: { label: "Đơn giá 1 phút", fmt: (v) => (isNum(v) ? `${groupDigits(v, 2)} đ/phút` : NO_DATA) },
};

const COMPLEXITY_FIELDS: Record<string, FieldDef> = {
  secondsPerPiece: { label: "Giây mỗi cái", fmt: (v) => (isNum(v) ? `${groupDigits(v)} giây` : "Trống (phải đo)") },
};

const MACHINE_FIELDS_LABEL: Record<string, FieldDef> = {
  cutSpeedMmPerSec: { label: "Tốc độ cắt", fmt: numUnit("mm/giây") },
  engraveSpeedMm2PerSec: { label: "Tốc độ khắc", fmt: numUnit("mm2/giây") },
  setupMinutesPerJob: { label: "Thời gian cài đặt mỗi đơn", fmt: numUnit("phút") },
  sheetChangeMinutes: { label: "Thời gian đổi tấm", fmt: numUnit("phút") },
  machineCostPerHour: { label: "Chi phí máy mỗi giờ", fmt: money },
  laborSecondsPerPiece: { label: "Công mỗi sản phẩm", fmt: numUnit("giây") },
  laborCostPerHour: { label: "Chi phí công mỗi giờ", fmt: money },
  consumableCostPerM2: { label: "Vật tư theo m2", fmt: money },
  tao_moi: { label: "Thông số máy", fmt: () => "" },
};

const SETTINGS_FIELDS: Record<string, FieldDef> = {
  defaultGapMm: { label: "Khoảng cách mặc định", fmt: numUnit("mm") },
  defaultEdgeMarginMm: { label: "Lề mặc định", fmt: orDefault("mm") },
  lastSheetPolicy: { label: "Chính sách tấm cuối", fmt: policy },
  marginTiers: { label: "Bảng lãi cộng thêm trên giá vốn", fmt: tiers },
  adjustTiers: { label: "% điều chỉnh theo số lượng", fmt: adjustTiers },
  displayQuantities: { label: "Các mốc số lượng", fmt: intList },
  roundTo: { label: "Làm tròn đơn giá tới", fmt: money },
  sizeClassMaxMm: { label: "Ngưỡng logo", fmt: cmOrDefault },
  priceTolerancePct: { label: "Dung sai giữ giá", fmt: orDefault("%") },
  measureDeadlineMinutes: { label: "Hạn đo", fmt: orDefault("phút") },
  machineWorkWidthMm: { label: "Bề ngang vùng làm việc của máy", fmt: cmOrDefault },
  machineWorkHeightMm: { label: "Chiều dài vùng làm việc của máy", fmt: cmOrDefault },
  commonRollWidthsMm: { label: "Khổ cuộn phổ biến", fmt: widthList },
  workStartMinute: { label: "Giờ bắt đầu làm", fmt: clock },
  workEndMinute: { label: "Giờ kết thúc làm", fmt: clock },
  workDays: { label: "Ngày làm việc", fmt: days },
};

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function rawText(v: unknown): string {
  if (v === null || v === undefined) return NO_DATA;
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** % diện tích khắc: lưu cả cụm {IT, VUA, NHIEU}; tách thành từng mức khác nhau cho dễ đọc. */
function engraveChanges(before: unknown, after: unknown): HistoryChange[] {
  const b = asRecord(before);
  const a = asRecord(after);
  const out: HistoryChange[] = [];
  for (const level of ["IT", "VUA", "NHIEU"] as const) {
    const x = b[level] ?? null;
    const y = a[level] ?? null;
    if (x === y) continue;
    const f = (v: unknown) => (isNum(v) ? `${groupDigits(v)}% diện tích logo` : NO_DATA);
    out.push({ field: `engraveLevels.${level}`, label: `${ENGRAVE_LEVEL_LABEL[level]}: % diện tích khắc`, before: f(x), after: f(y) });
  }
  return out;
}

export function formatChangeLog(entity: string, before: unknown, after: unknown): HistoryChange[] {
  const b = asRecord(before);
  const a = asRecord(after);
  const DEFS: Record<string, Record<string, FieldDef>> = { MATERIAL_STOCK: MATERIAL_FIELDS, MACHINE_PROFILE: MACHINE_FIELDS_LABEL, QUOTE_SETTINGS: SETTINGS_FIELDS, MINUTE_RATE: RATE_FIELDS, COMPLEXITY_TIME: COMPLEXITY_FIELDS };
  const defs = DEFS[entity] ?? {};

  if (entity === "MACHINE_PROFILE" && a.tao_moi === true) {
    return [{ field: "tao_moi", label: "Thông số máy", before: "", after: "Tạo dòng thông số mới (chưa đổi giá trị nào)" }];
  }

  const out: HistoryChange[] = [];
  for (const key of Object.keys(a)) {
    if (key === "engraveLevels") {
      out.push(...engraveChanges(b[key], a[key]));
      continue;
    }
    const def = defs[key];
    if (def) out.push({ field: key, label: def.label, before: def.fmt(b[key] ?? null), after: def.fmt(a[key] ?? null) });
    else out.push({ field: key, label: key, before: rawText(b[key]), after: rawText(a[key]) });
  }
  return out;
}

/** "cũ → mới" thành một dòng chữ, dùng khi cần xuất hoặc hiển thị gọn. */
export function changeLine(c: HistoryChange): string {
  return c.before === "" ? `${c.label}: ${c.after}` : `${c.label}: ${c.before} → ${c.after}`;
}
