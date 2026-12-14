import { describe, expect, it } from "vitest";
import { MATERIAL_CSV_COLUMNS, parseCsv, parseMaterialsCsv } from "@/lib/csv/materials";
import { csvLine } from "@/lib/stats/csv";
import { exportFields, materialCsvCell, materialsCsvText } from "./export-cells";
import { countStockChanges, parseCsvMoney, planMaterialsImport, summarizePlan, type ExistingMaterial } from "./import-plan";
import { DEFAULT_OPTIONS, OPTION_TYPES, type OptionRow } from "./option-types";

const options: OptionRow[] = OPTION_TYPES.flatMap((type) => DEFAULT_OPTIONS[type].map((o, i) => ({ type, value: o.value, label: o.label, sortOrder: i, isActive: true })));

const mat = (over: Partial<ExistingMaterial> = {}): ExistingMaterial => ({
  id: "id1", code: "ZY-15", name: "ZY 15", descHuman: "", thicknessMm: 0.74, isActive: true, sortOrder: 5, groupName: "Nhựa", printTech: "Khắc laser",
  baseMaterial: "nhua", technique: "khac-laser", surfaceFinish: null, surfacePattern: null, colorCount: null, variantCount: 1, frontColorName: null, frontColorFamily: null,
  frontColorConfidence: null, backColorName: null, backColorFamily: null, backColorConfidence: null, seriesCode: null, aiVisualNote: null, photoIssue: null,
  classifyConfidence: null, needsReview: false, reviewNote: null, styleTags: [],
  stockWidthMm: null, stockHeightMm: null, stockPrice: null, edgeMarginMm: null, gapMm: null, allowRotate: true,
  stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [], ...over,
});

/** chất liệu đã có đủ thông số tấm (mm, đồng) */
const stocked = (over: Partial<ExistingMaterial> = {}) => mat({ stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1500000, edgeMarginMm: 5, gapMm: 3, allowRotate: true, ...over });

const plan = (csv: string, existing: ExistingMaterial[], mode: "create-only" | "upsert" = "upsert") =>
  planMaterialsImport(parseMaterialsCsv(csv).rows, existing, options, mode, 100);

describe("planMaterialsImport: cập nhật", () => {
  it("khớp theo mã, chỉ ghi các cột thật sự đổi, ô trống giữ nguyên", () => {
    const p = plan("code,surfaceFinish,surfacePattern,descHuman\nzy-15,mo,,\n", [mat()]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: "update", id: "id1", data: { surfaceFinish: "mo" }, changed: ["surfaceFinish"] });
  });

  it("giá trị y hệt hiện có thì 'không đổi'", () => {
    const p = plan("code,baseMaterial,thicknessMm\nZY-15,nhua,0.74\n", [mat()]);
    expect(p[0].kind).toBe("unchanged");
  });

  it("khớp theo id trước, nên đổi được mã; trùng mã với chất liệu khác thì lỗi", () => {
    const ok = plan("id,code\nid1,ZY-15-MOI\n", [mat()]);
    expect(ok[0]).toMatchObject({ kind: "update", data: { code: "ZY-15-MOI" } });
    const clash = plan("id,code\nid1,H0006\n", [mat(), mat({ id: "id2", code: "H0006" })]);
    expect(clash[0]).toMatchObject({ kind: "error" });
    const missing = plan("id,code\nkhong-co,X\n", [mat()]);
    expect(missing[0]).toMatchObject({ kind: "error" });
  });

  it("[xoa] xóa giá trị; baseMaterial đổi thì groupName đổi theo", () => {
    const p = plan("code,surfaceFinish,baseMaterial\nZY-15,[xoa],vai\n", [mat({ surfaceFinish: "mo" })]);
    expect(p[0]).toMatchObject({ kind: "update", data: { surfaceFinish: null, baseMaterial: "vai", groupName: "Vải" } });
  });

  it("tag phong cách: đổi thì có styleTags, giống nhau (khác thứ tự) thì bỏ qua", () => {
    const diff = plan("code,styleTags\nZY-15,toi-gian|sang-trong\n", [mat({ styleTags: ["toi-gian"] })]);
    expect(diff[0]).toMatchObject({ kind: "update", styleTags: ["toi-gian", "sang-trong"] });
    const same = plan("code,styleTags\nZY-15,sang-trong|toi-gian\n", [mat({ styleTags: ["toi-gian", "sang-trong"] })]);
    expect(same[0].kind).toBe("unchanged");
  });

  it("giá trị không có trong danh mục, độ dày sai: báo lỗi dòng đó, các dòng khác vẫn chạy", () => {
    const p = plan("code,surfaceFinish,thicknessMm\nA,lạ,\nB,mo,dày\nC,mo,0.5\n", [mat({ code: "A", id: "a" }), mat({ code: "B", id: "b" }), mat({ code: "C", id: "c" })]);
    expect(p.map((x) => x.kind)).toEqual(["error", "error", "update"]);
    expect(summarizePlan(p)).toEqual({ created: 0, updated: 1, unchanged: 0, skipped: 0, errors: 2 });
  });
});

describe("planMaterialsImport: thêm mới và chế độ chỉ thêm", () => {
  it("chưa có mã thì thêm mới, cần tên; nhóm/công nghệ in lấy từ nhãn trong file cũ", () => {
    const p = plan("code,name,nhóm,công nghệ in\nN1,Nhựa mới,Nhựa,Cắt laser\nN2,,Nhựa,Cắt laser\n", []);
    expect(p[0]).toMatchObject({ kind: "create", data: { code: "N1", name: "Nhựa mới", baseMaterial: "nhua", groupName: "Nhựa", technique: "cat-laser", printTech: "Cắt laser", sortOrder: 100 } });
    expect(p[1]).toMatchObject({ kind: "error" });
  });

  it("thêm mới mà chưa chọn được nhóm/công nghệ in thì đánh dấu cần xem lại", () => {
    const p = plan("code,name\nN1,Mới\n", []);
    expect(p[0]).toMatchObject({ kind: "create", data: { groupName: "Chưa phân nhóm", printTech: "Chưa rõ", needsReview: true } });
  });

  it("thêm mới không có cột mô tả thì mô tả là chuỗi rỗng (cột bắt buộc ở CSDL)", () => {
    const p = plan("code,name,baseMaterial,technique\nN1,Mới,nhua,cat-laser\n", []);
    expect(p[0]).toMatchObject({ kind: "create", data: { descHuman: "" } });
  });

  it("nhóm ghi chữ không có trong danh mục thì báo lỗi, không tự tạo nhóm", () => {
    const p = plan("code,name,nhóm,công nghệ in\nN1,Mới,Kim loại,Cắt laser\n", []);
    expect(p[0].kind).toBe("error");
  });

  it("chế độ chỉ thêm: mã đã có thì bỏ qua và không ghi đè, id bị bỏ qua", () => {
    const p = plan("id,code,name\nid1,ZY-15,Tên khác\n,MOI,Chất liệu mới\n", [mat()], "create-only");
    expect(p[0]).toMatchObject({ kind: "skip" });
    expect(p[1]).toMatchObject({ kind: "create" });
  });

  it("hai dòng cùng tạo một mã thì dòng sau lỗi (qua parser: bị loại vì lặp)", () => {
    const parsed = parseMaterialsCsv("code,name\nA,Một\na,Hai\n");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.errors).toHaveLength(1);
  });
});

const updateOf = (p: ReturnType<typeof plan>[number]) => {
  if (p.kind !== "update") throw new Error(`cần kind "update", nhận "${p.kind}"`);
  return p;
};

describe("planMaterialsImport: thông số tấm", () => {
  it("đọc cột mới, chỉ đổi trường có trong CSV; ô trống giữ giá trị hiện có và không ghi thẳng vào data", () => {
    const p = plan("code,stockWidthMm,stockHeightMm,stockPrice,edgeMarginMm,gapMm,allowRotate\nZY-15,,,1600000,,,\n", [stocked()]);
    const u = updateOf(p[0]);
    expect(u.data).toEqual({});
    expect(u.changed).toEqual(["stockPrice"]);
    expect(u.stock).toEqual({
      changed: ["stockPrice"],
      input: { stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1600000, edgeMarginMm: 5, gapMm: 3, allowRotate: true },
    });
  });

  it("đặt đủ 6 trường cho chất liệu chưa có dữ liệu tấm (allowRotate đọc đúng TRUE/FALSE)", () => {
    const p = plan("code,stockWidthMm,stockHeightMm,stockPrice,edgeMarginMm,gapMm,allowRotate\nZY-15,600,400,1500000,5,3,FALSE\n", [mat()]);
    const u = updateOf(p[0]);
    expect(u.stock?.input).toEqual({ stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1500000, edgeMarginMm: 5, gapMm: 3, allowRotate: false });
    expect(u.stock?.changed).toEqual(["stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm", "gapMm", "allowRotate"]);
    expect(Object.keys(u.data).some((k) => k.startsWith("stock") || k === "gapMm" || k === "edgeMarginMm" || k === "allowRotate")).toBe(false);
  });

  it("allowRotate nhận TRUE/FALSE, có/không; chỉ đổi khi khác hiện có", () => {
    expect(updateOf(plan("code,allowRotate\nZY-15,FALSE\n", [stocked()])[0]).stock?.changed).toEqual(["allowRotate"]);
    expect(updateOf(plan("code,allowRotate\nZY-15,có\n", [stocked({ allowRotate: false })])[0]).stock?.input.allowRotate).toBe(true);
    expect(updateOf(plan("code,allowRotate\nZY-15,không\n", [stocked()])[0]).stock?.input.allowRotate).toBe(false);
    expect(plan("code,allowRotate\nZY-15,TRUE\n", [stocked()])[0].kind).toBe("unchanged");
  });

  it("giá trị y hệt hiện có thì 'không đổi' và không có kế hoạch ghi tấm", () => {
    const p = plan("code,stockWidthMm,stockHeightMm,stockPrice,edgeMarginMm,gapMm,allowRotate\nZY-15,600,400,1500000,5,3,TRUE\n", [stocked()]);
    expect(p[0].kind).toBe("unchanged");
    expect(countStockChanges(p)).toBe(0);
  });

  it("[xoa] đặt null (chưa có dữ liệu); xóa ô vốn đã trống thì không đổi", () => {
    const u = updateOf(plan("code,stockPrice,gapMm\nZY-15,[xoa],[xoa]\n", [stocked()])[0]);
    expect(u.stock?.input).toMatchObject({ stockPrice: null, gapMm: null, stockWidthMm: 600 });
    expect(u.stock?.changed).toEqual(["stockPrice", "gapMm"]);
    expect(plan("code,gapMm\nZY-15,[xoa]\n", [mat()])[0].kind).toBe("unchanged");
  });

  it("số 0 là số thật (lề, khoảng cách), không bị coi là trống", () => {
    const u = updateOf(plan("code,edgeMarginMm,gapMm\nZY-15,0,0\n", [stocked()])[0]);
    expect(u.stock?.input).toMatchObject({ edgeMarginMm: 0, gapMm: 0 });
  });

  it("nhận dấu phẩy thập phân kiểu Việt Nam và làm tròn giá về 2 chữ số thập phân", () => {
    const a = updateOf(plan('code,stockWidthMm,stockPrice\nZY-15,"599,5",1500000.456\n', [stocked()])[0]);
    expect(a.stock?.input).toMatchObject({ stockWidthMm: 599.5, stockPrice: 1500000.46 });
  });

  it("số sai hoặc ngoài khoảng: báo lỗi đúng dòng, nêu rõ cột; các dòng tốt vẫn chạy", () => {
    const csv = [
      "code,stockWidthMm,stockPrice,edgeMarginMm,gapMm,allowRotate",
      "A,abc,,,,", // dòng 2: không phải số
      "B,0,,,,", // dòng 3: kích thước phải > 0
      "C,,-5,,,", // dòng 4: giá phải > 0
      "D,,,-1,,", // dòng 5: lề không âm
      "E,,,,,maybe", // dòng 6: allowRotate lạ
      "F,,,,,[xoa]", // dòng 7: allowRotate không xóa được
      "G,600,1500000,5,3,TRUE", // dòng 8: tốt
    ].join("\n");
    const existing = ["A", "B", "C", "D", "E", "F", "G"].map((c) => mat({ id: `id-${c}`, code: c }));
    const p = plan(csv, existing);
    expect(p.map((x) => x.kind)).toEqual(["error", "error", "error", "error", "error", "error", "update"]);
    expect(p.map((x) => x.line)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    const msg = (i: number) => (p[i].kind === "error" ? (p[i] as { message: string }).message : "");
    expect(msg(0)).toContain("stockWidthMm");
    expect(msg(1)).toMatch(/lớn hơn 0.*stockWidthMm/);
    expect(msg(2)).toContain("stockPrice");
    expect(msg(3)).toContain("edgeMarginMm");
    expect(msg(4)).toContain("allowRotate");
    expect(msg(5)).toContain("allowRotate");
    expect(summarizePlan(p)).toEqual({ created: 0, updated: 1, unchanged: 0, skipped: 0, errors: 6 });
  });

  it("thêm mới: có cột tấm thì có kế hoạch lưu tấm (phần không có là chưa có dữ liệu, allowRotate mặc định TRUE); không có thì không", () => {
    const csv = ["code,name,baseMaterial,technique,stockWidthMm,stockHeightMm,stockPrice,edgeMarginMm", "N1,Mới,nhua,cat-laser,600,400,1500000,5", "N2,Không tấm,nhua,cat-laser,,,,", "N3,Xóa suông,nhua,cat-laser,[xoa],,,"].join("\n");
    const p = plan(csv, []);
    expect(p.map((x) => x.kind)).toEqual(["create", "create", "create"]);
    const c = p[0] as Extract<(typeof p)[number], { kind: "create" }>;
    expect(c.stock).toEqual({
      changed: ["stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm"],
      input: { stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1500000, edgeMarginMm: 5, gapMm: null, allowRotate: true },
    });
    expect(Object.keys(c.data).some((k) => k.startsWith("stock") || k === "edgeMarginMm")).toBe(false);
    expect((p[1] as { stock?: unknown }).stock).toBeUndefined();
    expect((p[2] as { stock?: unknown }).stock).toBeUndefined();
    expect(countStockChanges(p)).toBe(1);
  });

  it("thêm mới có số tấm sai thì lỗi dòng đó, không tạo", () => {
    const p = plan("code,name,baseMaterial,technique,stockPrice\nN1,Mới,nhua,cat-laser,rẻ\n", []);
    expect(p[0]).toMatchObject({ kind: "error", line: 2 });
  });

  it("file CSV cũ (không có 6 cột mới) nhập y như trước: không đụng tới thông số tấm", () => {
    const p = plan("code,surfaceFinish\nZY-15,mo\n", [stocked()]);
    const u = updateOf(p[0]);
    expect(u.stock).toBeUndefined();
    expect(u.changed).toEqual(["surfaceFinish"]);
    expect(countStockChanges(p)).toBe(0);
    const created = plan("code,name,nhóm,công nghệ in\nN1,Nhựa mới,Nhựa,Cắt laser\n", []);
    expect(created[0]).toMatchObject({ kind: "create", data: { code: "N1", technique: "cat-laser" } });
    expect((created[0] as { stock?: unknown }).stock).toBeUndefined();
  });

  it("khớp theo id cũng đổi được tấm; chế độ chỉ thêm thì bỏ qua mã đã có", () => {
    expect(updateOf(plan("id,stockWidthMm\nid1,500\n", [stocked()])[0]).stock?.changed).toEqual(["stockWidthMm"]);
    expect(plan("code,stockPrice\nZY-15,1\n", [stocked()], "create-only")[0].kind).toBe("skip");
  });

  it("vừa đổi cột thường vừa đổi tấm: cả hai cùng nằm trong một dòng cập nhật", () => {
    const u = updateOf(plan("code,surfaceFinish,gapMm\nZY-15,mo,4\n", [stocked()])[0]);
    expect(u.data).toEqual({ surfaceFinish: "mo" });
    expect(u.changed).toEqual(["surfaceFinish", "gapMm"]);
    expect(u.stock?.input.gapMm).toBe(4);
  });
});

describe("planMaterialsImport: số biến thể ảnh mẫu (D170)", () => {
  it("cột variantCount đổi được qua CSV; nhập đúng giá trị hiện có thì không đổi gì", () => {
    expect(updateOf(plan("code,variantCount\nZY-15,3\n", [mat()])[0]).data).toEqual({ variantCount: 3 });
    expect(plan("code,variantCount\nZY-15,1\n", [mat()])[0].kind).toBe("unchanged");
    expect(plan("code,variantCount\nZY-15,4\n", [mat({ variantCount: 4 })])[0].kind).toBe("unchanged");
  });

  it("nhận tên cột tiếng Việt, ô trống giữ nguyên, [xoa] về 1 biến thể (cột không cho trống)", () => {
    expect(updateOf(plan("code,soBienThe\nZY-15,2\n", [mat()])[0]).data).toEqual({ variantCount: 2 });
    expect(plan("code,variantCount,surfaceFinish\nZY-15,,mo\n", [mat({ variantCount: 3 })])[0]).toMatchObject({ kind: "update", data: { surfaceFinish: "mo" } });
    expect(updateOf(plan("code,variantCount\nZY-15,[xoa]\n", [mat({ variantCount: 3 })])[0]).data).toEqual({ variantCount: 1 });
  });

  it("giá trị ngoài 1-4 hoặc không phải số thì báo lỗi bằng tiếng Việt, không ghi", () => {
    for (const bad of ["0", "5", "nhiều"]) {
      const p = plan(`code,variantCount\nZY-15,${bad}\n`, [mat()])[0];
      expect(p.kind).toBe("error");
      expect(p.kind === "error" && p.message).toMatch(/Số biến thể/);
    }
  });

  it("dòng thêm mới mang theo số biến thể đã nhập", () => {
    const p = plan("code,name,variantCount\nMOI-1,Decal dải màu,4\n", [])[0];
    expect(p).toMatchObject({ kind: "create", data: { variantCount: 4 } });
  });
});

describe("xuất rồi nhập lại (round trip)", () => {
  const exported: ExistingMaterial[] = [
    stocked({
      id: "a", code: "A-1", name: 'Nhựa, đen "mờ"', stockPrice: 1500000.5, stockWidthMm: 297.5, allowRotate: false, styleTags: ["toi-gian", "sang-trong"],
      surfaceFinish: "mo", colorCount: "TWO", variantCount: 3, needsReview: true, reviewNote: "xem lại",
    }),
    mat({ id: "b", code: "B-2", name: "Vải", thicknessMm: 0.5, sortOrder: 7 }), // chưa có dữ liệu tấm: các ô tấm để trống, allowRotate TRUE
    stocked({ id: "c", code: "C-3", name: "Mica", edgeMarginMm: 0, gapMm: 0 }), // 0 là số thật, không phải trống
  ];
  const toCsv = (rows: ExistingMaterial[]) =>
    "﻿" + [csvLine([...MATERIAL_CSV_COLUMNS]), ...rows.map((r) => csvLine(MATERIAL_CSV_COLUMNS.map((f) => materialCsvCell(r, f))))].join("\r\n") + "\r\n";

  it("file xuất ra có 6 cột tấm đúng đơn vị lưu trữ và đúng giá trị (giá là số thường, không dấu ngăn nghìn)", () => {
    const parsed = parseMaterialsCsv(toCsv(exported));
    expect(parsed.errors).toEqual([]);
    expect(parsed.columns).toHaveLength(MATERIAL_CSV_COLUMNS.length);
    const a = parsed.rows[0].values;
    expect(a).toMatchObject({ stockWidthMm: "297.5", stockHeightMm: "400", stockPrice: "1500000.5", edgeMarginMm: "5", gapMm: "3", allowRotate: "FALSE" });
    const b = parsed.rows[1].values;
    expect(b.stockWidthMm).toBeUndefined(); // ô trống
    expect(b.stockPrice).toBeUndefined();
    expect(b.allowRotate).toBe("TRUE");
    expect(parsed.rows[2].values).toMatchObject({ edgeMarginMm: "0", gapMm: "0" });
  });

  it("nhập lại chính file vừa xuất thì mọi dòng 'không đổi', không có kế hoạch ghi tấm", () => {
    const p = plan(toCsv(exported), exported);
    expect(p.map((x) => x.kind)).toEqual(["unchanged", "unchanged", "unchanged"]);
    expect(countStockChanges(p)).toBe(0);
  });

  it("sửa một ô tấm trong file xuất rồi nhập lại thì chỉ dòng đó đổi và chỉ trường đó đổi", () => {
    const edited = toCsv(exported).replace("1500000.5", "1600000");
    const p = plan(edited, exported);
    expect(p.map((x) => x.kind)).toEqual(["update", "unchanged", "unchanged"]);
    expect(updateOf(p[0]).stock?.changed).toEqual(["stockPrice"]);
    expect(countStockChanges(p)).toBe(1);
  });
});

/** vật liệu cuộn đã có khổ 45 cm (có giá) và 67 cm (chưa có giá) */
const priced = (over: Partial<ExistingMaterial> = {}) =>
  mat({
    rollWidths: [
      { widthMm: 450, pricePerMeter: 100000 },
      { widthMm: 670, pricePerMeter: null },
    ],
    ...over,
  });

describe("planMaterialsImport: giá 1 mét theo khổ cuộn và hao hụt", () => {
  it("vật liệu chưa có khổ nào: ô có giá thì thêm khổ đó, ô trống không tạo khổ; không ghi thẳng vào data", () => {
    const u = updateOf(plan("code,giaMet_kho45cm,giaMet_kho67cm\nZY-15,120000,\n", [mat()])[0]);
    expect(u.data).toEqual({});
    expect(u.changed).toEqual(["giaMet_kho45cm"]);
    expect(u.pricing).toEqual({ changed: ["giaMet_kho45cm"], input: { stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 120000 }] } });
    expect(u.stock).toBeUndefined();
  });

  it("đổi giá một khổ: khổ khác giữ nguyên, kể cả khổ chưa có giá", () => {
    const u = updateOf(plan("code,giaMet_kho45cm,giaMet_kho67cm\nZY-15,,150000\n", [priced()])[0]);
    expect(u.pricing?.changed).toEqual(["giaMet_kho67cm"]);
    expect(u.pricing?.input.rollWidths).toEqual([
      { widthMm: 450, pricePerMeter: 100000 },
      { widthMm: 670, pricePerMeter: 150000 },
    ]);
  });

  it("thêm khổ mới bằng một cột mới (khổ lẻ 45,5 cm): danh sách khổ sắp tăng dần", () => {
    const u = updateOf(plan("code,giaMet_kho45.5cm,giaMet_kho30cm\nZY-15,110000,70000\n", [priced()])[0]);
    expect(u.pricing?.input.rollWidths.map((w) => [w.widthMm, w.pricePerMeter])).toEqual([[300, 70000], [450, 100000], [455, 110000], [670, null]]);
  });

  it("số tiền gõ kiểu Excel: có dấu ngăn nghìn, có chữ đ, đều đọc đúng", () => {
    expect(["120000", "120.000", "120,000", "1.250.000", "1500000.5", "120000 đ", "1 250 000"].map(parseCsvMoney)).toEqual([120000, 120000, 120000, 1250000, 1500000.5, 120000, 1250000]);
    expect(["abc", "-5", "1.2.3", "", "12e3"].map(parseCsvMoney)).toEqual([null, null, null, null, null]);
    // file Excel Việt Nam: ngăn cột bằng chấm phẩy, giá có dấu chấm ngăn nghìn
    const u = updateOf(plan("code;giaMet_kho45cm\nZY-15;120.000\n", [priced()])[0]);
    expect(u.pricing?.input.rollWidths[0]).toEqual({ widthMm: 450, pricePerMeter: 120000 });
  });

  it("[xoa] bỏ khổ khỏi vật liệu; xóa khổ vốn không có thì không đổi", () => {
    const u = updateOf(plan("code,giaMet_kho67cm\nZY-15,[xoa]\n", [priced()])[0]);
    expect(u.pricing).toEqual({ changed: ["giaMet_kho67cm"], input: { stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }] } });
    expect(plan("code,giaMet_kho100cm\nZY-15,[xoa]\n", [priced()])[0].kind).toBe("unchanged");
  });

  it("giá y hệt hiện có: 'không đổi', không có kế hoạch ghi", () => {
    const p = plan("code,giaMet_kho45cm,giaMet_kho67cm\nZY-15,100000,\n", [priced()]);
    expect(p[0].kind).toBe("unchanged");
    expect(countStockChanges(p)).toBe(0);
  });

  it("giá sai (chữ, số 0, số âm): báo lỗi đúng dòng, nêu khổ và tên cột; dòng tốt vẫn chạy", () => {
    const p = plan("code,giaMet_kho45cm\nZY-15,abc\nB-1,0\nC-1,-5\nD-1,90000\n", [priced(), priced({ id: "b", code: "B-1" }), priced({ id: "c", code: "C-1" }), priced({ id: "d", code: "D-1" })]);
    expect(p.map((x) => x.kind)).toEqual(["error", "error", "error", "update"]);
    expect(p[0]).toMatchObject({ line: 2, message: 'Giá 1 mét khổ 45 cm: "abc" không phải số tiền lớn hơn 0 (cột giaMet_kho45cm).' });
    expect(countStockChanges(p)).toBe(1);
  });

  it("hao hụt: đặt, xóa, số ngoài khoảng thì lỗi; khổ và giá không bị đụng tới", () => {
    const set = updateOf(plan("code,haoHut_phanTram\nZY-15,5\n", [priced()])[0]);
    expect(set.pricing?.changed).toEqual(["haoHut_phanTram"]); // đúng tên cột trong file
    expect(set.pricing?.input).toMatchObject({ wastePct: 5, rollWidths: priced().rollWidths });
    expect(updateOf(plan("code;haoHut_phanTram\nZY-15;2,5\n", [priced()])[0]).pricing?.input.wastePct).toBe(2.5);
    expect(updateOf(plan("code,haoHut_phanTram\nZY-15,[xoa]\n", [priced({ wastePct: 5 })])[0]).pricing?.input.wastePct).toBeNull();
    expect(plan("code,haoHut_phanTram\nZY-15,5\n", [priced({ wastePct: 5 })])[0].kind).toBe("unchanged");
    const bad = plan("code,haoHut_phanTram\nZY-15,150\n", [priced()])[0];
    expect(bad.kind === "error" && bad.message).toMatch(/Hao hụt.*0 đến 100/);
  });

  it("giữ nguyên dạng vật liệu và công đoạn đang có", () => {
    const u = updateOf(plan("code,giaMet_kho45cm\nZY-15,120000\n", [priced({ stockForm: "SHEET", processes: "CUT" })])[0]);
    expect(u.pricing?.input).toMatchObject({ stockForm: "SHEET", processes: ["CUT"] });
    const none = updateOf(plan("code,giaMet_kho45cm\nZY-15,120000\n", [priced({ processes: "" })])[0]);
    expect(none.pricing?.input.processes).toEqual([]); // "" = không có công đoạn máy, khác với trống (theo công nghệ)
  });

  it("thêm mới kèm giá mét: chất liệu mới là cuộn và có kế hoạch ghi giá", () => {
    const p = plan("code,name,baseMaterial,technique,giaMet_kho45cm,giaMet_kho67cm\nNEW-1,Mới,nhua,khac-laser,90000,130000\n", []);
    if (p[0].kind !== "create") throw new Error(`cần kind "create", nhận "${p[0].kind}"`);
    expect(p[0].pricing?.input).toEqual({ stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 90000 }, { widthMm: 670, pricePerMeter: 130000 }] });
    expect(countStockChanges(p)).toBe(1);
  });

  it("vừa đổi lề vừa đổi giá mét: cả hai kế hoạch nằm trong một dòng cập nhật", () => {
    const p = plan("code,edgeMarginMm,giaMet_kho45cm\nZY-15,4,110000\n", [priced()]);
    const u = updateOf(p[0]);
    expect(u.changed).toEqual(["edgeMarginMm", "giaMet_kho45cm"]);
    expect(u.stock?.input.edgeMarginMm).toBe(4);
    expect(u.pricing?.input.rollWidths[0].pricePerMeter).toBe(110000);
    expect(countStockChanges(p)).toBe(1);
  });

  it("chế độ chỉ thêm: mã đã có thì bỏ qua, không đổi giá", () => {
    expect(plan("code,giaMet_kho45cm\nZY-15,120000\n", [priced()], "create-only")[0].kind).toBe("skip");
  });
});

describe("file xuất của xưởng (vật liệu cuộn)", () => {
  const rows: ExistingMaterial[] = [
    priced({ id: "a", code: "A-1", wastePct: 3 }),
    mat({ id: "b", code: "B-2" }), // chưa có khổ nào
    priced({ id: "c", code: "C-3", rollWidths: [{ widthMm: 1000, pricePerMeter: 250000.5 }] }),
  ];
  const text = materialsCsvText(rows, [450, 670]);

  it("không có 3 cột của tấm; cuối file là hao hụt rồi một cột giá cho mỗi khổ (khổ phổ biến và khổ đang dùng)", () => {
    const header = parseCsv(text)[0];
    for (const c of ["stockWidthMm", "stockHeightMm", "stockPrice"]) expect(header).not.toContain(c);
    for (const c of ["edgeMarginMm", "gapMm", "allowRotate"]) expect(header).toContain(c);
    expect(header.slice(-4)).toEqual(["haoHut_phanTram", "giaMet_kho45cm", "giaMet_kho67cm", "giaMet_kho100cm"]);
    expect(text.startsWith("\ufeff")).toBe(true); // BOM cho Excel
  });

  it("ô giá là số thường; khổ chưa có giá và vật liệu không có khổ đó thì ô trống", () => {
    const parsed = parseMaterialsCsv(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rollWidthsMm).toEqual([450, 670, 1000]);
    expect(parsed.rows[0].rollPrices).toEqual({ "450": "100000" });
    expect(parsed.rows[0].values.wastePct).toBe("3");
    expect(parsed.rows[1].rollPrices).toBeUndefined();
    expect(parsed.rows[2].rollPrices).toEqual({ "1000": "250000.5" });
  });

  it("có vật liệu dạng tấm (hoặc còn số liệu tấm) thì file có đủ 3 cột của tấm", () => {
    expect(exportFields(rows)).not.toContain("stockPrice");
    expect(exportFields([...rows, mat({ id: "d", code: "D-4", stockForm: "SHEET" })])).toEqual([...MATERIAL_CSV_COLUMNS]);
    expect(exportFields([stocked()])).toContain("stockWidthMm");
  });

  it("nhập lại chính file vừa xuất thì mọi dòng 'không đổi'", () => {
    const p = plan(text, rows);
    expect(p.map((x) => x.kind)).toEqual(["unchanged", "unchanged", "unchanged"]);
    expect(countStockChanges(p)).toBe(0);
  });

  it("điền giá vào file xuất bằng Excel rồi nhập lại: chỉ dòng đó đổi, đúng khổ đó", () => {
    const table = parseCsv(text);
    const col = table[0].indexOf("giaMet_kho45cm");
    table[2][col] = "95.000"; // dòng của B-2
    const edited = table.map((r) => csvLine(r)).join("\r\n");
    const p = plan(edited, rows);
    expect(p.map((x) => x.kind)).toEqual(["unchanged", "update", "unchanged"]);
    expect(updateOf(p[1]).pricing).toEqual({ changed: ["giaMet_kho45cm"], input: { stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 95000 }] } });
  });
});
