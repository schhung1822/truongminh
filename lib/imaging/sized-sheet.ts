import sharp, { type OverlayOptions } from "sharp";
import type { FinishKind } from "@/lib/prompts/finish";
import type { VariantLetter } from "@/lib/materials/variants";
import { dilate, logoMasks, type LogoMasks } from "./logo-masks";
import type { Rgb } from "./sample-sheet";
import { cropCut, pickCuts, type Cut, type CutStyle } from "./sheet-cut";

/**
 * Ghép ảnh catalog ĐÚNG CỠ THẬT (docs/DECISIONS.md D225): logo rộng 3 cm thì miếng decal trong ảnh là đúng 3 cm cắt ra từ ảnh chụp tấm
 * mẫu, nên ô caro, dải màu, đường chéo nằm trên logo y như lúc cắt thật.
 *
 * Từ D227 bản ghép này KHÔNG còn là ảnh gửi khách: ảnh chụp tấm mẫu chỉ khoảng 60-75 điểm ảnh mỗi cm nên bản ghép mờ và phẳng. Nó là
 * ẢNH DẪN BỐ CỤC gửi kèm logo và ảnh chất liệu cho AI vẽ lại thành ảnh chụp thật (lib/imaging/sized-guide.ts, lib/prompts/sized.ts).
 * Chỉ nhờ AI "làm nét" bản ghép mà không gửi ảnh chất liệu thì nó đổi màu và tự thêm vân vải (đã thử ở D225).
 */

/** Cạnh dài của ảnh logo lúc tách hình: đủ mịn để mép cắt không răng cưa. */
const MASK_EDGE = 1300;
/** Miếng logo chiếm tối đa ngần này bề rộng, bề cao của ô (chừa chỗ cho số và thẻ nhãn). Ảnh dẫn cho AI dùng mức lớn hơn (`fill`). */
const FILL = 0.76;
/** Viền lớp sau quanh hình logo của hàng khắc, so với bề rộng logo (cùng số với lời dặn ENGRAVED). */
const RIM = 0.022;
const CELL_COLOUR = [238, 238, 240];
const GAP_COLOUR = "#ffffff";

export async function loadLogoMasks(png: Buffer, badge: boolean): Promise<LogoMasks | null> {
  const { data, info } = await sharp(png).ensureAlpha().resize(MASK_EDGE, MASK_EDGE, { fit: "inside", kernel: "cubic" }).raw().toBuffer({ resolveWithObject: true });
  return logoMasks(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, badge);
}

export type SizedCell = {
  kind: FinishKind;
  style: CutStyle;
  /** tấm mẫu mặt trước, mặt sau đã nắn phẳng */
  front: Rgb;
  back: Rgb | null;
  variant?: VariantLetter | null;
};

type Gray = { data: Buffer; width: number; height: number };
type Layers = { width: number; height: number; face: Gray; back: Gray | null; shadow: Gray; inner: Gray | null; pad: number; w: number; h: number };

/** Các lớp mặt nạ của miếng logo ở đúng cỡ vẽ, dùng chung cho mọi ô cùng kiểu hàng. */
async function layersOf(masks: LogoMasks, kind: FinishKind, w: number, h: number): Promise<Layers> {
  const engrave = kind === "ENGRAVE";
  const rim = engrave && !masks.badge ? Math.max(1, Math.round(masks.width * RIM)) : 0;
  const margin = Math.max(rim, Math.round(masks.width * 0.05));
  const W = masks.width + 2 * margin;
  const H = masks.height + 2 * margin;
  const padded = (m: Uint8Array) => {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < masks.height; y++) out.set(m.subarray(y * masks.width, (y + 1) * masks.width), (y + margin) * W + margin);
    return out;
  };
  const face = padded(engrave ? masks.face : masks.cut);
  const back = engrave ? padded(masks.body) : null;
  if (back && rim > 0) {
    // hình có nét viền thì chính nét viền là đường bao lộ lớp sau: chỉ nới quanh phần không có viền
    const wide = dilate(padded(Uint8Array.from(masks.body, (b, i) => (b && !masks.outline[i] ? 1 : 0))), W, H, rim);
    for (let i = 0; i < back.length; i++) if (wide[i]) back[i] = 1;
  }

  const pad = Math.round((margin / masks.width) * w);
  const outW = w + 2 * pad;
  const outH = h + 2 * pad;
  const scale = async (m: Uint8Array, blur = 0): Promise<Gray> => {
    let img = sharp(Buffer.from(Uint8Array.from(m, (x) => (x ? 255 : 0))), { raw: { width: W, height: H, channels: 1 } }).resize(outW, outH, { fit: "fill", kernel: "cubic" });
    if (blur > 0) img = img.blur(blur);
    return { data: await img.extractChannel(0).raw().toBuffer(), width: outW, height: outH };
  };
  const soft = Math.max(0.6, w * 0.008);
  const [f, b, shadow, inner] = await Promise.all([scale(face), back ? scale(back) : null, scale(back ?? face, soft), back ? scale(face, Math.max(0.5, w * 0.0035)) : null]);
  return { width: outW, height: outH, face: f, back: b, shadow, inner, pad, w, h };
}

/** Mẩu decal phóng tới đúng cỡ vẽ; phần lề ngoài khung logo (viền lớp sau) lấy đối xứng qua mép. */
async function textureOf(piece: Rgb, l: Layers): Promise<Buffer> {
  return sharp(Buffer.from(piece.data.buffer, piece.data.byteOffset, piece.data.byteLength), { raw: { width: piece.width, height: piece.height, channels: 3 } })
    .resize(l.w, l.h, { fit: "fill", kernel: "lanczos3" })
    .sharpen({ sigma: 0.9 })
    .extend({ top: l.pad, bottom: l.pad, left: l.pad, right: l.pad, extendWith: "mirror" })
    .raw()
    .toBuffer();
}

const meanOf = (rgb: Buffer): number[] => {
  const s = [0, 0, 0];
  for (let i = 0; i + 2 < rgb.length; i += 3) for (let c = 0; c < 3; c++) s[c] += rgb[i + c];
  return s.map((x) => (x * 3) / rgb.length);
};

/**
 * Hai lớp gần như cùng màu (decal đen lớp sau cũng đen) thì nét khắc chìm mất trong ảnh, trong khi ngoài đời vẫn thấy nhờ bề mặt khắc
 * mờ hơn: chỉnh lớp sau sáng lên (nền tối) hoặc tối đi (nền sáng) một chút để đọc được chữ.
 */
function legibleBack(front: Buffer, back: Buffer): Buffer {
  const f = meanOf(front);
  const b = meanOf(back);
  const near = 1 - Math.hypot(f[0] - b[0], f[1] - b[1], f[2] - b[2]) / 60;
  if (near <= 0) return back;
  const dark = 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] < 90;
  return Buffer.from(back.map((v) => (dark ? v + (255 - v) * 0.24 * near : v * (1 - 0.38 * near))));
}

/** Vẽ một miếng logo lên nền của ô: bóng mờ sát mép, lớp sau (hàng khắc), rồi mặt trước. */
function paint(l: Layers, front: Buffer, back: Buffer | null): Buffer {
  const out = Buffer.alloc(l.width * l.height * 3);
  const drop = Math.max(1, Math.round(l.w * 0.006));
  const at = (g: Gray, x: number, y: number) => (y < 0 || x < 0 ? 0 : g.data[y * l.width + x] / 255);
  for (let y = 0; y < l.height; y++) {
    for (let x = 0; x < l.width; x++) {
      const i = y * l.width + x;
      const f = l.face.data[i] / 255;
      const b = l.back ? l.back.data[i] / 255 : 0;
      const dark = 1 - 0.34 * at(l.shadow, x, y - drop);
      // nét khắc nằm thấp hơn mặt trước một chút: mép nét hơi tối
      const sunk = l.inner ? 1 - 0.4 * at(l.inner, x, y - 1) * (1 - f) : 1;
      for (let c = 0; c < 3; c++) {
        let v = CELL_COLOUR[c] * dark;
        if (back) v = v * (1 - b) + back[i * 3 + c] * sunk * b;
        out[i * 3 + c] = Math.round(v * (1 - f) + front[i * 3 + c] * f);
      }
    }
  }
  return out;
}

export type SizedSheetInput = {
  masks: LogoMasks;
  /** cỡ thật của logo (cm) */
  size: { w: number; h: number };
  /** khung ảnh (px) và lưới ô */
  width: number;
  height: number;
  cols: number;
  rows: number;
  cells: SizedCell[];
  /** lần vẽ lại thứ mấy (0 = lần đầu): mỗi lần cắt ở một chỗ khác trên tấm mẫu */
  round?: number;
  /** miếng logo chiếm tối đa bao nhiêu phần bề rộng, bề cao của ô; bỏ trống = 0,76 */
  fill?: number;
};

/** Các ô cùng chất liệu với biến thể liền nhau được chọn chỗ cắt chung một lần, để các chỗ cắt khác nhau rõ. */
export function sizedCuts(cells: Pick<SizedCell, "front" | "style" | "variant">[], size: { w: number; h: number }, round = 0): Cut[] {
  const out: Cut[] = [];
  for (let i = 0; i < cells.length; ) {
    let n = 1;
    if (cells[i].variant) while (i + n < cells.length && cells[i + n].variant && cells[i + n].variant !== "a" && cells[i + n].front === cells[i].front) n++;
    const letters = cells.slice(i, i + n).flatMap((c) => (c.variant ? [c.variant] : []));
    out.push(...pickCuts(cells[i].front, size, letters, cells[i].style, round));
    i += n;
  }
  return out;
}

export async function composeSizedSheet(input: SizedSheetInput): Promise<Buffer> {
  const { masks, size, cols, rows, cells } = input;
  const gap = Math.max(2, Math.round(input.width * 0.003));
  const cw = Math.floor((input.width - gap * (cols - 1)) / cols);
  const ch = Math.floor((input.height - gap * (rows - 1)) / rows);
  const fill = input.fill ?? FILL;
  // lề quanh miếng (mỗi bên 5% bề rộng logo, xem layersOf) cũng phải nằm gọn trong ô: logo rất dẹt trong ô dẹt thì thu nhỏ thêm
  const k = Math.min((cw * fill) / size.w, (ch * fill) / size.h, (cw * 0.98) / (size.w * 1.1), (ch * 0.98) / (size.h + size.w * 0.1));
  const w = Math.max(8, Math.round(size.w * k));
  const h = Math.max(8, Math.round(size.h * k));
  const byKind = new Map<FinishKind, Layers>();
  const cuts = sizedCuts(cells, size, input.round ?? 0);
  const overlays: OverlayOptions[] = [];
  for (const [i, cell] of cells.entries()) {
    const l = byKind.get(cell.kind) ?? (await layersOf(masks, cell.kind, w, h));
    byKind.set(cell.kind, l);
    const front = await textureOf(cropCut(cell.front, cuts[i]), l);
    let back: Buffer | null = null;
    if (l.back) {
      const sheet = cell.back ?? cell.front;
      back = legibleBack(front, await textureOf(cropCut(sheet, pickCuts(sheet, size, [], "typical")[0]), l));
    }
    const x0 = (i % cols) * (cw + gap);
    const y0 = Math.floor(i / cols) * (ch + gap);
    overlays.push({ input: { create: { width: cw, height: ch, channels: 3, background: { r: CELL_COLOUR[0], g: CELL_COLOUR[1], b: CELL_COLOUR[2] } } }, left: x0, top: y0 });
    overlays.push({ input: paint(l, front, back), raw: { width: l.width, height: l.height, channels: 3 }, left: x0 + Math.round((cw - l.width) / 2), top: y0 + Math.round((ch - l.height) / 2) });
  }
  return sharp({ create: { width: input.width, height: input.height, channels: 3, background: GAP_COLOUR } }).composite(overlays).png().toBuffer();
}
