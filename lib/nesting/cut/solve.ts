import { runNest, type NestOutcome } from "./engine";
import { nestJobOf, prepareNest, sheetsFromOutcome, verifyCutLayout, type NestPrep } from "./layout";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

/**
 * Một lần giải bài toán xếp hình từ đầu tới cuối: đường cắt -> lưới ô -> bộ máy -> vị trí mm -> kiểm tra lại bằng hình học thật.
 * Đầu vào và đầu ra là dữ liệu thuần (JSON được) nên gửi qua worker được: worker_threads ở máy chủ, Web Worker ở trình duyệt.
 */

export type SolveInput = {
  logos: { rings: Ring[]; qty: number }[];
  spec: CutSheetSpec;
  /** cỡ ô lưới (mm): 0,5 kín hơn, 1 nhanh hơn */
  cellMm: number;
  anglesDeg: number[];
  /** lấp đầy tấm đầu tiên (đếm số con mỗi tấm) thay vì xếp đúng số lượng */
  fill: boolean;
  budgetMs: number;
  /** đủ số phương án này thì dừng dù còn thời gian, để kết quả lặp lại được */
  maxTries?: number;
  seed?: number;
  order?: number[] | null;
};

export type SolveBound = { kind: "fill"; count: number } | { kind: "qty"; sheets: number };

export type SolveOutput = {
  sheets: CutSheet[];
  /** số hình chưa xếp được */
  unplaced: number;
  /** logo quá to so với tấm */
  tooBig: boolean[];
  order: number[];
  tries: number;
  elapsedMs: number;
  /** số hình trên một ô lưới của mẫu lặp dày nhất đã tìm thấy (chỉ khi một loại logo) */
  latticeDensity: number | null;
  /** trần lý thuyết: không thể hơn nếu các hình khít tuyệt đối */
  bound: SolveBound | null;
  /** khác null nghĩa là kết quả không qua được phép kiểm tra lại (đừng dùng) */
  verifyError: string | null;
};

export type SolveHooks = {
  onBest?: (partial: SolveOutput) => void;
  onLattice?: (density: number) => void;
  onTick?: (tries: number, elapsedMs: number) => void;
  shouldStop?: () => boolean;
};

function boundOf(prep: NestPrep, spec: CutSheetSpec, input: SolveInput): SolveBound | null {
  const gap = Math.max(spec.gapMm, 0.5);
  const ua = (spec.widthMm - 2 * spec.marginMm + gap) * (spec.heightMm - 2 * spec.marginMm + gap);
  if (!(ua > 0)) return null;
  const areaOf = (li: number) => Math.min(...prep.ras[li].map((r) => r.full)) * prep.cellMm * prep.cellMm;
  if (input.fill) return input.logos.length === 1 && areaOf(0) > 0 ? { kind: "fill", count: Math.floor(ua / areaOf(0)) } : null;
  const need = input.logos.reduce((s, L, i) => s + L.qty * areaOf(i), 0);
  return { kind: "qty", sheets: need / ua };
}

export function solveCutNest(input: SolveInput, hooks: SolveHooks = {}): SolveOutput {
  const prep = prepareNest(
    input.logos.map((l) => l.rings),
    input.spec,
    { cellMm: input.cellMm, anglesDeg: input.anglesDeg },
  );
  const bound = boundOf(prep, input.spec, input);
  const toOut = (o: Pick<NestOutcome, "pl" | "n" | "un" | "tb" | "order" | "tries" | "elapsedMs">, latticeDensity: number | null, verify: boolean): SolveOutput => {
    const sheets = sheetsFromOutcome(o.pl, o.n, prep);
    const verifyError = verify ? verifyCutLayout(input.spec, sheets, (li) => input.logos[li].rings) : null;
    return { sheets, unplaced: o.un, tooBig: o.tb, order: o.order, tries: o.tries, elapsedMs: o.elapsedMs, latticeDensity, bound, verifyError };
  };
  let density: number | null = null;
  const out = runNest(
    nestJobOf(prep, {
      qty: input.logos.map((l) => l.qty),
      fill: input.fill,
      budgetMs: input.budgetMs,
      maxTries: input.maxTries,
      seed: input.seed,
      order: input.order,
      onBest: hooks.onBest ? (p) => hooks.onBest!(toOut(p, density, false)) : undefined,
      onLattice: (d) => {
        density = d;
        hooks.onLattice?.(d);
      },
      onTick: hooks.onTick,
      shouldStop: hooks.shouldStop,
    }),
  );
  return toOut(out, out.latticeDensity, true);
}
