import { buildCutline, CutlineError, CUTLINE_DEFAULTS } from "./cutline";
import { gridLayout } from "./grid-layout";
import { ringsArea } from "./layout";
import { solveCutNest, type SolveOutput } from "./solve";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

/**
 * Bài toán của trang "Xếp hình decal": dựng đường cắt cho từng logo rồi xếp hình, ngay trong trình duyệt (không tốn máy chủ).
 * Luồng tin nhắn: trình duyệt gửi MỘT WebJob; worker trả lần lượt cutlines -> grid -> (best, tick)... -> done.
 * Dừng sớm: trình duyệt gọi terminate() và dùng kết quả "best" cuối cùng.
 * Bộ xếp chạy đồng bộ nên worker không nhận được lệnh dừng giữa chừng: muốn đổi bài toán thì terminate() rồi tạo worker mới.
 * File này thuần (không đụng `self`) để test được; phần gắn vào Web Worker nằm ở worker-web.ts.
 */

export type WebCutline = { rings: Ring[]; areaMm2: number; perimeterMm: number; warnings: string[]; bgMode: "alpha" | "color" };

/** Một logo của bài toán: hoặc ảnh để dựng đường cắt, hoặc đường cắt đã dựng từ lần trước (khỏi dựng lại). */
export type WebJobLogo = { qty: number } & (
  | { rgba: Uint8ClampedArray; iw: number; ih: number; widthMm: number; heightMm: number }
  | { cutline: WebCutline }
);

export type WebJob = {
  logos: WebJobLogo[];
  /** thông số dựng đường cắt; chỉ cần khi có logo đưa vào dạng ảnh */
  cutline?: { offsetMm: number; bridgeMm: number; gapMm: number; tolerance: number };
  spec: CutSheetSpec;
  cellMm: number;
  anglesDeg: number[];
  fill: boolean;
  budgetMs: number;
  /** hạt giống ngẫu nhiên: mỗi lần chạy một hạt khác thì mới tìm ra cách xếp khác */
  seed?: number;
  /** thứ tự xếp của lần chạy trước, để tìm tiếp từ đó */
  order?: number[] | null;
  /** chỉ chạy bộ xếp (đã có đường cắt): không trả đường cắt, không tính mốc hàng lối */
  engineOnly?: boolean;
};

export type WebReply =
  | { kind: "cutlines"; cutlines: WebCutline[] }
  | { kind: "grid"; sheets: CutSheet[]; unplaced: number; tooBig: number[] }
  | { kind: "best"; out: SolveOutput }
  | { kind: "tick"; tries: number; elapsedMs: number }
  | { kind: "done"; out: SolveOutput }
  | { kind: "error"; error: string; logo?: number };

/** Giải một bài toán và báo kết quả qua `post`. Chạy đồng bộ, tốn CPU: chỉ gọi trong worker (hoặc trong test). */
export function runWebJob(job: WebJob, post: (m: WebReply) => void): void {
  try {
    const cutlines: WebCutline[] = [];
    for (let i = 0; i < job.logos.length; i++) {
      const L = job.logos[i];
      if ("cutline" in L) {
        cutlines.push(L.cutline);
        continue;
      }
      try {
        const c = buildCutline(L.rgba, L.iw, L.ih, { widthMm: L.widthMm, heightMm: L.heightMm, ...(job.cutline ?? CUTLINE_DEFAULTS) });
        cutlines.push({ rings: c.rings, areaMm2: c.areaMm2, perimeterMm: c.perimeterMm, warnings: c.warnings, bgMode: c.bgMode });
      } catch (err) {
        if (err instanceof CutlineError) return post({ kind: "error", error: err.message, logo: i });
        throw err;
      }
    }

    if (!job.engineOnly) {
      post({ kind: "cutlines", cutlines });
      // mốc so sánh: xếp hàng lối như người xếp tay
      const g = gridLayout(
        cutlines.map((c, i) => ({ rings: c.rings, qty: job.logos[i].qty, areaMm2: ringsArea(c.rings) })),
        job.spec,
        { fill: job.fill, rotate: job.anglesDeg.length > 1 },
      );
      post({ kind: "grid", sheets: g.sheets, unplaced: g.unplaced, tooBig: g.tooBig });
    }

    let lastTick = 0;
    const out = solveCutNest(
      {
        logos: cutlines.map((c, i) => ({ rings: c.rings, qty: job.logos[i].qty })),
        spec: job.spec,
        cellMm: job.cellMm,
        anglesDeg: job.anglesDeg,
        fill: job.fill,
        budgetMs: job.budgetMs,
        seed: job.seed,
        order: job.order,
      },
      {
        onBest: (partial) => post({ kind: "best", out: partial }),
        onTick: (tries, elapsedMs) => {
          if (elapsedMs - lastTick >= 250) {
            lastTick = elapsedMs;
            post({ kind: "tick", tries, elapsedMs });
          }
        },
      },
    );
    post({ kind: "done", out });
  } catch (err) {
    post({ kind: "error", error: err instanceof Error ? err.message : String(err) });
  }
}
