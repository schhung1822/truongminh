import { describe, expect, it } from "vitest";
import { csvHeaderOf, MATERIAL_CSV_COLUMNS, parseCsv, parseMaterialsCsv, parseRollPriceHeader, rollPriceHeader } from "./materials";

describe("parseCsv", () => {
  it("đọc ô có dấu phẩy và ngoặc kép bên trong", () => {
    const rows = parseCsv('a,b\n"x, y","nói ""hay"""\n');
    expect(rows).toEqual([
      ["a", "b"],
      ["x, y", 'nói "hay"'],
    ]);
  });

  it("tự nhận dấu chấm phẩy (Excel Việt Nam) và bỏ BOM", () => {
    const rows = parseCsv("﻿ma;ten\nA1;Vải bố\n");
    expect(rows).toEqual([
      ["ma", "ten"],
      ["A1", "Vải bố"],
    ]);
  });

  it("hỗ trợ xuống dòng kiểu Windows và bỏ dòng trống", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n3,4")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });
});

describe("parseMaterialsCsv", () => {
  it("nhận tiêu đề tiếng Việt có dấu (file cũ)", () => {
    const r = parseMaterialsCsv("Mã,Tên gọi,Nhóm,Công nghệ in,Mô tả\nV01,Vải bố,Vải,In UV,Dày dặn\n");
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([{ line: 2, values: { code: "V01", name: "Vải bố", groupName: "Vải", printTech: "In UV", descHuman: "Dày dặn" } }]);
  });

  it("cột thiếu thì không có trong values (giữ nguyên), ô trống cũng vậy", () => {
    const r = parseMaterialsCsv("code,name,descHuman\nP1,Mica,\n");
    expect(r.rows[0].values).toEqual({ code: "P1", name: "Mica" });
    expect(r.columns).toEqual(["code", "name", "descHuman"]);
  });

  it("[xoa] nghĩa là xóa (null), không phân biệt hoa thường", () => {
    const r = parseMaterialsCsv("code,descHuman,surfaceFinish\nP1,[XOA],[xoa]\n");
    expect(r.rows[0].values).toEqual({ code: "P1", descHuman: null, surfaceFinish: null });
  });

  it("nhận tên cột mới theo cả hai kiểu viết, cột confidence và id", () => {
    const r = parseMaterialsCsv("id,code,Front Color Family,style_tags,confidence\nabc,P1,den,a|b,CAO\n");
    expect(r.rows[0].values).toEqual({ id: "abc", code: "P1", frontColorFamily: "den", styleTags: "a|b", confidence: "CAO" });
  });

  it("dòng chỉ có id (không có mã) vẫn hợp lệ", () => {
    const r = parseMaterialsCsv("id,code,name\nabc,,Mới\n");
    expect(r.errors).toEqual([]);
    expect(r.rows[0].values).toEqual({ id: "abc", name: "Mới" });
  });

  it("báo lỗi dòng thiếu cả id lẫn mã và dòng lặp, vẫn đọc các dòng tốt", () => {
    const r = parseMaterialsCsv("mã,tên\nA,Một\n,Hai\nA,Lặp\nC,Ba\n");
    expect(r.rows.map((x) => x.values.code)).toEqual(["A", "C"]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4]);
  });

  it("báo lỗi khi thiếu cả cột mã lẫn id", () => {
    const r = parseMaterialsCsv("nhom,mota\nVải,x\n");
    expect(r.rows).toEqual([]);
    expect(r.errors[0].message).toMatch(/mã/);
  });

  it("file có đủ các cột xuất ra thì đọc lại đủ cột", () => {
    const header = MATERIAL_CSV_COLUMNS.join(",");
    const r = parseMaterialsCsv(`${header}\n${MATERIAL_CSV_COLUMNS.map((c) => (c === "code" ? "X1" : "v")).join(",")}\n`);
    expect(r.columns).toHaveLength(MATERIAL_CSV_COLUMNS.length);
  });
});

describe("parseMaterialsCsv: thông số tấm (mm, đồng)", () => {
  const STOCK = ["stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm", "gapMm", "allowRotate"] as const;

  it("danh sách cột có đủ 6 cột tấm, đặt tên theo đơn vị lưu trữ", () => {
    for (const c of STOCK) expect(MATERIAL_CSV_COLUMNS).toContain(c);
  });

  it("đọc 6 cột theo tên chuẩn", () => {
    const r = parseMaterialsCsv("code,stockWidthMm,stockHeightMm,stockPrice,edgeMarginMm,gapMm,allowRotate\nP1,600,400,1500000,5,3,FALSE\n");
    expect(r.errors).toEqual([]);
    expect(r.rows[0].values).toEqual({ code: "P1", stockWidthMm: "600", stockHeightMm: "400", stockPrice: "1500000", edgeMarginMm: "5", gapMm: "3", allowRotate: "FALSE" });
    expect(r.columns).toEqual(expect.arrayContaining([...STOCK]));
  });

  it("nhận tiêu đề tiếng Việt có dấu ghi rõ đơn vị và kiểu viết gạch dưới", () => {
    const r = parseMaterialsCsv("Mã,Rộng tấm (mm),Cao tấm (mm),Giá một tấm,Lề tấm (mm),Khoảng cách (mm),Cho phép xoay\nP1,600,400,1500000,5,3,TRUE\n");
    expect(r.rows[0].values).toEqual({ code: "P1", stockWidthMm: "600", stockHeightMm: "400", stockPrice: "1500000", edgeMarginMm: "5", gapMm: "3", allowRotate: "TRUE" });
    const s = parseMaterialsCsv("code,stock_width_mm,stock_height_mm,edge_margin_mm,gap_mm,allow_rotate\nP1,600,400,5,3,TRUE\n");
    expect(s.rows[0].values).toMatchObject({ stockWidthMm: "600", stockHeightMm: "400", edgeMarginMm: "5", gapMm: "3", allowRotate: "TRUE" });
  });

  it("ô trống = giữ nguyên (không có trong values), [xoa] = xóa (null)", () => {
    const r = parseMaterialsCsv("code,stockWidthMm,stockPrice,gapMm,allowRotate\nP1,,1500000,[XOA],\n");
    expect(r.rows[0].values).toEqual({ code: "P1", stockPrice: "1500000", gapMm: null });
    expect("stockWidthMm" in r.rows[0].values).toBe(false);
    expect("allowRotate" in r.rows[0].values).toBe(false);
  });

  it("file cũ không có cột tấm: không có cột nào của tấm trong kết quả", () => {
    const r = parseMaterialsCsv("Mã,Tên gọi,Nhóm,Công nghệ in,Mô tả\nV01,Vải bố,Vải,In UV,Dày dặn\n");
    expect(r.errors).toEqual([]);
    for (const c of STOCK) {
      expect(r.columns).not.toContain(c);
      expect(c in r.rows[0].values).toBe(false);
    }
  });
});

describe("parseMaterialsCsv: giá 1 mét theo khổ cuộn", () => {
  it("tên cột xuất ra ghi khổ bằng cm (lưu mm)", () => {
    expect(rollPriceHeader(450)).toBe("giaMet_kho45cm");
    expect(rollPriceHeader(670)).toBe("giaMet_kho67cm");
    expect(rollPriceHeader(455)).toBe("giaMet_kho45.5cm");
    expect(rollPriceHeader(1000)).toBe("giaMet_kho100cm");
  });

  it("nhận nhiều cách viết tên cột; số trong tên cột là khổ tính bằng cm", () => {
    expect(parseRollPriceHeader("giaMet_kho45cm")).toBe(450);
    expect(parseRollPriceHeader("Giá 1 mét khổ 67 cm")).toBe(670);
    expect(parseRollPriceHeader("giá mét 45,5cm")).toBe(455);
    expect(parseRollPriceHeader("giaMet_kho45.5cm")).toBe(455);
    expect(parseRollPriceHeader("Giá mét dài khổ 100 cm (đ/m)")).toBe(1000);
    expect(parseRollPriceHeader("rollPrice45")).toBe(450);
    for (const h of ["stockPrice", "Giá một tấm", "giaMet", "giaMet_kho0cm", "code", "gapMm", "45"]) expect(parseRollPriceHeader(h), h).toBeNull();
    // đi một vòng: tên cột xuất ra đọc lại đúng khổ
    for (const w of [450, 670, 455, 1000, 1270]) expect(parseRollPriceHeader(rollPriceHeader(w))).toBe(w);
  });

  it("ô giá: trống = giữ nguyên, [xoa] = null, khóa theo khổ tính bằng mm", () => {
    const r = parseMaterialsCsv("code,giaMet_kho45cm,giaMet_kho67cm\nA,100000,\nB,[XOA],150.000\nC,,\n");
    expect(r.errors).toEqual([]);
    expect(r.rollWidthsMm).toEqual([450, 670]);
    expect(r.rows[0]).toEqual({ line: 2, values: { code: "A" }, rollPrices: { "450": "100000" } });
    expect(r.rows[1].rollPrices).toEqual({ "450": null, "670": "150.000" });
    expect("rollPrices" in r.rows[2]).toBe(false);
    expect(r.columns).toEqual(["code"]); // cột giá mét không nằm trong danh sách cột cố định
  });

  it("hai cột cùng một khổ: báo ở dòng tiêu đề, dùng cột đầu tiên", () => {
    const r = parseMaterialsCsv("code,giaMet_kho45cm,Giá 1 mét khổ 45 cm\nA,1,2\n");
    expect(r.errors).toEqual([{ line: 1, message: "Cột giá 1 mét của khổ 45 cm bị lặp, chỉ dùng cột đầu tiên." }]);
    expect(r.rows[0].rollPrices).toEqual({ "450": "1" });
    expect(r.rollWidthsMm).toEqual([450]);
  });

  it("cột hao hụt: xuất ra tên tiếng Việt, đọc được cả hai tên", () => {
    expect(csvHeaderOf("wastePct")).toBe("haoHut_phanTram");
    expect(csvHeaderOf("code")).toBe("code");
    expect(parseMaterialsCsv("code,haoHut_phanTram\nA,5\n").rows[0].values).toEqual({ code: "A", wastePct: "5" });
    expect(parseMaterialsCsv("code,wastePct\nA,5\n").rows[0].values).toEqual({ code: "A", wastePct: "5" });
    expect(parseMaterialsCsv("Mã;Hao hụt (%)\nA;2,5\n").rows[0].values).toEqual({ code: "A", wastePct: "2,5" });
  });

  it("file không có cột giá mét thì không có khổ nào", () => {
    const r = parseMaterialsCsv("code,name\nA,Một\n");
    expect(r.rollWidthsMm).toEqual([]);
    expect(r.rows[0]).toEqual({ line: 2, values: { code: "A", name: "Một" } });
  });
});
