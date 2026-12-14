import { foldKey } from "./option-types";

/**
 * Biến thể ảnh mẫu của chất liệu (docs/DECISIONS.md D170). Phép tính thuần, dùng được ở cả trình duyệt lẫn máy chủ.
 *
 * Có chất liệu trông khác nhau tùy chỗ cắt trên tấm decal (nhất là decal có dải màu chuyển): nếu ảnh mẫu chỉ có MỘT ô thì
 * AI thường chọn đúng đoạn đẹp nhất, và khách sẽ đòi mọi sản phẩm làm ra đều cắt ở đúng chỗ đó. Chất liệu được phân loại
 * "có biến thể" (Material.variantCount từ 2 đến 4) thì ảnh catalog vẽ nó nhiều ô, mỗi ô một vị trí cắt, đánh số cùng một số mẫu
 * kèm chữ cái a, b, c, d ở cuối: 14a, 14b, 14c, 14d.
 */

export const MAX_VARIANTS = 4;
export const VARIANT_LETTERS = ["a", "b", "c", "d"] as const;
export type VariantLetter = (typeof VARIANT_LETTERS)[number];

/** Số biến thể hợp lệ (số nguyên 1-4). Giá trị lạ hoặc thiếu = 1 (không có biến thể, vẽ một ô như trước). */
export function normalizeVariantCount(n: unknown): number {
  const v = typeof n === "number" ? n : typeof n === "string" ? Number(n.trim()) : NaN;
  if (!Number.isFinite(v)) return 1;
  return Math.min(MAX_VARIANTS, Math.max(1, Math.trunc(v)));
}

/** Chất liệu này có vẽ nhiều biến thể không (từ 2 biến thể trở lên). */
export function hasVariants(m: { variantCount?: number | null }): boolean {
  return normalizeVariantCount(m.variantCount) > 1;
}

/**
 * Đọc số biến thể từ form hoặc CSV: trống / "1" / "không" = 1; "2".."4" (hoặc "4 biến thể") = số đó.
 * Trả null nếu không hiểu (để báo lỗi), khác với normalizeVariantCount vốn lặng lẽ về 1.
 */
export function parseVariantCount(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return 1;
  if (typeof input === "number") return Number.isInteger(input) && input >= 1 && input <= MAX_VARIANTS ? input : null;
  const k = foldKey(input);
  if (k === "" || k === "khong" || k === "no") return 1;
  const m = /^(\d)(bienthe)?$/.exec(k);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= MAX_VARIANTS ? n : null;
}

/** Chữ cái của biến thể thứ `index` (tính từ 0). */
export function variantLetter(index: number): VariantLetter {
  return VARIANT_LETTERS[Math.min(Math.max(0, Math.trunc(index)), MAX_VARIANTS - 1)];
}
