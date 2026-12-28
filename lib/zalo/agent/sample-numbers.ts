import { fold } from "../text";
import { mentionsNumber } from "./continue-from";

/**
 * Một con số trong lời người ra lệnh là số gì (docs/DECISIONS.md D221): số MẪU trên ảnh cách điệu em vừa gửi, hay số Ô CHẤT LIỆU trên
 * catalog. Hai loại ảnh đều đánh số từ 1 nên "mẫu 6" và "chất liệu số 6" là hai thứ khác nhau. Phần thuần, có test.
 */

/** Lời nói rõ là số trên CATALOG ("chất liệu số 12", "ô số 3", "mẫu 6 trên catalog"), không phải mẫu cách điệu. */
export function saysCatalogCell(words: string | null | undefined): boolean {
  return /\bcatalog|(?<![\w-])(?:chat lieu|vat lieu|o)\s*(?:so\s*)?\d/.test(fold(words ?? ""));
}

/**
 * AI điền "12" vào ô mã chất liệu: đó là số ô trên catalog hay một mã? Trả về số ô; null = coi là mã. Có số 0 đứng đầu ("047") là họ
 * đọc tắt mã; họ nói "mã 12" thì đúng là mã.
 */
export function catalogNumberIn(raw: string, words: string | null | undefined): number | null {
  const m = /^(?:(?:chat lieu|mau|o|so)\s*)*([1-9]\d{0,3})$/.exec(fold(raw).trim());
  if (!m || new RegExp(`(?<![\\w-])ma\\s*(?:so\\s*)?${m[1]}(?![\\w-])`).test(fold(words ?? ""))) return null;
  return Number(m[1]);
}

/**
 * "Bỏ mẫu 2 với 5, còn lại ok, ra thêm đi": AI hay tự liệt kê 18 số còn lại làm mẫu gốc. Đó không phải là chọn 18 mẫu mà là loại 2 mẫu.
 * Trả các số bị loại; null = họ thật sự chọn những số trong `picked`. `known` = mọi số của lượt ảnh.
 */
export function rejectedInstead(picked: readonly number[], known: readonly number[], words: string | null | undefined, max: number): number[] | null {
  if (picked.length <= max || words == null) return null;
  const left = known.filter((n) => !picked.includes(n));
  const rejected = left.filter((n) => mentionsNumber(words, n));
  return rejected.length > 0 || left.length === 0 ? rejected : null;
}
