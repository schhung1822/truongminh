/**
 * Tìm TẤM DECAL MẪU trong ảnh chụp mặt trước của chất liệu và nắn phẳng nó (docs/DECISIONS.md D225). Phép tính thuần trên mảng
 * điểm ảnh RGB, không phụ thuộc thư viện ảnh.
 *
 * Ảnh mẫu của xưởng đều chụp một kiểu: tấm decal bo góc, dựng đứng, có lỗ xỏ dây ở góc trên trái, cây thước đặt sát một bên, trên
 * nền gỗ hoặc nền trắng. Mọi tấm dài 11 cm, nên tìm được bốn góc là biết ngay một điểm ảnh ứng với bao nhiêu cm, và cắt được đúng
 * mẩu decal cỡ thật cho một logo. Bề rộng KHÔNG ép về một số cố định mà lấy theo tỉ lệ đo được trong ảnh (khoảng 5,5-6 cm theo
 * thước), để họa tiết không bị kéo méo.
 */

/** Chiều dài thật của mọi tấm mẫu chất liệu (cm). */
export const SHEET_LENGTH_CM = 11;
/** Đổi số này khi thay cách nắn tấm mẫu, để các bản đã lưu trong kho được làm lại. */
export const FLAT_SHEET_VERSION = "v2";
/** Mọi bản từng lưu (bản cũ còn nằm trong kho): xóa ảnh gốc thì xóa theo cả. */
export const ALL_FLAT_VERSIONS = ["v1", FLAT_SHEET_VERSION];
/** Độ mịn của tấm mẫu sau khi nắn phẳng. */
export const SHEET_PX_PER_CM = 100;

export type Pt = { x: number; y: number };
/** Bốn góc (góc vuông kéo dài, bỏ qua phần bo tròn): trên trái, trên phải, dưới phải, dưới trái. Tọa độ theo điểm ảnh. */
export type Quad = [Pt, Pt, Pt, Pt];
export type Rgb = { data: Uint8Array | Uint8ClampedArray; width: number; height: number };

/** Rộng / dài của tấm mẫu chấp nhận được khi tìm (tấm thật khoảng 0,5 đến 0,55; chừa chỗ cho ảnh chụp nghiêng). */
const MIN_ASPECT = 0.45;
const MAX_ASPECT = 0.6;

type Plane = {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  w: number;
  h: number;
  /** độ rối của vân quanh điểm này (độ lệch sáng tối, 0-127) */
  rough: Float32Array;
  /** 0 = giống nền quanh mép ảnh (mặt bàn, thước), 1 = khác hẳn nền */
  far: Float32Array;
};

/** Độ rối của vân ở mọi chỗ trong ảnh, tính một lần rồi dùng cho mọi cỡ thu nhỏ. */
type Rough = { v: Float32Array; w: number; h: number };
/** Bề cao ảnh để đo vân, và nửa cạnh ô vuông đo vân (khoảng 0,2 cm): đủ rộng để trùm một ô hoa văn dày. */
const ROUGH_HEIGHT = 700;
const ROUGH_RADIUS = 9;

/** Thu nhỏ `img` bằng trung bình vùng về chiều cao `height`. */
function averaged(img: Rgb, height: number): Pick<Plane, "r" | "g" | "b" | "w" | "h"> {
  const k = Math.max(1, img.height / height);
  const w = Math.max(1, Math.floor(img.width / k));
  const h = Math.max(1, Math.floor(img.height / k));
  const out = { r: new Float32Array(w * h), g: new Float32Array(w * h), b: new Float32Array(w * h), w, h };

  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * k);
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * k)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * k);
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * k)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * img.width + xx) * 3;
          r += img.data[i];
          g += img.data[i + 1];
          b += img.data[i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      out.r[y * w + x] = r / n;
      out.g[y * w + x] = g / n;
      out.b[y * w + x] = b / n;
    }
  }
  return out;
}

/**
 * Decal hoa văn đen trắng dày đặc thu nhỏ lại thì ra màu xám y như mặt bàn và cây thước (hat-04 từng bị khoanh nhầm nửa thước nửa decal):
 * phải so cả độ rối của vân mới phân biệt được.
 */
function roughness(img: Rgb): Rough {
  const { r, g, b, w, h } = averaged(img, ROUGH_HEIGHT);
  // bảng tổng dồn của độ sáng và bình phương độ sáng
  const W = w + 1;
  const s = new Float64Array(W * (h + 1));
  const s2 = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    let row2 = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = 0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i];
      row += l;
      row2 += l * l;
      s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row;
      s2[(y + 1) * W + x + 1] = s2[y * W + x + 1] + row2;
    }
  }
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - ROUGH_RADIUS);
    const y1 = Math.min(h, y + ROUGH_RADIUS + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - ROUGH_RADIUS);
      const x1 = Math.min(w, x + ROUGH_RADIUS + 1);
      const n = (x1 - x0) * (y1 - y0);
      const sum = (t: Float64Array) => t[y1 * W + x1] - t[y0 * W + x1] - t[y1 * W + x0] + t[y0 * W + x0];
      const mean = sum(s) / n;
      v[y * w + x] = Math.sqrt(Math.max(0, sum(s2) / n - mean * mean));
    }
  }
  return { v, w, h };
}

/** Thu nhỏ về chiều cao `height`, đồng thời khử nhiễu vân gỗ, vân vải. Không đưa `rough` thì chỉ so màu, không so vân. */
function shrink(img: Rgb, height: number, rough: Rough | null): Plane {
  const p = averaged(img, height);
  const out: Plane = { ...p, rough: new Float32Array(p.w * p.h), far: new Float32Array(p.w * p.h) };
  if (rough) {
    for (let y = 0; y < p.h; y++) {
      const ry = Math.min(rough.h - 1, Math.floor(((y + 0.5) * rough.h) / p.h));
      for (let x = 0; x < p.w; x++) out.rough[y * p.w + x] = rough.v[ry * rough.w + Math.min(rough.w - 1, Math.floor(((x + 0.5) * rough.w) / p.w))];
    }
  }
  markBackground(out);
  return out;
}

/** Số màu nền giữ lại: nền gỗ có vài sắc vân, cộng màu thân thước và số in trên thước. */
const BACKGROUND_COLOURS = 8;

/**
 * Học màu nền từ dải mép ảnh (tấm mẫu không bao giờ chạm mép) rồi ghi cho mỗi điểm nó khác nền bao nhiêu. Nhờ vậy đường kẻ bên
 * TRONG tấm caro không bị nhầm là mép tấm: ngay ngoài mép thật phải là nền, còn ngoài đường kẻ vẫn là caro.
 */
function markBackground(p: Plane): void {
  const band = Math.max(2, Math.round(p.h * 0.03));
  const ring: number[] = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (x < band || y < band || x >= p.w - band || y >= p.h - band) ring.push(y * p.w + x);
  const lum = (i: number) => p.r[i] + p.g[i] + p.b[i];
  ring.sort((a, b) => lum(a) - lum(b));
  let centres = Array.from({ length: BACKGROUND_COLOURS }, (_, k) => {
    const i = ring[Math.floor(((k + 0.5) / BACKGROUND_COLOURS) * ring.length)];
    return [p.r[i], p.g[i], p.b[i], p.rough[i]];
  });
  const nearest = (i: number) => {
    let best = 0;
    let bd = Infinity;
    for (let k = 0; k < centres.length; k++) {
      const c = centres[k];
      const d = (p.r[i] - c[0]) ** 2 + (p.g[i] - c[1]) ** 2 + (p.b[i] - c[2]) ** 2 + (p.rough[i] - c[3]) ** 2;
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return [best, bd];
  };
  for (let round = 0; round < 6; round++) {
    const sum = centres.map(() => [0, 0, 0, 0, 0]);
    for (const i of ring) {
      const t = sum[nearest(i)[0]];
      t[0] += p.r[i];
      t[1] += p.g[i];
      t[2] += p.b[i];
      t[3] += p.rough[i];
      t[4]++;
    }
    centres = centres.map((c, k) => (sum[k][4] > 0 ? sum[k].slice(0, 4).map((v) => v / sum[k][4]) : c));
  }
  for (let i = 0; i < p.far.length; i++) p.far[i] = Math.min(1, Math.sqrt(nearest(i)[1]) / 45);
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Khác nhau giữa hai điểm về màu, và về vân nếu có đo vân (0-255); kẹp trần để một vệt sáng chói không lấn át cả cạnh. */
function diff(p: Plane, ax: number, ay: number, bx: number, by: number): number {
  const i = clamp(Math.round(ay), 0, p.h - 1) * p.w + clamp(Math.round(ax), 0, p.w - 1);
  const j = clamp(Math.round(by), 0, p.h - 1) * p.w + clamp(Math.round(bx), 0, p.w - 1);
  const d = Math.max((Math.abs(p.r[i] - p.r[j]) + Math.abs(p.g[i] - p.g[j]) + Math.abs(p.b[i] - p.b[j])) / 3, Math.abs(p.rough[i] - p.rough[j]));
  return d > 60 ? 60 : d;
}

/** Độ rõ của một cạnh: trung bình của nửa số điểm KÉM rõ nhất, nên cạnh phải rõ suốt chiều dài mới được điểm cao. */
function edge(p: Plane, a: Pt, b: Pt, d: number, n: number): number {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / len;
  const ny = (b.x - a.x) / len;
  const vals: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = 0.13 + (0.74 * (i + 0.5)) / n;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    vals.push(diff(p, x + nx * d, y + ny * d, x - nx * d, y - ny * d));
  }
  vals.sort((u, v) => u - v);
  const half = Math.ceil(n * 0.6);
  let s = 0;
  for (let i = 0; i < half; i++) s += vals[i];
  return s / half;
}

const at = (q: Quad, u: number, v: number): Pt => {
  const tx = q[0].x + (q[1].x - q[0].x) * u;
  const ty = q[0].y + (q[1].y - q[0].y) * u;
  const bx = q[3].x + (q[2].x - q[3].x) * u;
  const by = q[3].y + (q[2].y - q[3].y) * u;
  return { x: tx + (bx - tx) * v, y: ty + (by - ty) * v };
};

/** Lỗ xỏ dây ở góc trên trái nhìn xuyên xuống nền: khác màu với vòng decal quanh nó. */
function holeScore(p: Plane, q: Quad): number {
  const w = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y);
  let best = 0;
  for (const u of [0.13, 0.16, 0.19]) {
    for (const v of [0.085, 0.1, 0.115]) {
      const c = at(q, u, v);
      const r = w * 0.095;
      let worst = 60;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        worst = Math.min(worst, diff(p, c.x, c.y, c.x + dx * r, c.y + dy * r));
      }
      best = Math.max(best, worst);
    }
  }
  return best;
}

/** Phần ngay ngoài khung khác nền bao nhiêu (0 = đúng là nền, 1 = vẫn còn là decal): đo ở vài khoảng cách, phía trái, phải, trên, dưới. */
function outside(p: Plane, q: Quad, d: number): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // bốn góc đi theo chiều kim đồng hồ nên pháp tuyến này luôn hướng RA ngoài
    const nx = (b.y - a.y) / len;
    const ny = -(b.x - a.x) / len;
    for (const k of [1, 2, 3.2]) {
      for (let j = 0; j < 8; j++) {
        const t = 0.1 + (0.8 * (j + 0.5)) / 8;
        const x = Math.round(a.x + (b.x - a.x) * t + nx * d * k);
        const y = Math.round(a.y + (b.y - a.y) * t + ny * d * k);
        if (x < 0 || y < 0 || x >= p.w || y >= p.h) continue;
        sum += p.far[y * p.w + x];
        n++;
      }
    }
  }
  return n > 0 ? sum / n : 1;
}

const sides = (p: Plane, q: Quad, d: number, n: number): number[] => [edge(p, q[0], q[1], d, n), edge(p, q[1], q[2], d, n), edge(p, q[2], q[3], d, n), edge(p, q[3], q[0], d, n)];

/** Điểm của một khung: cả bốn cạnh đều phải rõ (cộng căn bậc hai nên một cạnh rất rõ không bù được cạnh mờ), thêm điểm cho lỗ. */
function score(p: Plane, q: Quad, d: number, n: number): number {
  const s = sides(p, q, d, n);
  return s.reduce((t, v) => t + Math.sqrt(v), 0) + 1.2 * Math.sqrt(holeScore(p, q)) - 30 * outside(p, q, d);
}

/** Cạnh mờ nhất phải rõ tới mức này, và tỉ lệ phải nằm trong khoảng này, thì mới tin là đã tìm đúng tấm (đo trên 58 ảnh thật). */
const MIN_SIDE = 9;
const SURE_ASPECT = [0.475, 0.585] as const;

/** Khung tìm được có đáng tin không. Không chắc thì vẽ theo cả tấm mẫu như trước, còn hơn cắt nhầm vào thước hay mặt bàn. */
export function isSure(f: FoundSheet): boolean {
  return Math.min(...f.sides) >= MIN_SIDE && f.aspect >= SURE_ASPECT[0] && f.aspect <= SURE_ASPECT[1];
}

export type FoundSheet = {
  quad: Quad;
  /** độ rõ của bốn cạnh: trên, phải, dưới, trái (0-60) */
  sides: number[];
  score: number;
  /** rộng / dài đo được */
  aspect: number;
};

function aspectOf(q: Quad): number {
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  return (d(q[0], q[1]) + d(q[3], q[2])) / (d(q[0], q[3]) + d(q[1], q[2]));
}

/** Khung hợp lý: gần chữ nhật dựng đứng, tỉ lệ đúng loại tấm mẫu, nằm trong ảnh. */
function plausible(q: Quad, w: number, h: number): boolean {
  const a = aspectOf(q);
  if (a < MIN_ASPECT || a > MAX_ASPECT) return false;
  const pad = 0.02 * h;
  if (q.some((c) => c.x < -pad || c.y < -pad || c.x > w + pad || c.y > h + pad)) return false;
  const H = (q[3].y - q[0].y + q[2].y - q[1].y) / 2;
  const W = (q[1].x - q[0].x + q[2].x - q[3].x) / 2;
  const topW = q[1].x - q[0].x;
  const botW = q[2].x - q[3].x;
  return (
    Math.abs(topW - botW) < 0.16 * W && // chụp nghiêng làm một đầu to hơn, nhưng không quá nhiều
    Math.abs(q[0].y - q[1].y) < 0.07 * H &&
    Math.abs(q[3].y - q[2].y) < 0.07 * H &&
    Math.abs(q[0].x - q[3].x) < 0.12 * H &&
    Math.abs(q[1].x - q[2].x) < 0.12 * H
  );
}

/** Điểm của vòng chỉnh cuối: đã biết đúng tấm rồi, chỉ còn ôm sát mép, nên bỏ điểm nền (điểm nền đẩy khung ra ngoài mép vài điểm ảnh). */
const tight = (p: Plane, q: Quad, d: number, n: number) => sides(p, q, d, n).reduce((t, v) => t + v, 0) - 6 * sizeOf(q);
/** Nhiều chỗ cùng rõ như nhau thì chọn khung nhỏ hơn: lọt vào trong mép một chút vẫn là decal, lọt ra ngoài là mặt bàn. */
const sizeOf = (q: Quad) => (q[1].x - q[0].x + q[2].x - q[3].x + q[3].y - q[0].y + q[2].y - q[1].y) / 100;

/** Dời từng góc và từng cạnh từng chút một, giữ lại khi điểm tăng. */
function refine(p: Plane, start: Quad, d: number, n: number, steps: number[], value: (p: Plane, q: Quad, d: number, n: number) => number = score): Quad {
  let q = start;
  let best = value(p, q, d, n);
  const moves: [number, number, number][][] = [
    ...[0, 1, 2, 3].flatMap((i) => [[[i, 1, 0]], [[i, 0, 1]]] as [number, number, number][][]),
    // cả cạnh cùng dời: trên, dưới, trái, phải
    [[0, 0, 1], [1, 0, 1]],
    [[2, 0, 1], [3, 0, 1]],
    [[0, 1, 0], [3, 1, 0]],
    [[1, 1, 0], [2, 1, 0]],
  ];
  for (const step of steps) {
    for (let round = 0; round < 12; round++) {
      let improved = false;
      for (const move of moves) {
        for (const sign of [1, -1]) {
          const next = q.map((c) => ({ ...c })) as Quad;
          for (const [i, dx, dy] of move) {
            next[i].x += dx * step * sign;
            next[i].y += dy * step * sign;
          }
          if (!plausible(next, p.w, p.h)) continue;
          const s = value(p, next, d, n);
          if (s > best + 1e-6) {
            best = s;
            q = next;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }
  return q;
}

/** Tìm tấm mẫu trong ảnh, có `rough` thì so cả vân. Trả null khi không có khung nào ra hình tấm mẫu. */
export function findSheet(img: Rgb, rough: Rough | null = null): FoundSheet | null {
  if (img.width < 60 || img.height < 60) return null;
  // vòng 1: khung thẳng đứng, quét thô trên ảnh rất nhỏ
  const small = shrink(img, 120, rough);
  const cands: { q: Quad; s: number }[] = [];
  for (let H = Math.round(small.h * 0.4); H <= small.h * 0.92; H += 3) {
    for (const a of [0.49, 0.53, 0.57]) {
      const W = H * a;
      for (let y = 1; y + H < small.h - 1; y += 2) {
        for (let x = 1; x + W < small.w - 1; x += 2) {
          const q: Quad = [
            { x, y },
            { x: x + W, y },
            { x: x + W, y: y + H },
            { x, y: y + H },
          ];
          cands.push({ q, s: sides(small, q, 2.5, 8).reduce((t, v) => t + Math.sqrt(v), 0) - 30 * outside(small, q, 2.5) });
        }
      }
    }
  }
  if (cands.length === 0) return null;
  cands.sort((a, b) => b.s - a.s);
  // lỗ xỏ dây chỉ soi cho các khung đứng đầu: soi mọi khung thì chậm gấp ba
  cands.length = Math.min(cands.length, 1500);
  for (const c of cands) c.s = score(small, c.q, 2.5, 8);
  cands.sort((a, b) => b.s - a.s);
  const starts: Quad[] = [];
  for (const c of cands) {
    if (starts.length >= 10) break;
    if (starts.every((s) => Math.abs(s[0].x - c.q[0].x) + Math.abs(s[0].y - c.q[0].y) + Math.abs(s[2].x - c.q[2].x) + Math.abs(s[2].y - c.q[2].y) > 8)) starts.push(c.q);
  }
  // vòng 2 và 3: chỉnh từng góc trên ảnh to dần
  const mid = shrink(img, 260, rough);
  const k1 = mid.h / small.h;
  let best: { q: Quad; s: number } | null = null;
  for (const s of starts) {
    const q = refine(mid, s.map((c) => ({ x: c.x * k1, y: c.y * k1 })) as Quad, 3, 14, [4, 2, 1]);
    const v = score(mid, q, 3, 14);
    if (!best || v > best.s) best = { q, s: v };
  }
  // chỉnh sát mép thì chỉ so màu: vân đo theo ô rộng nên mép của nó nhòe
  const fine = shrink(img, 700, null);
  const k2 = fine.h / mid.h;
  const q = refine(fine, best!.q.map((c) => ({ x: c.x * k2, y: c.y * k2 })) as Quad, 4, 40, [2, 1, 0.5], tight);
  if (!plausible(q, fine.w, fine.h)) return null;
  const k3 = img.height / fine.h;
  return {
    quad: q.map((c) => ({ x: c.x * k3, y: c.y * k3 })) as Quad,
    sides: sides(fine, q, 5, 40).map((v) => Math.round(v * 10) / 10),
    score: Math.round(score(fine, q, 5, 40) * 100) / 100,
    aspect: aspectOf(q),
  };
}

/** Ngay ngoài một cạnh mà phần lớn vẫn khác nền tới mức này thì cạnh đó đang nằm giữa tấm decal (đo trên 64 ảnh: khung đúng không quá 0,56, khung nhầm là 1). */
const SPILL = 0.8;

/**
 * Khung có cắt ngang tấm decal không: đứng ngoài từng cạnh khoảng nửa cm tới 1 cm nhìn ra, phải thấy nền. So cả màu lẫn vân, vì decal hoa văn
 * đen trắng dày đặc có màu trung bình y như mặt bàn và cây thước.
 */
function cutsThroughDecal(img: Rgb, quad: Quad, rough: Rough): boolean {
  const p = shrink(img, 260, rough);
  const k = p.h / img.height;
  const cm = p.h / PHOTO_HEIGHT_CM;
  return quad.some((from, i) => {
    const a = { x: from.x * k, y: from.y * k };
    const b = { x: quad[(i + 1) % 4].x * k, y: quad[(i + 1) % 4].y * k };
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const seen: number[] = [];
    for (const d of [0.45, 0.7, 0.95]) {
      for (let j = 0; j < 24; j++) {
        const t = 0.08 + (0.84 * (j + 0.5)) / 24;
        const x = Math.round(a.x + (b.x - a.x) * t + ((b.y - a.y) / len) * d * cm);
        const y = Math.round(a.y + (b.y - a.y) * t - ((b.x - a.x) / len) * d * cm);
        if (x >= 0 && y >= 0 && x < p.w && y < p.h) seen.push(p.far[y * p.w + x]);
      }
    }
    seen.sort((u, v) => u - v);
    return seen.length > 0 && seen[Math.floor(seen.length * 0.25)] > SPILL;
  });
}

/**
 * Khung đáng tin của tấm mẫu, hoặc null. Tìm theo màu trước (chính xác nhất với hầu hết decal); khung tìm được mà cắt ngang tấm, hoặc không
 * chắc, thì tìm lại theo cả vân. Decal trơn không có vân để tìm lại: không chắc thì thôi.
 */
export function trustedSheet(img: Rgb, plain: boolean): FoundSheet | null {
  const rough = roughness(img);
  const ok = (f: FoundSheet | null) => f !== null && isSure(f) && !cutsThroughDecal(img, f.quad, rough);
  const byColour = findSheet(img);
  if (ok(byColour)) return byColour;
  const byGrain = plain ? null : findSheet(img, rough);
  return ok(byGrain) ? byGrain : null;
}

/** Dải sát mép bỏ đi sau khi nắn phẳng (cm): mép decal hay cong, bắt bóng và lẫn chút nền. */
export const SHEET_TRIM_CM = 0.15;
/** Bán kính bo góc và chỗ lỗ xỏ dây của tấm mẫu (cm, tính từ góc trên trái của tấm chưa bỏ mép). */
const CORNER_CM = 0.85;
const HOLE_AT = { u: 0.16, v: 0.1 };
const HOLE_CM = 0.5;

/** Đổi hình chữ nhật W x L thành bốn góc `q` (phép chiếu phối cảnh): trả hàm đưa một điểm trên tấm về điểm trong ảnh chụp. */
function projector(q: Quad, W: number, L: number): (x: number, y: number) => Pt {
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y];
  return (x, y) => {
    const u = x / W;
    const v = y / L;
    const k = g * u + h * v + 1;
    return { x: (m[0] * u + m[1] * v + m[2]) / k, y: (m[3] * u + m[4] * v + m[5]) / k };
  };
}

/** Mặt decal đã nắn phẳng, 1 cm = SHEET_PX_PER_CM điểm ảnh, đã bỏ mép, vá lỗ xỏ dây và bốn góc bo. */
export function flattenSheet(img: Rgb, found: Pick<FoundSheet, "quad" | "aspect">): Rgb {
  const k = SHEET_PX_PER_CM;
  const W = found.aspect * SHEET_LENGTH_CM; // cm
  const L = SHEET_LENGTH_CM;
  const w = Math.round((W - 2 * SHEET_TRIM_CM) * k);
  const h = Math.round((L - 2 * SHEET_TRIM_CM) * k);
  const project = projector(found.quad, W, L);
  const out = new Uint8Array(w * h * 3);
  const hx = HOLE_AT.u * W;
  const hy = HOLE_AT.v * L;
  /** màu decal tại một điểm (cm) trên tấm */
  const sample = (cx: number, cy: number, to: number[]) => {
    const p = project(cx, cy);
    const x = clamp(p.x, 0, img.width - 1.001);
    const y = clamp(p.y, 0, img.height - 1.001);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const i = (y0 * img.width + x0) * 3;
    const j = i + img.width * 3;
    for (let c = 0; c < 3; c++) to[c] = (img.data[i + c] * (1 - fx) + img.data[i + 3 + c] * fx) * (1 - fy) + (img.data[j + c] * (1 - fx) + img.data[j + 3 + c] * fx) * fy;
  };
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    const cy = SHEET_TRIM_CM + (y + 0.5) / k;
    // góc bo tròn: bề ngang thật của tấm ở hàng này; phần thiếu soi gương từ bên trong cùng hàng nên dải màu ngang vẫn liền
    const dy = cy < CORNER_CM ? CORNER_CM - cy : cy > L - CORNER_CM ? cy - (L - CORNER_CM) : 0;
    const cut = dy > 0 ? CORNER_CM - Math.sqrt(Math.max(0, CORNER_CM * CORNER_CM - dy * dy)) + 0.08 : 0;
    for (let x = 0; x < w; x++) {
      let cx = SHEET_TRIM_CM + (x + 0.5) / k;
      if (cx < cut) cx = 2 * cut - cx;
      else if (cx > W - cut) cx = 2 * (W - cut) - cx;
      sample(cx, cy, a);
      const r = Math.hypot(cx - hx, cy - hy);
      if (r < HOLE_CM) {
        // vá lỗ bằng đoạn decal cùng hàng ở bên phải, mờ dần ra mép vá
        sample(cx + 2.2 * HOLE_CM, cy, b);
        const t = r < HOLE_CM * 0.8 ? 1 : (HOLE_CM - r) / (HOLE_CM * 0.2);
        for (let c = 0; c < 3; c++) a[c] = a[c] * (1 - t) + b[c] * t;
      }
      const o = (y * w + x) * 3;
      out[o] = a[0] + 0.5;
      out[o + 1] = a[1] + 0.5;
      out[o + 2] = a[2] + 0.5;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Khoảng giữa ảnh chụp luôn nằm trong tấm decal, dù thước đặt bên trái hay bên phải và không dính lỗ xỏ dây hay dòng mã ở cuối tấm (đã
 * soi trên toàn bộ ảnh mặt sau của xưởng).
 */
const MIDDLE = { x0: 0.37, x1: 0.55, y0: 0.42, y1: 0.68 };
/** Cả bề cao ảnh chụp ứng với chừng này cm (tấm 11 cm chiếm 60-83% bề cao ảnh). */
const PHOTO_HEIGHT_CM = 15.7;

/**
 * Tấm mẫu dựng từ khoảng giữa ảnh, lặp đối xứng cho đủ một tấm: dùng cho mặt sau (chỉ cần màu và vân của lớp dưới) và cho mặt trước
 * không dò được mép tấm (thường là tấm trắng trơn trên nền trắng). Tỉ lệ chỉ gần đúng.
 */
export function middleSheet(img: Rgb): Rgb {
  const width = Math.round(SHEET_LENGTH_CM * 0.51 * SHEET_PX_PER_CM);
  const height = SHEET_LENGTH_CM * SHEET_PX_PER_CM;
  const data = new Uint8Array(width * height * 3);
  const k = img.height / (PHOTO_HEIGHT_CM * SHEET_PX_PER_CM);
  const box = { x: MIDDLE.x0 * img.width, y: MIDDLE.y0 * img.height, w: (MIDDLE.x1 - MIDDLE.x0) * img.width - 1, h: (MIDDLE.y1 - MIDDLE.y0) * img.height - 1 };
  const fold = (v: number, n: number) => {
    const m = v % (2 * n);
    return m < n ? m : 2 * n - m;
  };
  for (let y = 0; y < height; y++) {
    const sy = Math.round(box.y + fold(y * k, box.h));
    for (let x = 0; x < width; x++) {
      const i = (sy * img.width + Math.round(box.x + fold(x * k, box.w))) * 3;
      const o = (y * width + x) * 3;
      data[o] = img.data[i];
      data[o + 1] = img.data[i + 1];
      data[o + 2] = img.data[i + 2];
    }
  }
  return { data, width, height };
}

/** Mảng phẳng lấy ở calmSheet rộng chừng này cm: đủ nhỏ để lọt giữa các vệt bóng của decal gương. */
const CALM_CM = 0.4;
/** Tìm mảng phẳng trong khoảng cao hơn MIDDLE (vẫn nằm trong tấm ở mọi ảnh chụp), để tránh được bóng người chụp ở giữa tấm gương. */
const CALM_Y = { y0: 0.26, y1: 0.76 };
/** Vân giữ lại quanh màu trung bình (mức sáng 0-255): đủ thấy hạt, mà bóng còn sót không lặp thành hoa văn. */
const CALM_GRAIN = 8;

/**
 * Như middleSheet nhưng cho decal TRƠN: chỉ lấy một mảng phẳng lặng, hơi sáng, ở giữa ảnh rồi trải ra cả tấm. Decal gương (vàng, bạc) chụp
 * lên là soi cả điện thoại và người chụp, lặp đối xứng khoảng giữa thì ra vệt như kính vạn hoa; decal trơn không có họa tiết nên một mảng
 * nhỏ là đủ màu và vân.
 */
export function calmSheet(img: Rgb): Rgb {
  const k = img.height / (PHOTO_HEIGHT_CM * SHEET_PX_PER_CM); // điểm ảnh chụp ứng với một điểm của tấm nắn phẳng
  const n = Math.max(8, Math.round(CALM_CM * SHEET_PX_PER_CM * k));
  const x0 = Math.round(MIDDLE.x0 * img.width);
  const y0 = Math.round(CALM_Y.y0 * img.height);
  const x1 = Math.max(x0, Math.round(MIDDLE.x1 * img.width) - n);
  const y1 = Math.max(y0, Math.round(CALM_Y.y1 * img.height) - n);
  const at = (x: number, y: number, c: number) => img.data[(Math.min(img.height - 1, y) * img.width + Math.min(img.width - 1, x)) * 3 + c];
  const lum = (x: number, y: number) => 0.2126 * at(x, y, 0) + 0.7152 * at(x, y, 1) + 0.0722 * at(x, y, 2);
  const step = Math.max(2, Math.round(n / 6));
  const spots: { x: number; y: number; mean: number; spread: number }[] = [];
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      let s = 0;
      let s2 = 0;
      let count = 0;
      for (let yy = y; yy < y + n; yy += 3) {
        for (let xx = x; xx < x + n; xx += 3) {
          const v = lum(xx, yy);
          s += v;
          s2 += v * v;
          count++;
        }
      }
      const mean = s / count;
      spots.push({ x, y, mean, spread: Math.sqrt(Math.max(0, s2 / count - mean * mean)) });
    }
  }
  const usual = spots.map((p) => p.mean).sort((a, b) => a - b)[Math.floor(spots.length * 0.9)];
  const cost = (p: (typeof spots)[number]) => p.spread + 0.5 * Math.abs(p.mean - usual);
  const spot = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));

  // bỏ độ sáng nghiêng dần của mảng, chỉ giữ màu trung bình và vân: trải ra không thấy mối nối
  const mid = (n - 1) / 2;
  const plane = [0, 1, 2].map((c) => {
    let s = 0;
    let sx = 0;
    let sy = 0;
    let q = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = at(spot.x + x, spot.y + y, c);
        s += v;
        sx += v * (x - mid);
        sy += v * (y - mid);
        q += (x - mid) ** 2;
      }
    }
    return { mean: s / (n * n), gx: sx / q, gy: sy / q };
  });
  const width = Math.round(SHEET_LENGTH_CM * 0.51 * SHEET_PX_PER_CM);
  const height = SHEET_LENGTH_CM * SHEET_PX_PER_CM;
  const data = new Uint8Array(width * height * 3);
  const fold = (v: number) => {
    const m = Math.round(v) % (2 * n - 2);
    return m < n ? m : 2 * n - 2 - m;
  };
  for (let y = 0; y < height; y++) {
    const py = fold(y * k);
    for (let x = 0; x < width; x++) {
      const px = fold(x * k);
      for (let c = 0; c < 3; c++) {
        const { mean, gx, gy } = plane[c];
        data[(y * width + x) * 3 + c] = clamp(mean + clamp(at(spot.x + px, spot.y + py, c) - gx * (px - mid) - gy * (py - mid) - mean, -CALM_GRAIN, CALM_GRAIN), 0, 255);
      }
    }
  }
  return { data, width, height };
}

/** Tấm mẫu nắn phẳng của một mặt decal. `exact` = dò được mép tấm nên họa tiết đúng cỡ thật. `plain` = decal trơn, không có họa tiết. */
export function readSheet(img: Rgb, side: "front" | "back", plain = false): { sheet: Rgb; exact: boolean } {
  const found = side === "front" ? trustedSheet(img, plain) : null;
  if (found) return { sheet: flattenSheet(img, found), exact: true };
  return { sheet: side === "front" && plain ? calmSheet(img) : middleSheet(img), exact: false };
}
