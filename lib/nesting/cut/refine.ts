import { sheetBottom } from "./layout";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

/**
 * Tối ưu thêm trên kết quả đã có (thuần, có test): chấm điểm một cách xếp và tách bài toán con để xếp lại RIÊNG từng tấm.
 * Điểm chấm giống bộ máy xếp: ít hình chưa xếp nhất, rồi ít tấm nhất, rồi tấm cuối thấp nhất (chừa dải vật liệu liền để dùng lại);
 * riêng chế độ lấp đầy thì nhiều hình nhất. Điểm CÀNG NHỎ CÀNG TỐT.
 */

type RingsOf = (logo: number) => Ring[];

/** So được giữa các kết quả cùng một bài toán (cùng khổ tấm, cùng logo). */
export function layoutScore(sheets: CutSheet[], unplaced: number, fill: boolean, ringsOf: RingsOf): number {
  const n = sheets.length;
  const last = n > 0 ? sheetBottom(sheets[n - 1], ringsOf) : 0;
  if (fill) return -sheets.reduce((s, x) => s + x.placements.length, 0) * 1e7 + last;
  return unplaced * 1e12 + n * 1e8 + last;
}

/** Số tấm quy đổi, ví dụ 1,6 = một tấm đầy và 60% tấm thứ hai (tính theo chiều cao đã dùng). null nếu chưa có tấm nào. */
export function sheetEquivalent(sheets: CutSheet[], spec: CutSheetSpec, ringsOf: RingsOf): number | null {
  if (sheets.length === 0) return null;
  const bottom = sheetBottom(sheets[sheets.length - 1], ringsOf);
  return sheets.length - 1 + Math.min(1, Math.max(0, (bottom + spec.marginMm) / spec.heightMm));
}

/** Bài toán con: xếp lại các hình đang nằm trên MỘT tấm. `logos` là chỉ số logo gốc; `qty` cùng thứ tự. */
export type SheetJob = { logos: number[]; qty: number[]; fill: boolean };

/**
 * Bài toán con của tấm `index`. `fill` là chế độ lấp đầy của cả lô: chỉ tấm đầu tiên được lấp đầy, và số lượng chỉ tính
 * các hình đúng yêu cầu (bản sao thêm do lấp đầy sẽ được xếp lại cho tới khi hết chỗ). null nếu tấm không có hình nào.
 */
export function sheetJobOf(sheets: CutSheet[], index: number, fill: boolean): SheetJob | null {
  const sheet = sheets[index];
  if (!sheet) return null;
  const filling = fill && index === 0;
  const counts = new Map<number, number>();
  for (const p of sheet.placements) {
    if (filling && p.extra) {
      if (!counts.has(p.logo)) counts.set(p.logo, 0);
      continue;
    }
    counts.set(p.logo, (counts.get(p.logo) ?? 0) + 1);
  }
  const logos = [...counts.keys()].sort((a, b) => a - b);
  if (logos.length === 0) return null;
  return { logos, qty: logos.map((li) => counts.get(li) ?? 0), fill: filling };
}

/** Thay tấm `index` bằng kết quả của bài toán con (đổi chỉ số logo con về chỉ số gốc); các tấm khác giữ nguyên. */
export function placeSheetResult(sheets: CutSheet[], index: number, sub: CutSheet, logos: number[]): CutSheet[] {
  return sheets.map((s, i) => (i === index ? { placements: sub.placements.map((p) => ({ ...p, logo: logos[p.logo] })) } : s));
}
