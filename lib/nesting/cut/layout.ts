import { shapesTooClose, type Polygon } from "../geometry";
import type { NestJob, RawPlacement } from "./engine";
import { rasterize } from "./raster";
import { boundsOfRings, ringArea, transformRings, type Box } from "./rings";
import type { CutPlacement, CutSheet, CutSheetSpec, RasterRot, Ring } from "./types";

/** Cầu nối giữa đường cắt (mm) và bộ máy lưới ô: chuẩn bị bài toán, đổi kết quả về mm, kiểm tra lại bằng hình học thật. */

/** Dải góc xoay đều nhau: `count` góc trong 360 độ (1 = không xoay, 2 = 0 và 180, 4 = mỗi 90, ...). */
export function anglesOf(count: number): number[] {
  const n = Math.max(1, Math.round(count));
  return [...Array(n)].map((_, i) => (i * 360) / n);
}

export type NestPrep = {
  W: number;
  H: number;
  mc: number;
  cellMm: number;
  ras: RasterRot[][];
};

/** Chuyển các logo (đường cắt) và khổ tấm sang lưới ô. Khe tối thiểu 0,5 mm để phép xếp luôn có đệm. */
export function prepareNest(logoRings: Ring[][], spec: CutSheetSpec, o: { cellMm: number; anglesDeg: number[] }): NestPrep {
  const gap = Math.max(spec.gapMm, 0.5);
  const cell = o.cellMm;
  return {
    W: Math.floor(spec.widthMm / cell),
    H: Math.floor(spec.heightMm / cell),
    mc: Math.ceil(Math.max(0, spec.marginMm - gap / 2) / cell),
    cellMm: cell,
    ras: logoRings.map((rings) => o.anglesDeg.map((a) => rasterize(rings, a, cell, gap))),
  };
}

export function nestJobOf(prep: NestPrep, o: Pick<NestJob, "qty" | "fill" | "budgetMs" | "maxTries" | "seed" | "order"> & Partial<NestJob>): NestJob {
  return { W: prep.W, H: prep.H, mc: prep.mc, logos: prep.ras, ...o };
}

/** Vị trí thô của bộ máy (đơn vị ô) -> vị trí theo mm, nhóm theo tấm. */
export function sheetsFromOutcome(pl: RawPlacement[], n: number, prep: NestPrep): CutSheet[] {
  const sheets: CutSheet[] = [...Array(n)].map(() => ({ placements: [] }));
  for (const [si, li, ri, gx, gy, ex] of pl) {
    const R = prep.ras[li][ri];
    sheets[si].placements.push({ logo: li, deg: R.deg, tx: gx * prep.cellMm - R.ox, ty: gy * prep.cellMm - R.oy, extra: ex === 1 });
  }
  return sheets;
}

/** Các đường cắt của một vị trí, đã đặt lên tấm. */
export function placedRings(p: CutPlacement, ringsOf: (logo: number) => Ring[]): Ring[] {
  return transformRings(ringsOf(p.logo), p.deg, p.tx, p.ty);
}

export function sheetRings(sheet: CutSheet, ringsOf: (logo: number) => Ring[]): Ring[] {
  return sheet.placements.flatMap((p) => placedRings(p, ringsOf));
}

/** Khung bao của một vị trí trên tấm. */
export function placedBox(p: CutPlacement, ringsOf: (logo: number) => Ring[]): Box {
  return boundsOfRings(placedRings(p, ringsOf)) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
}

/** Điểm thấp nhất (y lớn nhất) của mọi hình trên tấm; 0 nếu tấm trống. */
export function sheetBottom(sheet: CutSheet, ringsOf: (logo: number) => Ring[]): number {
  let b = 0;
  for (const r of sheetRings(sheet, ringsOf)) for (const [, y] of r) if (y > b) b = y;
  return b;
}

/** Diện tích các hình trên tấm (mm2), tính theo đường cắt. */
export function sheetArea(sheet: CutSheet, areaOf: (logo: number) => number): number {
  return sheet.placements.reduce((s, p) => s + areaOf(p.logo), 0);
}

/**
 * Kiểm tra lại bằng hình học thật (không dùng lưới ô): mọi hình nằm trong vùng lề và không hai hình nào chồng hoặc gần nhau hơn khe.
 * Trả về lời mô tả lỗi đầu tiên, hoặc null nếu hợp lệ.
 */
export function verifyCutLayout(spec: CutSheetSpec, sheets: CutSheet[], ringsOf: (logo: number) => Ring[]): string | null {
  const e = 1e-6;
  const gap = Math.max(spec.gapMm, 0.5);
  for (let si = 0; si < sheets.length; si++) {
    const items = sheets[si].placements.map((p) => {
      const rings = placedRings(p, ringsOf);
      return { rings, box: boundsOfRings(rings) as Box };
    });
    for (const it of items) {
      if (it.box.x0 < spec.marginMm - e || it.box.y0 < spec.marginMm - e || it.box.x1 > spec.widthMm - spec.marginMm + e || it.box.y1 > spec.heightMm - spec.marginMm + e) {
        return "Có hình vượt ra ngoài vùng dùng được của tấm.";
      }
    }
    const polys: (Polygon[] | null)[] = items.map(() => null);
    const asPolys = (i: number): Polygon[] => (polys[i] ??= items[i].rings.map((r) => r.map(([x, y]) => ({ x, y }))));
    const order = items.map((_, i) => i).sort((a, b) => items[a].box.x0 - items[b].box.x0);
    for (let a = 0; a < order.length; a++) {
      const A = items[order[a]];
      for (let b = a + 1; b < order.length; b++) {
        const B = items[order[b]];
        if (B.box.x0 >= A.box.x1 + gap) break; // đã xếp theo x0: các hình sau còn xa hơn
        if (B.box.y0 >= A.box.y1 + gap || A.box.y0 >= B.box.y1 + gap) continue;
        if (shapesTooClose(asPolys(order[a]), asPolys(order[b]), gap - 1e-6)) return "Có hai hình chồng nhau hoặc gần nhau hơn khoảng cách tối thiểu.";
      }
    }
  }
  return null;
}

/** Tổng diện tích các đường cắt của một logo (mm2). */
export const ringsArea = (rings: Ring[]): number => rings.reduce((s, r) => s + ringArea(r), 0);
