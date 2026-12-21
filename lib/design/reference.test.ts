import { describe, expect, it } from "vitest";
import { MAX_DESIGN_IMAGES, MAX_DESIGN_MATERIALS } from "./assign";
import { groupAspect, isRefColorSource, ON_PRODUCT_MAX_PRODUCTS, pieceAspect, REF_LOGO_MAX_LOGOS, refLogoImagesPerLogo, validateOnProductRequest, validateRefLogoRequest } from "./reference";

describe("refLogoImagesPerLogo", () => {
  it("không chọn chất liệu vẫn ra một dòng chất liệu theo mẫu", () => {
    expect(refLogoImagesPerLogo(0, 1)).toBe(1);
    expect(refLogoImagesPerLogo(0, 3)).toBe(3);
    expect(refLogoImagesPerLogo(4, 2)).toBe(8);
  });
});

describe("validateRefLogoRequest", () => {
  it("nhận lượt hợp lệ, kể cả không chọn chất liệu", () => {
    expect(validateRefLogoRequest({ logoCount: 1, materialCount: 0, variants: 1 })).toBeNull();
    expect(validateRefLogoRequest({ logoCount: REF_LOGO_MAX_LOGOS, materialCount: 2, variants: 2 })).toBeNull();
  });

  it("chặn thiếu logo, quá nhiều logo, quá nhiều chất liệu, số phương án sai", () => {
    expect(validateRefLogoRequest({ logoCount: 0, materialCount: 0, variants: 1 })).toContain("ít nhất một logo");
    expect(validateRefLogoRequest({ logoCount: REF_LOGO_MAX_LOGOS + 1, materialCount: 0, variants: 1 })).toContain(`tối đa ${REF_LOGO_MAX_LOGOS} logo`);
    expect(validateRefLogoRequest({ logoCount: 1, materialCount: MAX_DESIGN_MATERIALS + 1, variants: 1 })).toContain("chất liệu");
    expect(validateRefLogoRequest({ logoCount: 1, materialCount: 0, variants: 0 })).toContain("phương án");
    expect(validateRefLogoRequest({ logoCount: 1, materialCount: 0, variants: 1.5 })).toContain("phương án");
  });

  it("chặn khi tổng số ảnh vượt giới hạn một lượt", () => {
    const msg = validateRefLogoRequest({ logoCount: 4, materialCount: 4, variants: 2 });
    expect(msg).toContain("32 ảnh");
    expect(msg).toContain(String(MAX_DESIGN_IMAGES));
  });
});

describe("validateOnProductRequest", () => {
  it("cần ít nhất một ảnh logo và một sản phẩm", () => {
    expect(validateOnProductRequest({ sourceCount: 0, productCount: 1 })).toContain("ảnh logo");
    expect(validateOnProductRequest({ sourceCount: 1, productCount: 0 })).toContain("sản phẩm");
    expect(validateOnProductRequest({ sourceCount: 1, productCount: 1 })).toBeNull();
  });

  it("chặn quá số sản phẩm và quá tổng số ảnh", () => {
    expect(validateOnProductRequest({ sourceCount: 1, productCount: ON_PRODUCT_MAX_PRODUCTS + 1 })).toContain(`tối đa ${ON_PRODUCT_MAX_PRODUCTS}`);
    expect(validateOnProductRequest({ sourceCount: 5, productCount: 5 })).toContain("25 ảnh");
    expect(validateOnProductRequest({ sourceCount: 3, productCount: 8 })).toBeNull();
  });

  it("sản phẩm AI tự tạo (D194) tính thêm một ảnh mỗi sản phẩm", () => {
    expect(validateOnProductRequest({ sourceCount: 3, productCount: 8, generatedCount: 1 })).toContain("25 ảnh (gồm 1 ảnh sản phẩm AI tự tạo)");
    expect(validateOnProductRequest({ sourceCount: 2, productCount: 2, generatedCount: 2 })).toBeNull();
  });
});

describe("pieceAspect", () => {
  it("chọn khung theo hình dáng logo", () => {
    expect(pieceAspect(1000, 1000)).toBe("1:1");
    expect(pieceAspect(1200, 1000)).toBe("1:1");
    expect(pieceAspect(1500, 1000)).toBe("4:3");
    expect(pieceAspect(3000, 1000)).toBe("16:9");
    expect(pieceAspect(700, 1000)).toBe("3:4");
  });

  it("kích thước lạ thì khung vuông", () => {
    expect(pieceAspect(0, 100)).toBe("1:1");
    expect(pieceAspect(Number.NaN, 100)).toBe("1:1");
  });
});

describe("groupAspect (D192)", () => {
  const wide = { width: 3000, height: 800 };
  const square = { width: 1000, height: 1000 };
  const tall = { width: 600, height: 1000 };

  it("một logo thì như pieceAspect, không có logo thì khung vuông", () => {
    expect(groupAspect([wide])).toBe(pieceAspect(wide.width, wide.height));
    expect(groupAspect([])).toBe("1:1");
  });

  it("ba dòng chữ ngang xếp chồng: khung vuông hoặc dọc, không bao giờ khung ngang dài", () => {
    expect(["1:1", "3:4", "2:3"]).toContain(groupAspect([wide, wide, wide]));
  });

  it("ba biểu tượng vuông: khung vuông (hai trên một dưới), các tấm to hơn so với xếp một hàng ngang", () => {
    expect(groupAspect([square, square, square])).toBe("1:1");
  });

  it("hai biểu tượng vuông: khung ngang", () => {
    expect(["16:9", "3:2", "4:3"]).toContain(groupAspect([square, square]));
  });

  it("một dòng chữ ngang với hai biểu tượng gọn: khung gần vuông", () => {
    expect(["1:1", "4:3", "3:4"]).toContain(groupAspect([wide, square, square]));
  });

  it("thứ tự logo không đổi kết quả, không bao giờ ra khung 9:16", () => {
    expect(groupAspect([square, wide, tall])).toBe(groupAspect([wide, tall, square]));
    for (const set of [[tall, tall], [tall, tall, tall], [wide, tall], [wide, wide]]) expect(groupAspect(set)).not.toBe("9:16");
  });

  it("kích thước lạ coi như logo vuông", () => {
    expect(groupAspect([{ width: 0, height: 0 }, square])).toBe(groupAspect([square, square]));
  });
});

describe("isRefColorSource", () => {
  it("chỉ nhận hai giá trị đã định", () => {
    expect(isRefColorSource("sample")).toBe(true);
    expect(isRefColorSource("logo")).toBe(true);
    expect(isRefColorSource("material")).toBe(false);
    expect(isRefColorSource(undefined)).toBe(false);
  });
});
