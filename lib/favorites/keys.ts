/**
 * Thư mục YÊU THÍCH của khách hàng (docs/DECISIONS.md D190): phần thuần, dùng chung cho máy chủ, trình duyệt và trợ lý Zalo.
 *
 * Mỗi khách có một thư mục Yêu thích nằm trong thư mục khách, giữ ba loại tư liệu:
 *  - STYLIZE: ảnh cách điệu khách ưng, tính tới từng MẪU (một ô đánh số trong ảnh cách điệu), hoặc cả tấm ảnh;
 *  - MATERIAL: chất liệu khách ưng;
 *  - DESIGN: ảnh thiết kế khách ưng (đặt lên sản phẩm, logo theo mẫu, gắn logo lên sản phẩm).
 * Mỗi món có một KHÓA duy nhất trong khách để không lưu trùng và để giao diện biết món nào đang được thả tim.
 */

export const FAVORITE_KINDS = ["STYLIZE", "MATERIAL", "DESIGN"] as const;
export type FavoriteKindValue = (typeof FAVORITE_KINDS)[number];

export const FAVORITE_KIND_LABEL: Record<FavoriteKindValue, string> = {
  STYLIZE: "Ảnh cách điệu",
  MATERIAL: "Chất liệu",
  DESIGN: "Thiết kế",
};

/** Một mẫu (ô thứ `panel`, tính từ 0) của ảnh cách điệu; bỏ trống `panel` = cả tấm ảnh. */
export function stylizeKey(imageId: string, panel?: number | null): string {
  return panel == null ? `S:${imageId}` : `S:${imageId}:${panel}`;
}

export function designKey(imageId: string): string {
  return `D:${imageId}`;
}

export function materialFavKey(materialId: string): string {
  return `M:${materialId}`;
}

/** "3 ảnh cách điệu, 2 chất liệu, 1 thiết kế": đếm theo loại, bỏ loại không có. Không có gì thì chuỗi rỗng. */
export function favoriteCountText(counts: Partial<Record<FavoriteKindValue, number>>): string {
  return FAVORITE_KINDS.filter((k) => (counts[k] ?? 0) > 0)
    .map((k) => `${counts[k]} ${FAVORITE_KIND_LABEL[k].toLowerCase()}`)
    .join(", ");
}
