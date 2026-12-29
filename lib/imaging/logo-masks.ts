import { maskFromRgba } from "@/lib/nesting/contour";

/**
 * Tách ảnh logo thành các MIẾNG để cắt từ decal thật (docs/DECISIONS.md D225). Phép tính thuần trên điểm ảnh, cùng quy tắc sản xuất
 * với lời dặn AI ở lib/prompts/finish.ts:
 * - logo thường: miếng ôm theo hình logo. Phần "giấy" nằm kín trong logo (mắt, ruột chữ, đường trắng) là chỗ cắt thủng; hai màu mực
 *   sát nhau được tách bằng một đường mảnh để không dính thành một khối;
 * - logo dạng huy hiệu: giữ nguyên hình tấm, chỉ các nét (chữ, biểu tượng) bị khắc hoặc cắt thủng.
 */

/** Mặt nạ 0/1 theo khung bao sát của logo. */
export type LogoMasks = {
  width: number;
  height: number;
  /** phần mặt trước của decal còn giữ lại */
  face: Uint8Array;
  /** hàng khắc: phần của tấm hai lớp nằm dưới mặt trước (chỗ nét khắc lộ lớp sau). Logo thường: hình logo; huy hiệu: cả tấm */
  body: Uint8Array;
  /** đường viền ngoài của huy hiệu: hàng khắc thì khắc, hàng cắt thì bỏ qua (tấm kết thúc ở mép) */
  frame: Uint8Array;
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

/** Trả null khi không tách được hình logo khỏi nền (ảnh chụp, nền loang): việc đó để AI làm như bình thường. */
export function logoMasks(rgba: Uint8Array, width: number, height: number, badge: boolean): LogoMasks | null {
  const src: Pixels = { rgba, w: width, h: height };
  const found = maskFromRgba(rgba, width, height);
  // huy hiệu lấp kín cả ảnh: nền đặc không phải màu trắng chính là mặt tấm, cả khung ảnh là hình tấm
  if (!found) return null;
  const ground = found.hasTransparency ? null : borderColour(src);
  if (ground && isPhoto(src, ground)) return null;
  const wholeImage = badge && !!ground && !isLight(ground);

  const content = wholeImage ? new Uint8Array(width * height).fill(1) : withoutSpecks(found.mask.data, width, height);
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
    ink = withoutSpecks(ink, w, h);
  }

  const d = Math.max(2, Math.round(long * SEAM));
  const core = erode(ink, w, h, Math.max(2, Math.round(long * 0.003)));
  const face = Uint8Array.from(ink);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!ink[i]) continue;
      const apart = (a: number, b: number) => core[a] && core[b] && Math.hypot(rgba[a * 4] - rgba[b * 4], rgba[a * 4 + 1] - rgba[b * 4 + 1], rgba[a * 4 + 2] - rgba[b * 4 + 2]) > SEAM_CONTRAST;
      if ((x >= d && x < w - d && apart(i - d, i + d)) || (y >= d && y < h - d && apart(i - d * w, i + d * w))) face[i] = 0;
    }
  }
  if (!face.some((x) => x)) return null;
  return { width: w, height: h, face, body: ink, frame: new Uint8Array(w * h), badge: false };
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
  const frame = Uint8Array.from(label, (l) => (l > 0 && isFrame[l - 1] ? 1 : 0));
  const face = Uint8Array.from(sheet, (s, i) => (s && !art[i] ? 1 : 0));
  return { width: w, height: h, face, body: sheet, frame, badge: true };
}
