import { D, isPos, PricingError } from "./decimal";
import {
  QUOTE_DEFAULTS,
  type ComplexityLevel,
  type ComplexityTable,
  type PriceStatus,
  type Process,
  type ProcessTime,
  type QuoteConfig,
  type SizeClass,
  type TimeSource,
} from "./types";

/**
 * Thời gian máy: báo giá ngay, không chờ file thiết kế (mục 5 của tài liệu). Thuần.
 *
 * Giây/cái của mỗi công đoạn lấy lần lượt từ:
 *   1. số đo cho chính báo giá này (đo nhanh, file thiết kế, sản xuất)  → giá CHỐT
 *   2. lịch sử: cùng logo, cùng công đoạn, kích thước lệch <= 2 mm mỗi chiều, lần đo mới nhất → giá CHỐT
 *   3. bảng mức phức tạp theo mức sale chọn → giá TẠM TÍNH
 *   4. ô bảng để trống → CHỜ ĐO (không ra đơn giá)
 */

/** Logo nếu cả hai cạnh <= ngưỡng (đúng bằng ngưỡng vẫn là logo), ngược lại là hình to. */
export function sizeClassOf(widthMm: number, heightMm: number, maxMm: number): SizeClass {
  if (!isPos(widthMm) || !isPos(heightMm)) throw new PricingError("Kích thước logo phải là số lớn hơn 0.");
  return widthMm <= maxMm && heightMm <= maxMm ? "LOGO" : "HINH_TO";
}

/** Một lần đo đã lưu (dòng của bảng thời gian máy thực tế). */
export type TimeHistoryEntry = {
  logoId: string;
  process: Process;
  widthMm: number;
  heightMm: number;
  secPerPiece: number;
  /** thời điểm đo (mili giây); lần mới nhất được dùng */
  measuredAt: number;
};

/** Lần đo mới nhất của cùng logo, cùng công đoạn, kích thước lệch không quá dung sai ở mỗi chiều. */
export function pickHistory(
  entries: readonly TimeHistoryEntry[],
  q: { logoId: string | null | undefined; process: Process; widthMm: number; heightMm: number; toleranceMm?: number },
): TimeHistoryEntry | null {
  if (!q.logoId) return null;
  const tol = q.toleranceMm ?? QUOTE_DEFAULTS.historySizeToleranceMm;
  let best: TimeHistoryEntry | null = null;
  for (const e of entries) {
    if (e.logoId !== q.logoId || e.process !== q.process || !isPos(e.secPerPiece)) continue;
    if (Math.abs(e.widthMm - q.widthMm) > tol + 1e-9 || Math.abs(e.heightMm - q.heightMm) > tol + 1e-9) continue;
    if (!best || e.measuredAt > best.measuredAt) best = e;
  }
  return best;
}

export type TimeQuery = {
  process: Process;
  sizeClass: SizeClass;
  complexity: ComplexityLevel;
  table: ComplexityTable;
  /** giây/cái đã đo cho chính báo giá này */
  measured?: Partial<Record<Process, number | null>>;
  history?: readonly TimeHistoryEntry[];
  logoId?: string | null;
  widthMm: number;
  heightMm: number;
};

/** Giây/cái và nguồn của một công đoạn. Cả hai null nghĩa là chờ đo. */
export function resolveProcessTime(q: TimeQuery): { secPerPiece: number | null; source: TimeSource | null } {
  const own = q.measured?.[q.process];
  if (own !== null && own !== undefined) {
    if (!isPos(own)) throw new PricingError("Giây/cái đã đo phải là số lớn hơn 0.");
    return { secPerPiece: own, source: "MEASURED" };
  }
  const past = pickHistory(q.history ?? [], { logoId: q.logoId, process: q.process, widthMm: q.widthMm, heightMm: q.heightMm });
  if (past) return { secPerPiece: past.secPerPiece, source: "HISTORY" };
  const cell = q.table[q.process]?.[q.sizeClass]?.[q.complexity];
  if (isPos(cell)) return { secPerPiece: cell, source: "TABLE" };
  return { secPerPiece: null, source: null };
}

/** Trạng thái giá theo nguồn thời gian. Vật liệu không có công đoạn nào thì luôn là chốt. */
export function priceStatusOf(processes: readonly Pick<ProcessTime, "secPerPiece" | "source">[]): Extract<PriceStatus, "TAM_TINH" | "CHOT" | "CHO_DO"> {
  if (processes.some((p) => p.secPerPiece === null)) return "CHO_DO";
  if (processes.some((p) => p.source === "TABLE")) return "TAM_TINH";
  return "CHOT";
}

/**
 * Có cần tự tạo yêu cầu đo không (mục 5.3): có công đoạn chờ đo, hoặc giá còn lấy từ bảng mức mà là hình to hay mức rất phức tạp.
 * Đã có số đo hoặc lịch sử cho mọi công đoạn thì không cần đo lại.
 */
export function measureNeed(processes: readonly Pick<ProcessTime, "secPerPiece" | "source">[], sizeClass: SizeClass, complexity: ComplexityLevel): { needed: boolean; reason: string | null } {
  if (processes.some((p) => p.secPerPiece === null)) return { needed: true, reason: "Chưa có thời gian máy cho công đoạn, phải đo mới ra giá." };
  if (!processes.some((p) => p.source === "TABLE")) return { needed: false, reason: null };
  if (sizeClass === "HINH_TO") return { needed: true, reason: "Hình to luôn phải đo thời gian máy." };
  if (complexity === "RAT_PHUC_TAP") return { needed: true, reason: "Mức rất phức tạp cần đo để có giá chốt." };
  return { needed: false, reason: null };
}

/** Giây/cái từ một lần đo: tổng giây chia số cái. Số cái bằng 0 là lỗi, không ra 0. */
export function secPerPieceFromMeasure(totalSeconds: number, pieces: number): number {
  if (!Number.isInteger(pieces) || pieces < 1) throw new PricingError("Số cái đã đo phải là số nguyên lớn hơn 0.");
  if (!isPos(totalSeconds)) throw new PricingError("Tổng số giây phải là số lớn hơn 0.");
  return new D(totalSeconds).div(pieces).toNumber();
}

/* ---------- Hạn xử lý yêu cầu đo: 30 phút trong giờ làm ---------- */

const VN_OFFSET_MS = 7 * 3600_000; // Việt Nam không đổi giờ mùa
const DAY_MS = 86_400_000;

export type WorkHours = Pick<QuoteConfig, "workStartMinute" | "workEndMinute" | "workDays" | "measureDeadlineMinutes">;

/**
 * Hạn xử lý = thời điểm tạo + số phút hạn, chỉ đếm trong giờ làm (giờ Việt Nam). Tạo ngoài giờ thì đếm từ đầu ca kế tiếp.
 * Cấu hình giờ làm hỏng (không có ngày làm, giờ kết thúc không sau giờ bắt đầu) thì cộng thẳng số phút hạn.
 */
export function measureDueAt(createdAt: Date, w: WorkHours): Date {
  const need = Math.max(0, w.measureDeadlineMinutes) * 60_000;
  const days = new Set(w.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  const start = w.workStartMinute * 60_000;
  const end = w.workEndMinute * 60_000;
  if (days.size === 0 || !(end > start) || start < 0 || end > DAY_MS) return new Date(createdAt.getTime() + need);

  // làm việc trên trục "giờ địa phương": cộng lệch múi giờ rồi coi như UTC
  let cursor = createdAt.getTime() + VN_OFFSET_MS;
  let remaining = need;
  for (let guard = 0; guard < 400; guard++) {
    const dayStart = Math.floor(cursor / DAY_MS) * DAY_MS;
    const weekday = new Date(dayStart).getUTCDay();
    const open = dayStart + start;
    const close = dayStart + end;
    if (days.has(weekday) && cursor < close) {
      if (cursor < open) cursor = open;
      const available = close - cursor;
      if (remaining <= available) return new Date(cursor + remaining - VN_OFFSET_MS);
      remaining -= available;
    }
    cursor = dayStart + DAY_MS; // sang 0:00 ngày kế tiếp
  }
  return new Date(createdAt.getTime() + need);
}

/* ---------- Hiệu chỉnh bảng mức phức tạp (mục 5.5) ---------- */

export function median(values: readonly number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Một số đo dùng để hiệu chỉnh: thuộc ô nào của bảng và giây/cái thật. */
export type CellSample = { process: Process; sizeClass: SizeClass; complexity: ComplexityLevel; secPerPiece: number };

export type CellReport = {
  process: Process;
  sizeClass: SizeClass;
  complexity: ComplexityLevel;
  /** số lần đo của ô */
  n: number;
  /** giây/cái đang dùng trong bảng (null = ô trống) */
  current: number | null;
  /** trung vị giây/cái thật */
  median: number | null;
  /** sai số của bảng so với trung vị thật: (bảng - thật) / thật x 100; null khi thiếu một trong hai */
  errorPct: number | null;
};

/** Báo cáo từng ô của bảng mức phức tạp: trung vị giây/cái thật và sai số của số đang dùng. Chỉ trả các ô có số đo hoặc có số trong bảng. */
export function complexityReport(samples: readonly CellSample[], table: ComplexityTable, cells: readonly Pick<CellReport, "process" | "sizeClass" | "complexity">[]): CellReport[] {
  return cells.map((c) => {
    const values = samples.filter((s) => s.process === c.process && s.sizeClass === c.sizeClass && s.complexity === c.complexity && isPos(s.secPerPiece)).map((s) => s.secPerPiece);
    const med = median(values);
    const raw = table[c.process]?.[c.sizeClass]?.[c.complexity];
    const current = isPos(raw) ? raw : null;
    const errorPct = med !== null && med > 0 && current !== null ? new D(current).minus(med).div(med).times(100).toDecimalPlaces(2).toNumber() : null;
    return { ...c, n: values.length, current, median: med, errorPct };
  });
}
