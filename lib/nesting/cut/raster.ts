import type { RasterRot, Ring } from "./types";

/**
 * Chuyển đường cắt (đã xoay) sang lưới ô để xếp, theo đúng cách của công cụ mẫu: hình được "phình" ra nửa khe (`gap`/2)
 * theo khoảng cách thật (hình tròn), rồi ô nào bị phần phình này chạm vào (diện tích dương) là bị chiếm.
 *
 * Vì sao an toàn: nếu hai hình cách nhau gần hơn `gap` thì hai vùng phình của chúng chồng lên nhau một mảnh có diện tích dương,
 * mảnh đó nằm trong một ô nào đó và ô ấy bị CẢ HAI hình đánh dấu. Vậy hai hình đặt ở hai vị trí lưới mà không chung ô nào
 * thì cách nhau ít nhất `gap` (kiểm lại bằng hình học thật ở verifyCutLayout, và có test trong cut.test.ts).
 *
 * Trước đây bước này đánh dấu ô chạm biên rồi nới tiếp theo khoảng cách giữa các ô vuông, nên mỗi hình dư tới cỡ một ô quanh viền
 * (to hơn 5-10% số ô) và xếp kém hẳn công cụ mẫu: cùng bộ logo mẫu cần 3 tấm thay vì 2.
 *
 * Tất cả tính trong toạ độ ô (1 đơn vị = 1 ô).
 */

/** Làm tròn các toạ độ chỉ lệch đường lưới do sai số số học (ví dụ sau khi xoay 90°). */
const snap = (v: number): number => {
  const r = Math.round(v);
  return Math.abs(v - r) < 1e-9 ? r : v;
};

/** Sai số khi so sánh khoảng cách: ô chỉ chạm đúng biên vùng phình thì không tính là bị chiếm. */
const EPS = 1e-9;

/** Khoảng x mà đoạn (ax,ay)-(bx,by) đi qua trong dải ngang yLo..yHi; null nếu đoạn không vào dải. */
function xSpan(ax: number, ay: number, bx: number, by: number, yLo: number, yHi: number): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  if (ay === by) {
    if (ay < yLo || ay > yHi) return null;
  } else {
    let u = (yLo - ay) / (by - ay);
    let v = (yHi - ay) / (by - ay);
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(0, u);
    t1 = Math.min(1, v);
    if (t0 > t1) return null;
  }
  const x0 = ax + (bx - ax) * t0;
  const x1 = ax + (bx - ax) * t1;
  return x0 < x1 ? [x0, x1] : [x1, x0];
}

/** Bình phương khoảng cách từ điểm tới đoạn. */
function pointSeg2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L > 0 ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t - px;
  const qy = ay + dy * t - py;
  return qx * qx + qy * qy;
}

/** Bình phương khoảng cách từ điểm tới ô vuông [i, i+1] x [j, j+1] (0 nếu nằm trong). */
function pointBox2(px: number, py: number, i: number, j: number): number {
  const dx = Math.max(i - px, 0, px - (i + 1));
  const dy = Math.max(j - py, 0, py - (j + 1));
  return dx * dx + dy * dy;
}

/** Kết quả của clipBox, dùng chung một đối tượng để vòng lặp nóng không cấp phát. */
const clip = { t0: 0, t1: 0 };

/** Cắt đoạn theo ô vuông [i, i+1] x [j, j+1] (Liang-Barsky): true nếu giao, khi đó clip.t0..t1 là phần đoạn nằm trong ô (đóng). */
function clipBox(ax: number, ay: number, bx: number, by: number, i: number, j: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  // bốn cạnh ô: (p, q) = (-dx, ax - i), (dx, i + 1 - ax), (-dy, ay - j), (dy, j + 1 - ay)
  for (let k = 0; k < 4; k++) {
    const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy;
    const q = k === 0 ? ax - i : k === 1 ? i + 1 - ax : k === 2 ? ay - j : j + 1 - ay;
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  if (t0 > t1) return false;
  clip.t0 = t0;
  clip.t1 = t1;
  return true;
}

/** Bình phương khoảng cách nhỏ nhất giữa đoạn và ô vuông [i, i+1] x [j, j+1] (0 nếu đoạn cắt hoặc chạm ô). */
function segBox2(ax: number, ay: number, bx: number, by: number, i: number, j: number): number {
  if (clipBox(ax, ay, bx, by, i, j)) return 0;
  let m = Math.min(pointBox2(ax, ay, i, j), pointBox2(bx, by, i, j));
  // hai hình lồi không giao nhau thì khoảng cách nhỏ nhất đạt ở một đỉnh của một trong hai: thêm bốn góc ô
  m = Math.min(m, pointSeg2(i, j, ax, ay, bx, by), pointSeg2(i + 1, j, ax, ay, bx, by), pointSeg2(i, j + 1, ax, ay, bx, by), pointSeg2(i + 1, j + 1, ax, ay, bx, by));
  return m;
}

/** Đoạn có đi vào phần TRONG của ô (không tính chỉ chạm mép hay nằm dọc đường lưới) hay không. */
function crossesOpenBox(ax: number, ay: number, bx: number, by: number, i: number, j: number): boolean {
  if (!clipBox(ax, ay, bx, by, i, j) || clip.t1 - clip.t0 < 1e-12) return false;
  const t = (clip.t0 + clip.t1) / 2;
  const mx = ax + (bx - ax) * t;
  const my = ay + (by - ay) * t;
  return mx > i + EPS && mx < i + 1 - EPS && my > j + EPS && my < j + 1 - EPS;
}

type Seg = [number, number, number, number];

/**
 * Raster của các đường cắt sau khi xoay `deg` độ, ô vuông `cell` mm, khe `gap` mm.
 * Điểm p của logo gốc nằm ở (X - ox, Y - oy) / cell trong lưới, với (X, Y) = R(deg)·p.
 */
export function rasterize(rings: Ring[], deg: number, cell: number, gap: number): RasterRot {
  const th = (deg * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const rr = rings.map((r) =>
    r.map(([x, y]) => {
      const X = x * c - y * s;
      const Y = x * s + y * c;
      if (X < x0) x0 = X;
      if (X > x1) x1 = X;
      if (Y < y0) y0 = Y;
      if (Y > y1) y1 = Y;
      return [X, Y] as [number, number];
    }),
  );
  const pad = gap / 2 + cell;
  const ox = x0 - pad;
  const oy = y0 - pad;
  // trừ 1e-9 để sai số khi xoay (ví dụ cos 90° ≈ 6e-17) không đẩy thêm một ô
  const w = Math.ceil((x1 - x0 + 2 * pad) / cell - 1e-9) + 1;
  const h = Math.ceil((y1 - y0 + 2 * pad) / cell - 1e-9) + 1;

  // các cạnh của đường cắt trong toạ độ ô
  const segs: Seg[] = [];
  const inside = new Uint8Array(w * h); // ô có tâm nằm trong hình
  const cross: number[][] = Array.from({ length: h }, () => []);
  for (const r of rr) {
    const n = r.length;
    for (let i = 0; i < n; i++) {
      const a = r[i];
      const b = r[(i + 1) % n];
      const ax = snap((a[0] - ox) / cell);
      const ay = snap((a[1] - oy) / cell);
      const bx = snap((b[0] - ox) / cell);
      const by = snap((b[1] - oy) / cell);
      segs.push([ax, ay, bx, by]);
      if (ay === by) continue;
      // các dòng có tâm (j + 0.5) nằm giữa hai đầu đoạn
      const lo = Math.min(ay, by);
      const hi = Math.max(ay, by);
      const j0 = Math.max(0, Math.ceil(lo - 0.5));
      const j1 = Math.min(h - 1, Math.ceil(hi - 0.5) - 1);
      for (let j = j0; j <= j1; j++) cross[j].push(ax + ((j + 0.5 - ay) / (by - ay)) * (bx - ax));
    }
  }
  for (let j = 0; j < h; j++) {
    const xs = cross[j].sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] - 0.5));
      const i1 = Math.min(w, Math.ceil(xs[k + 1] - 0.5));
      if (i1 > i0) inside.fill(1, j * w + i0, j * w + i1);
    }
  }

  // ô bị chiếm = ô có tâm trong hình, hoặc ô cách một cạnh gần hơn nửa khe (khoảng cách thật từ ô vuông tới đoạn)
  const R = gap / 2 / cell;
  const g = inside.slice();
  const R2 = (R - EPS) * (R - EPS);
  for (const [ax, ay, bx, by] of segs) {
    const jLo = Math.max(0, Math.floor(Math.min(ay, by) - R));
    const jHi = Math.min(h - 1, Math.floor(Math.max(ay, by) + R));
    for (let j = jLo; j <= jHi; j++) {
      const span = xSpan(ax, ay, bx, by, j - R, j + 1 + R);
      if (!span) continue;
      const iLo = Math.max(0, Math.floor(span[0] - R));
      const iHi = Math.min(w - 1, Math.floor(span[1] + R));
      const o = j * w;
      for (let i = iLo; i <= iHi; i++) {
        if (g[o + i]) continue;
        if (R > EPS ? segBox2(ax, ay, bx, by, i, j) < R2 : crossesOpenBox(ax, ay, bx, by, i, j)) g[o + i] = 1;
      }
    }
  }

  // ô phủ KÍN bởi hình phình (cho trần lý thuyết): chặn dưới an toàn theo khoảng cách từ tâm ô tới biên.
  // Mọi điểm của ô cách tâm tối đa hd, nên tâm cách hình không quá R - hd (hoặc nằm sâu trong hình quá hd - R) thì ô phủ kín.
  const hd = Math.SQRT1_2;
  const rho = Math.abs(hd - R);
  const near = new Uint8Array(w * h); // tâm ô cách biên không quá rho
  const rho2 = rho * rho;
  for (const [ax, ay, bx, by] of segs) {
    const jLo = Math.max(0, Math.floor(Math.min(ay, by) - rho - 0.5));
    const jHi = Math.min(h - 1, Math.ceil(Math.max(ay, by) + rho - 0.5));
    for (let j = jLo; j <= jHi; j++) {
      const cy = j + 0.5;
      const span = xSpan(ax, ay, bx, by, cy - rho, cy + rho);
      if (!span) continue;
      const iLo = Math.max(0, Math.ceil(span[0] - rho - 0.5));
      const iHi = Math.min(w - 1, Math.floor(span[1] + rho - 0.5));
      const o = j * w;
      for (let i = iLo; i <= iHi; i++) if (pointSeg2(i + 0.5, cy, ax, ay, bx, by) <= rho2) near[o + i] = 1;
    }
  }
  let full = 0;
  for (let i = 0; i < inside.length; i++) full += hd <= R ? inside[i] | near[i] : inside[i] & (near[i] ^ 1);

  const rs = new Int32Array(h + 1);
  const d: number[] = [];
  let cnt = 0;
  for (let y = 0; y < h; y++) {
    rs[y] = d.length;
    let x = 0;
    const o = y * w;
    while (x < w) {
      while (x < w && !g[o + x]) x++;
      if (x >= w) break;
      const s0 = x;
      while (x < w && g[o + x]) x++;
      d.push(s0, x);
      cnt += x - s0;
    }
  }
  rs[h] = d.length;
  return { w, h, rs, d: Int32Array.from(d), cnt, full, ox, oy, th, deg };
}
