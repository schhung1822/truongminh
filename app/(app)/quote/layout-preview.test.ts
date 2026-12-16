import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Placement } from "@/lib/nesting";
import { LayoutPreview, MAX_IMAGE_PLACEMENTS } from "./layout-preview";

const stock = { widthMm: 600, heightMm: 400, edgeMarginMm: 10, gapMm: 3 };
const mk = (n: number, rotated = 0): Placement[] =>
  Array.from({ length: n }, (_, i) => ({ x: 10 + (i % 10) * 30, y: 10 + Math.floor(i / 10) * 30, width: 28, height: 28, rotation: i < rotated ? 90 : 0 }));

const html = (props: Parameters<typeof LayoutPreview>[0]) => renderToStaticMarkup(createElement(LayoutPreview, props));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("LayoutPreview", () => {
  it("vẽ viền tấm, vùng lề nét đứt và đủ ô logo; ghi kích thước tấm (cm) và số logo", () => {
    const out = html({ stock, placements: mk(12, 3) });
    // 1 viền tấm + 1 lề + 12 logo
    expect(count(out, /<rect /g)).toBe(14);
    expect(out).toContain("stroke-dasharray");
    expect(out).toContain("Tấm 60 x 40 cm · 12 logo");
    expect(out).toContain("Xoay 90° (3)");
    expect(out).toContain("Xếp thẳng (9)");
    expect(count(out, /fill-orange-100/g)).toBe(3);
  });

  it("chỉ vẽ ảnh logo khi được bật và có URL, xoay 90 độ quanh tâm ô", () => {
    const off = html({ stock, placements: mk(2, 1), logoUrl: "/api/files/logo.png", showImages: false });
    expect(off).not.toContain("<image");
    const on = html({ stock, placements: mk(2, 1), logoUrl: "/api/files/logo.png", showImages: true });
    expect(count(on, /<image /g)).toBe(2);
    expect(on).toContain("rotate(90 ");
    const noUrl = html({ stock, placements: mk(2), showImages: true });
    expect(noUrl).not.toContain("<image");
  });

  it("đoạn cuộn chưa có đường cắt thật vẫn ghi 'Đoạn' và vẽ khung chữ nhật quanh từng logo", () => {
    const out = html({ stock, placements: mk(4), segment: true });
    expect(out).toContain("Đoạn 60 x 40 cm · 4 logo");
    expect(count(out, /<rect /g)).toBe(6); // viền, lề, 4 logo
  });

  it("quá nhiều logo thì chỉ vẽ khung chữ nhật, không vẽ ảnh", () => {
    const out = html({ stock, placements: mk(MAX_IMAGE_PLACEMENTS + 1), logoUrl: "/x.png", showImages: true });
    expect(out).not.toContain("<image");
  });

  describe("theo viền thật", () => {
    const cut = {
      rings: [[[0, 0], [30, 0], [15, 26]]] as [number, number][][],
      widthMm: 30,
      heightMm: 26,
      crop: [0.1, 0.1, 0.9, 0.9] as [number, number, number, number],
      offsetMm: 1.5,
      items: [
        { deg: 0, tx: 10, ty: 10 },
        { deg: 90, tx: 80, ty: 10 },
        { deg: 180, tx: 140, ty: 40 },
      ],
    };

    it("vẽ đường cắt cho từng logo thay cho ô chữ nhật, đếm xoay theo góc thật", () => {
      const out = html({ stock, placements: [], cut });
      expect(count(out, /<rect /g)).toBe(2); // chỉ còn viền tấm và vùng lề
      expect(count(out, /<path /g)).toBe(3);
      expect(out).toContain("translate(80 10) rotate(90)");
      expect(out).toContain("Tấm 60 x 40 cm · 3 logo");
      expect(out).toContain("Xếp thẳng (1)");
      expect(out).toContain("Xoay (2)");
    });

    it("cuộn cắt từng đoạn ghi 'Đoạn' thay cho 'Tấm'", () => {
      expect(html({ stock, placements: [], cut, segment: true })).toContain("Đoạn 60 x 40 cm · 3 logo");
    });

    it("cắt ảnh logo theo đường cắt và đặt ảnh theo khung bao nội dung", () => {
      const out = html({ stock, placements: [], cut, logoUrl: "/api/files/logo.png", showImages: true });
      expect(count(out, /<image /g)).toBe(3);
      expect(count(out, /<clipPath /g)).toBe(1);
      expect(out).toContain('clip-path="url(#cutclip-');
      // khung bao chiếm 0,8 chiều ảnh: ảnh phải rộng 30 / 0,8 = 37,5 mm và lệch -0,1 x 37,5 = -3,75 mm
      expect(out).toContain('width="37.5"');
      expect(out).toContain('x="-3.75"');
    });

    it("quá nhiều logo thì bỏ ảnh, vẫn vẽ đường cắt", () => {
      const many = { ...cut, items: Array.from({ length: MAX_IMAGE_PLACEMENTS + 1 }, (_, i) => ({ deg: 0, tx: (i % 20) * 3, ty: Math.floor(i / 20) * 3 })) };
      const out = html({ stock, placements: [], cut: many, logoUrl: "/x.png", showImages: true });
      expect(out).not.toContain("<image");
      expect(count(out, /<path /g)).toBe(MAX_IMAGE_PLACEMENTS + 1);
    });

    it("bỏ qua vị trí hỏng", () => {
      const out = html({ stock, placements: [], cut: { ...cut, items: [...cut.items, { deg: Number.NaN, tx: 0, ty: 0 }] } });
      expect(count(out, /<path /g)).toBe(3);
      expect(out).not.toContain("NaN");
    });
  });

  it("không có kích thước tấm thì báo thay vì vẽ", () => {
    expect(html({ stock: null, placements: mk(3) })).toContain("không lưu kích thước tấm");
  });
});
