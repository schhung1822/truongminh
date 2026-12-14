import { describe, expect, it } from "vitest";
import { hasVariants, MAX_VARIANTS, normalizeVariantCount, parseVariantCount, variantLetter } from "./variants";

describe("normalizeVariantCount", () => {
  it("giữ số nguyên 1-4, kẹp các giá trị ngoài khoảng", () => {
    expect(normalizeVariantCount(1)).toBe(1);
    expect(normalizeVariantCount(3)).toBe(3);
    expect(normalizeVariantCount(4)).toBe(4);
    expect(normalizeVariantCount(9)).toBe(MAX_VARIANTS);
    expect(normalizeVariantCount(0)).toBe(1);
    expect(normalizeVariantCount(-2)).toBe(1);
    expect(normalizeVariantCount(2.9)).toBe(2);
  });

  it("giá trị thiếu hoặc lạ coi như không có biến thể", () => {
    expect(normalizeVariantCount(null)).toBe(1);
    expect(normalizeVariantCount(undefined)).toBe(1);
    expect(normalizeVariantCount("abc")).toBe(1);
    expect(normalizeVariantCount(" 3 ")).toBe(3);
  });
});

describe("hasVariants", () => {
  it("chỉ từ 2 biến thể trở lên mới là có biến thể", () => {
    expect(hasVariants({})).toBe(false);
    expect(hasVariants({ variantCount: 1 })).toBe(false);
    expect(hasVariants({ variantCount: 2 })).toBe(true);
    expect(hasVariants({ variantCount: 4 })).toBe(true);
  });
});

describe("parseVariantCount", () => {
  it("trống, 1 hoặc 'không' là không có biến thể", () => {
    expect(parseVariantCount("")).toBe(1);
    expect(parseVariantCount("  ")).toBe(1);
    expect(parseVariantCount(null)).toBe(1);
    expect(parseVariantCount("1")).toBe(1);
    expect(parseVariantCount("Không")).toBe(1);
  });

  it("đọc 2-4, có hoặc không kèm chữ 'biến thể'", () => {
    expect(parseVariantCount("2")).toBe(2);
    expect(parseVariantCount("4 biến thể")).toBe(4);
    expect(parseVariantCount(3)).toBe(3);
  });

  it("báo không hiểu (null) với số ngoài khoảng hoặc chữ lạ", () => {
    expect(parseVariantCount("5")).toBeNull();
    expect(parseVariantCount("0")).toBeNull();
    expect(parseVariantCount("nhiều")).toBeNull();
    expect(parseVariantCount(7)).toBeNull();
    expect(parseVariantCount(2.5)).toBeNull();
  });
});

describe("variantLetter", () => {
  it("a, b, c, d theo thứ tự", () => {
    expect([0, 1, 2, 3].map(variantLetter)).toEqual(["a", "b", "c", "d"]);
  });
});
