import { describe, expect, it } from "vitest";
import { ownerParts, stripPhone } from "./owner-text";

describe("stripPhone", () => {
  it("bỏ số điện thoại viết liền hoặc ngắt quãng, giữ nguyên tên", () => {
    expect(stripPhone("Anh Minh 0912345678")).toBe("Anh Minh");
    expect(stripPhone("Anh Minh 0912 345 678")).toBe("Anh Minh");
    expect(stripPhone("Chị Lan - 0987.654.321")).toBe("Chị Lan");
    expect(stripPhone("0912-345-678 Anh Tuấn")).toBe("Anh Tuấn");
    expect(stripPhone("Anh Hùng +84 912 345 678")).toBe("Anh Hùng");
    expect(stripPhone("Chị Mai (024 3812 3456)")).toBe("Chị Mai");
  });
  it("bỏ cả chữ dẫn đứng trước số", () => {
    expect(stripPhone("Anh Minh - SĐT: 0912345678")).toBe("Anh Minh");
    expect(stripPhone("Anh Minh sdt 0912345678")).toBe("Anh Minh");
    expect(stripPhone("Chị Lan, ĐT 0987 654 321")).toBe("Chị Lan");
    expect(stripPhone("Anh Nam Zalo: 0912345678")).toBe("Anh Nam");
    expect(stripPhone("Cty Gió | Hotline 1900 123 456")).toBe("Cty Gió");
    expect(stripPhone("Anh Sơn số điện thoại 0912345678")).toBe("Anh Sơn");
  });
  it("số ngắn trong tên (năm, số nhà, mã) không phải số điện thoại", () => {
    expect(stripPhone("Xưởng 24h")).toBe("Xưởng 24h");
    expect(stripPhone("Cà phê 1989")).toBe("Cà phê 1989");
    expect(stripPhone("Shop 365 Quận 7")).toBe("Shop 365 Quận 7");
    expect(stripPhone("Zalo Shop Hà Nội")).toBe("Zalo Shop Hà Nội");
    expect(stripPhone("Công ty ĐT Phát")).toBe("Công ty ĐT Phát");
  });
  it("tên chỉ có số điện thoại, hoặc trống, thì trả chuỗi rỗng", () => {
    expect(stripPhone("0912345678")).toBe("");
    expect(stripPhone("SĐT: 0912 345 678")).toBe("");
    expect(stripPhone("")).toBe("");
    expect(stripPhone(null)).toBe("");
  });
  it("hai số trong một tên đều bị bỏ", () => {
    expect(stripPhone("Anh Minh 0912345678 / 0987654321")).toBe("Anh Minh");
  });
});

describe("ownerParts", () => {
  it("tên khách rồi tên thương hiệu, đều đã bỏ số điện thoại", () => {
    expect(ownerParts({ customer: "Anh Minh 0912345678", brand: "In may Trường Minh" })).toEqual({ customer: "Anh Minh", brand: "In may Trường Minh" });
  });
  it("khách và thương hiệu trùng tên (khác hoa thường) thì chỉ còn thương hiệu", () => {
    expect(ownerParts({ customer: "cà phê gió", brand: "Cà phê Gió" })).toEqual({ customer: "", brand: "Cà phê Gió" });
  });
  it("thiếu một trong hai thì in phần còn lại", () => {
    expect(ownerParts({ customer: "0912345678", brand: "Gió" })).toEqual({ customer: "", brand: "Gió" });
    expect(ownerParts({ customer: "Anh Minh", brand: "" })).toEqual({ customer: "", brand: "Anh Minh" });
    expect(ownerParts({ brand: "Gió" })).toEqual({ customer: "", brand: "Gió" });
  });
});
