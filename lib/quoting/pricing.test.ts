import { describe, expect, it } from "vitest";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "./config";
import { priceLine, settleAfterMeasure } from "./price";
import { computeQuote, repriceWithMeasure, type QuoteComputation, type QuoteInput, type RepriceSnapshot } from "./quote";
import { secPerPieceFromMeasure, sizeClassOf, type TimeHistoryEntry } from "./time";
import type { ComplexityTable, MaterialStock, MinuteRates, QuoteConfig, QuoteLineFull, RollOption } from "./types";

/**
 * Test bắt buộc của mục 8 (thiet-ke-module-dinh-muc-bao-gia.md). Giá vật liệu là số GIẢ ĐỊNH của tài liệu, không phải số của xưởng.
 * Máy laser: bề ngang vùng làm việc 500 mm. Đơn giá làm tròn lên bội số 10. % điều chỉnh theo bậc = 0.
 */

const rates: MinuteRates = STARTER_MINUTE_RATES;
const table: ComplexityTable = starterComplexityTable();
const config: QuoteConfig = { ...parseQuoteConfig(null), lastSheetPolicy: "WHOLE_SHEET", roundTo: 10 };

const roll = (over: Partial<MaterialStock> = {}): MaterialStock => ({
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
  ...over,
});
const CUON = roll();
const CUON_45 = roll({ rollWidths: [{ widthMm: 450, pricePerMeter: 100_000 }] });
const CUON_CAT = roll({ processes: ["CUT"] });
const CUON_KHAC_CAT = roll({ processes: ["ENGRAVE", "CUT"] });
const TAM_KHAC_CAT: MaterialStock = {
  form: "SHEET",
  stockWidthMm: 600,
  stockHeightMm: 400,
  stockPrice: 50_000,
  rollWidths: [],
  edgeMarginMm: 5,
  gapMm: 5,
  allowRotate: true,
  wastePct: 0,
  processes: ["ENGRAVE", "CUT"],
  technique: "khac-laser",
};

const logo = (w: number, h: number) => ({ widthMm: w, heightMm: h, perimeterMm: 2 * (w + h), areaMm2: w * h });
const quote = (material: MaterialStock, w: number, h: number, qty: number, over: Partial<QuoteInput> = {}): QuoteComputation =>
  computeQuote({ material, config, rates, complexityTable: table, logo: logo(w, h), complexity: "VUA", quantities: [qty], ...over });

type Ok = Extract<QuoteComputation, { ok: true }>;
function okOf(r: QuoteComputation): Ok {
  if (!r.ok) throw new Error(`phải ra kết quả, nhưng: ${JSON.stringify(r)}`);
  return r;
}
const only = (r: QuoteComputation): QuoteLineFull => okOf(r).lines[0];
const opt = (l: QuoteLineFull, widthMm: number, rotated = false): RollOption => {
  const o = l.rollOptions.find((x) => x.widthMm === widthMm && x.rotated === rotated);
  if (!o) throw new Error(`không có phương án khổ ${widthMm}${rotated ? " xoay" : ""}`);
  return o;
};
const fee = (l: QuoteLineFull, process: "CUT" | "ENGRAVE") => l.processFees.find((f) => f.process === process)!;
const snapshotOf = (r: Ok): RepriceSnapshot => ({
  roundTo: config.roundTo as number,
  processes: r.processes,
  lines: r.lines.map((l) => ({ quantity: l.quantity, materialAmount: l.exact.materialAmount, adjustPct: l.adjustPct })),
});

describe("8.1 Giá vật liệu cuộn", () => {
  it("A1: CUON, 50 x 50, 1000 cái: chọn khổ 450", () => {
    const l = only(quote(CUON, 50, 50, 1000));
    expect(opt(l, 450)).toMatchObject({ perRow: 8, rows: 125, lengthMm: 6880, amount: 688_000, overMachineWidth: false });
    expect(opt(l, 670)).toMatchObject({ perRow: 12, rows: 84, lengthMm: 4625, amount: 693_750, overMachineWidth: true });
    expect(l.rollOptions).toHaveLength(2); // logo vuông: không thêm phương án xoay
    expect(l.roll).toMatchObject({ widthMm: 450, rotated: false, mmPerLogo: 6.875, logosPerMeter: 145 });
    expect(l.materialAmount).toBe(688_000);
    expect(l.unitPrice).toBe(690);
    expect(l.totalPrice).toBe(690_000);
    expect(l.status).toBe("CHOT"); // không có công đoạn nào thì luôn chốt
    expect(okOf(quote(CUON, 50, 50, 1000)).warnings).toEqual([]); // khổ được chọn nằm trong vùng máy
  });

  it("A2: CUON, 60 x 60, 500 cái: chọn khổ 670, có cảnh báo khổ", () => {
    const r = okOf(quote(CUON, 60, 60, 500));
    const l = r.lines[0];
    expect(opt(l, 450)).toMatchObject({ perRow: 6, rows: 84, lengthMm: 5465, amount: 546_500 });
    expect(opt(l, 670)).toMatchObject({ perRow: 10, rows: 50, lengthMm: 3255, amount: 488_250 });
    expect(l.roll?.widthMm).toBe(670);
    expect(r.warnings.join(" ")).toBe("Khổ 67 cm rộng hơn bề ngang vùng làm việc của máy (50 cm).");
    expect(l.unitPrice).toBe(980);
    expect(l.totalPrice).toBe(490_000);
  });

  it("A3: CUON, 50 x 50, 10 cái: chọn khổ 670", () => {
    const l = only(quote(CUON, 50, 50, 10));
    expect(opt(l, 450)).toMatchObject({ rows: 2, lengthMm: 115, amount: 11_500 });
    expect(opt(l, 670)).toMatchObject({ rows: 1, lengthMm: 60, amount: 9_000 });
    expect(l.roll?.widthMm).toBe(670);
    expect(l.unitPrice).toBe(900);
    expect(l.totalPrice).toBe(9_000);
  });

  it("A4: CUON-45, 40 x 80, 200 cái: chọn xoay", () => {
    const l = only(quote(CUON_45, 40, 80, 200));
    expect(opt(l, 450, false)).toMatchObject({ perRow: 9, rows: 23, lengthMm: 1960, amount: 196_000 });
    expect(opt(l, 450, true)).toMatchObject({ perRow: 5, rows: 40, lengthMm: 1805, amount: 180_500 });
    expect(l.roll).toMatchObject({ widthMm: 450, rotated: true });
    expect(l.unitPrice).toBe(910);
    expect(l.totalPrice).toBe(182_000);
  });

  it("A5: CUON hao hụt 5%, 50 x 50, 1000 cái: chọn khổ 450", () => {
    const l = only(quote(roll({ wastePct: 5 }), 50, 50, 1000));
    expect(opt(l, 450)).toMatchObject({ billableMm: 7224, amount: 722_400 });
    expect(opt(l, 670)).toMatchObject({ billableMm: 4856.25, amount: 728_437.5 });
    expect(l.roll?.widthMm).toBe(450);
    expect(l.unitPrice).toBe(730);
    expect(l.totalPrice).toBe(730_000);
  });

  it("A6: CUON-45 không cho xoay, 500 x 100: lỗi logo không lọt khổ", () => {
    const r = quote({ ...CUON_45, allowRotate: false }, 500, 100, 100);
    expect(r.ok).toBe(false);
    if (r.ok || r.reason !== "NESTING") throw new Error("phải báo lỗi không lọt khổ");
    expect(r.error).toMatch(/Logo không lọt khổ/);
    expect(r.error).toContain("logo 50 cm x 10 cm không xếp được trên khổ 45 cm"); // kích thước hiện bằng cm
    // cho xoay thì lọt (cạnh 100 nằm ngang khổ)
    expect(quote(CUON_45, 500, 100, 100).ok).toBe(true);
  });

  it("sale tự chọn khổ khác (ví dụ hết cuộn 450): mọi mốc dùng khổ đó", () => {
    const r = okOf(quote(CUON, 50, 50, 1000, { rollChoice: { widthMm: 670, rotated: false }, quantities: [10, 1000] }));
    expect(r.lines.map((l) => l.roll?.widthMm)).toEqual([670, 670]);
    expect(r.lines[1].materialAmount).toBe(693_750);
    const bad = quote(CUON, 50, 50, 1000, { rollChoice: { widthMm: 300, rotated: false } });
    expect(bad.ok).toBe(false);
  });

  it("không chọn tay thì mỗi mốc tự lấy khổ rẻ nhất của mốc đó", () => {
    const r = okOf(quote(CUON, 50, 50, 1000, { quantities: [10, 1000] }));
    expect(r.lines.map((l) => l.roll?.widthMm)).toEqual([670, 450]);
  });
});

describe("8.2 Phí máy và thời gian", () => {
  it("B1: CUON-CAT, 50 x 50, 1000 cái, mức Vừa: tạm tính 3860", () => {
    const r = okOf(quote(CUON_CAT, 50, 50, 1000));
    const l = r.lines[0];
    expect(r.sizeClass).toBe("LOGO");
    expect(l.roll?.widthMm).toBe(450);
    expect(l.materialAmount).toBe(688_000);
    expect(r.processes).toEqual([{ process: "CUT", secPerPiece: 1, source: "TABLE", minuteRate: 190_000 }]);
    expect(fee(l, "CUT").seconds).toBe(1000);
    expect(fee(l, "CUT").fee).toBeCloseTo(3_166_666.67, 2);
    expect(l.subtotal).toBeCloseTo(3_854_666.67, 2);
    expect(r.status).toBe("TAM_TINH");
    expect(l.status).toBe("TAM_TINH");
    expect(r.needsMeasure).toBe(false);
    expect(l.unitPrice).toBe(3860);
    expect(l.totalPrice).toBe(3_860_000);
  });

  it("B2: dòng B1 đã gửi khách giá 3860, sau đó đo nhanh", () => {
    const b1 = okOf(quote(CUON_CAT, 50, 50, 1000));
    const snap = snapshotOf(b1);

    // (a) 10 cái hết 8,4 giây
    const secA = secPerPieceFromMeasure(8.4, 10);
    expect(secA).toBe(0.84);
    const a = repriceWithMeasure(snap, { CUT: secA });
    expect(a.processes[0]).toMatchObject({ secPerPiece: 0.84, source: "MEASURED" });
    expect(a.status).toBe("CHOT");
    expect(a.lines[0].machineFee).toBe(2_660_000);
    expect(a.lines[0].unitPrice).toBe(3350);
    const settledA = settleAfterMeasure({ quantity: 1000, sentUnitPrice: 3860, measuredUnitPrice: a.lines[0].unitPrice as number, tolerancePct: 10 });
    expect(settledA).toEqual({ unitPrice: 3350, totalPrice: 3_350_000, status: "CAN_BAO_LAI", sentUnitPrice: 3860, measuredUnitPrice: 3350, diffPct: -13.21 });

    // (b) 10 cái hết 10,5 giây
    const secB = secPerPieceFromMeasure(10.5, 10);
    expect(secB).toBe(1.05);
    const b = repriceWithMeasure(snap, { CUT: secB });
    expect(b.lines[0].machineFee).toBe(3_325_000);
    expect(b.lines[0].unitPrice).toBe(4020);
    const settledB = settleAfterMeasure({ quantity: 1000, sentUnitPrice: 3860, measuredUnitPrice: b.lines[0].unitPrice as number, tolerancePct: 10 });
    expect(settledB).toEqual({ unitPrice: 3860, totalPrice: 3_860_000, status: "CHOT", sentUnitPrice: 3860, measuredUnitPrice: 4020, diffPct: 4.15 });

    // phiếu nháp chưa gửi: cập nhật thẳng giá mới
    expect(settleAfterMeasure({ quantity: 1000, sentUnitPrice: null, measuredUnitPrice: 3350, tolerancePct: 10 })).toEqual({
      unitPrice: 3350,
      totalPrice: 3_350_000,
      status: "CHOT",
      sentUnitPrice: null,
      measuredUnitPrice: 3350,
      diffPct: null,
    });
  });

  it("B2 biên: chênh đúng bằng dung sai thì vẫn giữ giá", () => {
    expect(settleAfterMeasure({ quantity: 1, sentUnitPrice: 1000, measuredUnitPrice: 1100, tolerancePct: 10 }).status).toBe("CHOT");
    expect(settleAfterMeasure({ quantity: 1, sentUnitPrice: 1000, measuredUnitPrice: 900, tolerancePct: 10 }).status).toBe("CHOT");
    expect(settleAfterMeasure({ quantity: 1, sentUnitPrice: 1000, measuredUnitPrice: 1110, tolerancePct: 10 }).status).toBe("CAN_BAO_LAI");
  });

  it("B3: CUON-KHAC-CAT, 50 x 50, 500 cái, mức Phức tạp: cộng phí hai công đoạn", () => {
    const r = okOf(quote(CUON_KHAC_CAT, 50, 50, 500, { complexity: "PHUC_TAP" }));
    const l = r.lines[0];
    expect(l.roll).toMatchObject({ widthMm: 450, rows: 63, lengthMm: 3470 });
    expect(l.materialAmount).toBe(347_000);
    expect(r.processes.map((p) => [p.process, p.secPerPiece])).toEqual([["ENGRAVE", 2], ["CUT", 2]]);
    expect(fee(l, "ENGRAVE").fee).toBe(750_000);
    expect(fee(l, "CUT").fee).toBeCloseTo(3_166_666.67, 2);
    expect(l.subtotal).toBeCloseTo(4_263_666.67, 2);
    expect(l.unitPrice).toBe(8530);
    expect(l.totalPrice).toBe(4_265_000);
  });

  it("B4: CUON-CAT, 150 x 120, 100 cái: hình to, chờ đo; đo xong thì chốt", () => {
    const r = okOf(quote(CUON_CAT, 150, 120, 100));
    const l = r.lines[0];
    expect(r.sizeClass).toBe("HINH_TO");
    expect(r.status).toBe("CHO_DO");
    expect(l.status).toBe("CHO_DO");
    expect(l.unitPrice).toBeNull();
    expect(l.totalPrice).toBeNull();
    expect(r.needsMeasure).toBe(true);
    // vật liệu vẫn tính
    expect(l.roll).toMatchObject({ widthMm: 670, rotated: true, perRow: 5, rows: 20, lengthMm: 3105 });
    expect(l.materialAmount).toBe(465_750);

    const sec = secPerPieceFromMeasure(60, 10);
    expect(sec).toBe(6);
    const after = repriceWithMeasure(snapshotOf(r), { CUT: sec });
    expect(after.processes[0]).toMatchObject({ secPerPiece: 6, minuteRate: 95_000, source: "MEASURED" });
    expect(after.status).toBe("CHOT");
    expect(after.lines[0].machineFee).toBe(950_000);
    expect(after.lines[0].subtotal).toBe(1_415_750);
    expect(after.lines[0].unitPrice).toBe(14_160);
    expect(after.lines[0].totalPrice).toBe(1_416_000);

    // tính lại từ đầu với số đo của chính báo giá cho cùng kết quả, và không cần đo nữa
    const direct = okOf(quote(CUON_CAT, 150, 120, 100, { measured: { CUT: 6 } }));
    expect(direct.status).toBe("CHOT");
    expect(direct.needsMeasure).toBe(false);
    expect(direct.lines[0].unitPrice).toBe(14_160);
  });

  it("B5: logo L-001 đã có lần đo cắt 50 x 50: dùng lịch sử, chốt", () => {
    const history: TimeHistoryEntry[] = [
      { logoId: "L-001", process: "CUT", widthMm: 50, heightMm: 50, secPerPiece: 0.9, measuredAt: 1 },
      { logoId: "L-001", process: "CUT", widthMm: 50, heightMm: 50, secPerPiece: 0.84, measuredAt: 2 }, // lần mới nhất
      { logoId: "L-002", process: "CUT", widthMm: 50, heightMm: 50, secPerPiece: 0.1, measuredAt: 3 }, // logo khác
      { logoId: "L-001", process: "ENGRAVE", widthMm: 50, heightMm: 50, secPerPiece: 9, measuredAt: 4 }, // công đoạn khác
    ];
    const r = okOf(quote(CUON_CAT, 50, 50, 2000, { logoId: "L-001", history }));
    const l = r.lines[0];
    expect(r.processes[0]).toMatchObject({ secPerPiece: 0.84, source: "HISTORY" });
    expect(r.status).toBe("CHOT");
    expect(r.needsMeasure).toBe(false);
    expect(fee(l, "CUT").seconds).toBe(1680);
    expect(fee(l, "CUT").fee).toBe(5_320_000);
    expect(l.roll).toMatchObject({ widthMm: 450, rows: 250, lengthMm: 13_755 });
    expect(l.materialAmount).toBe(1_375_500);
    expect(l.unitPrice).toBe(3350);
    expect(l.totalPrice).toBe(6_700_000);

    // cùng logo nhưng cỡ 60 x 60: không dùng lịch sử, tạm tính mức Vừa
    const other = okOf(quote(CUON_CAT, 60, 60, 2000, { logoId: "L-001", history }));
    expect(other.processes[0]).toMatchObject({ secPerPiece: 1, source: "TABLE" });
    expect(other.status).toBe("TAM_TINH");
    expect(other.lines[0].unitPrice).toBe(4150);
    expect(other.lines[0].totalPrice).toBe(8_300_000);

    // lệch không quá 2 mm mỗi chiều thì vẫn dùng lịch sử; lệch 3 mm thì không
    expect(okOf(quote(CUON_CAT, 52, 48, 2000, { logoId: "L-001", history })).processes[0].source).toBe("HISTORY");
    expect(okOf(quote(CUON_CAT, 53, 50, 2000, { logoId: "L-001", history })).processes[0].source).toBe("TABLE");
    // không có mã logo thì không có lịch sử
    expect(okOf(quote(CUON_CAT, 50, 50, 2000, { history })).processes[0].source).toBe("TABLE");
  });

  it("B6: nhóm kích thước", () => {
    expect(sizeClassOf(100, 100, 100)).toBe("LOGO");
    expect(sizeClassOf(101, 50, 100)).toBe("HINH_TO");
    expect(sizeClassOf(50, 101, 100)).toBe("HINH_TO");
  });

  it("B7: CUON-CAT, 50 x 50, 1000 cái, mức Rất phức tạp: tạm tính và tự tạo yêu cầu đo", () => {
    const r = okOf(quote(CUON_CAT, 50, 50, 1000, { complexity: "RAT_PHUC_TAP" }));
    const l = r.lines[0];
    expect(r.processes[0].secPerPiece).toBe(4);
    expect(fee(l, "CUT").fee).toBeCloseTo(12_666_666.67, 2);
    expect(l.subtotal).toBeCloseTo(13_354_666.67, 2);
    expect(r.status).toBe("TAM_TINH");
    expect(r.needsMeasure).toBe(true);
    expect(l.unitPrice).toBe(13_360);
    expect(l.totalPrice).toBe(13_360_000);
  });

  it("B8: như B1, % điều chỉnh bậc từ 1000 cái = -10: áp lên cả vật liệu và phí máy", () => {
    const tiered = { ...config, adjustTiers: [{ fromQty: 1000, toQty: null, pct: -10 }] };
    const r = okOf(computeQuote({ material: CUON_CAT, config: tiered, rates, complexityTable: table, logo: logo(50, 50), complexity: "VUA", quantities: [999, 1000] }));
    expect(r.lines[0].adjustPct).toBe(0); // dưới bậc: không điều chỉnh
    expect(r.lines[1].adjustPct).toBe(-10);
    expect(r.lines[1].unitPrice).toBe(3470);
    expect(r.lines[1].totalPrice).toBe(3_470_000);
    const p = priceLine({ quantity: 1000, materialAmount: 688_000, processes: [{ process: "CUT", secPerPiece: 1, minuteRate: 190_000 }], adjustPct: -10, roundTo: 10 });
    expect(p.afterAdjust).toBeCloseTo(3_469_200, 2);
  });

  it("B9: TAM-KHAC-CAT, 50 x 50, 1000 cái, mức Vừa: 70 logo/tấm, 15 tấm", () => {
    const r = okOf(quote(TAM_KHAC_CAT, 50, 50, 1000));
    const l = r.lines[0];
    expect(r.form).toBe("SHEET");
    expect(r.perSheet).toBe(70);
    expect(l.sheetsNeeded).toBe(15);
    expect(l.roll).toBeNull();
    expect(l.materialAmount).toBe(750_000);
    expect(fee(l, "ENGRAVE").fee).toBe(750_000);
    expect(fee(l, "CUT").fee).toBeCloseTo(3_166_666.67, 2);
    expect(l.subtotal).toBeCloseTo(4_666_666.67, 2);
    expect(l.unitPrice).toBe(4670);
    expect(l.totalPrice).toBe(4_670_000);
  });

  it("tấm có hao hụt 10%: giá vật liệu nhân 1,1", () => {
    expect(only(quote({ ...TAM_KHAC_CAT, wastePct: 10 }, 50, 50, 1000)).materialAmount).toBe(825_000);
  });
});

describe("ca biên: báo lỗi rõ ràng, không bao giờ ra giá 0", () => {
  const noZero = (r: QuoteComputation) => {
    if (r.ok) for (const l of r.lines) expect(l.unitPrice === null || l.unitPrice > 0).toBe(true);
  };

  it.each([0, -5, 1.5])("số lượng %s: lỗi", (qty) => {
    const r = quote(CUON_CAT, 50, 50, qty);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason === "INVALID" && r.error).toMatch(/Số lượng/);
  });

  it.each([[0, 50], [50, 0], [-10, 50], [50, -1], [Number.NaN, 50]])("kích thước %s x %s: lỗi", (w, h) => {
    const r = quote(CUON_CAT, w, h, 100);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason === "INVALID" && r.error).toMatch(/Kích thước logo/);
  });

  it("vật liệu cuộn thiếu giá một khổ: báo thiếu đúng khổ đó", () => {
    const r = quote(roll({ rollWidths: [{ widthMm: 450, pricePerMeter: 100_000 }, { widthMm: 670, pricePerMeter: null }] }), 50, 50, 100);
    expect(r.ok).toBe(false);
    if (r.ok || r.reason !== "MISSING") throw new Error("phải báo thiếu");
    expect(r.missing.map((m) => m.code)).toEqual(["rollPrice:670"]);
    expect(r.missing[0].label).toBe("Giá 1 mét của khổ 67 cm");
  });

  it("vật liệu cuộn chưa có khổ nào, giá 0 hoặc âm: báo thiếu", () => {
    expect(quote(roll({ rollWidths: [] }), 50, 50, 100).ok).toBe(false);
    expect(quote(roll({ rollWidths: [{ widthMm: 450, pricePerMeter: 0 }] }), 50, 50, 100).ok).toBe(false);
    expect(quote(roll({ rollWidths: [{ widthMm: 450, pricePerMeter: -1 }] }), 50, 50, 100).ok).toBe(false);
  });

  it("vật liệu tấm thiếu giá tấm: báo thiếu", () => {
    const r = quote({ ...TAM_KHAC_CAT, stockPrice: null }, 50, 50, 100);
    expect(!r.ok && r.reason === "MISSING" && r.missing.map((m) => m.code)).toEqual(["stockPrice"]);
    expect(quote({ ...TAM_KHAC_CAT, stockPrice: 0 }, 50, 50, 100).ok).toBe(false);
  });

  it("công đoạn thiếu đơn giá phút: báo thiếu đúng công đoạn và nhóm kích thước", () => {
    const noCut: MinuteRates = { ENGRAVE: rates.ENGRAVE, CUT: { LOGO: null, HINH_TO: 95_000 } };
    const r = computeQuote({ material: CUON_KHAC_CAT, config, rates: noCut, complexityTable: table, logo: logo(50, 50), complexity: "VUA", quantities: [100] });
    expect(r.ok).toBe(false);
    if (r.ok || r.reason !== "MISSING") throw new Error("phải báo thiếu");
    expect(r.missing.map((m) => m.code)).toEqual(["rate:CUT:LOGO"]);
    expect(r.missing[0].label).toMatch(/Cắt laser.*Logo/);
    // hình to dùng đơn giá của nhóm hình to nên vẫn tính được vật liệu (chờ đo)
    const big = computeQuote({ material: CUON_CAT, config, rates: noCut, complexityTable: table, logo: logo(150, 120), complexity: "VUA", quantities: [100] });
    expect(big.ok).toBe(true);
  });

  it("chờ đo mà thiếu đơn giá phút thì vẫn báo thiếu (để admin điền trước khi thợ đo)", () => {
    const r = computeQuote({ material: CUON_CAT, config, rates: {}, complexityTable: table, logo: logo(150, 120), complexity: "VUA", quantities: [100] });
    expect(!r.ok && r.reason === "MISSING" && r.missing[0].code).toBe("rate:CUT:HINH_TO");
  });

  it("vật liệu chưa xác định công đoạn: báo thiếu, không coi là không có công đoạn", () => {
    const r = quote(roll({ processes: null }), 50, 50, 100);
    expect(!r.ok && r.reason === "MISSING" && r.missing.map((m) => m.code)).toEqual(["processes"]);
  });

  it("chưa đặt bước làm tròn hoặc mốc số lượng: báo thiếu", () => {
    const r = computeQuote({ material: CUON, config: { ...config, roundTo: null }, rates, complexityTable: table, logo: logo(50, 50), complexity: "VUA" });
    expect(!r.ok && r.reason === "MISSING" && r.missing.map((m) => m.code)).toEqual(["roundTo", "quantities"]);
  });

  it("đo với số cái bằng 0, số giây bằng 0: lỗi", () => {
    expect(() => secPerPieceFromMeasure(8.4, 0)).toThrow(/Số cái/);
    expect(() => secPerPieceFromMeasure(8.4, 2.5)).toThrow(/Số cái/);
    expect(() => secPerPieceFromMeasure(0, 10)).toThrow(/Tổng số giây/);
    expect(() => secPerPieceFromMeasure(-3, 10)).toThrow(/Tổng số giây/);
  });

  it("số đo không dương đưa vào bộ tính: lỗi, không ra giá", () => {
    const r = quote(CUON_CAT, 50, 50, 100, { measured: { CUT: 0 } });
    expect(r.ok).toBe(false);
    expect(() => repriceWithMeasure(snapshotOf(okOf(quote(CUON_CAT, 50, 50, 100))), { CUT: 0 })).toThrow(/Giây\/cái/);
  });

  it("giá một dòng: vật liệu 0, đơn giá phút 0, bước làm tròn sai đều là lỗi", () => {
    const base = { quantity: 100, materialAmount: 1000, processes: [{ process: "CUT" as const, secPerPiece: 1, minuteRate: 190_000 }], adjustPct: 0, roundTo: 10 };
    expect(() => priceLine({ ...base, materialAmount: 0 })).toThrow(/giá vật liệu/);
    expect(() => priceLine({ ...base, processes: [{ process: "CUT", secPerPiece: 1, minuteRate: 0 }] })).toThrow(/đơn giá 1 phút/);
    expect(() => priceLine({ ...base, roundTo: 0 })).toThrow(/làm tròn/);
    expect(() => priceLine({ ...base, quantity: 0 })).toThrow(/Số lượng/);
    expect(() => priceLine({ ...base, adjustPct: -100 })).toThrow(/điều chỉnh/);
  });

  it("mọi ca ở trên, hễ ra kết quả thì đơn giá luôn lớn hơn 0", () => {
    for (const r of [quote(CUON, 50, 50, 1), quote(CUON_CAT, 1, 1, 1), quote(TAM_KHAC_CAT, 5, 5, 1), quote(CUON_CAT, 150, 120, 1)]) noZero(r);
    // một cái logo rất nhỏ vẫn ra ít nhất một bước làm tròn
    expect(only(quote(CUON, 1, 1, 1_000_000)).unitPrice).toBeGreaterThanOrEqual(10);
  });

  it("làm tròn LÊN, kể cả khi lẻ rất ít; đúng bội số thì giữ nguyên", () => {
    const p = (material: number) => priceLine({ quantity: 10, materialAmount: material, processes: [], adjustPct: 0, roundTo: 10 }).unitPrice;
    expect(p(9000)).toBe(900);
    expect(p(9000.01)).toBe(910);
    expect(p(9025)).toBe(910);
  });
});
