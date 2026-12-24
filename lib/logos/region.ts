/**
 * Vùng chứa MỘT logo trong một ảnh chụp (docs/DECISIONS.md D202). Phép tính thuần, có test.
 *
 * Bước phân tích bằng Claude nhìn ảnh rồi cho biết logo nằm ở đâu, tính theo PHẦN TRĂM của ảnh: [trái, trên, phải, dưới], 0 tới 100.
 * Dùng phần trăm vì ảnh gửi cho Claude đã thu nhỏ, còn ảnh đem cắt là ảnh gốc. Vùng AI chỉ ra chỉ gần đúng, nên khi cắt luôn nới
 * thêm lề: thà thừa một chút nền (lời dặn vẽ lại sẽ bỏ) còn hơn cắt lẹm vào logo.
 */

export type Region = readonly [left: number, top: number, right: number, bottom: number];

/** Lề nới thêm mỗi phía, tính theo cạnh dài của vùng. */
export const REGION_MARGIN = 0.15;
/** Vùng (sau khi nới) chiếm từ ngần này diện tích ảnh thì khỏi cắt: cắt không bỏ được gì đáng kể. */
export const REGION_FULL_SHARE = 0.8;
/** Vùng nhỏ hơn ngần này (mỗi cạnh, theo phần trăm) coi như AI chỉ sai: dùng cả ảnh. */
export const REGION_MIN_SIDE = 4;

/** Đọc vùng AI đưa: đúng bốn số hữu hạn, phải > trái, dưới > trên, gò vào 0..100. Viết hỏng thì null (dùng cả ảnh). */
export function readRegion(raw: unknown): Region | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const n = raw.map((v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN));
  if (n.some((v) => !Number.isFinite(v))) return null;
  // AI có lúc đưa tỉ lệ 0..1 thay cho phần trăm: cả bốn số đều không quá 1 thì nhân lên
  const scale = n.every((v) => v >= 0 && v <= 1) ? 100 : 1;
  const [l, t, r, b] = n.map((v) => Math.min(100, Math.max(0, v * scale)));
  if (r - l < REGION_MIN_SIDE || b - t < REGION_MIN_SIDE) return null;
  return [l, t, r, b];
}

export type CropBox = { left: number; top: number; width: number; height: number };

/**
 * Ô cắt (điểm ảnh) cho một vùng trên ảnh `width` x `height`, đã nới lề và gò vào trong ảnh. Trả null khi không nên cắt: không có
 * vùng, hoặc vùng đã gần bằng cả ảnh.
 */
export function cropBox(width: number, height: number, region: Region | null | undefined): CropBox | null {
  if (!region || !(width > 0) || !(height > 0)) return null;
  const [l, t, r, b] = region;
  const x0 = (l / 100) * width;
  const y0 = (t / 100) * height;
  const x1 = (r / 100) * width;
  const y1 = (b / 100) * height;
  const pad = Math.max(x1 - x0, y1 - y0) * REGION_MARGIN;
  const left = Math.max(0, Math.floor(x0 - pad));
  const top = Math.max(0, Math.floor(y0 - pad));
  const right = Math.min(width, Math.ceil(x1 + pad));
  const bottom = Math.min(height, Math.ceil(y1 + pad));
  const w = right - left;
  const h = bottom - top;
  if (w < 8 || h < 8) return null;
  if ((w * h) / (width * height) >= REGION_FULL_SHARE) return null;
  return { left, top, width: w, height: h };
}
