import { describe, expect, it } from "vitest";
import { cellNumber, getRefLogoGroupIds, getRefLogoOwnIds, getStyleRefPinIds } from "./snapshot";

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

describe("getRefLogoOwnIds (D205)", () => {
  const design = (refLogo: unknown) => ({ design: { productType: "", styleName: "", note: "", refLogo } }) as never;

  it("ảnh ghi logo của riêng nó thì trả đúng các logo đó, kể cả khi chỉ có một (bộ mỗi logo một ảnh)", () => {
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "logo", restyle: true, logoIds: ["l2"] }))).toEqual(["l2"]);
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: ["l2", "l3"] }))).toEqual(["l2", "l3"]);
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: ["l1"], styles: ["a.jpg"] }))).toEqual(["l1"]);
  });

  it("ảnh thường (không ghi logo) thì trả null: dùng logo của phiên", () => {
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "sample" }))).toBeNull();
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: [] }))).toBeNull();
    expect(getRefLogoOwnIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: ["", 3] }))).toBeNull();
    expect(getRefLogoOwnIds({})).toBeNull();
    expect(getRefLogoOwnIds(null)).toBeNull();
  });
});

describe("getRefLogoGroupIds (D192)", () => {
  const design = (refLogo: { samplePath: string; colorFrom: "sample" | "logo"; logoIds?: string[] }) => ({ design: { productType: "", styleName: "y", note: "", refLogo } });

  it("ảnh gộp: trả các logo đúng thứ tự gửi AI", () => {
    expect(getRefLogoGroupIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: ["l2", "l3", "l1"] }))).toEqual(["l2", "l3", "l1"]);
  });

  it("ảnh một logo (không có logoIds, hoặc chỉ có một), ảnh không phải logo theo mẫu: null", () => {
    expect(getRefLogoGroupIds(design({ samplePath: "x.jpg", colorFrom: "sample" }))).toBeNull();
    expect(getRefLogoGroupIds(design({ samplePath: "x.jpg", colorFrom: "sample", logoIds: ["l1"] }))).toBeNull();
    expect(getRefLogoGroupIds({})).toBeNull();
    expect(getRefLogoGroupIds(null)).toBeNull();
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
