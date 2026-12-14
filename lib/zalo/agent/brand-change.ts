/**
 * Sửa tên thương hiệu của một logo mà bot tự lưu từ ảnh trong cuộc chat (docs/DECISIONS.md D174). Phần quyết định, thuần.
 *
 * Bot tự đọc tên thương hiệu từ ảnh và tin nhắn trong nhóm (D171) rồi làm luôn, chỉ báo lại. Đọc sai thì người ra lệnh trả lời
 * vào tin báo để sửa. Có ba chỗ cần cẩn thận, vì thương hiệu có thể còn logo khác và khách có thể đã có sẵn thương hiệu tên đúng:
 * - logo là logo DUY NHẤT của thương hiệu và chưa có thương hiệu nào khác của khách mang tên đúng: đổi tên tại chỗ;
 * - khách đã có thương hiệu mang tên đúng: chuyển logo sang đó (không để hai thương hiệu trùng tên), thương hiệu cũ trống thì bỏ;
 * - thương hiệu cũ còn logo khác (không phải lỗi của bot): giữ nguyên nó, tạo thương hiệu mới cho riêng logo này.
 */

/** So tên không phân biệt hoa thường, dấu, khoảng trắng thừa. */
export function brandKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type BrandRef = { id: string; name: string };

export type BrandChange =
  /** tên đã đúng y như vậy */
  | { kind: "none" }
  /** đổi tên thương hiệu hiện tại tại chỗ */
  | { kind: "rename" }
  /** chuyển logo sang thương hiệu có sẵn tên đúng; `dropOld` = thương hiệu cũ không còn logo nào nên xóa */
  | { kind: "merge"; into: BrandRef; dropOld: boolean }
  /** thương hiệu cũ còn logo khác: tạo thương hiệu mới cho riêng logo này */
  | { kind: "split" };

export function planBrandChange(input: {
  current: BrandRef;
  /** các thương hiệu khác của cùng khách (không gồm `current`) */
  siblings: BrandRef[];
  /** số logo của thương hiệu hiện tại, gồm cả logo đang sửa */
  logoCount: number;
  newName: string;
}): BrandChange {
  const want = brandKey(input.newName);
  const same = input.siblings.find((s) => s.id !== input.current.id && brandKey(s.name) === want);
  if (same) return { kind: "merge", into: same, dropOld: input.logoCount <= 1 };
  if (brandKey(input.current.name) === want) return input.current.name === input.newName.trim() ? { kind: "none" } : { kind: "rename" };
  return input.logoCount <= 1 ? { kind: "rename" } : { kind: "split" };
}
