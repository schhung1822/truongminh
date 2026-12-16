import { describe, expect, it } from "vitest";
import { gridLayout } from "@/lib/nesting/cut/grid-layout";
import { boxesOf, gridEntry, gridSpecFor, payloadOf, rectCutline, type QuoteCutline } from "@/lib/nesting/cut/quote-nest";
import type { Ring } from "@/lib/nesting/cut/types";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "./config";
import { cutTargets, CUT_OFFSET_MM } from "./cut-nest";
import { computeQuote, type QuoteComputation, type QuoteInput } from "./quote";
import { rollCutOption, rollKey } from "./roll";
import { QUOTE_DEFAULTS, type MaterialStock, type QuoteConfig } from "./types";

/**
 * Xếp hàng lối trong báo giá (cách xếp của công cụ Xếp hình decal). Mọi con số tính tay từ khung 53 x 53 mm của đường cắt
 * (logo 50 x 50 nới 1,5 mm mỗi phía), lề 5 mm, khe 5 mm tính từ đường cắt, vùng máy 450 x 450 mm.
 */

const config: QuoteConfig = { ...parseQuoteConfig(null), lastSheetPolicy: "WHOLE_SHEET", roundTo: 10 };
const logo = (w: number, h: number) => ({ widthMm: w, heightMm: h, perimeterMm: 2 * (w + h), areaMm2: w * h });
type Ok = Extract<QuoteComputation, { ok: true }>;
function okOf(r: QuoteComputation): Ok {
  if (!r.ok) throw new Error(`phải ra kết quả, nhưng: ${JSON.stringify(r)}`);
  return r;
}

const roll: MaterialStock = {
  form: "ROLL",
  stockWidthMm: null,
  stockHeightMm: null,
  stockPrice: null,
  rollWidths: [
    { widthMm: 450, pricePerMeter: 100_000 },
    { widthMm: 670, pricePerMeter: 150_000 },
  ],
  edgeMarginMm: 5,
  gapMm: 5,
  allowRotate: true,
  wastePct: 0,
  processes: [],
  technique: null,
};
const sheet: MaterialStock = { ...roll, form: "SHEET", stockWidthMm: 600, stockHeightMm: 400, stockPrice: 50_000, rollWidths: [] };

/** Đường cắt hình chữ nhật w x h nới `o` mm mỗi phía, gốc ở góc trên-trái của khung bao nội dung logo (như đường cắt thật). */
const box = (w: number, h: number, o = CUT_OFFSET_MM): Ring => [
  [-o, -o],
  [w + o, -o],
  [w + o, h + o],
  [-o, h + o],
];
const cutlineOf = (rings: Ring[], w: number, h = w): QuoteCutline => ({ rings, widthMm: w, heightMm: h, areaMm2: w * h, perimeterMm: 2 * (w + h), offsetMm: CUT_OFFSET_MM, crop: [0.1, 0.1, 0.9, 0.9] });

describe("Mặc định của xưởng", () => {
  it("vùng làm việc của máy 450 x 450, lề tấm 5, khe các hình 5", () => {
    expect(QUOTE_DEFAULTS).toMatchObject({ machineWorkWidthMm: 450, machineWorkHeightMm: 450, edgeMarginMm: 5, gapMm: 5 });
    expect(parseQuoteConfig(null)).toMatchObject({ machineWorkWidthMm: 450, machineWorkHeightMm: 450, defaultEdgeMarginMm: 5, defaultGapMm: 5 });
  });

  it("các khổ cần xếp: lề và khe tính thẳng từ đường cắt (như công cụ), mỗi khổ cuộn có giá là một đoạn dài bằng vùng máy", () => {
    const t = cutTargets(roll, config, 5, 5);
    expect(t.map((x) => [x.widthMm, x.heightMm])).toEqual([
      [450, 450],
      [670, 450],
    ]);
    expect(t[0].spec).toEqual({ widthMm: 450, heightMm: 450, marginMm: 5, gapMm: 5 });
    expect(cutTargets(sheet, config, 5, 5)[0].spec).toEqual({ widthMm: 600, heightMm: 400, marginMm: 5, gapMm: 5 });
    expect(cutTargets({ ...roll, rollWidths: [{ widthMm: 450, pricePerMeter: null }] }, config, 5, 5)).toEqual([]);
  });
});

describe("Xếp hàng lối cho một khổ (phần thuần)", () => {
  const spec = gridSpecFor({ widthMm: 450, heightMm: 450 }, 5, 5);
  const cut = cutlineOf([box(50, 50)], 50);

  it("khung 53 x 53, vùng dùng 440 x 440: 7 cột x 7 hàng = 49 hình; đáy hàng k nằm ở 58k mm", () => {
    const e = gridEntry(cut, spec, true)!;
    expect(e.placements).toHaveLength(49);
    expect(e.bottomsMm.slice(0, 8)).toEqual([58, 58, 58, 58, 58, 58, 58, 116]);
    expect(e.bottomsMm[48]).toBe(406);
    expect(e).toMatchObject({ widthMm: 450, heightMm: 450, marginMm: 5, gapMm: 5 });
    // hình đầu nằm sát lề 5 mm tính từ đường cắt: đường cắt bắt đầu ở -1,5 nên dời 6,5
    expect(e.placements[0]).toMatchObject({ deg: 0, tx: 6.5, ty: 6.5 });
  });

  it("khớp từng hình với công cụ: gridLayout cùng thông số cho cùng bố cục", () => {
    const e = gridEntry(cut, spec, true)!;
    const g = gridLayout([{ rings: cut.rings, qty: 1, areaMm2: cut.areaMm2 }], spec, { fill: true, rotate: true });
    expect(e.placements).toEqual(g.sheets[0].placements.map((p) => ({ deg: p.deg, tx: p.tx, ty: p.ty })));
  });

  it("logo to hơn vùng dùng thì không xếp được (null); không cho xoay thì chỉ thử 0°", () => {
    expect(gridEntry(cutlineOf([box(440, 440)], 440), spec, true)).toBeNull();
    const tall = cutlineOf([box(20, 300)], 20, 300);
    const rotated = gridEntry(tall, gridSpecFor({ widthMm: 450, heightMm: 200 }, 5, 5), true);
    expect(rotated?.placements.every((p) => p.deg === 90)).toBe(true);
    expect(gridEntry(tall, gridSpecFor({ widthMm: 450, heightMm: 200 }, 5, 5), false)).toBeNull();
  });

  it("đường cắt tạm (chưa đọc ảnh): cùng số logo với đường cắt thật cùng khung bao, không có đường cắt để vẽ, khung ô thu về cỡ logo", () => {
    const tmp = rectCutline(50, 50, CUT_OFFSET_MM);
    const e = gridEntry(tmp, spec, true)!;
    expect(e.placements).toHaveLength(49);
    expect(payloadOf(tmp, e)).toBeNull();
    expect(payloadOf(cut, e)?.items).toHaveLength(49);
    expect(boxesOf(tmp, e)[0]).toEqual({ x: 6.5, y: 6.5, width: 50, height: 50, rotation: 0 });
    expect(boxesOf(cut, e)[0]).toEqual({ x: 5, y: 5, width: 53, height: 53, rotation: 0 });
  });
});

describe("Cuộn cắt từng đoạn, xếp hàng lối", () => {
  const seg = { widthMm: 450, pricePerMeter: 100_000, marginMm: 3.5, bottomsMm: [53.5, 53.5, 107, 107], overMachineWidth: false };

  it("tính tay: 4 logo mỗi đoạn, đáy thấp nhất 107, lề 3,5 -> đoạn dài 111", () => {
    // 10 cái = 2 đoạn đầy (2 x 111) + 2 cái cuối cần tới đáy 53,5 + lề 3,5 = 57 -> 222 + 57 = 279 mm
    const o = rollCutOption(seg, 10, 0)!;
    expect(o).toMatchObject({ perRow: 4, rowPitchMm: 111, rows: 3, lengthMm: 279, amount: 27_900, cut: true, rotated: false });
    // 8 cái = đúng 2 đoạn đầy
    expect(rollCutOption(seg, 8, 0)).toMatchObject({ rows: 2, lengthMm: 222, amount: 22_200 });
    // 3 cái = chỉ đoạn cuối, cần tới hình thứ 3 (đáy 107 + 3,5 = 110,5 làm tròn lên 111) nhưng không quá đoạn đầy
    expect(rollCutOption(seg, 3, 0)).toMatchObject({ rows: 1, lengthMm: 111 });
    expect(rollCutOption(seg, 1, 0)).toMatchObject({ rows: 1, lengthMm: 57 });
  });

  it("hao hụt 5% nhân lên chiều dài tính tiền", () => {
    expect(rollCutOption(seg, 8, 5)).toMatchObject({ lengthMm: 222, billableMm: 233.1, amount: 23_310 });
  });

  it("đoạn trống thì không có phương án; số lượng sai thì báo lỗi", () => {
    expect(rollCutOption({ ...seg, bottomsMm: [] }, 5, 0)).toBeNull();
    expect(() => rollCutOption(seg, 0, 0)).toThrow();
  });

  it("khóa phương án cắt từng đoạn không lẫn với công thức hàng ngang cùng khổ", () => {
    expect(rollKey({ widthMm: 450, rotated: false })).toBe("450:0");
    expect(rollKey({ widthMm: 450, rotated: false, cut: true })).toBe("450:0:c");
  });

  const quote = (over: Partial<QuoteInput> = {}) => computeQuote({ material: roll, config, rates: STARTER_MINUTE_RATES, complexityTable: starterComplexityTable(), logo: logo(50, 50), complexity: "VUA", quantities: [1000], ...over });
  const real = cutlineOf([box(50, 50)], 50);

  it("mặc định là xếp hàng lối ở khổ rẻ nhất nằm trong vùng máy, dù công thức hàng ngang rẻ hơn", () => {
    const r = okOf(quote({ layout: "grid", cutline: real }));
    const l = r.lines[0];
    // 49 logo mỗi đoạn dài ceil(406 + 5) = 411; 1000 cái = 20 đoạn đầy (8220) + 20 cái cuối cần tới đáy 174 + 5 -> 179; 8399 mm x 100.000 đ/m
    expect(l.roll).toMatchObject({ widthMm: 450, cut: true, perRow: 49, rowPitchMm: 411, rows: 21, lengthMm: 8399, amount: 839_900 });
    expect(l.rollOptions.map((o) => rollKey(o)).sort()).toEqual(["450:0", "450:0:c", "670:0", "670:0:c"]);
    expect(l.rollOptions.find((o) => rollKey(o) === "450:0")?.amount).toBe(688_000); // công thức cũ rẻ hơn nhưng không phải mặc định
    expect(l.rollOptions.find((o) => rollKey(o) === "670:0:c")).toMatchObject({ amount: 801_450, perRow: 77, overMachineWidth: true });
    expect(r.rollCut).toMatchObject({ count: 49, stock: { widthMm: 450, heightMm: 411, edgeMarginMm: 5, gapMm: 5 } });
    expect(r.rollCut?.cut?.items).toHaveLength(49);
    expect(r.efficiencyPct).toBeCloseTo((49 * 2500 * 100) / (450 * 411), 6);
    expect(r.warnings).toEqual([]);
  });

  it("chưa có đường cắt thật: dùng khung chữ nhật quanh logo, cùng số logo và cùng giá, chỉ không có đường cắt để vẽ", () => {
    const r = okOf(quote({ layout: "grid", cutline: null }));
    expect(r.lines[0].roll).toMatchObject({ cut: true, perRow: 49, amount: 839_900 });
    expect(r.rollCut?.count).toBe(49);
    expect(r.rollCut?.cut).toBeNull();
    expect(r.rollCut?.placements[0]).toMatchObject({ width: 50, height: 50 });
  });

  it("sale chọn công thức hàng ngang thì mốc dùng đúng phương án đó; chọn cắt từng đoạn thì dùng phương án cắt", () => {
    const rect = okOf(quote({ layout: "grid", cutline: real, rollChoice: { widthMm: 450, rotated: false } }));
    expect(rect.lines[0].roll).toMatchObject({ widthMm: 450, perRow: 8, amount: 688_000 });
    expect(rect.lines[0].roll?.cut).toBeUndefined();
    expect(rect.rollCut).toBeNull();
    const cut = okOf(quote({ layout: "grid", cutline: real, rollChoice: { widthMm: 450, rotated: false, cut: true } }));
    expect(cut.lines[0].roll).toMatchObject({ cut: true, amount: 839_900 });
  });

  it("khổ 670 rộng hơn vùng máy: chọn thì vẫn dùng được, chỉ cảnh báo", () => {
    const r = okOf(quote({ layout: "grid", cutline: real, rollChoice: { widthMm: 670, rotated: false, cut: true } }));
    expect(r.lines[0].roll).toMatchObject({ widthMm: 670, cut: true, overMachineWidth: true, amount: 801_450 });
    expect(r.warnings.join(" ")).toContain("rộng hơn bề ngang vùng làm việc của máy (45 cm)");
  });

  it("mọi khổ rộng hơn vùng máy thì mặc định là xếp hàng lối ở khổ rẻ nhất, kèm cảnh báo", () => {
    const wide: MaterialStock = { ...roll, rollWidths: [{ widthMm: 670, pricePerMeter: 150_000 }] };
    const r = okOf(quote({ material: wide, layout: "grid", cutline: real }));
    expect(r.lines[0].roll).toMatchObject({ widthMm: 670, cut: true });
    expect(r.warnings.join(" ")).toContain("rộng hơn bề ngang vùng làm việc của máy");
  });

  it("cách xếp cũ (classic, mặc định của hàm thuần): không có phương án cắt từng đoạn; chọn cắt từng đoạn thì dùng phương án rẻ nhất, không báo lỗi", () => {
    const old = okOf(quote({ cutline: real }));
    expect(old.lines[0].rollOptions.some((o) => o.cut)).toBe(false);
    expect(old.lines[0].roll).toMatchObject({ widthMm: 450, amount: 688_000 });
    expect(old.rollCut).toBeNull();
    const r = okOf(quote({ layout: "classic", rollChoice: { widthMm: 450, rotated: false, cut: true } }));
    expect(r.lines[0].roll?.cut).toBeUndefined();
    expect(r.lines[0].roll?.amount).toBe(688_000);
  });

  it("logo to hơn đoạn thì không có phương án cắt từng đoạn, vẫn ra giá bằng công thức hàng ngang", () => {
    const big = okOf(quote({ layout: "grid", logo: logo(440, 100), quantities: [10] }));
    expect(big.lines[0].rollOptions.some((o) => o.cut && o.widthMm === 450)).toBe(false);
    expect(big.lines[0].roll?.cut).toBeUndefined();
  });
});

describe("Tấm xếp hàng lối", () => {
  const quote = (over: Partial<QuoteInput> = {}) => computeQuote({ material: sheet, config, rates: STARTER_MINUTE_RATES, complexityTable: starterComplexityTable(), logo: { ...logo(50, 50), areaMm2: 1250 }, complexity: "VUA", quantities: [1000], ...over });
  const real = cutlineOf([box(50, 50)], 50);

  it("cách xếp cũ (mặc định của hàm thuần): lưới chữ nhật 70 logo mỗi tấm, không có đường cắt", () => {
    const r = okOf(quote());
    expect(r.perSheet).toBe(70);
    expect(r.nesting?.candidates.some((c) => c.strategy === "hang-loi")).toBe(false);
    expect(r.nesting?.cut).toBeUndefined();
  });

  it("xếp hàng lối: khung 53 x 53, vùng dùng 590 x 390 -> 10 cột x 6 hàng = 60 logo; số tấm theo 60", () => {
    const r = okOf(quote({ layout: "grid", cutline: real }));
    expect(r.perSheet).toBe(60);
    expect(r.nesting?.strategy).toBe("hang-loi");
    expect(r.nesting?.label).toContain("60 logo");
    expect(r.nesting?.cut?.items).toHaveLength(60);
    expect(r.nesting?.placements).toHaveLength(60);
    expect(r.lines[0].sheetsNeeded).toBe(Math.ceil(1000 / 60));
    // các phương án lưới cũ vẫn nằm trong bảng để so sánh, nhưng không được chọn dù nhiều logo hơn
    const old = r.nesting!.candidates.filter((c) => c.strategy !== "hang-loi");
    expect(old.length).toBeGreaterThan(0);
    expect(Math.max(...old.map((c) => c.count))).toBeGreaterThanOrEqual(70);
    expect(r.warnings).toEqual([]);
  });

  it("chưa có đường cắt thật: cùng 60 logo, ô vẽ đúng cỡ logo, không có đường cắt", () => {
    const r = okOf(quote({ layout: "grid", cutline: null }));
    expect(r.perSheet).toBe(60);
    expect(r.nesting?.strategy).toBe("hang-loi");
    expect(r.nesting?.cut).toBeUndefined();
    expect(r.nesting?.placements[0]).toMatchObject({ x: 6.5, y: 6.5, width: 50, height: 50 });
  });

  it("đúng bằng cách xếp 'Hàng lối' của công cụ cho hình dài (có xoay)", () => {
    const cut = cutlineOf([box(80, 20)], 80, 20);
    const r = okOf(quote({ layout: "grid", cutline: cut, logo: { ...logo(80, 20), areaMm2: 1600 } }));
    const g = gridLayout([{ rings: cut.rings, qty: 1, areaMm2: cut.areaMm2 }], { widthMm: 600, heightMm: 400, marginMm: 5, gapMm: 5 }, { fill: true, rotate: true });
    expect(r.perSheet).toBe(g.sheets[0].placements.length);
    expect(r.perSheet).toBeGreaterThan(60);
  });

  it("vật liệu không cho xoay thì chỉ xếp 0°", () => {
    const cut = cutlineOf([box(80, 20)], 80, 20);
    const fixed = okOf(quote({ material: { ...sheet, allowRotate: false }, layout: "grid", cutline: cut, logo: { ...logo(80, 20), areaMm2: 1600 } }));
    expect(fixed.nesting?.cut?.items.every((i) => i.deg === 0)).toBe(true);
    // cột: floor((590 + 5) / (83 + 5)) = 6; hàng: floor((390 + 5) / (23 + 5)) = 14
    expect(fixed.perSheet).toBe(6 * 14);
  });

  it("logo vừa khít tấm (lọt khi chưa nới đường cắt nhưng không lọt sau khi nới): quay về lưới thường và có cảnh báo", () => {
    const small: MaterialStock = { ...sheet, stockWidthMm: 100, stockHeightMm: 100 };
    const r = okOf(quote({ material: small, layout: "grid", cutline: null, logo: { ...logo(89, 89), areaMm2: 7921 } }));
    expect(r.perSheet).toBe(1);
    expect(r.nesting?.strategy).not.toBe("hang-loi");
    expect(r.warnings.join(" ")).toContain("xếp hàng lối");
  });

  it("logo to hơn cả tấm: báo lỗi như trước", () => {
    const r = quote({ layout: "grid", logo: { ...logo(700, 500), areaMm2: 350_000 } });
    expect(r.ok).toBe(false);
  });
});
