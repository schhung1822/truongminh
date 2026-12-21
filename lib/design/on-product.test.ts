import { describe, expect, it } from "vitest";
import { countOnProductImages, parseProducts, parseSources, productLabel } from "./on-product";

describe("parseSources", () => {
  it("đọc ba loại nguồn, bỏ mục sai dạng và trùng", () => {
    const s = parseSources([
      { kind: "image", imageId: "i1" },
      { kind: "image", imageId: "i1" },
      { kind: "logo", logoId: "l1" },
      { kind: "path", path: "mockups/b1/refs/abcdefgh12345678.jpg" },
      { kind: "panel", imageId: "i2", panel: "3" },
      { kind: "panel", imageId: "i2", panel: 3 },
      { kind: "panel", imageId: "i2", panel: -1 },
      { kind: "panel", imageId: "i2" },
      { kind: "image" },
      { kind: "x", imageId: "i2" },
      null,
      "i3",
    ]);
    expect(s).toEqual([
      { kind: "image", imageId: "i1" },
      { kind: "logo", logoId: "l1" },
      { kind: "path", path: "mockups/b1/refs/abcdefgh12345678.jpg" },
      { kind: "panel", imageId: "i2", panel: 3 },
    ]);
    expect(parseSources("x")).toEqual([]);
  });
});

describe("parseProducts", () => {
  it("đọc bốn loại sản phẩm kèm vị trí; cùng ảnh khác vị trí là hai sản phẩm", () => {
    const p = parseProducts([
      { kind: "upload", path: "a.jpg", placement: { box: [0.1, 0.1, 0.4, 0.4] } },
      { kind: "upload", path: "a.jpg", placement: { zone: "tl" } },
      { kind: "upload", path: "a.jpg", placement: { zone: "tl" } },
      { kind: "pin", pinId: "p1" },
      { kind: "image", imageId: "i9", placement: { size: "m" } },
      { kind: "generate", description: "  áo thun trắng cổ tròn ", placement: { box: [0, 0, 0.5, 0.5], zone: "tr", size: "s" } },
      { kind: "generate", description: "" },
      { kind: "upload" },
    ]);
    expect(p).toEqual([
      { kind: "upload", path: "a.jpg", placement: { box: [0.1, 0.1, 0.4, 0.4] } },
      { kind: "upload", path: "a.jpg", placement: { zone: "tl" } },
      { kind: "pin", pinId: "p1" },
      { kind: "image", imageId: "i9", placement: { size: "m" } },
      // sản phẩm AI tự tạo không có ảnh để vẽ khung: chỉ giữ vùng và cỡ
      { kind: "generate", description: "áo thun trắng cổ tròn", placement: { zone: "tr", size: "s" } },
    ]);
  });

  it("vị trí sai dạng thì bỏ, sản phẩm vẫn giữ", () => {
    expect(parseProducts([{ kind: "pin", pinId: "p1", placement: { box: [1, 1, 0, 0] } }])).toEqual([{ kind: "pin", pinId: "p1" }]);
  });
});

describe("countOnProductImages / productLabel", () => {
  it("đếm ảnh ghép và ảnh sản phẩm AI tạo", () => {
    expect(countOnProductImages(2, [{ kind: "upload" }, { kind: "generate" }, { kind: "generate" }])).toEqual({ composites: 6, generated: 2, total: 8 });
    expect(countOnProductImages(0, [])).toEqual({ composites: 0, generated: 0, total: 0 });
  });

  it("nhãn sản phẩm", () => {
    expect(productLabel({ kind: "generate", description: "mũ lưỡi trai" }, 0)).toBe("AI tạo: mũ lưỡi trai");
    expect(productLabel({ kind: "upload", path: "a" }, 1)).toBe("Ảnh sản phẩm 2");
    expect(productLabel({ kind: "pin", pinId: "p" }, 0)).toBe("Mẫu Pinterest 1");
  });
});
