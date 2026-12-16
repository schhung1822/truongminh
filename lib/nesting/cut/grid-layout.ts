import type { CutPlacement, CutSheet, CutSheetSpec, Ring } from "./types";

/**
 * Cách xếp "hàng lối" như người xếp tay: mỗi hình tính theo khung chữ nhật bao ngoài đường cắt, xếp thành dải ngang
 * (hoặc lấp kín tấm đầu tiên bằng các hàng). Dùng làm mốc so sánh với máy xếp theo viền thật.
 */

export type GridLogo = { rings: Ring[]; qty: number; areaMm2: number };
export type GridResult = {
  sheets: CutSheet[];
  /** số hình không xếp được (quá to so với tấm) */
  unplaced: number;
  /** chỉ số logo quá to so với tấm */
  tooBig: number[];
};

type Orient = { deg: number; x0: number; y0: number; w: number; h: number };

function orientations(rings: Ring[], degs: number[], Wu: number, Hu: number): Orient[] {
  const E = 1e-6;
  return degs
    .map((deg) => {
      const th = (deg * Math.PI) / 180;
      const c = Math.cos(th);
      const s = Math.sin(th);
      let x0 = 1e9;
      let y0 = 1e9;
      let x1 = -1e9;
      let y1 = -1e9;
      for (const r of rings) {
        for (const [x, y] of r) {
          const X = x * c - y * s;
          const Y = x * s + y * c;
          if (X < x0) x0 = X;
          if (X > x1) x1 = X;
          if (Y < y0) y0 = Y;
          if (Y > y1) y1 = Y;
        }
      }
      return { deg, x0, y0, w: x1 - x0, h: y1 - y0 };
    })
    .filter((o) => o.w <= Wu + E && o.h <= Hu + E);
}

export function gridLayout(logos: GridLogo[], spec: CutSheetSpec, o: { fill: boolean; rotate: boolean }): GridResult {
  const g = spec.gapMm;
  const m = spec.marginMm;
  const Wu = spec.widthMm - 2 * m;
  const Hu = spec.heightMm - 2 * m;
  const E = 1e-6;
  const degs = o.rotate ? [0, 90] : [0];
  const ori = logos.map((L) => orientations(L.rings, degs, Wu, Hu));
  const tooBig = logos.map((_, i) => i).filter((i) => !ori[i].length);
  const unplaced = tooBig.reduce((a, i) => a + logos[i].qty, 0);
  const mk = (li: number, ob: Orient, x: number, y: number, extra: boolean): CutPlacement => ({ logo: li, deg: ob.deg, tx: m + x - ob.x0, ty: m + y - ob.y0, extra });

  if (o.fill) {
    const P: CutPlacement[] = [];
    const ord = logos
      .map((_, i) => i)
      .filter((i) => ori[i].length)
      .sort((a, b) => logos[b].areaMm2 - logos[a].areaMm2);
    let y = 0;
    let k = 0;
    let miss = 0;
    while (ord.length && miss < ord.length) {
      const li = ord[k++ % ord.length];
      let bo: Orient | null = null;
      let bs = -1;
      for (const ob of ori[li]) {
        if (y + ob.h > Hu + E) continue;
        const c = Math.floor((Wu + g + E) / (ob.w + g));
        const sc = c / (ob.h + g);
        if (c > 0 && sc > bs) {
          bs = sc;
          bo = ob;
        }
      }
      if (!bo) {
        miss++;
        continue;
      }
      miss = 0;
      const c = Math.floor((Wu + g + E) / (bo.w + g));
      for (let i = 0; i < c; i++) P.push(mk(li, bo, i * (bo.w + g), y, true));
      y += bo.h + g;
    }
    return { sheets: [{ placements: P }], unplaced: 0, tooBig };
  }

  type Shelf = { y: number; h: number; x: number };
  type Pack = { used: number; sv: Shelf[]; P: CutPlacement[] };
  const strat = (pick: (os: Orient[]) => Orient) => {
    const items: [number, Orient][] = [];
    logos.forEach((L, i) => {
      if (!ori[i].length) return;
      const ob = pick(ori[i]);
      for (let q = 0; q < L.qty; q++) items.push([i, ob]);
    });
    items.sort((a, b) => b[1].h - a[1].h);
    const sheets: Pack[] = [];
    for (const [li, ob] of items) {
      let done = false;
      for (const sh of sheets) {
        for (const f of sh.sv) {
          if (ob.h <= f.h + E && f.x + ob.w <= Wu + E) {
            sh.P.push(mk(li, ob, f.x, f.y, false));
            f.x += ob.w + g;
            done = true;
            break;
          }
        }
        if (!done && sh.used + ob.h <= Hu + E) {
          sh.sv.push({ y: sh.used, h: ob.h, x: ob.w + g });
          sh.P.push(mk(li, ob, 0, sh.used, false));
          sh.used += ob.h + g;
          done = true;
        }
        if (done) break;
      }
      if (!done) sheets.push({ used: ob.h + g, sv: [{ y: 0, h: ob.h, x: ob.w + g }], P: [mk(li, ob, 0, 0, false)] });
    }
    return { sheets, score: sheets.length * 1e6 + (sheets.length ? sheets[sheets.length - 1].used : 0) };
  };
  let best = strat((os) => os[0]);
  if (degs.length > 1) {
    for (const f of [(os: Orient[]) => os.reduce((a, ob) => (ob.h < a.h ? ob : a)), (os: Orient[]) => os.reduce((a, ob) => (ob.h > a.h ? ob : a))]) {
      const b = strat(f);
      if (b.score < best.score) best = b;
    }
  }
  return { sheets: best.sheets.map((x) => ({ placements: x.P })), unplaced, tooBig };
}
