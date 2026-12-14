import { describe, expect, it } from "vitest";
import { finishRule } from "./finish";
import { DEFAULT_CATALOG_PROMPT, FLAT_ENGRAVE_SENTENCE } from "./defaults";
import { variantRules } from "./groups";
import { buildMaterialsList, extractVariables, FACES_NOTE, REFERENCE_STRIP_NOTE, renderCatalogPrompt, renderDesignPrompt, renderPrompt, styleReferenceNote, validateTemplate } from "./render";

describe("styleReferenceNote", () => {
  it("nhắc đúng số thứ tự ảnh tham chiếu và dặn không chép nội dung (một ảnh)", () => {
    const note = styleReferenceNote(3);
    expect(note).toContain("Reference image 3");
    expect(note).toContain("Do NOT copy its logo, text, specific object shape");
  });

  it("nhiều ảnh: nhắc đúng khoảng số thứ tự, số ít -> số nhiều", () => {
    const note = styleReferenceNote(3, 3);
    expect(note).toContain("Reference images 3-5");
    expect(note).toContain("Do NOT copy their logo, text, specific object shape");
  });
});

describe("renderPrompt", () => {
  it("thay đủ các biến, kể cả khi có khoảng trắng trong ngoặc và lặp biến", () => {
    const out = renderPrompt("{{cols}} cột x {{ rows }} hàng, lại {{cols}}.", { cols: 2, rows: 5 });
    expect(out).toBe("2 cột x 5 hàng, lại 2.");
  });

  it("thay được giá trị rỗng và giữ nguyên xuống dòng", () => {
    expect(renderPrompt("a{{note}}b", { note: "" })).toBe("ab");
    expect(renderPrompt("{{materials_list}}", { materials_list: "x\ny" })).toBe("x\ny");
  });

  it("không đệ quy: giá trị chứa {{...}} không bị thay lần hai", () => {
    expect(renderPrompt("{{note}}", { note: "{{cols}}" })).toBe("{{cols}}");
  });

  it("báo lỗi rõ khi thiếu giá trị cho biến", () => {
    expect(() => renderPrompt("{{product_type}}", {})).toThrow(/product_type/);
  });
});

describe("extractVariables / validateTemplate", () => {
  it("liệt kê biến không trùng", () => {
    expect(extractVariables("{{a}} {{b}} {{a}}").sort()).toEqual(["a", "b"]);
  });

  it("chấp nhận mẫu catalog hợp lệ", () => {
    expect(validateTemplate("CATALOG", "grid {{cols}}x{{rows}}\n{{materials_list}}")).toBeNull();
  });

  it("chặn biến lạ (gõ sai tên)", () => {
    expect(validateTemplate("CATALOG", "{{materials_lits}}")).toMatch(/materials_lits/);
  });

  it("mẫu catalog bắt buộc có materials_list, mẫu thiết kế thì không", () => {
    expect(validateTemplate("CATALOG", "chỉ có {{cols}}")).toMatch(/materials_list/);
    expect(validateTemplate("DESIGN", "làm {{product_type}}")).toBeNull();
  });

  it("chặn mẫu rỗng", () => {
    expect(validateTemplate("DESIGN", "   ")).toMatch(/trống/);
  });
});

describe("buildMaterialsList", () => {
  const m = (printTech: string, technique?: string) => ({ printTech, technique });
  const cellLines = (list: string) => list.split("\n").filter((l) => /^Cells? \d/.test(l));
  const typeLines = (list: string) => list.split("\n").filter((l) => l.startsWith("- "));

  it("định nghĩa mỗi kiểu hàng đúng MỘT lần ở đầu, mỗi ô chỉ một dòng ngắn ghi kiểu theo công nghệ của chất liệu", () => {
    const list = buildMaterialsList([m("Cắt laser", "cat-laser"), m("Khắc laser", "khac-laser"), m("Khắc laser", "khac-laser")], { cols: 1, rows: 3 });
    expect(typeLines(list)).toEqual([`- ENGRAVED = ${finishRule("ENGRAVE")}`, `- CUT-ONLY = ${finishRule("CUT")}`]);
    expect(cellLines(list)).toEqual([
      "Cell 1 (row 1, column 1) = reference image 2, type CUT-ONLY (technique: Cắt laser)",
      "Cell 2 (row 2, column 1) = reference image 3, type ENGRAVED (technique: Khắc laser)",
      "Cell 3 (row 3, column 1) = reference image 4, type ENGRAVED (technique: Khắc laser)",
    ]);
    expect(list.split(finishRule("ENGRAVE"))).toHaveLength(2);
    expect(list).toMatch(/never choose it from how the material looks or from the cell's position/);
  });

  it("kiểu của ô theo công nghệ chất liệu chứ không theo vị trí: 5 khắc rồi 3 cắt vẫn ra đúng từng ô", () => {
    const mats = [...Array.from({ length: 5 }, () => m("Khắc laser", "khac-laser")), ...Array.from({ length: 3 }, () => m("Cắt laser", "cat-laser"))];
    const lines = cellLines(buildMaterialsList(mats, { cols: 2, rows: 4 }));
    expect(lines.map((l) => (l.includes("type ENGRAVED") ? "E" : l.includes("type CUT-ONLY") ? "C" : "?")).join("")).toBe("EEEEECCC");
  });

  it("chỉ định nghĩa kiểu hàng có mặt trong ảnh", () => {
    const onlyCut = buildMaterialsList([m("Cắt laser", "cat-laser")], { cols: 1, rows: 1 });
    expect(typeLines(onlyCut)).toEqual([`- CUT-ONLY = ${finishRule("CUT")}`]);
    const onlyEngrave = buildMaterialsList([m("Khắc laser", "khac-laser")], { cols: 1, rows: 1 });
    expect(typeLines(onlyEngrave)).toEqual([`- ENGRAVED = ${finishRule("ENGRAVE")}`]);
  });

  it("logo dạng huy hiệu (D113): hàng khắc dùng câu giữ hình bảng, hàng cắt dùng câu bỏ nền và khung", () => {
    const list = buildMaterialsList([m("Khắc laser", "khac-laser"), m("Cắt laser", "cat-laser")], { cols: 2, rows: 1 }, { badge: true });
    expect(typeLines(list)).toEqual([`- ENGRAVED = ${finishRule("ENGRAVE", true)}`, `- CUT-ONLY = ${finishRule("CUT", true)}`]);
    expect(list).toMatch(/keeps the logo's badge shape/);
  });

  it("8 ô lưới 2x4: ô 7 và 8 (hàng cuối) có đúng hàng/cột khác nhau để AI không tráo nhầm", () => {
    const lines = cellLines(buildMaterialsList(Array.from({ length: 8 }, () => m("y")), { cols: 2, rows: 4 }));
    expect(lines[6]).toMatch(/^Cell 7 \(row 4, column 1\) = reference image 8,/);
    expect(lines[7]).toMatch(/^Cell 8 \(row 4, column 2\) = reference image 9,/);
  });

  it("đủ 10 chất liệu thì không có dòng dặn để trống, ô cuối là ảnh 11", () => {
    const lines = cellLines(buildMaterialsList(Array.from({ length: 10 }, () => m("y")), { cols: 2, rows: 5 }));
    expect(lines).toHaveLength(10);
    expect(lines[9]).toMatch(/^Cell 10 \(row 5, column 2\) = reference image 11,/);
  });

  it("trang chưa đầy: dặn AI để trống các ô còn lại", () => {
    const list = buildMaterialsList(Array.from({ length: 6 }, () => m("y")), { cols: 2, rows: 5 });
    expect(cellLines(list).at(-1)).toBe("Cells 7 to 10: leave completely empty (plain white).");
    const one = buildMaterialsList(Array.from({ length: 9 }, () => m("y")), { cols: 2, rows: 5 });
    expect(cellLines(one).at(-1)).toBe("Cell 10: leave completely empty (plain white).");
  });

  it("D123: dòng của ô ghi màu mặt trước / mặt sau khi chất liệu có dữ liệu, hàng cắt chỉ ghi mặt trước", () => {
    const engrave = { printTech: "Khắc laser", technique: "khac-laser", frontColorName: "đen xanh than", frontColorFamily: "den", backColorName: "trắng", backColorFamily: "trang", surfaceFinish: "mo" };
    const cut = { printTech: "Cắt laser", technique: "cat-laser", frontColorName: "bạc gương", frontColorFamily: "bac", backColorName: "xám", backColorFamily: "xam", surfaceFinish: "guong" };
    expect(cellLines(buildMaterialsList([engrave, cut], { cols: 2, rows: 1 }))).toEqual([
      'Cell 1 (row 1, column 1) = reference image 2, type ENGRAVED (technique: Khắc laser); untouched face = FRONT panel: matte black "đen xanh than"; engraved marks = BACK panel: white "trắng"',
      'Cell 2 (row 1, column 2) = reference image 3, type CUT-ONLY (technique: Cắt laser); material (FRONT panel only): mirror silver "bạc gương"',
    ]);
  });

  it("D123: cuối danh sách dặn cách đọc dải nhãn trên ảnh tham chiếu và không tráo hai mặt", () => {
    const list = buildMaterialsList([m("Khắc laser", "khac-laser")], { cols: 1, rows: 1 });
    expect(list).toContain(REFERENCE_STRIP_NOTE);
    expect(list).toContain(FACES_NOTE);
    expect(list.split("\n").at(-1)).toBe(FACES_NOTE);
    expect(REFERENCE_STRIP_NOTE).toMatch(/`CELL n` on the strip is the number of the cell/);
    expect(REFERENCE_STRIP_NOTE).toMatch(/Never draw the strip, its number or its words/);
    expect(FACES_NOTE).toMatch(/never swap the two faces/);
  });

  it("gộp khoảng trắng và xuống dòng trong tên công nghệ in", () => {
    const lines = cellLines(buildMaterialsList([m("  Khắc\n  laser ")], { cols: 1, rows: 1 }));
    expect(lines).toEqual(["Cell 1 (row 1, column 1) = reference image 2, type ENGRAVED (technique: Khắc laser)"]);
  });
});

describe("buildMaterialsList: nhóm prompt và biến thể (D170)", () => {
  const cut = { printTech: "Cắt laser", technique: "cat-laser" };
  const engrave = { printTech: "Khắc laser", technique: "khac-laser" };
  const v = (letter: "a" | "b" | "c" | "d", base = cut) => ({ ...base, variant: letter });
  const cellLines = (list: string) => list.split("\n").filter((l) => /^Cells? \d/.test(l));

  it("ô biến thể dùng chung một ảnh tham chiếu, ô sau đó lấy ảnh kế tiếp (số ảnh không còn là số ô + 1)", () => {
    const list = buildMaterialsList([v("a"), v("b"), v("c"), v("d"), cut, v("a"), v("b")], { cols: 2, rows: 4 });
    const refs = cellLines(list).map((l) => /reference image (\d+)/.exec(l)?.[1]);
    expect(refs).toEqual(["2", "2", "2", "2", "3", "4", "4", undefined]);
  });

  it("dòng biến thể đầu ghi đủ kiểu hàng, các dòng sau chỉ ghi vị trí cắt và trỏ về ô đầu", () => {
    const lines = cellLines(buildMaterialsList([cut, v("a"), v("b")], { cols: 2, rows: 2 }));
    expect(lines[1]).toBe("Cell 2 (row 1, column 2) = reference image 3, variant a (cut position A), type CUT-ONLY (technique: Cắt laser)");
    expect(lines[2]).toBe("Cell 3 (row 2, column 1) = reference image 3, variant b (cut position B), same material and type as cell 2");
  });

  it("đoạn Variants chỉ có khi có ô biến thể, và chỉ tả các vị trí cắt đang dùng", () => {
    const none = buildMaterialsList([cut, cut], { cols: 2, rows: 1 });
    expect(none).not.toContain("Variants:");
    expect(none).not.toContain("Cut position");
    const two = buildMaterialsList([v("a"), v("b")], { cols: 2, rows: 1 });
    expect(two).toContain("Variants:");
    expect(two).toContain("Cut position A:");
    expect(two).toContain("Cut position B:");
    expect(two).not.toContain("Cut position C:");
    expect(two).not.toContain("Cut position D:");
    const four = buildMaterialsList([v("a"), v("b"), v("c"), v("d")], { cols: 2, rows: 2 });
    for (const l of ["A", "B", "C", "D"]) expect(four).toContain(`Cut position ${l}:`);
  });

  it("bốn vị trí cắt: vùng màu này, vùng màu kia, đoạn một màu, rồi xoay 90 độ", () => {
    const rules = variantRules(["a", "b", "c", "d"]);
    expect(rules).toMatch(/Cut position A: .*main colour transition/);
    expect(rules).toMatch(/Cut position B: .*OTHER colour zone/);
    expect(rules).toMatch(/Cut position C: .*ONE single colour zone/);
    expect(rules).toMatch(/Cut position D: .*quarter turn \(90 degrees\)/);
    expect(rules).toMatch(/ONLY the cut position differs/);
  });

  it("dòng của ô và định nghĩa kiểu hàng không lẫn với dòng của đoạn Variants", () => {
    const list = buildMaterialsList([v("a"), v("b")], { cols: 2, rows: 1 });
    expect(list.split("\n").filter((l) => l.startsWith("- "))).toEqual([`- CUT-ONLY = ${finishRule("CUT")}`]);
    expect(cellLines(list)).toHaveLength(2);
  });

  it("ảnh không có hàng khắc: lời dặn mặt khắc và kiểu ENGRAVED không có trong prompt", () => {
    const list = buildMaterialsList([v("a"), v("b"), cut], { cols: 2, rows: 2 });
    expect(list).not.toContain("ENGRAVED");
    expect(list).not.toContain("never swap the two faces");
    expect(list).toMatch(/Faces: where a cell's line names colours/);
    expect(list).toMatch(/wrong reference image for that cell/);
  });

  it("ảnh có hàng khắc vẫn mang đủ FACES_NOTE; dải nhãn chỉ nhắc CELLS n-m khi có biến thể", () => {
    const engraveList = buildMaterialsList([engrave, engrave], { cols: 2, rows: 1 });
    expect(engraveList).toContain(FACES_NOTE);
    expect(engraveList).toContain(REFERENCE_STRIP_NOTE);
    expect(engraveList).not.toContain("CELLS n-m");
    const variantList = buildMaterialsList([v("a", engrave), v("b", engrave)], { cols: 2, rows: 1 });
    expect(variantList).toContain(FACES_NOTE);
    expect(variantList).toContain("CELLS n-m");
  });

  it("hai nhóm khắc + biến thể: định nghĩa ENGRAVED một lần, đoạn Variants một lần", () => {
    const list = buildMaterialsList([v("a", engrave), v("b", engrave), v("c", engrave), engrave], { cols: 2, rows: 2 });
    expect(list.split("- ENGRAVED = ")).toHaveLength(2);
    expect(list.split("Variants:")).toHaveLength(2);
    expect(list).not.toContain("CUT-ONLY");
  });
});

describe("renderCatalogPrompt (D170)", () => {
  const cut = { printTech: "Cắt laser", technique: "cat-laser" };
  const engrave = { printTech: "Khắc laser", technique: "khac-laser" };

  it("ảnh toàn hàng cắt bỏ câu của FLAT_LOOK chỉ nói về hàng khắc, phần còn lại giữ nguyên", () => {
    const out = renderCatalogPrompt(DEFAULT_CATALOG_PROMPT, { cols: 2, rows: 2 }, [cut, cut]);
    expect(out).not.toContain(FLAT_ENGRAVE_SENTENCE.trim());
    expect(out).not.toMatch(/Engraved areas sit only a hair below/);
    expect(out).toMatch(/Any border is thin, even and flat/);
    expect(out).toMatch(/Cut edges are hairlines/);
    expect(out).not.toContain("{{");
  });

  it("ảnh có ít nhất một ô khắc giữ nguyên câu đó", () => {
    const out = renderCatalogPrompt(DEFAULT_CATALOG_PROMPT, { cols: 2, rows: 2 }, [cut, engrave]);
    expect(out).toContain(FLAT_ENGRAVE_SENTENCE.trim());
  });

  it("ảnh toàn hàng cắt ngắn hơn ảnh khắc tương đương, và có biến thể vẫn nằm trong giới hạn của mọi model", () => {
    const four = ["a", "b", "c", "d"] as const;
    const cutOnly = renderCatalogPrompt(DEFAULT_CATALOG_PROMPT, { cols: 2, rows: 4 }, Array.from({ length: 8 }, () => cut)).length;
    const engraveOnly = renderCatalogPrompt(DEFAULT_CATALOG_PROMPT, { cols: 2, rows: 4 }, Array.from({ length: 8 }, () => engrave)).length;
    expect(cutOnly).toBeLessThan(engraveOnly);
    const withVariants = renderCatalogPrompt(DEFAULT_CATALOG_PROMPT, { cols: 2, rows: 4 }, [...four.map((l) => ({ ...cut, variant: l })), ...four.map((l) => ({ ...cut, variant: l }))], { badge: true }).length;
    expect(withVariants).toBeLessThan(9000);
  });

  it("mẫu cũ chưa sửa chữ: vẫn sinh được prompt có biến thể", () => {
    const out = renderCatalogPrompt("{{cols}}x{{rows}}\n{{materials_list}}", { cols: 2, rows: 1 }, [{ ...cut, variant: "a" }, { ...cut, variant: "b" }]);
    expect(out).toContain("Variants:");
  });
});

describe("renderDesignPrompt", () => {
  const values = { product_type: "móc khóa", design_style: "tối giản", note: "none" };
  const CUT = finishRule("CUT");

  it("mẫu có {{material_finish}}: câu dặn nằm đúng chỗ đó, không nối thêm", () => {
    const out = renderDesignPrompt("A {{product_type}}\nFinish: {{material_finish}}\nStyle: {{design_style}}", values, CUT);
    expect(out).toBe(`A móc khóa\nFinish: ${CUT}\nStyle: tối giản`);
  });

  it("mẫu cũ chưa có biến: câu dặn tự được nối vào cuối", () => {
    const out = renderDesignPrompt("A {{product_type}} in {{design_style}}. {{note}}", values, CUT);
    expect(out.startsWith("A móc khóa in tối giản. none")).toBe(true);
    expect(out.endsWith(CUT)).toBe(true);
    expect(out).toMatch(/overrides any conflicting detail above/);
    expect(out).not.toContain("{{");
  });

  it("material_finish là biến hợp lệ khi lưu mẫu", () => {
    expect(validateTemplate("DESIGN", "x {{material_finish}} {{note}}")).toBeNull();
  });
});
