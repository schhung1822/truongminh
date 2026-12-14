import type { PinterestPinApi } from "./types";

/**
 * Giới hạn độ dài các cột chữ của `pinterest_pins` (xem prisma/schema.prisma). Pinterest không cam kết độ dài tiêu đề hay
 * mô tả ảnh: có pin dài hơn hẳn 200 ký tự, và MySQL từ chối ghi cả hàng ("value too long for the column") khiến MỘT pin
 * dài làm hỏng cả lần đồng bộ, lần nào cũng vậy.
 */
export const PIN_TITLE_MAX = 200;
export const PIN_ALT_MAX = 500;
export const PIN_URL_MAX = 500;
/** Cột `pinterest_boards.name`. */
export const BOARD_NAME_MAX = 200;

/**
 * Cắt chuỗi còn tối đa `max` KÝ TỰ (MySQL đếm theo ký tự, không theo byte). Đếm theo điểm mã chứ không theo đơn vị UTF-16
 * để không chẻ đôi một emoji: nửa emoji là chuỗi sai mã, MySQL cũng từ chối. Chuỗi rỗng/chỉ khoảng trắng thành null.
 */
export function fitText(value: string | null | undefined, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (text.length <= max) return text; // nhanh: đơn vị UTF-16 ≤ max thì số ký tự chắc chắn ≤ max
  return Array.from(text).slice(0, max).join("").trimEnd();
}

export type PinTextFields = { title: string | null; description: string | null; altText: string | null };

/** Các trường chữ của một pin đã vừa cột (mô tả là kiểu Text nên giữ nguyên). */
export function pinTextFields(p: Pick<PinterestPinApi, "title" | "description" | "alt_text">): PinTextFields {
  return {
    title: fitText(p.title, PIN_TITLE_MAX),
    description: typeof p.description === "string" && p.description.trim() ? p.description : null,
    altText: fitText(p.alt_text, PIN_ALT_MAX),
  };
}

/** Địa chỉ ảnh có ghi vừa cột không; quá dài thì bỏ pin (cắt đi là thành địa chỉ hỏng, không tải được). */
export function urlFits(url: string): boolean {
  return url.length <= PIN_URL_MAX;
}
