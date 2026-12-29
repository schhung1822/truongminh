import type { VariantLetter } from "@/lib/materials/variants";
import { SHEET_PX_PER_CM, type Rgb } from "./sample-sheet";

/**
 * Chọn CHỖ CẮT trên tấm decal mẫu cho một logo có kích thước thật (docs/DECISIONS.md D225). Phép tính thuần trên tấm mẫu đã nắn
 * phẳng (lib/imaging/sample-sheet.ts): logo rộng 3 cm, cao 2 cm thì mẩu decal của nó đúng 3 x 2 cm, họa tiết giữ nguyên cỡ thật.
 */

/** Một chỗ cắt, tính bằng cm từ góc trên trái của tấm đã nắn phẳng. `turned` = tấm được xoay 90 độ rồi mới cắt (logo vẫn thẳng đứng). */
export type Cut = { x: number; y: number; w: number; h: number; turned: boolean };

/**
 * Kiểu bề mặt quyết định cách chọn chỗ cắt khi chất liệu chỉ có một ô: decal chuyển màu lấy chỗ hai màu gặp nhau; các loại khác lấy
 * chỗ TIÊU BIỂU nhất, tránh vệt sáng do đèn chụp và tránh góc đặc biệt khiến khách đòi mọi cái đều cắt đúng chỗ đó.
 */
export type CutStyle = "transition" | "typical";

/** Lưới ô nhỏ 0,2 cm: đủ thấy dải màu, ô caro, vệt chuyển, mà bỏ qua vân vải. */
const CELL_CM = 0.2;
/** Logo chỉ nhỉnh hơn tấm mẫu một chút thì vẫn cắt (thu họa tiết lại tối đa ngần này), khỏi phải bỏ cả tấm. */
const OVERSIZE = 1.06;

type Grid = { w: number; h: number; c: Float32Array };

function gridOf(flat: Rgb, turned: boolean): Grid {
  const step = Math.round(CELL_CM * SHEET_PX_PER_CM);
  const gw = Math.floor(flat.width / step);
  const gh = Math.floor(flat.height / step);
  const g: Grid = { w: gw, h: gh, c: new Float32Array(gw * gh * 3) };
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const s = [0, 0, 0];
      for (let yy = y * step; yy < (y + 1) * step; yy += 2) {
        for (let xx = x * step; xx < (x + 1) * step; xx += 2) {
          const i = (yy * flat.width + xx) * 3;
          s[0] += flat.data[i];
          s[1] += flat.data[i + 1];
          s[2] += flat.data[i + 2];
        }
      }
      const n = Math.ceil(step / 2) ** 2;
      for (let k = 0; k < 3; k++) g.c[(y * gw + x) * 3 + k] = s[k] / n;
    }
  }
  if (!turned) return g;
  // xoay tấm 90 độ theo chiều kim đồng hồ, giống turnSheet
  const t: Grid = { w: gh, h: gw, c: new Float32Array(g.c.length) };
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let k = 0; k < 3; k++) t.c[(x * gh + (gh - 1 - y)) * 3 + k] = g.c[(y * gw + x) * 3 + k];
  return t;
}

/** Xoay tấm mẫu đã nắn phẳng 90 độ theo chiều kim đồng hồ. */
export function turnSheet(flat: Rgb): Rgb {
  const { width: w, height: h } = flat;
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const o = (x * h + (h - 1 - y)) * 3;
      data[o] = flat.data[i];
      data[o + 1] = flat.data[i + 1];
      data[o + 2] = flat.data[i + 2];
    }
  }
  return { data, width: h, height: w };
}

type Win = { x: number; y: number; mean: number[]; /** hai nửa của mẩu khác màu nhau bao nhiêu */ split: number; /** các phần của mẩu khác nhau bao nhiêu */ spread: number; /** cách tâm tấm, 0-1 */ off: number };

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Vùng nên tránh khi còn chỗ khác: sát mép tấm (cm), ô vuông ở bốn góc bo, và ô vuông quanh lỗ xỏ dây ở góc trên trái (đã vá bằng máy). */
const EDGE_CM = 0.25;
const CORNER_BOX_CM = 0.45;
const HOLE_BOX = { w: 1.3, h: 1.5 };

/** Chỉ giữ các chỗ nằm hẳn trong phần decal sạch; logo to quá không còn chỗ nào thì bỏ bớt điều kiện, cuối cùng là lấy hết. */
function cleanOnly(list: Win[], g: Grid, w: number, h: number, turned: boolean): Win[] {
  const edge = EDGE_CM / CELL_CM;
  const corner = CORNER_BOX_CM / CELL_CM;
  const inside = list.filter((v) => v.x >= edge && v.y >= edge && v.x + w <= g.w - edge && v.y + h <= g.h - edge);
  const offCorners = (inside.length > 0 ? inside : list).filter((v) => !((v.x < corner || v.x + w > g.w - corner) && (v.y < corner || v.y + h > g.h - corner)));
  const pool = offCorners.length > 0 ? offCorners : inside.length > 0 ? inside : list;
  // lỗ ở góc trên trái của tấm đứng; tấm xoay theo chiều kim đồng hồ thì lỗ sang góc trên phải
  const hw = (turned ? HOLE_BOX.h : HOLE_BOX.w) / CELL_CM;
  const hh = (turned ? HOLE_BOX.w : HOLE_BOX.h) / CELL_CM;
  const offHole = pool.filter((v) => v.y >= hh || (turned ? v.x + w <= g.w - hw : v.x >= hw));
  return offHole.length > 0 ? offHole : pool;
}

/** Mọi vị trí đặt được mẩu w x h (tính theo ô lưới) trên tấm, kèm số đo màu của từng chỗ. */
function windows(g: Grid, w: number, h: number): Win[] {
  // bảng cộng dồn: trung bình màu của một vùng bất kỳ tính ngay
  const W = g.w + 1;
  const sum = new Float64Array(W * (g.h + 1) * 3);
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      for (let k = 0; k < 3; k++) {
        const o = ((y + 1) * W + x + 1) * 3 + k;
        sum[o] = g.c[(y * g.w + x) * 3 + k] + sum[(y * W + x + 1) * 3 + k] + sum[((y + 1) * W + x) * 3 + k] - sum[(y * W + x) * 3 + k];
      }
    }
  }
  const mean = (x0: number, y0: number, x1: number, y1: number): number[] => {
    const n = Math.max(1, (x1 - x0) * (y1 - y0));
    return [0, 1, 2].map((k) => (sum[(y1 * W + x1) * 3 + k] - sum[(y0 * W + x1) * 3 + k] - sum[(y1 * W + x0) * 3 + k] + sum[(y0 * W + x0) * 3 + k]) / n);
  };
  const out: Win[] = [];
  for (let y = 0; y + h <= g.h; y++) {
    for (let x = 0; x + w <= g.w; x++) {
      const mx = x + Math.max(1, Math.floor(w / 2));
      const my = y + Math.max(1, Math.floor(h / 2));
      const split = Math.max(w > 1 ? dist(mean(x, y, mx, y + h), mean(mx, y, x + w, y + h)) : 0, h > 1 ? dist(mean(x, y, x + w, my), mean(x, my, x + w, y + h)) : 0);
      const parts: number[][] = [];
      const nx = Math.min(3, w);
      const ny = Math.min(3, h);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) parts.push(mean(x + Math.floor((i * w) / nx), y + Math.floor((j * h) / ny), x + Math.floor(((i + 1) * w) / nx), y + Math.floor(((j + 1) * h) / ny)));
      const m = mean(x, y, x + w, y + h);
      out.push({
        x,
        y,
        mean: m,
        split,
        spread: Math.max(...parts.map((p) => dist(p, m))),
        off: Math.hypot((x + w / 2) / g.w - 0.5, (y + h / 2) / g.h - 0.5) / 0.71,
      });
    }
  }
  return out;
}

const best = (list: Win[], value: (w: Win) => number): Win => list.reduce((a, b) => (value(b) > value(a) ? b : a));
/** Hai mẩu đè lên nhau bao nhiêu phần diện tích (0-1). */
const overlap = (a: Win, b: Win, w: number, h: number) => (Math.max(0, w - Math.abs(a.x - b.x)) * Math.max(0, h - Math.abs(a.y - b.y))) / (w * h);

/** Logo w x h cm có cắt gọn trong một tấm mẫu cỡ `sheet` (cm) không, để tấm đứng hay phải xoay ngang. null = lớn hơn tấm mẫu. */
export function sheetFit(size: { w: number; h: number }, sheet: { w: number; h: number }): { upright: boolean; turned: boolean } | null {
  const fits = (W: number, H: number) => size.w <= W * OVERSIZE && size.h <= H * OVERSIZE;
  const r = { upright: fits(sheet.w, sheet.h), turned: fits(sheet.h, sheet.w) };
  return r.upright || r.turned ? r : null;
}

export const sheetSizeCm = (flat: Pick<Rgb, "width" | "height">) => ({ w: flat.width / SHEET_PX_PER_CM, h: flat.height / SHEET_PX_PER_CM });

/**
 * Chỗ cắt cho từng biến thể của một chất liệu (D170), hoặc cho ô duy nhất của nó khi `letters` trống:
 * a = ngang chỗ hai màu gặp nhau, b = vùng màu kia, c = gọn trong một màu, d = tấm xoay 90 độ. Logo lớn hơn tấm mẫu thì lấy hết tấm
 * (nơi gọi đã kiểm bằng sheetFit). `round` = lần vẽ lại thứ mấy: mỗi lần một chỗ cắt khác chỗ của các lần trước.
 */
export function pickCuts(flat: Rgb, size: { w: number; h: number }, letters: readonly VariantLetter[], style: CutStyle, round = 0): Cut[] {
  const sheet = sheetSizeCm(flat);
  const fit = sheetFit(size, sheet) ?? { upright: size.h >= size.w, turned: size.h < size.w };
  const main = !fit.upright; // logo ngang dài quá bề rộng tấm: mọi chỗ cắt đều trên tấm xoay ngang
  const cells = (cm: number, max: number) => Math.min(max, Math.max(1, Math.round(cm / CELL_CM)));
  const cutOf = (win: Win, turned: boolean): Cut => {
    const S = turned ? { w: sheet.h, h: sheet.w } : sheet;
    // logo nhỉnh hơn tấm: lấy hết bề của tấm, giữ đúng tỉ lệ logo
    const k = Math.min(1, S.w / size.w, S.h / size.h);
    const w = size.w * k;
    const h = size.h * k;
    return { x: Math.max(0, Math.min(S.w - w, win.x * CELL_CM)), y: Math.max(0, Math.min(S.h - h, win.y * CELL_CM)), w, h, turned };
  };

  const g = gridOf(flat, main);
  const gw = cells(size.w, g.w);
  const gh = cells(size.h, g.h);
  const all = cleanOnly(windows(g, gw, gh), g, gw, gh, main);
  /** Chỗ tốt nhất theo `value` ở lần vẽ thứ `round`: các lần sau né dần những chỗ đã lấy. */
  const pick = (list: Win[], w: number, h: number, value: (v: Win) => number): Win => {
    const used: Win[] = [];
    for (;;) {
      const next = best(list, (v) => value(v) - 90 * used.reduce((s, o) => s + overlap(v, o, w, h), 0));
      if (used.length >= round) return next;
      used.push(next);
    }
  };
  const transition = (w: Win) => w.split + 0.3 * w.spread - 6 * w.off;

  if (letters.length === 0) {
    if (style === "transition") return [cutOf(pick(all, gw, gh, transition), main)];
    const avg = [0, 1, 2].map((k) => all.reduce((s, w) => s + w.mean[k], 0) / all.length);
    const spreads = all.map((w) => w.spread).sort((x, y) => x - y);
    const usual = spreads[Math.floor(spreads.length / 2)];
    return [cutOf(pick(all, gw, gh, (w) => -dist(w.mean, avg) - 0.5 * Math.abs(w.spread - usual) - 10 * w.off), main)];
  }

  const a = pick(all, gw, gh, transition);
  const c = pick(all, gw, gh, (w) => -w.spread - w.split - 0.02 * dist(w.mean, a.mean) - 3 * w.off);
  const b = pick(all, gw, gh, (w) => dist(w.mean, c.mean) + 0.5 * dist(w.mean, a.mean) - 60 * overlap(w, a, gw, gh) - 60 * overlap(w, c, gw, gh) - 4 * w.off);
  return letters.map((letter) => {
    if (letter === "a") return cutOf(a, main);
    if (letter === "b") return cutOf(b, main);
    if (letter === "c") return cutOf(c, main);
    // d: xoay tấm so với các ô kia, nếu xoay rồi vẫn đủ chỗ cho logo; không đủ thì lấy một chỗ khác hẳn ba chỗ trên
    if (main ? fit.upright : fit.turned) {
      const t = gridOf(flat, !main);
      const tw = cells(size.w, t.w);
      const th = cells(size.h, t.h);
      return cutOf(pick(cleanOnly(windows(t, tw, th), t, tw, th, !main), tw, th, transition), !main);
    }
    return cutOf(best(all, (w) => dist(w.mean, a.mean) - 80 * [a, b, c].reduce((s, o) => s + overlap(w, o, gw, gh), 0)), main);
  });
}

/** Mẩu decal của một chỗ cắt, lấy từ tấm mẫu đã nắn phẳng (tự xoay tấm nếu chỗ cắt nằm trên tấm xoay). */
export function cropCut(flat: Rgb, cut: Cut): Rgb {
  const src = cut.turned ? turnSheet(flat) : flat;
  const k = SHEET_PX_PER_CM;
  const w = Math.min(src.width, Math.max(1, Math.round(cut.w * k)));
  const h = Math.min(src.height, Math.max(1, Math.round(cut.h * k)));
  const x0 = Math.max(0, Math.min(src.width - w, Math.round(cut.x * k)));
  const y0 = Math.max(0, Math.min(src.height - h, Math.round(cut.y * k)));
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * src.width + x0) * 3;
    data.set(src.data.subarray(from, from + w * 3), y * w * 3);
  }
  return { data, width: w, height: h };
}
