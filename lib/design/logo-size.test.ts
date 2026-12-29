import { describe, expect, it } from "vitest";
import { cleanWish, readSizePart, readWidth, sizeFrom, sizeSkippedText, sizeText } from "./logo-size";

describe("cỡ logo từ một cạnh (D225)", () => {
  it("biết bề rộng thì bề cao theo tỉ lệ hình logo", () => {
    expect(sizeFrom({ w: 3 }, 1.5)).toEqual({ w: 3, h: 2 });
    expect(sizeFrom({ w: 3 }, 1.43)).toEqual({ w: 3, h: 2.1 });
    expect(sizeFrom({ h: 2 }, 1.5)).toEqual({ w: 3, h: 2 });
  });

  it('"dài N cm" là cạnh dài hơn, dù logo nằm ngang hay đứng', () => {
    expect(sizeFrom({ long: 5 }, 2)).toEqual({ w: 5, h: 2.5 });
    expect(sizeFrom({ long: 5 }, 0.5)).toEqual({ w: 2.5, h: 5 });
  });

  it("nói cả hai cạnh mà không khớp tỉ lệ thì theo bề rộng, logo không bị kéo méo", () => {
    expect(sizeFrom({ w: 3, h: 3 }, 1.5)).toEqual({ w: 3, h: 2 });
  });

  it("lọc số không dùng được; không còn số nào thì coi như không nói cỡ", () => {
    expect(cleanWish({ w: 3, h: -1, long: "5" })).toEqual({ w: 3 });
    for (const bad of [null, undefined, "3", {}, { w: 0 }, { w: Number.NaN }, { w: 5000 }]) expect(cleanWish(bad)).toBeNull();
  });
});

describe("chữ hiện cho người dùng", () => {
  it("số lẻ dùng dấu phẩy, số chẵn không có phần lẻ", () => {
    expect(sizeText({ w: 3, h: 2.1 })).toBe("3 x 2,1 cm");
  });

  it("không ghép được thì nói lý do", () => {
    expect(sizeSkippedText({ why: "photo" })).toContain("ảnh chụp");
    expect(sizeSkippedText({ why: "too_big", size: { w: 20, h: 15 } })).toContain("20 x 15 cm");
  });
});

describe("đọc đoạn chỉ nói cỡ", () => {
  it.each([
    ["rộng 3cm", { w: 3 }],
    ["logo ngang 3,5 cm", { w: 3.5 }],
    ["chiều rộng khoảng 4 cm", { w: 4 }],
    ["rong 30mm", { w: 3 }],
    ["cao 2cm", { h: 2 }],
    ["dài 5 phân", { long: 5 }],
    ["3x2cm", { w: 3, h: 2 }],
    ["cỡ 30 x 20 mm", { w: 3, h: 2 }],
  ])("%s", (text, wish) => expect(readSizePart(text)).toEqual(wish));

  it.each(["adidas", "anh Hùng", "Studio 54", "3 mẫu", "cách cổ áo 5cm", "số 12"])("không phải cỡ: %s", (text) => expect(readSizePart(text)).toBeNull());
});

describe("ô nhập trên web", () => {
  it("bỏ trống là không nói cỡ, gõ sai thì báo", () => {
    expect(readWidth("  ")).toEqual({ wish: null, bad: false });
    expect(readWidth("3,5")).toEqual({ wish: { w: 3.5 }, bad: false });
    expect(readWidth("3 cm")).toEqual({ wish: { w: 3 }, bad: false });
    for (const t of ["ba", "0", "3x2", "999999"]) expect(readWidth(t), t).toEqual({ wish: null, bad: true });
  });
});
