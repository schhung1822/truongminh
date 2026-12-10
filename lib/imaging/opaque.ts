/**
 * Làm đục ảnh AI trả về (docs/DECISIONS.md D157): chữa lỗi "loang màu nền".
 *
 * Model tạo ảnh thỉnh thoảng trả PNG có KÊNH TRONG SUỐT dù không ai xin (đo trên kho thật tháng 12/2026: 9 trong 60 ảnh mới
 * nhất). Kênh đó lốm đốm như mây; hệ thống đặt ảnh lên nền trắng nên các mảng lốm đốm hiện thành vệt loang. Có hai kiểu,
 * chữa khác nhau:
 *
 * - CẢNH ĐẦY ĐỦ dính kênh trong suốt rác (gần như không có chỗ nào trong suốt hẳn): màu bên dưới vẫn là cả bức ảnh, nên chỉ
 *   việc BỎ kênh trong suốt. Vài mảng gần trong suốt hẳn có màu bên dưới là rác (thường tối), được lấp bằng màu nền xung
 *   quanh.
 * - ẢNH BỊ TÁCH NỀN (một phần lớn trong suốt hẳn): màu bên dưới chỗ trong suốt không dùng được. Đặt vật thể lên nền xám
 *   nhạt, đúng kiểu nền lời dặn yêu cầu, và gạt bỏ quầng mờ nửa trong suốt quanh vật thể (chính nó là vệt loang).
 *
 * Ảnh không có kênh trong suốt được trả nguyên, không đụng tới.
 */
import sharp, { type Sharp } from "sharp";

/** Từ ngần này phần ảnh trong suốt hẳn trở lên thì coi là ảnh bị tách nền. */
export const CUTOUT_SHARE = 0.1;
/** Điểm ảnh có độ đục dưới mức này coi là trong suốt hẳn (khi đếm để phân loại). */
const CLEAR_ALPHA = 16;
/** Nền thay thế cho ảnh bị tách nền: xám rất nhạt, giống "clean light-grey background" trong lời dặn. */
export const CUTOUT_BACKGROUND = 238;
/**
 * Ảnh tách nền: chỉ điểm đục từ mức này trở lên mới là vật thể. Đặt cao vì quầng mờ quanh vật thể đục tới tận 220-230, còn
 * thân vật thể model trả về quanh 250 (đo trên ảnh thật).
 */
const CUTOUT_SOLID = 236;
/** Độ đục của THÂN vật thể thật. Hạt loang rời rạc hầu như không có điểm nào đạt mức này. */
const CUTOUT_CORE = 250;
/** Một mảng liền được coi là vật thể khi ít nhất ngần này phần của nó đạt CUTOUT_CORE; ít hơn là hạt loang, bỏ cả mảng. */
const CUTOUT_CORE_SHARE = 0.15;
/** Lọc trung vị (px) lấp lỗ kim và làm gọn mép; để nhỏ để không mất nét mảnh như vòng móc khóa. */
const CUTOUT_DESPECKLE = 3;
/** Độ nhòe (sigma, px) khi tìm vùng "gần lõi": vùng đục mà cách xa mọi điểm đục chắc hơn quãng này là mảng loang dính theo. */
const CUTOUT_REACH = 6;
/** Mức đục để tính "gần lõi", thấp hơn CUTOUT_CORE một chút để thân vật thể mỏng (vòng kim loại) không bị gọt lỗ chỗ. */
const CUTOUT_NEAR = 246;
/** Cảnh đầy đủ: độ đục từ SOLID trở lên thì giữ nguyên màu; dưới FAINT thì màu bên dưới là rác, lấy màu xung quanh. */
const SCENE_FAINT = 16;
const SCENE_SOLID = 96;
/** Màu lấp được tính trên bản thu nhỏ 1/FILL_STEP (màu nền vốn mượt nên không cần tính từng điểm). */
const FILL_STEP = 8;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number) => t * t * (3 - 2 * t);

type Level = { w: number; h: number; sum: Float32Array; weight: Float32Array };

/**
 * Màu nền ước lượng cho mọi chỗ, nội suy từ những điểm tin được (độ đục >= SCENE_SOLID): thu nhỏ dần cho tới 1 điểm rồi
 * phóng ngược lại, chỗ nào thiếu dữ liệu thì lấy từ mức thô hơn ("push-pull"). Trả về lưới màu RGB ở cỡ 1/FILL_STEP.
 */
function fillColours(rgba: Buffer, width: number, height: number): { w: number; h: number; rgb: Float32Array } {
  const w = Math.max(1, Math.ceil(width / FILL_STEP));
  const h = Math.max(1, Math.ceil(height / FILL_STEP));
  const base: Level = { w, h, sum: new Float32Array(w * h * 3), weight: new Float32Array(w * h) };
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / FILL_STEP) * w;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < SCENE_SOLID) continue;
      const c = row + Math.floor(x / FILL_STEP);
      base.sum[c * 3] += rgba[i];
      base.sum[c * 3 + 1] += rgba[i + 1];
      base.sum[c * 3 + 2] += rgba[i + 2];
      base.weight[c] += 1;
    }
  }

  const levels = [base];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const p = levels[levels.length - 1];
    const n: Level = { w: Math.ceil(p.w / 2), h: Math.ceil(p.h / 2), sum: new Float32Array(Math.ceil(p.w / 2) * Math.ceil(p.h / 2) * 3), weight: new Float32Array(Math.ceil(p.w / 2) * Math.ceil(p.h / 2)) };
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const from = y * p.w + x;
        const to = (y >> 1) * n.w + (x >> 1);
        for (let k = 0; k < 3; k++) n.sum[to * 3 + k] += p.sum[from * 3 + k];
        n.weight[to] += p.weight[from];
      }
    }
    levels.push(n);
  }

  let coarse: { w: number; h: number; rgb: Float32Array } | null = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const lv = levels[l];
    const rgb = new Float32Array(lv.w * lv.h * 3);
    // một ô ở mức này phủ ngần này điểm ảnh gốc: có đủ một phần tư số đó là đã tin được màu của chính nó
    const enough = Math.max(1, (FILL_STEP * (1 << l)) ** 2 / 4);
    for (let y = 0; y < lv.h; y++) {
      for (let x = 0; x < lv.w; x++) {
        const c = y * lv.w + x;
        const own = lv.weight[c] > 0 ? clamp01(lv.weight[c] / enough) : 0;
        for (let k = 0; k < 3; k++) {
          const mine = lv.weight[c] > 0 ? lv.sum[c * 3 + k] / lv.weight[c] : 0;
          const parent = coarse ? sample(coarse, (x + 0.5) / 2 - 0.5, (y + 0.5) / 2 - 0.5, k) : CUTOUT_BACKGROUND;
          rgb[c * 3 + k] = mine * own + parent * (1 - own);
        }
      }
    }
    coarse = { w: lv.w, h: lv.h, rgb };
  }
  return coarse!;
}

/** Lấy màu kênh `k` ở toạ độ lẻ trên lưới, nội suy song tuyến tính (ra ngoài mép thì lấy ô mép). */
function sample(grid: { w: number; h: number; rgb: Float32Array }, x: number, y: number, k: number): number {
  const cx = Math.min(grid.w - 1, Math.max(0, x));
  const cy = Math.min(grid.h - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(grid.w - 1, x0 + 1);
  const y1 = Math.min(grid.h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const at = (px: number, py: number) => grid.rgb[(py * grid.w + px) * 3 + k];
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** Một lớp xám (0..255) cỡ width x height qua chuỗi lọc của sharp, trả lại đúng một kênh. */
async function filterGrey(grey: Buffer, width: number, height: number, run: (s: Sharp) => Sharp): Promise<Buffer> {
  return run(sharp(grey, { raw: { width, height, channels: 1 } }))
    .extractChannel(0)
    .raw()
    .toBuffer();
}

/**
 * Mặt nạ vật thể của ảnh tách nền (0 = nền, 255 = vật thể). Lấy các điểm đủ đục, gom thành từng mảng liền, mảng nào gần như
 * không có phần đục chắc (hạt loang quanh vật thể) thì bỏ; sau đó lấp lỗ kim và làm mềm mép.
 */
async function cutoutMask(rgba: Buffer, width: number, height: number): Promise<Buffer> {
  const pixels = width * height;
  const mask = Buffer.alloc(pixels);
  for (let p = 0; p < pixels; p++) if (rgba[p * 4 + 3] >= CUTOUT_SOLID) mask[p] = 255;

  // loang theo bốn hướng; `queue` chứa luôn danh sách điểm của mảng đang xét để xóa được cả mảng
  const seen = new Uint8Array(pixels);
  const queue = new Int32Array(pixels);
  for (let start = 0; start < pixels; start++) {
    if (!mask[start] || seen[start]) continue;
    seen[start] = 1;
    queue[0] = start;
    let size = 1;
    let core = 0;
    for (let head = 0; head < size; head++) {
      const p = queue[head];
      if (rgba[p * 4 + 3] >= CUTOUT_CORE) core++;
      const x = p % width;
      for (const q of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (q < 0 || q >= pixels || seen[q] || !mask[q]) continue;
        seen[q] = 1;
        queue[size++] = q;
      }
    }
    if (core < size * CUTOUT_CORE_SHARE) for (let i = 0; i < size; i++) mask[queue[i]] = 0;
  }

  // mảng loang DÍNH vào vật thể (kẹt trong lòng chữ, bám mép): gọt phần ở xa mọi điểm đục chắc. Làm nhòe lớp lõi rồi xem
  // chỗ nào gần như không còn gì; trong thân vật thể lõi dày đặc nên không bị đụng tới.
  const coreLayer = Buffer.alloc(pixels);
  for (let p = 0; p < pixels; p++) if (rgba[p * 4 + 3] >= CUTOUT_NEAR) coreLayer[p] = 255;
  const near = await filterGrey(coreLayer, width, height, (s) => s.blur(CUTOUT_REACH));
  for (let p = 0; p < pixels; p++) if (near[p] < 6) mask[p] = 0;

  return filterGrey(mask, width, height, (s) => s.median(CUTOUT_DESPECKLE).blur(0.8));
}

/** Trả về ảnh không còn kênh trong suốt (PNG). Ảnh vốn không có kênh trong suốt thì trả đúng buffer đưa vào. */
export async function opaqueAiImage(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input).metadata();
  if (!meta.hasAlpha) return input;
  const { data, info } = await sharp(input).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const pixels = width * height;
  let clear = 0;
  let seeThrough = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < CLEAR_ALPHA) clear++;
    if (data[i] < 250) seeThrough++;
  }

  const out = Buffer.allocUnsafe(pixels * 3);
  const cutout = clear / pixels >= CUTOUT_SHARE;
  const fill = !cutout && seeThrough > 0 ? fillColours(data, width, height) : null;
  const mask = cutout ? await cutoutMask(data, width, height) : null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const o = (y * width + x) * 3;
      const a = data[i + 3];
      if (mask) {
        const t = mask[y * width + x] / 255;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(data[i + k] * t + CUTOUT_BACKGROUND * (1 - t));
      } else if (!fill || a >= SCENE_SOLID) {
        out[o] = data[i];
        out[o + 1] = data[i + 1];
        out[o + 2] = data[i + 2];
      } else {
        const t = smooth(clamp01((a - SCENE_FAINT) / (SCENE_SOLID - SCENE_FAINT)));
        const gx = (x + 0.5) / FILL_STEP - 0.5;
        const gy = (y + 0.5) / FILL_STEP - 0.5;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(data[i + k] * t + sample(fill, gx, gy, k) * (1 - t));
      }
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } }).png().toBuffer();
}
