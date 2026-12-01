import { findMissing } from "@/lib/quoting/missing";
import {
  COMPLEXITY_LEVELS,
  PROCESS_LABEL,
  SIZE_CLASSES,
  SIZE_CLASS_LABEL,
  type ComplexityTable,
  type MachineParams,
  type MaterialStock,
  type MinuteRates,
  type MissingParam,
  type Process,
  type QuoteConfig,
} from "@/lib/quoting/types";
import { rollWidthText } from "@/lib/quoting/roll";
import { groupDigits } from "./format";

/**
 * Kiểm tra "đã đủ thông số để báo giá chưa" cho trang Tình trạng thông số và cột Còn thiếu của bảng vật liệu. Thuần, có test.
 * Dùng findMissing của lib/quoting để luôn khớp với bộ tính giá; các hàm dưới chỉ lọc kết quả theo phạm vi.
 */

/** Thông số còn thiếu của VẬT LIỆU: tấm (rộng, cao, giá tấm) hoặc cuộn (khổ, giá 1 mét), và công đoạn. */
export function materialMissing(stock: MaterialStock, config: QuoteConfig): MissingParam[] {
  return findMissing({ material: stock, config, rates: {}, sizeClass: null, quantities: [1] }).filter((m) => m.scope === "material");
}

/** Mã thiếu gọn để lọc và hiển thị: "rollPrice:450" → "rollPrice". */
export const missingKind = (code: string): string => code.split(":")[0];

/** Nhãn ngắn của thông số vật liệu còn thiếu (hiện trong bảng). */
export const MATERIAL_MISSING_SHORT: Record<string, string> = {
  stockWidthMm: "rộng tấm",
  stockHeightMm: "cao tấm",
  stockPrice: "giá tấm",
  rollWidths: "khổ cuộn",
  rollPrice: "giá 1 mét",
  processes: "công đoạn",
};

/** Mã thiếu dùng để lọc bảng vật liệu (thứ tự hiển thị trong ô chọn). */
export const MATERIAL_MISSING_CODES = ["stockWidthMm", "stockHeightMm", "stockPrice", "rollWidths", "rollPrice", "processes"] as const;

/* ---------- Thông số máy (không còn ảnh hưởng giá từ D135, giữ để báo cáo) ---------- */

export type MachineMissing = { code: string; label: string };

const MACHINE_REQUIRED: [keyof MachineParams, string][] = [
  ["cutSpeedMmPerSec", "Tốc độ cắt (mm/giây)"],
  ["setupMinutesPerJob", "Thời gian cài đặt mỗi đơn (phút)"],
  ["sheetChangeMinutes", "Thời gian đổi tấm (phút)"],
  ["machineCostPerHour", "Chi phí máy mỗi giờ"],
  ["laborSecondsPerPiece", "Công mỗi sản phẩm (giây)"],
  ["laborCostPerHour", "Chi phí công mỗi giờ"],
  ["engraveSpeedMm2PerSec", "Tốc độ khắc (mm2/giây)"],
];

/** Ô còn trống của dòng thông số máy. Có mã "machine" nghĩa là chưa có dòng nào cho công nghệ đó. Vật tư theo m2 là tùy chọn. */
export function machineMissing(technique: string, profile: MachineParams | null): MachineMissing[] {
  if (!profile) return [{ code: "machine", label: `Thông số máy cho công nghệ "${technique}"` }];
  return MACHINE_REQUIRED.filter(([key]) => profile[key] === null || profile[key] === undefined).map(([code, label]) => ({ code, label }));
}

/** ok: đủ. partial: chỉ thiếu tốc độ khắc. missing: còn ô trống khác. none: chưa có dòng thông số máy nào. */
export type MachineState = "ok" | "partial" | "missing" | "none";

export function machineState(missing: MachineMissing[]): MachineState {
  if (missing.length === 0) return "ok";
  if (missing.some((m) => m.code === "machine")) return "none";
  if (missing.every((m) => m.code === "engraveSpeedMm2PerSec")) return "partial";
  return "missing";
}

export const MACHINE_STATE_LABEL: Record<MachineState, string> = {
  ok: "Đủ",
  partial: "Thiếu tốc độ khắc",
  missing: "Còn ô trống",
  none: "Chưa có dữ liệu",
};

/* ---------- Cấu hình chung, đơn giá phút, bảng mức phức tạp ---------- */

/** ok: đủ. warn: tính được giá nhưng cần lưu ý. missing: thiếu thì chưa ra giá. */
export type CheckState = "ok" | "warn" | "missing";
export type ConfigCheck = { code: string; label: string; state: CheckState; detail: string };

const hhmm = (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;
const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Kiểm tra cấu hình chung. `sheetMaterials` = số vật liệu dạng tấm đang bật (chính sách tấm cuối chỉ bắt buộc khi có vật liệu tấm). */
export function configChecks(config: QuoteConfig, sheetMaterials: number): ConfigCheck[] {
  const out: ConfigCheck[] = [];
  out.push(
    config.roundTo === null
      ? { code: "roundTo", label: "Làm tròn đơn giá", state: "missing", detail: "Chưa đặt." }
      : { code: "roundTo", label: "Làm tròn đơn giá", state: "ok", detail: `Làm tròn lên tới ${groupDigits(config.roundTo)} đ` },
  );
  out.push(
    config.quantities.length === 0
      ? { code: "quantities", label: "Các mốc số lượng hiển thị", state: "missing", detail: "Chưa nhập mốc nào." }
      : { code: "quantities", label: "Các mốc số lượng hiển thị", state: "ok", detail: config.quantities.map((q) => groupDigits(q)).join(", ") },
  );
  if (config.lastSheetPolicy !== null) {
    out.push({ code: "lastSheetPolicy", label: "Chính sách tính tấm cuối", state: "ok", detail: config.lastSheetPolicy === "WHOLE_SHEET" ? "Tính cả tấm cuối" : "Tính theo phần dùng của tấm cuối" });
  } else if (sheetMaterials > 0) {
    out.push({ code: "lastSheetPolicy", label: "Chính sách tính tấm cuối", state: "missing", detail: `Chưa chọn; còn ${sheetMaterials} vật liệu dạng tấm cần mục này.` });
  } else {
    out.push({ code: "lastSheetPolicy", label: "Chính sách tính tấm cuối", state: "ok", detail: "Chưa chọn, nhưng không có vật liệu dạng tấm nào đang bật." });
  }
  out.push({ code: "margins", label: "Lề và khe mặc định", state: "ok", detail: `Lề ${groupDigits(config.defaultEdgeMarginMm)} mm, khe ${groupDigits(config.defaultGapMm)} mm` });
  out.push({ code: "sizeClass", label: "Ngưỡng logo", state: "ok", detail: `Cả hai cạnh không quá ${rollWidthText(config.sizeClassMaxMm)} là logo, lớn hơn là hình to` });
  out.push({ code: "tolerance", label: "Giữ giá đã gửi", state: "ok", detail: `Khi giá sau đo chênh không quá ±${groupDigits(config.priceTolerancePct)}%` });
  out.push({
    code: "deadline",
    label: "Hạn đo",
    state: "ok",
    detail: `${groupDigits(config.measureDeadlineMinutes)} phút trong giờ làm (${hhmm(config.workStartMinute)} đến ${hhmm(config.workEndMinute)}, ${config.workDays.map((d) => DAY_NAMES[d]).join(" ")})`,
  });
  out.push({ code: "machineArea", label: "Vùng làm việc của máy laser", state: "ok", detail: `${rollWidthText(config.machineWorkWidthMm).replace(" cm", "")} x ${rollWidthText(config.machineWorkHeightMm)} (khổ cuộn rộng hơn thì cảnh báo)` });
  out.push({ code: "commonWidths", label: "Khổ cuộn phổ biến", state: "ok", detail: config.commonRollWidthsMm.map((w) => rollWidthText(w)).join(", ") });
  out.push({ code: "adjustTiers", label: "% điều chỉnh theo số lượng", state: "ok", detail: config.adjustTiers.length === 0 ? "Không điều chỉnh (0%)" : `${config.adjustTiers.length} bậc` });
  return out;
}

/**
 * Kiểm tra đơn giá phút và bảng mức phức tạp cho các công đoạn mà vật liệu đang bật có dùng.
 * Thiếu đơn giá phút thì chưa ra giá. Ô bảng mức để trống không chặn: logo ở mức đó sẽ "chờ đo" cho tới khi thợ nhập số đo.
 */
export function rateChecks(rates: MinuteRates, table: ComplexityTable, processes: readonly Process[]): ConfigCheck[] {
  const out: ConfigCheck[] = [];
  for (const p of processes) {
    for (const s of SIZE_CLASSES) {
      const v = rates[p]?.[s];
      const label = `Đơn giá 1 phút: ${PROCESS_LABEL[p]}, nhóm ${SIZE_CLASS_LABEL[s]}`;
      out.push(v ? { code: `rate:${p}:${s}`, label, state: "ok", detail: `${groupDigits(v)} đ/phút` } : { code: `rate:${p}:${s}`, label, state: "missing", detail: "Chưa có." });
    }
    for (const s of SIZE_CLASSES) {
      const empty = COMPLEXITY_LEVELS.filter((l) => !table[p]?.[s]?.[l]).length;
      const label = `Bảng mức phức tạp: ${PROCESS_LABEL[p]}, nhóm ${SIZE_CLASS_LABEL[s]}`;
      out.push(
        empty === 0
          ? { code: `table:${p}:${s}`, label, state: "ok", detail: "Đủ 4 mức." }
          : { code: `table:${p}:${s}`, label, state: s === "HINH_TO" ? "ok" : "warn", detail: `${empty}/4 mức để trống: các báo giá ở mức đó phải chờ đo${s === "HINH_TO" ? " (hình to luôn đo)" : ""}.` },
      );
    }
  }
  return out;
}
