import sharp, { type Metadata } from "sharp";
import { MAX_UPLOAD_BYTES } from "./inbox-view";

/** Ảnh nhân viên gửi từ Hộp thư (ảnh chất liệu, mẫu Pinterest, ảnh từ máy): đưa về một kiểu JPEG vừa cỡ trước khi gửi qua Zalo. */

const ALLOWED = new Set(["jpeg", "png", "webp"]);
const MAX_EDGE = 2560;

export type OutgoingImage = { data: Buffer; width: number; height: number };

/** Xoay theo EXIF, thu cạnh dài về tối đa 2560px, nền trong suốt thành trắng. Ném lỗi tiếng Việt nếu không phải ảnh hợp lệ. */
export async function prepareOutgoingImage(input: Buffer): Promise<OutgoingImage> {
  if (input.length === 0) throw new Error("File ảnh rỗng.");
  if (input.length > MAX_UPLOAD_BYTES) throw new Error("Ảnh quá lớn (tối đa 15MB).");
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new Error("File không phải ảnh hợp lệ.");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new Error("Chỉ gửi được ảnh JPG, PNG hoặc WEBP.");
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
