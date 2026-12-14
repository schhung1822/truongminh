/**
 * Số in trên từng ô của ảnh catalog (docs/DECISIONS.md D155, D170). Phép tính thuần, dùng chung cho ảnh, giao diện và bot Zalo.
 *
 * Mỗi CHẤT LIỆU một số mẫu, không phải mỗi ô một số: chất liệu có biến thể chiếm nhiều ô liền nhau và dùng chung một số,
 * kèm chữ cái a, b, c, d ở cuối (14a, 14b, 14c, 14d). Ô không có biến thể thì chỉ có số. Số đếm từ `firstNumber` (bỏ trống =
 * ảnh cũ đánh số riêng từ 1). Ảnh không có biến thể nào cho kết quả y hệt cách đánh cũ: số của ô thứ i là firstNumber + i.
 */

export type CellLabel = {
  /** số mẫu (chung cho mọi biến thể của một chất liệu) */
  number: number;
  /** chữ cái biến thể ("a".."d"), rỗng nếu ô không có biến thể */
  suffix: string;
  /** chữ in trên ô: "14b", hoặc "14" nếu không có biến thể */
  text: string;
};

export function cellLabels(cells: readonly { variant?: string | null }[], firstNumber?: number | null): CellLabel[] {
  let n = (firstNumber && firstNumber > 0 ? Math.round(firstNumber) : 1) - 1;
  return cells.map((c, i) => {
    // biến thể b, c, d nối tiếp biến thể trước đó thì dùng lại số; mọi ô khác (ô thường, biến thể a) mở một số mới
    const continues = !!c.variant && c.variant !== "a" && i > 0;
    if (!continues) n++;
    const suffix = c.variant ?? "";
    return { number: n, suffix, text: `${n}${suffix}` };
  });
}

/** Số mẫu khác nhau trong ảnh (= số chất liệu): bằng số ô khi không có biến thể. */
export function numberCount(cells: readonly { variant?: string | null }[]): number {
  return cellLabels(cells, 1).reduce((max, l) => Math.max(max, l.number), 0);
}
