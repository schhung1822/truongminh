import { maskFromRgba } from "@/lib/nesting/contour";

/**
 * Tách ảnh logo thành các MIẾNG để cắt từ decal thật (docs/DECISIONS.md D225). Phép tính thuần trên điểm ảnh, cùng quy tắc sản xuất
 * với lời dặn AI ở lib/prompts/finish.ts:
 * - logo thường: miếng ôm theo hình logo. Phần "giấy" nằm kín trong logo (mắt, ruột chữ, đường trắng) là chỗ cắt thủng; hai màu mực
 *   sát nhau được tách bằng một đường mảnh để không dính thành một khối;
 * - hình vẽ bằng NÉT VIỀN (con gà viền đen, thân xám hoặc trắng): phần thân là mặt decal, nét viền là nét khắc. Hàng cắt chỉ có một
 *   lớp nên viền ngoài nhập vào thân, chỉ các nét nằm trong hình (kẽ lông, khe giữa hai mảng) là khe cắt;
 * - logo dạng huy hiệu: giữ nguyên hình tấm, chỉ các nét (chữ, biểu tượng) bị khắc hoặc cắt thủng.
 */

/** Mặt nạ 0/1 theo khung bao sát của logo. */
export type LogoMasks = {
  width: number;
  height: number;
  /** hàng khắc: phần mặt trước của decal còn giữ lại */
  face: Uint8Array;
  /** hàng cắt: phần của tấm một lớp còn lại sau khi cắt */
  cut: Uint8Array;
  /** hàng khắc: phần của tấm hai lớp nằm dưới mặt trước (chỗ nét khắc lộ lớp sau). Logo thường: hình logo; huy hiệu: cả tấm */
  body: Uint8Array;
  /** nét viền của hình vẽ: đã là đường bao lộ lớp sau nên không nới thêm viền quanh nó */
  outline: Uint8Array;
  badge: boolean;
};

/** Đốm nhỏ hơn ngần này so với khung bao là nhiễu nén ảnh, không phải nét của logo. */
const SPECK = 0.00015;
/** Bề rộng nửa đường tách giữa hai màu mực, so với cạnh dài của logo. */
const SEAM = 0.0045;
/** Hai màu chênh từ ngần này (khoảng cách RGB) mới là hai màu mực khác nhau, dưới đó là chuyển sắc trong một màu. */
const SEAM_CONTRAST = 85;

const INF = 1e12;

/** Bình phương khoảng cách (điểm ảnh) từ mỗi điểm tới điểm 1 gần nhất của mặt nạ (Felzenszwalb, hai lượt). */
export function distanceSq(mask: Uint8Array, w: number, h: number): Float64Array {
  const out = new Float64Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const pass = (len: number, at: (q: number) => number) => {
    for (let q = 0; q < len; q++) f[q] = out[at(q)];
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (k > 0 && s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      out[at(q)] = Math.min(INF, (q - v[k]) * (q - v[k]) + f[v[k]]);
    }
  };
  for (let x = 0; x < w; x++) pass(h, (q) => q * w + x);
  for (let y = 0; y < h; y++) pass(w, (q) => y * w + q);
  return out;
}

/** Nới mặt nạ ra `r` điểm ảnh. */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceSq(mask, w, h);
  return Uint8Array.from(d, (x) => (x <= r * r ? 1 : 0));
}

/** Co mặt nạ vào `r` điểm ảnh; mép ảnh cũng tính là ra ngoài. */
function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const W = w + 2;
  const inverse = new Uint8Array(W * (h + 2)).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) inverse[(y + 1) * W + x + 1] = mask[y * w + x] ? 0 : 1;
  const d = distanceSq(inverse, W, h + 2);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = d[(y + 1) * W + x + 1] > r * r ? 1 : 0;
  return out;
}

/** Nới (hoặc co, `shrink`) theo ô vuông `r`: nhanh gấp nhiều lần dilate/erode, dùng cho bước dò không cần góc tròn. Ngoài ảnh tính là trống. */
function boxed(mask: Uint8Array, w: number, h: number, r: number, shrink: boolean): Uint8Array<ArrayBuffer> {
  const line = (from: Uint8Array, to: Uint8Array, len: number, at: (q: number) => number) => {
    let n = 0;
    for (let q = 0; q < Math.min(r, len); q++) n += from[at(q)];
    for (let q = 0; q < len; q++) {
      if (q + r < len) n += from[at(q + r)];
      if (q - r - 1 >= 0) n -= from[at(q - r - 1)];
      to[at(q)] = (shrink ? n === 2 * r + 1 : n > 0) ? 1 : 0;
    }
  };
  const a = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) line(mask, a, w, (q) => y * w + q);
  for (let x = 0; x < w; x++) line(a, out, h, (q) => q * w + x);
  return out;
}

type Blob = { size: number; x0: number; y0: number; x1: number; y1: number };

/** Các mảnh liền nhau của mặt nạ: `label[i]` = số mảnh (từ 1), 0 = ngoài mặt nạ. */
function blobs(mask: Uint8Array, w: number, h: number): { label: Int32Array; list: Blob[] } {
  const label = new Int32Array(w * h);
  const list: Blob[] = [];
  const stack = new Int32Array(w * h);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const b: Blob = { size: 0, x0: w, y0: h, x1: 0, y1: 0 };
    list.push(b);
    let top = 0;
    stack[top++] = s;
    label[s] = list.length;
    while (top > 0) {
      const i = stack[--top];
      const x = i % w;
      const y = (i - x) / w;
      b.size++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      if (x > 0 && mask[i - 1] && !label[i - 1]) label[(stack[top++] = i - 1)] = list.length;
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) label[(stack[top++] = i + 1)] = list.length;
      if (y > 0 && mask[i - w] && !label[i - w]) label[(stack[top++] = i - w)] = list.length;
      if (y < h - 1 && mask[i + w] && !label[i + w]) label[(stack[top++] = i + w)] = list.length;
    }
  }
  return { label, list };
}

/** Bỏ các mảnh quá nhỏ (nhiễu). */
function withoutSpecks(mask: Uint8Array, w: number, h: number): Uint8Array<ArrayBuffer> {
  const { label, list } = blobs(mask, w, h);
  const min = Math.max(6, SPECK * w * h);
  return Uint8Array.from(label, (l) => (l > 0 && list[l - 1].size >= min ? 1 : 0));
}

/** Lấp mọi lỗ kín bên trong mặt nạ. */
function filled(mask: Uint8Array, w: number, h: number): Uint8Array {
  const { label, list } = blobs(Uint8Array.from(mask, (m) => (m ? 0 : 1)), w, h);
  const open = list.map((b) => b.x0 === 0 || b.y0 === 0 || b.x1 === w - 1 || b.y1 === h - 1);
  return Uint8Array.from(mask, (m, i) => (m || !open[label[i] - 1] ? 1 : 0));
}

type Pixels = { rgba: Uint8Array; w: number; h: number };

const colourDist = (p: Uint8Array, i: number, c: readonly number[]) => Math.hypot(p[i * 4] - c[0], p[i * 4 + 1] - c[1], p[i * 4 + 2] - c[2]);

/** Màu giữa của các điểm ở viền ảnh: màu nền của logo nền đặc. */
function borderColour({ rgba, w, h }: Pixels): number[] {
  const at: number[] = [];
  for (let x = 0; x < w; x++) at.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) at.push(y * w, y * w + w - 1);
  return [0, 1, 2].map((c) => at.map((i) => rgba[i * 4 + c]).sort((a, b) => a - b)[at.length >> 1]);
}

/** Các màu chính trong một vùng (điểm trong suốt là một "màu" riêng: `null`), nhiều nhất trước. */
function mainColours({ rgba }: Pixels, inside: Uint8Array): { colour: number[] | null; share: number }[] {
  const bins = new Map<number, { n: number; s: number[] }>();
  let total = 0;
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    total++;
    const clear = rgba[i * 4 + 3] < 128;
    const key = clear ? -1 : ((rgba[i * 4] >> 5) << 6) | ((rgba[i * 4 + 1] >> 5) << 3) | (rgba[i * 4 + 2] >> 5);
    const b = bins.get(key) ?? { n: 0, s: [0, 0, 0] };
    b.n++;
    for (let c = 0; c < 3; c++) b.s[c] += rgba[i * 4 + c];
    bins.set(key, b);
  }
  const list = [...bins.entries()].map(([key, b]) => ({ colour: key === -1 ? null : b.s.map((x) => x / b.n), n: b.n })).sort((a, b) => b.n - a.n);
  // gộp các ngăn màu sát nhau (một màu rơi vào hai ngăn cạnh nhau)
  const out: { colour: number[] | null; n: number }[] = [];
  for (const x of list) {
    const same = out.find((o) => (o.colour && x.colour ? Math.hypot(...o.colour.map((v, k) => v - x.colour![k])) < 45 : o.colour === x.colour));
    if (same) same.n += x.n;
    else out.push({ ...x });
  }
  return out.sort((a, b) => b.n - a.n).map((x) => ({ colour: x.colour, share: x.n / Math.max(1, total) }));
}

function crop(p: Pixels, box: Blob): Pixels {
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) rgba.set(p.rgba.subarray(((y + box.y0) * p.w + box.x0) * 4, ((y + box.y0) * p.w + box.x0 + w) * 4), y * w * 4);
  return { rgba, w, h };
}

const cropMask = (m: Uint8Array, w: number, box: Blob): Uint8Array<ArrayBuffer> => {
  const cw = box.x1 - box.x0 + 1;
  const out = new Uint8Array(cw * (box.y1 - box.y0 + 1));
  for (let y = box.y0; y <= box.y1; y++) out.set(m.subarray(y * w + box.x0, y * w + box.x1 + 1), (y - box.y0) * cw);
  return out;
};

function boundsOfMask(m: Uint8Array, w: number, h: number): Blob | null {
  const b: Blob = { size: 0, x0: w, y0: h, x1: -1, y1: -1 };
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    b.size++;
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y;
    if (y > b.y1) b.y1 = y;
  }
  return b.size > 0 ? b : null;
}

/** Màu nhạt phải cách màu giấy ít nhất ngần này (khoảng cách RGB) mới là màu tô, dưới đó là giấy ngả màu hay nhiễu nén ảnh. */
const PALE = 20;
/** Mảng nhạt nằm trơ trên giấy, không có viền bao: phải rõ hơn, kẻo nhặt cả vệt tô sáng quanh dòng ghi chú. */
const PALE_OPEN = 36;
/** Trong một mảng tô phẳng, ít nhất ngần này điểm phải sát màu chung của mảng. Bóng đổ mờ dần thì không đạt. */
const FLAT_SHARE = 0.75;

/**
 * Các mảng TÔ MÀU NHẠT gần giống giấy (thân xám nhạt trong viền đen). Ngưỡng tách mực bỏ qua chúng, làm hình bị rỗng ruột chỉ còn nét viền.
 * Chỉ nhận mảng phẳng một màu: bóng đổ và viền mờ quanh nét là chuyển sắc nên bị loại.
 */
function paleFills({ rgba, w, h }: Pixels, content: Uint8Array, ink: Uint8Array, paper: readonly number[], least = PALE): Uint8Array<ArrayBuffer> {
  const pale = Uint8Array.from(content, (c, i) => (c && !ink[i] && rgba[i * 4 + 3] >= 128 && colourDist(rgba, i, paper) > least ? 1 : 0));
  const min = Math.max(12, SPECK * w * h);
  if (pale.reduce((s, x) => s + x, 0) < min) return new Uint8Array(w * h);
  // co vào một chút để bỏ lớp điểm pha màu sát nét mực
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.003));
  const { label, list } = blobs(boxed(pale, w, h, r, true), w, h);
  const sum = list.map(() => [0, 0, 0]);
  for (let i = 0; i < label.length; i++) if (label[i]) for (let c = 0; c < 3; c++) sum[label[i] - 1][c] += rgba[i * 4 + c];
  const mean = list.map((b, k) => sum[k].map((v) => v / b.size));
  const close = new Uint32Array(list.length);
  for (let i = 0; i < label.length; i++) if (label[i] && colourDist(rgba, i, mean[label[i] - 1]) < 10) close[label[i] - 1]++;
  const keep = list.map((b, k) => b.size >= min && close[k] >= FLAT_SHARE * b.size);
  const core = Uint8Array.from(label, (l) => (l > 0 && keep[l - 1] ? 1 : 0));
  if (!core.some((x) => x)) return core;
  const near = boxed(core, w, h, 2 * r, false);
  return Uint8Array.from(near, (n, i) => (n && content[i] && !ink[i] ? 1 : 0));
}

/** Nét viền phải mảnh: nửa bề rộng không quá ngần này so với cạnh dài của hình. */
const STROKE = 0.026;

/**
 * NÉT VIỀN của những hình vẽ có đường bao bằng một màu và tô màu khác bên trong. Mỗi mảnh liền nhau của logo xét riêng (con gà có viền,
 * dòng chữ bên dưới thì không). Trả mặt nạ rỗng khi logo không vẽ kiểu này.
 */
function outlines(px: Pixels, solid: Uint8Array): Uint8Array<ArrayBuffer> {
  const { w, h } = px;
  const out = new Uint8Array(w * h);
  const { label, list } = blobs(solid, w, h);
  for (const [k, b] of list.entries()) {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    const long = Math.max(bw, bh);
    if (long < 24 || b.size < 0.002 * w * h) continue;
    const sub = crop(px, b);
    const mine = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) mine[y * bw + x] = label[(y + b.y0) * w + x + b.x0] === k + 1 ? 1 : 0;
    // màu ở ngay trong mép ngoài của mảnh: nếu là hình có viền thì đó là màu viền
    const edgeAt = Math.max(2, Math.round(long * 0.006));
    const deeper = boxed(mine, bw, bh, edgeAt + 2, true);
    const rim = mainColours(sub, boxed(mine, bw, bh, edgeAt, true).map((m, i) => (m && !deeper[i] ? 1 : 0)))[0];
    if (!rim?.colour || rim.share < 0.7) continue;
    const edge = rim.colour;
    const fill = mainColours(sub, mine).find((c) => c.colour && Math.hypot(...c.colour.map((v, j) => v - edge[j])) > SEAM_CONTRAST)?.colour;
    if (!fill) continue;
    const half = 0.5 * Math.hypot(...fill.map((v, j) => v - edge[j]));
    // phần tô là mảng thật sự có bề dày: lớp điểm pha màu ở mép ngoài của nét vẫn thuộc về nét
    const r = Math.max(2, Math.round(long * 0.004));
    const thick = boxed(boxed(Uint8Array.from(mine, (m, i) => (m && colourDist(sub.rgba, i, edge) >= half ? 1 : 0)), bw, bh, r, true), bw, bh, r + 1, false);
    const inside = Uint8Array.from(mine, (m, i) => (m && thick[i] && colourDist(sub.rgba, i, edge) >= half ? 1 : 0));
    const line = Uint8Array.from(mine, (m, i) => (m && !inside[i] ? 1 : 0));
    const count = (m: Uint8Array) => m.reduce((s, x) => s + x, 0);
    const lineSize = count(line);
    // phần tô là phần lớn, nét thì mảnh
    if (count(inside) < 1.2 * lineSize) continue;
    if (count(boxed(line, bw, bh, Math.round(long * STROKE), true)) > 0.02 * lineSize) continue;
    // phần tô được nét bao kín: hầu như không chạm ra ngoài
    let open = 0;
    let border = 0;
    for (let i = 0; i < inside.length; i++) {
      if (!inside[i]) continue;
      const x = i % bw;
      const sides = [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i >= bw ? i - bw : -1, i < bw * (bh - 1) ? i + bw : -1];
      if (sides.some((j) => j < 0 || !mine[j])) open++;
      else if (sides.some((j) => line[j])) border++;
    }
    if (open > 0.1 * (open + border)) continue;
    for (let i = 0; i < line.length; i++) if (line[i]) out[(Math.floor(i / bw) + b.y0) * w + (i % bw) + b.x0] = 1;
  }
  return out;
}

/** Tranh nét chỉ xét cho mảnh lớn của logo (so với cạnh dài): chữ O nét mảnh thì lòng chữ vẫn là lỗ. */
const DRAWING = 0.45;

/**
 * TRANH NÉT: con vật, biểu tượng chỉ vẽ bằng nét viền, thân để trắng như giấy hoặc trong suốt. Cắt đúng theo nét thì ra sợi viền rỗng ruột,
 * vừa kỳ vừa không ép được, nên thân hình được tính là phần tô. Trả phần thân của các mảnh như vậy (rỗng nếu không có).
 */
function whiteBodies(px: Pixels, ink: Uint8Array, drawn: Uint8Array, paper: readonly number[]): { body: Uint8Array<ArrayBuffer>; outline: Uint8Array<ArrayBuffer> } | null {
  const { w, h } = px;
  const whole = filled(ink, w, h);
  const { label, list } = blobs(whole, w, h);
  const holes = new Uint32Array(list.length);
  const taken = new Uint8Array(list.length);
  for (let i = 0; i < label.length; i++) {
    if (!label[i]) continue;
    if (!ink[i]) holes[label[i] - 1]++;
    if (drawn[i]) taken[label[i] - 1] = 1;
  }
  const maybe = list.map((b, k) => !taken[k] && Math.max(b.x1 - b.x0, b.y1 - b.y0) >= DRAWING * Math.max(w, h) && holes[k] > 1.2 * (b.size - holes[k]));
  if (!maybe.some((x) => x)) return null;
  const candidate = Uint8Array.from(label, (l) => (l > 0 && maybe[l - 1] ? 1 : 0));
  const rgba = Uint8Array.from(px.rgba);
  for (let i = 0; i < candidate.length; i++) if (candidate[i] && !ink[i]) rgba.set([paper[0], paper[1], paper[2], 255], i * 4);
  const outline = outlines({ rgba, w, h }, candidate);
  const yes = new Uint8Array(list.length);
  for (let i = 0; i < outline.length; i++) if (outline[i]) yes[label[i] - 1] = 1;
  const body = Uint8Array.from(candidate, (c, i) => (c && yes[label[i] - 1] && !outline[i] ? 1 : 0));
  return yes.some((x) => x) ? { body, outline } : null;
}

/** Thêm một vòng điểm trống quanh mặt nạ, để mép ảnh cũng tính là mép hình. */
function padMask(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array((w + 2) * (h + 2));
  for (let y = 0; y < h; y++) out.set(m.subarray(y * w, (y + 1) * w), (y + 1) * (w + 2) + 1);
  return out;
}

/** Hàng cắt của hình có nét viền: viền ngoài nhập vào thân nên miếng giữ đúng cỡ và dáng logo, nét nằm trong hình thành khe cắt. */
function cutOfOutlined(solid: Uint8Array, outline: Uint8Array, w: number, h: number): Uint8Array<ArrayBuffer> {
  const depth = distanceSq(Uint8Array.from(padMask(solid, w, h), (m) => (m ? 0 : 1)), w + 2, h + 2);
  const deep = (i: number) => Math.sqrt(depth[(Math.floor(i / w) + 1) * (w + 2) + (i % w) + 1]);
  // bề rộng nét: từ mép ngoài vào tới chỗ bắt đầu phần tô
  const widths: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    if (!outline[i]) continue;
    const x = i % w;
    const touches = (x > 0 && solid[i - 1] && !outline[i - 1]) || (x < w - 1 && solid[i + 1] && !outline[i + 1]) || (i >= w && solid[i - w] && !outline[i - w]) || (i < w * (h - 1) && solid[i + w] && !outline[i + w]);
    if (touches) widths.push(deep(i));
  }
  if (widths.length === 0) return Uint8Array.from(solid);
  widths.sort((a, b) => a - b);
  const band = widths[widths.length >> 1] * 1.3 + 1;
  // khe cắt: bỏ các đoạn quá mảnh và khe quá bé, rồi bỏ mẩu decal vụn kẹt giữa khe, vì máy không cắt được mà gỡ cũng rách
  const r = Math.max(1, 0.18 * band);
  const slots = dilate(erode(Uint8Array.from(outline, (o, i) => (o && deep(i) > band ? 1 : 0)), w, h, r), w, h, r);
  const big = (mask: Uint8Array, least: number) => {
    const { label, list } = blobs(mask, w, h);
    return Uint8Array.from(label, (l) => (l > 0 && list[l - 1].size >= least ? 1 : 0));
  };
  const slot = big(slots, 0.6 * band * band);
  return big(Uint8Array.from(solid, (s, i) => (s && !slot[i] ? 1 : 0)), band * band);
}

const isLight = (c: readonly number[]) => Math.min(...c) >= 225;

/** Nền của một tệp logo phẳng đều màu; ảnh chụp thì sáng tối lệch nhau quá ngần này (khoảng cách RGB) ở viền ảnh. */
const FLAT_GROUND = 16;

function isPhoto({ rgba, w, h }: Pixels, ground: readonly number[]): boolean {
  let off = 0;
  let n = 0;
  const see = (i: number) => {
    n++;
    if (colourDist(rgba, i, ground) > FLAT_GROUND) off++;
  };
  for (let x = 0; x < w; x++) {
    see(x);
    see((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    see(y * w);
    see(y * w + w - 1);
  }
  return off / n > 0.12;
}

/** Huy hiệu là MỘT tấm liền. Logo bị đánh dấu nhầm (biểu tượng rời, chữ rời) thì phải cắt theo hình như logo thường. */
function isOnePiece(sheet: Uint8Array, w: number, h: number): boolean {
  const { list } = blobs(sheet, w, h);
  const total = list.reduce((s, b) => s + b.size, 0);
  const big = list.reduce((a, b) => (b.size > a.size ? b : a));
  return big.size > 0.85 * total && big.x1 - big.x0 > 0.85 * w && big.y1 - big.y0 > 0.85 * h;
}

/** Vạch kẻ ở mép ảnh dày không quá ngần này so với cạnh ngắn của ảnh; dày hơn là một dải màu, không phải vạch kẻ. */
const EDGE_LINE = 0.02;

/**
 * Ảnh logo cắt từ màn hình hay dính một VẠCH KẺ mảnh ở mép (viền khung chat, vạch phân cách): vài hàng hoặc cột ngoài cùng đều một
 * màu, khác màu nền bên trong. Chỉ chừng đó đã làm viền ảnh "không đều màu" như ảnh chụp. Trả ảnh đã gọt các vạch đó, hoặc chính `p`
 * khi mép ảnh không có vạch nào.
 */
function withoutEdgeLines(p: Pixels): Pixels {
  const limit = Math.max(2, Math.round(Math.min(p.w, p.h) * EDGE_LINE));
  if (p.w < 10 * limit || p.h < 10 * limit) return p;
  for (let i = 3; i < p.rgba.length; i += 4) if (p.rgba[i] < 250) return p; // nền trong suốt thì không có chuyện này
  const ground = borderColour(crop(p, { size: 0, x0: limit, y0: limit, x1: p.w - 1 - limit, y1: p.h - 1 - limit }));
  // một hàng (hoặc cột) là vạch kẻ: gần như cả hàng một màu, và màu đó khác nền bên trong
  const isLine = (at: (k: number) => number, n: number): boolean => {
    const mid = [0, 1, 2].map((c) => Array.from({ length: n }, (_, k) => p.rgba[at(k) * 4 + c]).sort((a, b) => a - b)[n >> 1]);
    let same = 0;
    for (let k = 0; k < n; k++) if (colourDist(p.rgba, at(k), mid) <= FLAT_GROUND) same++;
    return same >= 0.9 * n && Math.hypot(mid[0] - ground[0], mid[1] - ground[1], mid[2] - ground[2]) > FLAT_GROUND / 2;
  };
  const peel = (line: (d: number) => boolean): number => {
    let d = 0;
    while (d < limit && line(d)) d++;
    return d < limit ? d : 0; // kín cả dải: đó là một dải màu của ảnh, để nguyên
  };
  const top = peel((d) => isLine((k) => d * p.w + k, p.w));
  const bottom = peel((d) => isLine((k) => (p.h - 1 - d) * p.w + k, p.w));
  const left = peel((d) => isLine((k) => k * p.w + d, p.h));
  const right = peel((d) => isLine((k) => k * p.w + p.w - 1 - d, p.h));
  if (top + bottom + left + right === 0) return p;
  return crop(p, { size: 0, x0: left, y0: top, x1: p.w - 1 - right, y1: p.h - 1 - bottom });
}

/** Trả null khi không tách được hình logo khỏi nền (ảnh chụp, nền loang): việc đó để AI làm như bình thường. */
export function logoMasks(rgba: Uint8Array, width: number, height: number, badge: boolean): LogoMasks | null {
  const whole: Pixels = { rgba, w: width, h: height };
  const masks = masksOf(whole, badge);
  if (masks) return masks;
  // không tách được: thử lại sau khi gọt vạch kẻ ở mép ảnh. Logo đang tách được thì không qua bước này, kết quả giữ nguyên.
  const trimmed = withoutEdgeLines(whole);
  return trimmed === whole ? null : masksOf(trimmed, badge);
}

function masksOf(src: Pixels, badge: boolean): LogoMasks | null {
  const { rgba, w: width, h: height } = src;
  const found = maskFromRgba(rgba, width, height);
  // huy hiệu lấp kín cả ảnh: nền đặc không phải màu trắng chính là mặt tấm, cả khung ảnh là hình tấm
  if (!found) return null;
  const ground = found.hasTransparency ? null : borderColour(src);
  if (ground && isPhoto(src, ground)) return null;
  const wholeImage = badge && !!ground && !isLight(ground);

  // mảng tô nhạt không có viền bao kín thì lúc loang nền đã bị cuốn đi theo giấy: nhặt lại
  const all = () => new Uint8Array(width * height).fill(1);
  const washed = ground && !badge ? paleFills(src, all(), found.mask.data, ground, PALE_OPEN) : null;
  const content = wholeImage ? all() : withoutSpecks(washed ? Uint8Array.from(washed, (v, i) => (v || found.mask.data[i] ? 1 : 0)) : found.mask.data, width, height);
  const box = boundsOfMask(content, width, height);
  if (!box || box.x1 - box.x0 < 8 || box.y1 - box.y0 < 8) return null;
  const px = crop(src, box);
  const inside = cropMask(content, width, box);
  const sheet = badge ? filled(inside, px.w, px.h) : null;
  return sheet && isOnePiece(sheet, px.w, px.h) ? badgeMasks(px, sheet) : silhouetteMasks(px, inside, ground);
}

/**
 * Logo nền trong: mảng trắng chạm ra phần trong suốt là MỰC trắng (chữ trắng của logo dùng trên nền tối), không phải lỗ. Riêng dải trắng ôm
 * quanh cả logo là viền giấy của nhãn dán, vẫn bỏ.
 */
function withOpenWhite(ink: Uint8Array, content: Uint8Array, w: number, h: number): Uint8Array<ArrayBuffer> {
  const { label, list } = blobs(Uint8Array.from(content, (c, i) => (c && !ink[i] ? 1 : 0)), w, h);
  const touches = new Uint32Array(list.length);
  for (let i = 0; i < label.length; i++) {
    if (!label[i]) continue;
    const x = i % w;
    const out = x === 0 || x === w - 1 || i < w || i >= label.length - w || !content[i - 1] || !content[i + 1] || !content[i - w] || !content[i + w];
    if (out) touches[label[i] - 1]++;
  }
  const isWhiteInk = list.map((b, k) => touches[k] > 0.25 * Math.sqrt(b.size) && !(b.x1 - b.x0 > 0.9 * w && b.y1 - b.y0 > 0.9 * h));
  return Uint8Array.from(ink, (v, i) => (v || (label[i] > 0 && isWhiteInk[label[i] - 1]) ? 1 : 0));
}

function silhouetteMasks(px: Pixels, content: Uint8Array<ArrayBuffer>, ground: number[] | null): LogoMasks | null {
  const { rgba, w, h } = px;
  const long = Math.max(w, h);
  // "giấy": màu nền (logo nền đặc) hoặc màu trắng (logo nền trong), nằm kín trong hình logo. Logo mà gần hết là trắng thì trắng là mực.
  const paper = ground ?? [255, 255, 255];
  const isInk = (tolerance: number) => Uint8Array.from(content, (c, i) => (c && colourDist(rgba, i, paper) > tolerance ? 1 : 0));
  let ink = isInk(48);
  const share = ink.reduce((s, x) => s + x, 0) / Math.max(1, content.reduce((s, x) => s + x, 0));
  if (share < 0.3) ink = content;
  else {
    // ranh giới nằm giữa màu mực và màu giấy, để nét trắng mảnh không bị viền mờ quanh nó ăn mất
    const main = mainColours(px, ink)[0]?.colour ?? null;
    if (main) ink = isInk(Math.min(110, Math.max(48, 0.45 * Math.hypot(...main.map((v, k) => v - paper[k])))));
    if (!ground) ink = withOpenWhite(ink, content, w, h);
    const pale = paleFills(px, content, ink, paper);
    ink = withoutSpecks(Uint8Array.from(ink, (v, i) => (v || pale[i] ? 1 : 0)), w, h);
    // chấm hở li ti sót lại giữa phần tô nhạt và nét viền
    if (pale.some((x) => x)) {
      const { label, list } = blobs(Uint8Array.from(ink, (v) => (v ? 0 : 1)), w, h);
      ink = Uint8Array.from(ink, (v, i) => (v || list[label[i] - 1].size < 2 * SPECK * w * h ? 1 : 0));
    }
  }
  let outline = outlines(px, ink);
  const white = whiteBodies(px, ink, outline, paper);
  if (white) {
    ink = Uint8Array.from(ink, (v, i) => (v || white.body[i] || white.outline[i] ? 1 : 0));
    outline = outline.map((v, i) => (v || white.outline[i] ? 1 : 0));
  }
  const drawn = outline.some((x) => x);

  const d = Math.max(2, Math.round(long * SEAM));
  const plain = drawn ? Uint8Array.from(ink, (v, i) => (v && !outline[i] ? 1 : 0)) : ink;
  const core = erode(plain, w, h, Math.max(2, Math.round(long * 0.003)));
  const face = Uint8Array.from(plain);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!plain[i]) continue;
      const apart = (a: number, b: number) => core[a] && core[b] && Math.hypot(rgba[a * 4] - rgba[b * 4], rgba[a * 4 + 1] - rgba[b * 4 + 1], rgba[a * 4 + 2] - rgba[b * 4 + 2]) > SEAM_CONTRAST;
      if ((x >= d && x < w - d && apart(i - d, i + d)) || (y >= d && y < h - d && apart(i - d * w, i + d * w))) face[i] = 0;
    }
  }
  if (!face.some((x) => x)) return null;
  const cut = drawn ? cutOfOutlined(ink, outline, w, h).map((c, i) => (c && (outline[i] || face[i]) ? 1 : 0)) : face;
  return { width: w, height: h, face, cut, body: ink, outline, badge: false };
}

function badgeMasks(px: Pixels, sheet: Uint8Array): LogoMasks | null {
  const { rgba, w, h } = px;
  const long = Math.max(w, h);
  // bỏ rìa: điểm ảnh ở mép tấm bị pha với nền nên trông như một nét mảnh
  const rim = Math.max(2, Math.round(long * 0.004));
  const inner = erode(sheet, w, h, rim);
  const colours = mainColours(px, inner);
  if (colours.length === 0) return null;
  const plate = colours[0].colour;
  const other = colours.find((c, k) => k > 0 && c.colour)?.colour ?? null;
  const limit = plate && other ? Math.min(130, Math.max(45, 0.45 * Math.hypot(...plate.map((v, k) => v - other[k])))) : 60;
  const isArt = (i: number) => (rgba[i * 4 + 3] < 128 ? plate !== null : plate === null || colourDist(rgba, i, plate) > limit);
  let art = withoutSpecks(Uint8Array.from(inner, (m, i) => (m && isArt(i) ? 1 : 0)), w, h);
  const area = sheet.reduce((s, x) => s + x, 0);
  // nét khắc / cắt luôn là phần nhỏ (D122): mảng quá lớn thì chỉ lấy đường viền của nó
  if (art.reduce((s, x) => s + x, 0) > 0.5 * area) {
    const deep = erode(art, w, h, Math.max(3, Math.round(long * 0.009)));
    art = Uint8Array.from(art, (a, i) => (a && !deep[i] ? 1 : 0));
  }
  const { label, list } = blobs(art, w, h);
  const isFrame = list.map((b) => b.x1 - b.x0 > 0.85 * w && b.y1 - b.y0 > 0.85 * h);
  const face = Uint8Array.from(sheet, (s, i) => (s && !art[i] ? 1 : 0));
  // hàng cắt: tấm kết thúc ở mép, đường viền ngoài của huy hiệu không cắt cũng không vẽ
  const cut = Uint8Array.from(face, (f, i) => (f || (label[i] > 0 && isFrame[label[i] - 1]) ? 1 : 0));
  return { width: w, height: h, face, cut, body: sheet, outline: new Uint8Array(w * h), badge: true };
}
