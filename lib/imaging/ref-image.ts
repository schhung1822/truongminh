import sharp, { type Metadata } from "sharp";
import { MAX_UPLOAD_BYTES } from "@/lib/image-options";

const ALLOWED = new Set(["jpeg", "png", "webp"]);
const MAX_EDGE = 2048;
/** Ảnh nhỏ hơn mức này thì AI không đủ chi tiết để nhìn ra cách làm của mẫu hay hình dáng sản phẩm. */
export const MIN_REF_EDGE = 300;

export type NormalizedRefImage = {
  /** JPEG đã xoay đúng chiều, cạnh dài tối đa 2048px, nền trong suốt (nếu có) đặt lên nền trắng */
  jpeg: Buffer;
  width: number;
  height: number;
};

/**
 * Chuẩn hóa ảnh người dùng tải lên để AI xem (D146): ảnh mẫu logo tham chiếu, ảnh sản phẩm cần gắn logo. Nhận JPG, PNG,
 * WEBP tới 15MB. Khác logo (lib/imaging/normalize-logo.ts): đây là ảnh chụp nên lưu JPEG cho nhẹ, không cần giữ nền trong
 * suốt và không nhận SVG. Ném lỗi tiếng Việt khi file không hợp lệ.
 */
export async function normalizeRefImage(input: Buffer): Promise<NormalizedRefImage> {
  if (input.length === 0) throw new Error("File ảnh rỗng.");
  if (input.length > MAX_UPLOAD_BYTES) throw new Error("Ảnh quá lớn (tối đa 15MB).");

  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new Error("File không phải ảnh hợp lệ.");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new Error("Ảnh chỉ nhận JPG, PNG hoặc WEBP.");
  if (Math.max(meta.width ?? 0, meta.height ?? 0) < MIN_REF_EDGE) {
    throw new Error(`Ảnh quá nhỏ (cạnh dài dưới ${MIN_REF_EDGE}px) nên AI không nhìn rõ được. Hãy dùng ảnh lớn hơn.`);
  }

  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  return { jpeg: data, width: info.width, height: info.height };
}
