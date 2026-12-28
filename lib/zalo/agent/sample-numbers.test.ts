import { describe, expect, it } from "vitest";
import { catalogNumberIn, rejectedInstead, saysCatalogCell } from "./sample-numbers";

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("số trong lời là mẫu cách điệu hay ô chất liệu (D221)", () => {
  it("nói rõ chất liệu, ô, catalog thì là số trên catalog; chỉ nói mẫu thì không", () => {
    for (const w of ["tính giá chất liệu số 6", "chất liệu 6 bao nhiêu", "ô số 6 giá sao em", "mẫu 6 trên catalog ngang 3cm"]) expect(saysCatalogCell(w), w).toBe(true);
    for (const w of ["mẫu 6 làm 1000 cái ngang 3cm bao nhiêu tiền", "số 6 giá sao", "mẫu 6 chất liệu YYB-047 giá sao", null, undefined]) expect(saysCatalogCell(w), String(w)).toBe(false);
  });

  it("số trơ trọi là số ô; mã đọc tắt, mã đủ, hoặc họ nói chữ mã thì là mã", () => {
    expect(catalogNumberIn("12", "mẫu 8 làm sang chất liệu số 12 xem sao")).toBe(12);
    expect(catalogNumberIn("số 12", null)).toBe(12);
    expect(catalogNumberIn("Chất liệu số 31", null)).toBe(31);
    expect(catalogNumberIn("047", "sang 047 đi")).toBeNull();
    expect(catalogNumberIn("YYB-047", null)).toBeNull();
    expect(catalogNumberIn("8", "đổi sang mã 8 nhé")).toBeNull();
    expect(catalogNumberIn("8", "đổi sang mẫu 8 nhé")).toBe(8);
  });

  it("AI liệt kê hết các mẫu còn lại: hiểu là loại mấy mẫu họ nhắc", () => {
    const all = range(1, 20);
    const rest = all.filter((n) => n !== 2 && n !== 5);
    expect(rejectedInstead(rest, all, "bỏ mẫu 2 với 5, mấy mẫu còn lại ok, ra thêm đi", 6)).toEqual([2, 5]);
    expect(rejectedInstead(rest, all, "bỏ mẫu 2 với 5, còn lại ok, làm thêm 10 mẫu", 6)).toEqual([2, 5]);
    // mẫu nào cũng ưng: không loại mẫu nào
    expect(rejectedInstead(all, all, "mẫu nào cũng đẹp, làm thêm đi", 6)).toEqual([]);
  });

  it("họ thật sự chọn nhiều mẫu, hoặc chọn trong giới hạn: để nguyên", () => {
    const all = range(1, 20);
    expect(rejectedInstead(range(1, 10), all, "từ 1 đến 10 làm tiếp", 6)).toBeNull();
    expect(rejectedInstead([1, 3, 4], range(1, 4), "bỏ mẫu 2, làm tiếp", 6)).toBeNull();
    expect(rejectedInstead(range(3, 20), all, null, 6)).toBeNull();
  });
});
