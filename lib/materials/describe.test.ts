import { describe, expect, it } from "vitest";
import { findMaterials, materialInfoText, stockSizeText, type MaterialInfo } from "./describe";
import type { OptionRow } from "./option-types";

const opt = (type: OptionRow["type"], value: string, label: string): OptionRow => ({ type, value, label, sortOrder: 0, isActive: true });
const options: OptionRow[] = [
  opt("BASE_MATERIAL", "PLASTIC", "Nhựa"),
  opt("TECHNIQUE", "DECAL", "Decal"),
  opt("SURFACE_FINISH", "MATTE", "Mờ"),
  opt("COLOR_FAMILY", "BLACK", "Đen"),
  opt("COLOR_FAMILY", "WHITE", "Trắng"),
  opt("STYLE_TAG", "LUXURY", "Sang trọng"),
];

const base: MaterialInfo = {
  code: "ZY-10748-2",
  name: "Decal 2 màu ZY 10748-2",
  groupName: "Nhựa",
  printTech: "Decal",
  descHuman: "Mặt đen, chữ trắng nổi.",
  thicknessMm: 0.8,
  isActive: true,
  baseMaterial: "PLASTIC",
  technique: "DECAL",
  surfaceFinish: "MATTE",
  surfacePattern: null,
  colorCount: "TWO",
  frontColorName: "Đen than",
  frontColorFamily: "BLACK",
  backColorName: null,
  backColorFamily: "WHITE",
  seriesCode: null,
  styleTags: ["LUXURY"],
  stockForm: "ROLL",
  stockWidthMm: null,
  stockHeightMm: null,
  rollWidthsMm: [670, 450],
};

describe("materialInfoText", () => {
  it("viết đủ các dòng có dữ liệu, nhãn lấy từ danh mục", () => {
    expect(materialInfoText(base, options)).toBe(
      [
        "Chất liệu ZY-10748-2 · Decal 2 màu ZY 10748-2",
        "Loại: Nhựa · Decal",
        "Độ dày: 0.8 mm (cao thành). Cắt được; khắc họa tiết không quá lớn vì dễ bị muội đen.",
        "Bề mặt: Mờ · 2 màu",
        "Màu: mặt trước Đen than, mặt sau Trắng",
        "Phong cách: Sang trọng",
        "Khổ vật liệu: cuộn khổ 45, 67 cm",
        "Mô tả: Mặt đen, chữ trắng nổi.",
      ].join("\n"),
    );
  });

  it("bỏ dòng không có dữ liệu, báo chất liệu đang tắt", () => {
    const bare: MaterialInfo = { ...base, isActive: false, thicknessMm: null, surfaceFinish: null, colorCount: null, frontColorName: null, frontColorFamily: null, backColorFamily: null, styleTags: [], rollWidthsMm: [], descHuman: " ", baseMaterial: null, technique: null };
    expect(materialInfoText(bare, options)).toBe("Chất liệu ZY-10748-2 · Decal 2 màu ZY 10748-2 (đang tắt, tạm không dùng để tạo ảnh)\nLoại: Nhựa · Decal");
  });

  it("hai mặt cùng màu thì chỉ ghi một lần", () => {
    expect(materialInfoText({ ...base, frontColorName: null, backColorFamily: "BLACK" }, options)).toContain("\nMàu: Đen\n");
  });

  it("không bao giờ có giá hay tên trang mẫu (tin có thể gửi trong nhóm có khách)", () => {
    expect(materialInfoText(base, options)).not.toMatch(/giá|đ\/m|đồng|trang mẫu/i);
  });
});

describe("stockSizeText", () => {
  it("tấm và cuộn", () => {
    expect(stockSizeText({ stockForm: "SHEET", stockWidthMm: 600, stockHeightMm: 400, rollWidthsMm: [] })).toBe("tấm 60 x 40 cm");
    expect(stockSizeText({ stockForm: "SHEET", stockWidthMm: 600, stockHeightMm: null, rollWidthsMm: [] })).toBeNull();
    expect(stockSizeText({ stockForm: "ROLL", stockWidthMm: null, stockHeightMm: null, rollWidthsMm: [455] })).toBe("cuộn khổ 45,5 cm");
    expect(stockSizeText({ stockForm: "ROLL", stockWidthMm: null, stockHeightMm: null, rollWidthsMm: [] })).toBeNull();
  });
});

describe("findMaterials", () => {
  const all = [
    { id: "1", code: "LW1", name: "Da bò nâu", groupName: "Da", printTech: "Khắc laser" },
    { id: "2", code: "LW10", name: "Da bò đen", groupName: "Da", printTech: "Khắc laser" },
    { id: "3", code: "ZY-10748-2", name: "Decal 2 màu ZY 10748-2", groupName: "Nhựa", printTech: "Decal" },
    { id: "4", code: "SU-BAC", name: "Decal 2 màu SU BẠC", groupName: "Giả gương", printTech: "Decal" },
  ];
  const ids = (q: string) => findMaterials(all, q).map((m) => m.id);

  it("đúng mã thắng, kể cả khi mã khác chứa nó", () => {
    expect(ids("LW1")).toEqual(["1"]);
    expect(ids("lw 10")).toEqual(["2"]);
    expect(ids("zy10748 2")).toEqual(["3"]);
  });

  it("đúng tên, không dấu cũng được", () => {
    expect(ids("da bo nau")).toEqual(["1"]);
    expect(ids("Decal 2 màu SU BẠC")).toEqual(["4"]);
  });

  it("chứa một phần thì trả hết để hỏi lại", () => {
    expect(ids("da bò")).toEqual(["1", "2"]);
    expect(ids("decal")).toEqual(["3", "4"]);
  });

  it("đủ mọi chữ ở bất kỳ đâu (tên, nhóm, công nghệ)", () => {
    expect(ids("bạc gương")).toEqual(["4"]);
    expect(ids("đen laser")).toEqual(["2"]);
  });

  it("không khớp gì hoặc câu rỗng", () => {
    expect(ids("vải lụa")).toEqual([]);
    expect(ids("  ")).toEqual([]);
  });
});
