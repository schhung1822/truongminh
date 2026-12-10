import { describe, expect, it } from "vitest";
import { cellNumber, getStyleRefPinIds } from "./snapshot";

describe("getStyleRefPinIds", () => {
  it("đọc mảng mới (sau D99)", () => {
    expect(getStyleRefPinIds({ design: { productType: "x", styleName: "y", note: "", pinterestPinIds: ["a", "b"] } })).toEqual(["a", "b"]);
  });

  it("đọc field cũ (số ít, ảnh tạo trước D99)", () => {
    expect(getStyleRefPinIds({ design: { productType: "x", styleName: "y", note: "", pinterestPinId: "a" } })).toEqual(["a"]);
  });

  it("không có ảnh phong cách nào thì trả mảng rỗng", () => {
    expect(getStyleRefPinIds({ design: { productType: "x", styleName: "y", note: "" } })).toEqual([]);
    expect(getStyleRefPinIds({})).toEqual([]);
  });
});

describe("cellNumber (D155)", () => {
  it("ảnh có firstNumber: số chạy tiếp từ đó", () => {
    expect(cellNumber({ firstNumber: 9 }, 0)).toBe(9);
    expect(cellNumber({ firstNumber: 9 }, 5)).toBe(14);
  });
  it("ảnh cũ không có firstNumber (hoặc giá trị lạ): đánh số riêng từ 1", () => {
    expect(cellNumber({}, 0)).toBe(1);
    expect(cellNumber({}, 7)).toBe(8);
    expect(cellNumber({ firstNumber: 0 }, 2)).toBe(3);
  });
});
