import { DISK_MIN_FREE_GB, DISK_MIN_FREE_PCT, DISK_PCT_ONLY_BELOW_GB, MEM_MIN_AVAIL_MB } from "@/lib/zalo/alerts/rules";

/**
 * Phần tính toán thuần của thẻ "Máy chủ" ở Hệ thống > Cấu hình (docs/DECISIONS.md D198): định dạng dung lượng, xếp mức (ổn / cần để ý /
 * sắp hết), sổ mẫu theo ngày và tốc độ tăng. Không đụng hệ điều hành hay CSDL nên trang, phần đo và test dùng chung. Phần đo thật ở
 * capacity.ts, quét kho ảnh ở storage-scan.ts.
 */

export const KB = 1024;
export const MB = 1024 ** 2;
export const GB = 1024 ** 3;
const DAY_MS = 24 * 3600_000;

const vn = (n: number, digits: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** "58,4 GB", "350 MB", "12 KB", "0 B". Từ 10 trở lên thì bỏ số lẻ cho gọn; từ 1000 thì lên đơn vị lớn hơn (không viết "1.013 MB"). */
export function fmtBytes(bytes: number): string {
  const b = Math.max(0, bytes);
  const pick = (value: number, unit: string) => `${vn(value, value >= 10 ? 0 : 1)} ${unit}`;
  if (b >= 1000 * MB) return `${vn(b / GB, b / GB >= 100 ? 0 : 1)} GB`;
  if (b >= 1000 * KB) return pick(b / MB, "MB");
  if (b >= 1000) return pick(b / KB, "KB");
  return `${Math.round(b)} B`;
}

export const fmtCount = (n: number) => Math.round(n).toLocaleString("vi-VN");

/** "12 ngày 3 giờ", "5 giờ 20 phút", "8 phút", "40 giây". */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return h > 0 ? `${d} ngày ${h} giờ` : `${d} ngày`;
  if (h > 0) return m > 0 ? `${h} giờ ${m} phút` : `${h} giờ`;
  return m > 0 ? `${m} phút` : `${s} giây`;
}

export const pct = (part: number, total: number) => (total > 0 ? Math.min(100, Math.max(0, (part / total) * 100)) : 0);

/* ---------- Xếp mức ---------- */

export type Level = "ok" | "warn" | "danger";
export const LEVEL_LABEL: Record<Level, string> = { ok: "Ổn", warn: "Cần để ý", danger: "Sắp hết" };

/** Ổ đĩa: "sắp hết" đúng theo ngưỡng cảnh báo quản lý (D187) để hai nơi không nói khác nhau; "cần để ý" khi trống dưới 20%. */
export function diskLevel(freeBytes: number, totalBytes: number): Level {
  if (totalBytes <= 0) return "ok";
  const freePct = (freeBytes / totalBytes) * 100;
  const freeGb = freeBytes / GB;
  if (freeGb < DISK_MIN_FREE_GB || (freePct < DISK_MIN_FREE_PCT && freeGb < DISK_PCT_ONLY_BELOW_GB)) return "danger";
  return freePct < 20 ? "warn" : "ok";
}

/** RAM: "sắp hết" theo ngưỡng cảnh báo quản lý; "cần để ý" khi còn dùng được dưới 15%. */
export function memLevel(availBytes: number, totalBytes: number): Level {
  if (totalBytes <= 0) return "ok";
  if (availBytes / MB < MEM_MIN_AVAIL_MB) return "danger";
  return (availBytes / totalBytes) * 100 < 15 ? "warn" : "ok";
}

/** CPU theo phần trăm đang bận lúc đo: từ 70% là cần để ý, từ 90% là quá tải. */
export function cpuLevel(usagePct: number): Level {
  return usagePct >= 90 ? "danger" : usagePct >= 70 ? "warn" : "ok";
}

/* ---------- Sổ mẫu theo ngày và tốc độ tăng ---------- */

/** Một mẫu mỗi ngày (mẫu cuối cùng của ngày đó): ổ đĩa đã dùng, tổng ổ đĩa, dung lượng CSDL. */
export type CapacitySample = { day: string; at: number; diskUsed: number; diskTotal: number; dbBytes: number | null };
/** Giữ nửa năm: đủ nhìn xu hướng mà dòng cài đặt vẫn nhỏ (khoảng 15 KB). */
export const CAPACITY_LOG_MAX = 180;

/** Thêm một mẫu vào sổ: mẫu cùng ngày thì thay bằng mẫu mới, sổ xếp theo ngày và cắt bớt phần cũ nhất. */
export function addSample(log: readonly CapacitySample[], sample: CapacitySample): CapacitySample[] {
  return [...log.filter((s) => s.day !== sample.day), sample].sort((a, b) => a.day.localeCompare(b.day)).slice(-CAPACITY_LOG_MAX);
}

export type Growth = {
  /** số ngày thật giữa mẫu đầu và mẫu cuối của khoảng */
  spanDays: number;
  diskDelta: number;
  diskPerDay: number;
  /** null khi một trong hai mẫu không đo được CSDL */
  dbDelta: number | null;
  dbPerDay: number | null;
};

/**
 * Mức tăng trong `days` ngày gần nhất: so mẫu mới nhất với mẫu cũ nhất còn nằm trong khoảng đó. Cần hai mẫu cách nhau ít nhất nửa ngày,
 * chưa đủ thì trả null (hệ thống mới chạy, chưa có gì để so).
 */
export function growthOver(log: readonly CapacitySample[], days: number): Growth | null {
  if (log.length < 2) return null;
  const sorted = [...log].sort((a, b) => a.at - b.at);
  const last = sorted[sorted.length - 1];
  const first = sorted.find((s) => last.at - s.at <= days * DAY_MS + DAY_MS / 2);
  if (!first || first === last) return null;
  const spanDays = (last.at - first.at) / DAY_MS;
  if (spanDays < 0.5) return null;
  const diskDelta = last.diskUsed - first.diskUsed;
  const dbDelta = last.dbBytes !== null && first.dbBytes !== null ? last.dbBytes - first.dbBytes : null;
  return { spanDays, diskDelta, diskPerDay: diskDelta / spanDays, dbDelta, dbPerDay: dbDelta === null ? null : dbDelta / spanDays };
}

/** Với tốc độ tăng này thì còn bao nhiêu ngày nữa ổ đĩa đầy. Không tăng (hoặc đang giảm) thì null. */
export function daysUntilFull(freeBytes: number, perDay: number): number | null {
  if (!(perDay > 0)) return null;
  return Math.max(0, Math.floor(freeBytes / perDay));
}

/** "+1,2 GB", "-300 MB", "không đổi". */
export function fmtDelta(bytes: number): string {
  if (Math.abs(bytes) < KB) return "không đổi";
  return `${bytes > 0 ? "+" : "-"}${fmtBytes(Math.abs(bytes))}`;
}

/* ---------- Kho ảnh ---------- */

/** Thư mục gốc của một key trong kho ảnh ("mockups/abc/x.webp" → "mockups"); file nằm ngay gốc thì gom vào "(gốc)". */
export function topFolder(key: string): string {
  const i = key.indexOf("/");
  return i > 0 ? key.slice(0, i) : "(gốc)";
}

export type SizeGroup = { name: string; files: number; bytes: number };

/** Xếp các nhóm từ nặng tới nhẹ; quá `max` nhóm thì phần còn lại gộp thành "Khác". */
export function topGroups(groups: readonly SizeGroup[], max: number): SizeGroup[] {
  const sorted = [...groups].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1);
  return [...sorted.slice(0, max - 1), { name: `Khác (${rest.length} mục)`, files: rest.reduce((n, g) => n + g.files, 0), bytes: rest.reduce((n, g) => n + g.bytes, 0) }];
}
