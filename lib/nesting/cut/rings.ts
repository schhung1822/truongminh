import type { Pt, Ring } from "./types";

/** Phép toán trên đường cắt (mảng điểm [x, y], mm). Thuần. */

export function ringArea(r: Ring): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(s / 2);
}

export function ringPerimeter(r: Ring): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += Math.hypot(r[i][0] - r[j][0], r[i][1] - r[j][1]);
  return s;
}

/** Làm mượt đường khép kín bằng bộ lọc [1 2 1]/4, lặp `k` lần. */
export function smoothRing(r: Ring, k: number): Ring {
  const n = r.length;
  if (n < 8) return r;
  let cur = r;
  for (let t = 0; t < k; t++) {
    const o: Ring = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      o[i] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
    }
    cur = o;
  }
  return cur;
}

/** Douglas-Peucker cho đường hở (giữ hai đầu). */
function rdpOpen(p: Pt[], eps: number): Pt[] {
  const n = p.length;
  if (n < 5) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const st: [number, number][] = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    let md = 0;
    let mi = -1;
    const ax = p[a][0];
    const ay = p[a][1];
    const bx = p[b][0];
    const by = p[b][1];
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const px = p[i][0];
      const py = p[i][1];
      const d = L === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / L;
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (md > eps && mi >= 0) {
      keep[mi] = 1;
      st.push([a, mi], [mi, b]);
    }
  }
  return p.filter((_, i) => keep[i] === 1);
}

/** Đơn giản hóa đường khép kín (sai lệch tối đa `eps` mm). Đóng vòng tạm rồi bỏ điểm lặp ở cuối. */
export function simplifyClosed(r: Ring, eps: number): Ring {
  if (r.length < 5 || eps <= 0) return r;
  const closed: Pt[] = [...r, r[0]];
  return rdpOpen(closed, eps).slice(0, -1);
}

export type Box = { x0: number; y0: number; x1: number; y1: number };

export function boundsOfRings(rings: Ring[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rings) {
    for (const [x, y] of r) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** Xoay quanh gốc (0,0) `deg` độ theo hệ y hướng xuống (cùng chiều với rotate() của canvas và SVG) rồi dời (tx, ty). */
export function transformRing(r: Ring, deg: number, tx: number, ty: number): Ring {
  const th = (deg * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return r.map(([x, y]) => [x * c - y * s + tx, x * s + y * c + ty] as Pt);
}

export const transformRings = (rings: Ring[], deg: number, tx: number, ty: number): Ring[] => rings.map((r) => transformRing(r, deg, tx, ty));

const num = (n: number, dec: number): string => String(Math.round(n * 10 ** dec) / 10 ** dec);

/** Chuỗi "d" của path SVG cho các đường khép kín. */
export function ringsToPath(rings: Ring[], dec = 2): string {
  return rings.map((r) => `M${r.map(([x, y]) => `${num(x, dec)} ${num(y, dec)}`).join("L")}Z`).join("");
}
