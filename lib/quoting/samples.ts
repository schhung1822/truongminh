import "server-only";
import sharp from "sharp";
import { db } from "@/lib/db";
import { MAX_UPLOAD_BYTES } from "@/lib/image-options";
import { deleteFile, fileUrl, uploadFile } from "@/lib/storage";
import { randomId } from "@/lib/storage/keys";
import { COMPLEXITY_LEVELS, isComplexityLevel, type ComplexityLevel } from "./types";

/**
 * Ảnh mẫu của từng mức phức tạp (mục 5.2): mỗi mức vài ảnh logo để sale so logo của khách khi chọn mức.
 * Ảnh lưu dưới "quote-samples/" (không công khai, xem qua /api/files có đăng nhập), nén WebP, cạnh dài tối đa 640px.
 */

export const MAX_SAMPLES_PER_LEVEL = 8;

export type ComplexitySample = { id: string; level: ComplexityLevel; url: string; caption: string | null };

export async function listComplexitySamples(): Promise<ComplexitySample[]> {
  const rows = await db.quoteComplexitySample.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const out: ComplexitySample[] = [];
  for (const level of COMPLEXITY_LEVELS) {
    for (const r of rows) {
      const url = fileUrl(r.imagePath);
      if (r.level === level && url) out.push({ id: r.id, level, url, caption: r.caption });
    }
  }
  return out;
}

export async function addComplexitySample(input: { level: string; body: Buffer; caption?: string | null }, userId: string): Promise<{ id: string } | { error: string }> {
  if (!isComplexityLevel(input.level)) return { error: "Mức phức tạp không hợp lệ." };
  if (input.body.length === 0) return { error: "Chưa chọn ảnh." };
  if (input.body.length > MAX_UPLOAD_BYTES) return { error: "Ảnh quá lớn (tối đa 15MB)." };
  const count = await db.quoteComplexitySample.count({ where: { level: input.level } });
  if (count >= MAX_SAMPLES_PER_LEVEL) return { error: `Mỗi mức tối đa ${MAX_SAMPLES_PER_LEVEL} ảnh mẫu. Xóa bớt ảnh cũ trước khi thêm.` };

  let webp: Buffer;
  try {
    webp = await sharp(input.body).rotate().resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch {
    return { error: "Không đọc được file ảnh. Hãy dùng ảnh PNG, JPG hoặc WebP." };
  }
  const key = `quote-samples/${input.level.toLowerCase()}/${randomId(12)}.webp`;
  await uploadFile({ key, body: webp, contentType: "image/webp" });
  const row = await db.quoteComplexitySample.create({
    data: { level: input.level, imagePath: key, caption: input.caption?.trim().slice(0, 200) || null, sortOrder: count, createdById: userId },
    select: { id: true },
  });
  return row;
}

export async function deleteComplexitySample(id: string): Promise<void> {
  const row = await db.quoteComplexitySample.findUnique({ where: { id } });
  if (!row) return;
  await db.quoteComplexitySample.delete({ where: { id } });
  await deleteFile(row.imagePath).catch(() => {}); // file mồ côi không ảnh hưởng gì, không chặn việc xóa dòng
}
