import { close, dilate, fillHoles, removeSmall } from "./edt";
import { ringArea, ringPerimeter, simplifyClosed, smoothRing } from "./rings";
import type { Cutline, CutlineOptions, Pt, Ring } from "./types";

/**
 * Từ ảnh logo (RGBA đã giải mã và thu nhỏ) sang ĐƯỜNG CẮT bao ngoài, tính bằng mm:
 *  1. tách nền (kênh trong suốt, hoặc so với màu nền lấy ở viền ảnh);
 *  2. bỏ đốm nhiễu, gộp các nét rời cách nhau dưới `bridgeMm` thành một khối;
 *  3. nới ra `offsetMm`, lấp khe hẹp hơn `gapMm`, lấp mọi lỗ bên trong (chỉ lấy viền NGOÀI CÙNG);
 *  4. dò đường biên, làm mượt, đơn giản hóa.
 * Việc giải mã và thu nhỏ ảnh do nơi gọi làm (sharp ở máy chủ, canvas ở trình duyệt) theo cỡ trả về từ cutlineGridSize.
 */

/** Mặc định của xưởng (có thể đổi theo cấu hình). */
export const CUTLINE_DEFAULTS = { offsetMm: 1.5, bridgeMm: 1, gapMm: 2, tolerance: 40 } as const;

/** Phiên bản thuật toán tạo đường cắt: đổi khi kết quả đổi, để bỏ kết quả cũ trong bộ nhớ đệm. */
export const CUTLINE_ALGO_VERSION = 1;

/** Tối đa 8 điểm ảnh mỗi mm và 1600 điểm ảnh cho cạnh dài. */
const MAX_PPM = 8;
const MAX_PX = 1600;

export class CutlineError extends Error {}

/** Cỡ ảnh cần dùng cho một logo có kích thước thật (mm). */
export function cutlineGridSize(widthMm: number, heightMm: number): { ppm: number; iw: number; ih: number } {
  const ppm = Math.min(MAX_PPM, MAX_PX / Math.max(widthMm, heightMm));
  return { ppm, iw: Math.max(2, Math.round(widthMm * ppm)), ih: Math.max(2, Math.round(heightMm * ppm)) };
}

const median = (a: number[]): number => {
  a.sort((p, q) => p - q);
  return a[a.length >> 1];
};

/** Mặt nạ nội dung (1 = hình) và cách tách nền đã dùng. */
function foreground(px: ArrayLike<number>, iw: number, ih: number, tol: number): { fg: Uint8Array; mode: "alpha" | "color"; bg: [number, number, number] | null } {
  const N = iw * ih;
  const fg = new Uint8Array(N);
  let tr = 0;
  for (let i = 0; i < N; i++) if (px[i * 4 + 3] < 128) tr++;
  if (tr > N * 0.02) {
    for (let i = 0; i < N; i++) fg[i] = px[i * 4 + 3] >= 128 ? 1 : 0;
    return { fg, mode: "alpha", bg: null };
  }
  const R: number[] = [];
  const G: number[] = [];
  const B: number[] = [];
  const add = (i: number) => {
    R.push(px[i * 4]);
    G.push(px[i * 4 + 1]);
    B.push(px[i * 4 + 2]);
  };
  for (let x = 0; x < iw; x++) {
    add(x);
    add((ih - 1) * iw + x);
  }
  for (let y = 0; y < ih; y++) {
    add(y * iw);
    add(y * iw + iw - 1);
  }
  const br = median(R);
  const bg = median(G);
  const bb = median(B);
  const t2 = tol * tol;
  for (let i = 0; i < N; i++) {
    const dr = px[i * 4] - br;
    const dg = px[i * 4 + 1] - bg;
    const db = px[i * 4 + 2] - bb;
    fg[i] = px[i * 4 + 3] >= 128 && dr * dr + dg * dg + db * db > t2 ? 1 : 0;
  }
  return { fg, mode: "color", bg: [br, bg, bb] };
}

/**
 * Dò mọi đường biên NGOÀI của mặt nạ (đã lấp lỗ), trả về điểm giữa của từng cạnh ô ảnh (điểm ảnh), tọa độ góc ô.
 * Mỗi đường là mảng phẳng [x0, y0, x1, y1, ...].
 */
function traceOuter(m: Uint8Array, W: number, H: number): number[][] {
  const VW = W + 1;
  // cờ cạnh đi ra từ mỗi đỉnh: bit d = có cạnh hướng d (0 phải, 1 xuống, 2 trái, 3 lên); nội dung nằm bên phải hướng đi
  const e = new Uint8Array(VW * (H + 1));
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x] === 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (m[y * W + x] !== 1) continue;
      if (!fg(x, y - 1)) e[y * VW + x] |= 1;
      if (!fg(x + 1, y)) e[y * VW + x + 1] |= 2;
      if (!fg(x, y + 1)) e[(y + 1) * VW + x + 1] |= 4;
      if (!fg(x - 1, y)) e[(y + 1) * VW + x] |= 8;
    }
  }
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const loops: number[][] = [];
  for (let v0 = 0; v0 < e.length; v0++) {
    while (e[v0]) {
      let d0 = 0;
      while (!(e[v0] & (1 << d0))) d0++;
      const pts: number[] = [];
      let v = v0;
      let d = d0;
      for (let guard = 0; guard < e.length * 2; guard++) {
        e[v] &= ~(1 << d);
        const vx = v % VW;
        const vy = (v - vx) / VW;
        pts.push(vx + DX[d] * 0.5, vy + DY[d] * 0.5);
        const ux = vx + DX[d];
        const uy = vy + DY[d];
        const u = uy * VW + ux;
        if (u === v0) break;
        // đỉnh chạm chéo: ưu tiên rẽ phải (ôm sát nội dung), rồi đi thẳng, rồi rẽ trái
        let nd = -1;
        for (const t of [(d + 1) & 3, d, (d + 3) & 3]) {
          if (e[u] & (1 << t)) {
            nd = t;
            break;
          }
        }
        if (nd < 0) break;
        v = u;
        d = nd;
      }
      if (pts.length >= 6) loops.push(pts);
    }
  }
  return loops;
}

/**
 * Khung bao của phần nội dung logo (điểm ảnh, cạnh phải và dưới là biên không tính), sau khi tách nền và bỏ đốm nhiễu.
 * Dùng để cắt ảnh sát logo trước khi dựng đường cắt, vì kích thước sale nhập là của khung bao nội dung. null = không có nội dung.
 */
export function contentBox(rgba: ArrayLike<number>, iw: number, ih: number, tolerance: number = CUTLINE_DEFAULTS.tolerance): { x0: number; y0: number; x1: number; y1: number } | null {
  const { fg } = foreground(rgba, iw, ih, Math.max(5, tolerance));
  removeSmall(fg, iw, ih, Math.max(4, Math.round(iw * ih * 0.0002)));
  let x0 = iw;
  let y0 = ih;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      if (!fg[y * iw + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/**
 * Tạo đường cắt. `rgba` có iw x ih điểm ảnh (4 byte mỗi điểm); cỡ nên theo cutlineGridSize để mỗi mm có đủ điểm ảnh.
 * Ném CutlineError (lời tiếng Việt) khi không tách được hình khỏi nền.
 */
export function buildCutline(rgba: ArrayLike<number>, iw: number, ih: number, opt: CutlineOptions & { heightMm?: number }): Cutline {
  const widthMm = opt.widthMm;
  const heightMm = opt.heightMm ?? (widthMm * ih) / iw;
  const offsetMm = Math.max(0, opt.offsetMm ?? CUTLINE_DEFAULTS.offsetMm);
  const bridgeMm = Math.max(0, opt.bridgeMm ?? CUTLINE_DEFAULTS.bridgeMm);
  const gapMm = Math.max(0, opt.gapMm ?? CUTLINE_DEFAULTS.gapMm);
  const tol = Math.max(5, opt.tolerance ?? CUTLINE_DEFAULTS.tolerance);
  if (!(widthMm > 0) || !(heightMm > 0)) throw new CutlineError("Kích thước logo phải lớn hơn 0.");
  const ppmX = iw / widthMm;
  const ppmY = ih / heightMm;
  const ppm = (ppmX + ppmY) / 2;

  const { fg, mode, bg } = foreground(rgba, iw, ih, tol);
  removeSmall(fg, iw, ih, Math.max(4, Math.round(ppm * ppm)));

  const warnings: string[] = [];
  const pad = Math.ceil((bridgeMm + offsetMm + gapMm) * ppm) + 3;
  const W = iw + 2 * pad;
  const H = ih + 2 * pad;
  let m: Uint8Array = new Uint8Array(W * H);
  let cnt = 0;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const v = fg[y * iw + x];
      m[(y + pad) * W + x + pad] = v;
      cnt += v;
    }
  }
  if (!cnt) throw new CutlineError('Không tách được hình khỏi nền. Thử đổi "Độ nhạy tách nền" hoặc dùng PNG nền trong suốt.');
  if (cnt > iw * ih * 0.97) warnings.push("Hình chiếm gần kín khung ảnh nên chưa tách được nền: đường cắt đang là khung chữ nhật. Nên dùng PNG nền trong suốt hoặc chỉnh độ nhạy tách nền.");
  if (mode === "color") warnings.push(`Logo nền đặc: đã tách nền theo màu rgb(${bg!.join(",")}); nên xem lại viền cắt trên ảnh xem trước.`);

  if (bridgeMm > 0) m = close(m, W, H, (bridgeMm * ppm) / 2);
  if (offsetMm > 0) m = dilate(m, W, H, offsetMm * ppm);
  m = close(m, W, H, (Math.max(gapMm, 0.5) / 2 + 0.1) * ppm);
  m = fillHoles(m, W, H);

  const rings: Ring[] = [];
  for (const flat of traceOuter(m, W, H)) {
    let r: Ring = [];
    for (let i = 0; i < flat.length; i += 2) r.push([(flat[i] - pad) / ppmX, (flat[i + 1] - pad) / ppmY] as Pt);
    r = smoothRing(r, 4);
    r = simplifyClosed(r, 0.03);
    if (r.length > 2 && ringArea(r) >= 0.5) rings.push(r);
  }
  if (rings.length === 0) throw new CutlineError("Không dò được đường viền của logo.");
  return {
    rings,
    widthMm,
    heightMm,
    areaMm2: rings.reduce((s, r) => s + ringArea(r), 0),
    perimeterMm: rings.reduce((s, r) => s + ringPerimeter(r), 0),
    bgMode: mode,
    bgColor: bg,
    warnings,
  };
}
