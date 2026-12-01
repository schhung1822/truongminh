import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTER,
  filterMaterials,
  groupCounts,
  isPriced,
  materialLabel,
  priceLines,
  priceSummary,
  PROCESS_KIND_LABEL,
  processCounts,
  processKindOf,
  thicknessBadge,
  thicknessText,
  type MaterialOption,
} from "./material-info";

// Giá trong file này là số giả định để kiểm tra cách hiển thị, không phải giá của xưởng.
const mat = (over: Partial<MaterialOption> & { code: string }): MaterialOption => ({
  id: over.code,
  name: `Decal ${over.code}`,
  groupName: "Vải",
  printTech: "Cắt laser",
  thicknessMm: 0.32,
  imageUrl: null,
  form: "ROLL",
  processes: ["CUT"],
  rollWidths: [],
  sheet: null,
  ...over,
});

const priced = mat({ code: "LW102", rollWidths: [{ widthMm: 450, pricePerMeter: 95_000 }, { widthMm: 670, pricePerMeter: 130_000 }] });
const halfPriced = mat({ code: "LW103", rollWidths: [{ widthMm: 450, pricePerMeter: 95_000 }, { widthMm: 670, pricePerMeter: null }] });
const noWidth = mat({ code: "LW104" });
const engrave = mat({ code: "DA01", name: "Da nâu khắc", groupName: "Da", printTech: "Khắc laser", thicknessMm: 1.1, processes: ["ENGRAVE", "CUT"], rollWidths: [{ widthMm: 455, pricePerMeter: 210_500.5 }] });
const sheet = mat({ code: "TAM01", name: "Tấm hai lớp", groupName: "Nhựa", form: "SHEET", processes: ["ENGRAVE", "CUT"], thicknessMm: null, sheet: { widthMm: 600, heightMm: 400, price: 50_000 } });
const unknown = mat({ code: "X1", name: "Chưa đặt công đoạn", processes: null, thicknessMm: 0.6 });
const all = [priced, halfPriced, noWidth, engrave, sheet, unknown];

describe("phân loại cắt / khắc", () => {
  it("gọi tên theo danh sách công đoạn", () => {
    expect(PROCESS_KIND_LABEL[processKindOf(["CUT"])]).toBe("Chỉ cắt");
    expect(PROCESS_KIND_LABEL[processKindOf(["ENGRAVE", "CUT"])]).toBe("Khắc + cắt");
    expect(PROCESS_KIND_LABEL[processKindOf(["ENGRAVE"])]).toBe("Chỉ khắc");
    expect(PROCESS_KIND_LABEL[processKindOf([])]).toBe("Không qua máy");
    expect(PROCESS_KIND_LABEL[processKindOf(null)]).toBe("Chưa rõ cắt hay khắc");
  });

  it("đếm theo nút lọc: Chỉ cắt không tính vật liệu chưa rõ công đoạn; Có khắc gồm cả khắc + cắt", () => {
    expect(processCounts(all)).toEqual({ ALL: 6, CUT: 3, ENGRAVE: 2 });
  });
});

describe("độ dày", () => {
  it("chữ độ dày kiểu Việt, bỏ số 0 thừa; không có số đo thì null", () => {
    expect(thicknessText(0.32)).toBe("0,32 mm");
    expect(thicknessText(0.5)).toBe("0,5 mm");
    expect(thicknessText(1)).toBe("1 mm");
    expect(thicknessText(null)).toBeNull();
    expect(thicknessText(0)).toBeNull();
  });

  it("nhãn kèm nhóm độ dày của xưởng và lời nhắc làm được gì", () => {
    expect(thicknessBadge(0.32)).toEqual({ text: "Mỏng · 0,32 mm", rule: "Mỏng (0.2 - 0.4 mm): Chỉ cắt được, không khắc được." });
    expect(thicknessBadge(0.6)?.text).toBe("Cao thành · 0,6 mm");
    expect(thicknessBadge(1.1)?.text).toBe("Dày · 1,1 mm");
    expect(thicknessBadge(null)).toBeNull();
  });
});

describe("giá vật liệu trong ô chất liệu", () => {
  it("cuộn: mỗi khổ một dòng, khổ tính bằng cm, giá 1 mét có dấu chấm ngăn nghìn", () => {
    expect(priceLines(priced)).toEqual([
      { label: "Khổ 45 cm", price: "95.000 đ/m" },
      { label: "Khổ 67 cm", price: "130.000 đ/m" },
    ]);
    expect(priceSummary(priced)).toBe("45 cm: 95.000 đ/m · 67 cm: 130.000 đ/m");
    expect(isPriced(priced)).toBe(true);
  });

  it("khổ lẻ và giá lẻ giữ nguyên, không làm tròn mất", () => {
    expect(priceLines(engrave)).toEqual([{ label: "Khổ 45,5 cm", price: "210.500,5 đ/m" }]);
  });

  it("khổ chưa có giá thì ghi rõ, và chất liệu chưa được coi là đủ giá", () => {
    expect(priceLines(halfPriced)[1]).toEqual({ label: "Khổ 67 cm", price: null });
    expect(priceSummary(halfPriced)).toBe("45 cm: 95.000 đ/m · 67 cm: chưa có giá");
    expect(isPriced(halfPriced)).toBe(false);
  });

  it("cuộn chưa có khổ nào: không có dòng giá, tóm tắt là Chưa có giá", () => {
    expect(priceLines(noWidth)).toEqual([]);
    expect(priceSummary(noWidth)).toBe("Chưa có giá");
    expect(isPriced(noWidth)).toBe(false);
  });

  it("tấm: một dòng kích thước tấm và giá một tấm", () => {
    expect(priceLines(sheet)).toEqual([{ label: "Tấm 60 x 40 cm", price: "50.000 đ/tấm" }]);
    expect(priceSummary(sheet)).toBe("Tấm 60 x 40 cm: 50.000 đ/tấm");
    expect(isPriced(sheet)).toBe(true);
    const noPrice = mat({ code: "TAM02", form: "SHEET", sheet: { widthMm: 600, heightMm: null, price: null } });
    expect(priceLines(noPrice)).toEqual([{ label: "Tấm", price: null }]);
    expect(isPriced(noPrice)).toBe(false);
  });
});

describe("tìm và lọc trong popup", () => {
  const codes = (rows: MaterialOption[]) => rows.map((m) => m.code);

  it("không lọc gì thì giữ nguyên danh sách và thứ tự", () => {
    expect(codes(filterMaterials(all, EMPTY_FILTER))).toEqual(codes(all));
  });

  it("tìm không phân biệt dấu và hoa thường, theo mã, tên, nhóm; nhiều chữ thì phải khớp hết", () => {
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "lw10" }))).toEqual(["LW102", "LW103", "LW104"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "da nau" }))).toEqual(["DA01"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "NHUA" }))).toEqual(["TAM01"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "decal 103" }))).toEqual(["LW103"]);
    expect(filterMaterials(all, { ...EMPTY_FILTER, q: "không có đâu" })).toEqual([]);
  });

  it("tìm được theo cắt hay khắc và theo nhóm độ dày", () => {
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "khac + cat" }))).toEqual(["DA01", "TAM01"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, q: "cao thanh" }))).toEqual(["X1"]);
  });

  it("lọc theo cắt / khắc, theo nhóm và chỉ chất liệu đã có giá; các điều kiện gộp với nhau", () => {
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, process: "CUT" }))).toEqual(["LW102", "LW103", "LW104"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, process: "ENGRAVE" }))).toEqual(["DA01", "TAM01"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, group: "Vải" }))).toEqual(["LW102", "LW103", "LW104", "X1"]);
    expect(codes(filterMaterials(all, { ...EMPTY_FILTER, pricedOnly: true }))).toEqual(["LW102", "DA01", "TAM01"]);
    expect(codes(filterMaterials(all, { q: "lw", process: "CUT", group: "Vải", pricedOnly: true }))).toEqual(["LW102"]);
  });

  it("đếm nhóm chất liệu, nhóm đông đứng trước", () => {
    expect(groupCounts(all)).toEqual([
      { name: "Vải", count: 4 },
      { name: "Da", count: 1 },
      { name: "Nhựa", count: 1 },
    ]);
  });
});

it("nhãn chất liệu ghép mã và tên", () => {
  expect(materialLabel(priced)).toBe("LW102 · Decal LW102");
});
