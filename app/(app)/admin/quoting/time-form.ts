import { isComplexityLevel, isMeasureSource, isProcess, PROCESS_LABEL, type ComplexityLevel, type MeasureSource, type Process } from "@/lib/quoting/types";
import { parseCmToMm, parseGrouped, parsePlain } from "./parse";

/**
 * Form nhập số đo thời gian máy (thuần, có test). Dùng ở Hàng chờ đo và trang Thời gian máy thực tế.
 * Thợ nhập TỔNG GIÂY và SỐ CÁI của từng công đoạn (thường nhân 10 cái); hệ thống tự chia ra giây/cái.
 */

export type MeasureRowRaw = { process: string; totalSeconds: string; pieces: string };
export type MeasureEntryInput = { process: Process; totalSeconds: number; pieces: number };

export const MAX_SECONDS = 1_000_000;
export const MAX_PIECES = 1_000_000;

/** Đọc một ô "tổng giây" và "số cái". Trả lỗi tiếng Việt kèm tên công đoạn. */
function readEntry(row: MeasureRowRaw): MeasureEntryInput | { error: string } {
  if (!isProcess(row.process)) return { error: "Công đoạn không hợp lệ." };
  const name = PROCESS_LABEL[row.process];
  const seconds = parsePlain(row.totalSeconds);
  if (seconds === null) return { error: `${name}: chưa nhập tổng số giây.` };
  if (seconds === "invalid") return { error: `${name}: tổng số giây không phải số hợp lệ.` };
  if (seconds <= 0) return { error: `${name}: tổng số giây phải lớn hơn 0.` };
  if (seconds > MAX_SECONDS) return { error: `${name}: tổng số giây quá lớn.` };
  const pieces = parseGrouped(row.pieces);
  if (pieces === null) return { error: `${name}: chưa nhập số cái.` };
  if (pieces === "invalid" || !Number.isInteger(pieces) || pieces < 1) return { error: `${name}: số cái phải là số nguyên lớn hơn 0.` };
  if (pieces > MAX_PIECES) return { error: `${name}: số cái quá lớn.` };
  return { process: row.process, totalSeconds: seconds, pieces };
}

/**
 * Các dòng của form → số đo. Dòng để trống cả hai ô bị bỏ qua (thợ chỉ đo một công đoạn); `requireAll` thì mọi dòng đều phải có.
 */
export function measureRowsToEntries(rows: MeasureRowRaw[], opts?: { requireAll?: boolean }): { ok: true; entries: MeasureEntryInput[] } | { error: string } {
  const entries: MeasureEntryInput[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const blank = row.totalSeconds.trim() === "" && row.pieces.trim() === "";
    if (blank && !opts?.requireAll) continue;
    const e = readEntry(row);
    if ("error" in e) return e;
    if (seen.has(e.process)) return { error: `${PROCESS_LABEL[e.process]} bị nhập hai lần.` };
    seen.add(e.process);
    entries.push(e);
  }
  if (entries.length === 0) return { error: "Chưa nhập số đo của công đoạn nào." };
  return { ok: true, entries };
}

/** Giây/cái xem trước ngay trên form (chỉ để hiển thị; máy chủ tự tính lại). null khi chưa đủ số. */
export function previewSecPerPiece(totalSeconds: string, pieces: string): number | null {
  const s = parsePlain(totalSeconds);
  const p = parseGrouped(pieces);
  if (typeof s !== "number" || typeof p !== "number" || s <= 0 || !Number.isInteger(p) || p < 1) return null;
  return Math.round((s / p) * 1000) / 1000;
}

/* ---------- Mẫu đo không gắn báo giá (dựng bảng mức phức tạp từ logo cũ) ---------- */

export type SampleRaw = { description: string; process: string; widthCm: string; heightCm: string; complexity: string; totalSeconds: string; pieces: string; source: string };

export type SampleInput = { description: string; process: Process; widthMm: number; heightMm: number; complexity: ComplexityLevel; totalSeconds: number; pieces: number; source: MeasureSource };

export const emptySampleRaw = (): SampleRaw => ({ description: "", process: "CUT", widthCm: "", heightCm: "", complexity: "VUA", totalSeconds: "", pieces: "10", source: "QUICK" });

export function sampleRawToInput(raw: SampleRaw): { ok: true; input: SampleInput } | { error: string } {
  const description = raw.description.trim();
  if (!description) return { error: "Vui lòng nhập mô tả (ví dụ tên logo hoặc tên file)." };
  if (description.length > 300) return { error: "Mô tả tối đa 300 ký tự." };
  if (!isComplexityLevel(raw.complexity)) return { error: "Vui lòng chọn mức phức tạp." };
  if (!isMeasureSource(raw.source)) return { error: "Nguồn số đo không hợp lệ." };
  const w = parseCmToMm(raw.widthCm);
  if (typeof w !== "number" || w <= 0) return { error: "Chiều rộng logo (cm) phải là số lớn hơn 0." };
  const h = parseCmToMm(raw.heightCm);
  if (typeof h !== "number" || h <= 0) return { error: "Chiều cao logo (cm) phải là số lớn hơn 0." };
  if (w > 100_000 || h > 100_000) return { error: "Kích thước logo quá lớn." };
  const e = readEntry({ process: raw.process, totalSeconds: raw.totalSeconds, pieces: raw.pieces });
  if ("error" in e) return e;
  return { ok: true, input: { description, process: e.process, widthMm: w, heightMm: h, complexity: raw.complexity, totalSeconds: e.totalSeconds, pieces: e.pieces, source: raw.source } };
}
