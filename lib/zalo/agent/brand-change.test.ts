import { describe, expect, it } from "vitest";
import { brandKey, planBrandChange } from "./brand-change";

const cur = { id: "b1", name: "Emporio Armani" };
const plan = (over: Partial<Parameters<typeof planBrandChange>[0]> = {}) => planBrandChange({ current: cur, siblings: [], logoCount: 1, newName: "Giorgio Armani", ...over });

describe("brandKey", () => {
  it("không phân biệt hoa thường, dấu và khoảng trắng thừa", () => {
    expect(brandKey("  Cà  Phê  GIÓ ")).toBe("ca phe gio");
    expect(brandKey("Đông Á")).toBe("dong a");
    expect(brandKey("   ")).toBe("");
  });
});

describe("planBrandChange: đổi tên thương hiệu bot đọc sai (D174)", () => {
  it("logo là logo duy nhất của thương hiệu: đổi tên tại chỗ", () => {
    expect(plan()).toEqual({ kind: "rename" });
  });

  it("khách đã có thương hiệu mang đúng tên đó (không phân biệt hoa thường, dấu): chuyển logo sang, thương hiệu cũ trống thì bỏ", () => {
    const other = { id: "b2", name: "Giorgio ARMANI" };
    expect(plan({ siblings: [other] })).toEqual({ kind: "merge", into: other, dropOld: true });
    expect(plan({ siblings: [other], newName: "giorgio  armani" })).toEqual({ kind: "merge", into: other, dropOld: true });
  });

  it("thương hiệu cũ còn logo khác thì giữ nguyên nó: chuyển logo sang thương hiệu có sẵn mà không xóa, hoặc tách thương hiệu mới", () => {
    const other = { id: "b2", name: "Giorgio Armani" };
    expect(plan({ siblings: [other], logoCount: 3 })).toEqual({ kind: "merge", into: other, dropOld: false });
    expect(plan({ logoCount: 3 })).toEqual({ kind: "split" });
  });

  it("tên đã đúng thì không làm gì; chỉ khác hoa thường hoặc khoảng trắng thì đổi tại chỗ cho đúng chữ", () => {
    expect(plan({ newName: "Emporio Armani" })).toEqual({ kind: "none" });
    expect(plan({ newName: "  Emporio Armani  " })).toEqual({ kind: "none" });
    expect(plan({ newName: "EMPORIO ARMANI" })).toEqual({ kind: "rename" });
    expect(plan({ newName: "EMPORIO ARMANI", logoCount: 4 })).toEqual({ kind: "rename" });
  });

  it("thương hiệu khác của khách mang tên trùng với CHÍNH thương hiệu hiện tại thì không tự gộp vào mình", () => {
    expect(plan({ siblings: [cur], newName: "Emporio Armani" })).toEqual({ kind: "none" });
  });
});
