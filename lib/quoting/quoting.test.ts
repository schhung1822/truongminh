import { describe, expect, it } from "vitest";
import { calibrate, MIN_SAMPLES } from "./calibration";
import {
  adjustFor,
  complexityCells,
  formatProcesses,
  parseAdjustTiers,
  parseComplexityTable,
  parseMinuteRates,
  parseProcesses,
  parseQuoteConfig,
  parseRollWidths,
  pricePerMeterFromM2,
  starterComplexityTable,
  STARTER_MINUTE_RATES,
  validateAdjustTiers,
} from "./config";
import { findMissing } from "./missing";
import { provisionalNote } from "./price";
import { computeQuote, type QuoteInput } from "./quote";
import { suggestSizes } from "./suggest";
import { complexityReport, measureDueAt, measureNeed, median, priceStatusOf } from "./time";
import { customerPriceText, toAdminView, toSaleView } from "./view";
import { QUOTE_DEFAULTS, type MaterialStock, type QuoteConfig } from "./types";

/** Bộ số GIẢ ĐỊNH chỉ để kiểm tra, không phải số của xưởng. Các ca tính giá bắt buộc nằm ở pricing.test.ts. */
const config: QuoteConfig = { ...parseQuoteConfig(null), lastSheetPolicy: "WHOLE_SHEET", roundTo: 10, quantities: [50, 100, 500] };
const rates = STARTER_MINUTE_RATES;
const table = starterComplexityTable();
const sheet: MaterialStock = { form: "SHEET", stockWidthMm: 600, stockHeightMm: 400, stockPrice: 120_000, rollWidths: [], edgeMarginMm: 0, gapMm: 15, allowRotate: true, wastePct: null, processes: ["CUT"], technique: "cat-laser" };
const rollMat: MaterialStock = { form: "ROLL", stockWidthMm: null, stockHeightMm: null, stockPrice: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100_000 }], edgeMarginMm: null, gapMm: null, allowRotate: true, wastePct: null, processes: ["CUT"], technique: "cat-laser" };
const logo = { widthMm: 50, heightMm: 50, perimeterMm: 200, areaMm2: 1000 };
const input = (over: Partial<QuoteInput> = {}): QuoteInput => ({ material: sheet, config, rates, complexityTable: table, logo, complexity: "VUA", ...over });

describe("cấu hình", () => {
  it("chưa có dòng cấu hình: lề, khe, ngưỡng, dung sai, hạn đo, vùng máy, giờ làm lấy mặc định của xưởng; phần còn lại để trống", () => {
    expect(parseQuoteConfig(null)).toEqual({
      defaultGapMm: 5,
      defaultEdgeMarginMm: 5,
      lastSheetPolicy: null,
      adjustTiers: [],
      quantities: [],
      roundTo: null,
      sizeClassMaxMm: 100,
      priceTolerancePct: 10,
      measureDeadlineMinutes: 30,
      machineWorkWidthMm: 500,
      machineWorkHeightMm: 500,
      workStartMinute: 480,
      workEndMinute: 1050,
      workDays: [1, 2, 3, 4, 5, 6],
      commonRollWidthsMm: [450, 670], // khổ phổ biến của xưởng: 45 và 67 cm
    });
  });

  it("khổ cuộn phổ biến: bỏ số sai, bỏ trùng, sắp tăng dần; rỗng thì về mặc định", () => {
    expect(parseQuoteConfig({ commonRollWidthsMm: [670, "450", 1000, 450, -5, "x"] }).commonRollWidthsMm).toEqual([450, 670, 1000]);
    expect(parseQuoteConfig({ commonRollWidthsMm: [] }).commonRollWidthsMm).toEqual([450, 670]);
    expect(parseQuoteConfig({ commonRollWidthsMm: "45" }).commonRollWidthsMm).toEqual([450, 670]);
  });

  it("đọc dữ liệu thô, bỏ phần hỏng", () => {
    const c = parseQuoteConfig({ defaultGapMm: "3", defaultEdgeMarginMm: 0, lastSheetPolicy: "SAI", displayQuantities: [100, 50, 50, -1, 2.5], roundTo: 0, sizeClassMaxMm: -5, priceTolerancePct: "15", workStartMinute: 600, workEndMinute: 500, workDays: [1, 9, "x"] });
    expect(c.defaultGapMm).toBe(3);
    expect(c.defaultEdgeMarginMm).toBe(0); // lề 0 là giá trị hợp lệ, khác với trống
    expect(c.lastSheetPolicy).toBeNull();
    expect(c.quantities).toEqual([50, 100]);
    expect(c.roundTo).toBeNull();
    expect(c.sizeClassMaxMm).toBe(100);
    expect(c.priceTolerancePct).toBe(15);
    expect([c.workStartMinute, c.workEndMinute]).toEqual([480, 1050]); // giờ kết thúc trước giờ bắt đầu: về mặc định
    expect(c.workDays).toEqual([1]);
  });

  it("bậc điều chỉnh: đọc, kiểm tra chồng nhau, cho phép số âm và khoảng hở", () => {
    expect(parseAdjustTiers([{ fromQty: 1000, toQty: null, pct: -10 }, { fromQty: "x" }, null, { fromQty: 1, toQty: 99, pct: "5" }, { fromQty: 200, toQty: 300, pct: -100 }])).toEqual([
      { fromQty: 1, toQty: 99, pct: 5 },
      { fromQty: 1000, toQty: null, pct: -10 },
    ]);
    expect(validateAdjustTiers([])).toBeNull();
    expect(validateAdjustTiers([{ fromQty: 1, toQty: 99, pct: 5 }, { fromQty: 1000, toQty: null, pct: -10 }])).toBeNull(); // hở 100-999: không điều chỉnh
    expect(validateAdjustTiers([{ fromQty: 1, toQty: 100, pct: 0 }, { fromQty: 100, toQty: null, pct: -5 }])).toMatch(/chồng/);
    expect(validateAdjustTiers([{ fromQty: 1, toQty: null, pct: 0 }, { fromQty: 60, toQty: null, pct: -5 }])).toMatch(/bậc cuối/);
    expect(validateAdjustTiers([{ fromQty: 1, toQty: null, pct: -100 }])).toMatch(/lớn hơn -100/);
  });

  it("% điều chỉnh theo số lượng: ngoài mọi bậc thì 0", () => {
    const tiers = [{ fromQty: 100, toQty: 499, pct: -3 }, { fromQty: 1000, toQty: null, pct: -10 }];
    expect([99, 100, 499, 500, 999, 1000, 50_000].map((q) => adjustFor(tiers, q))).toEqual([0, -3, -3, 0, 0, -10, -10]);
  });

  it("đơn giá phút và bảng mức phức tạp từ các dòng CSDL", () => {
    expect(parseMinuteRates([{ process: "CUT", sizeClass: "LOGO", pricePerMinute: "190000.00" }, { process: "CUT", sizeClass: "HINH_TO", pricePerMinute: 0 }, { process: "LA", sizeClass: "LOGO", pricePerMinute: 5 }])).toEqual({ CUT: { LOGO: 190_000, HINH_TO: null } });
    expect(parseComplexityTable([{ process: "CUT", sizeClass: "LOGO", level: "VUA", secondsPerPiece: 1 }, { process: "CUT", sizeClass: "HINH_TO", level: "VUA", secondsPerPiece: null }, { process: "CUT", sizeClass: "LOGO", level: "SAI", secondsPerPiece: 3 }])).toEqual({
      CUT: { LOGO: { VUA: 1 }, HINH_TO: { VUA: null } },
    });
    expect(starterComplexityTable().CUT).toEqual({ LOGO: { DON_GIAN: 0.5, VUA: 1, PHUC_TAP: 2, RAT_PHUC_TAP: 4 }, HINH_TO: {} });
    expect(complexityCells()).toHaveLength(16);
  });

  it("khổ cuộn, công đoạn, quy đổi giá m2", () => {
    expect(parseRollWidths([{ widthMm: 670, pricePerMeter: "150000" }, { widthMm: 450, pricePerMeter: null }, { widthMm: 450, pricePerMeter: 100_000 }, { widthMm: 0, pricePerMeter: 5 }])).toEqual([
      { widthMm: 450, pricePerMeter: 100_000 },
      { widthMm: 670, pricePerMeter: 150_000 },
    ]);
    expect(parseProcesses(null)).toBeNull();
    expect(parseProcesses("")).toEqual([]);
    expect(parseProcesses("cut, ENGRAVE,la")).toEqual(["ENGRAVE", "CUT"]);
    expect(formatProcesses(["CUT", "ENGRAVE"])).toBe("ENGRAVE,CUT");
    expect(pricePerMeterFromM2(200_000, 450)).toBe(90_000); // giá 1 mét = giá m2 x khổ / 1000
  });
});

describe("thiếu thông số thì KHÔNG ra giá", () => {
  it("đủ thông số thì danh sách thiếu rỗng", () => {
    expect(findMissing({ material: sheet, config, rates, sizeClass: "LOGO", quantities: [50] })).toEqual([]);
    expect(findMissing({ material: rollMat, config: { ...config, lastSheetPolicy: null }, rates, sizeClass: "LOGO", quantities: [50] })).toEqual([]); // cuộn không cần chính sách tấm cuối
  });

  it("tấm trống hoàn toàn: báo đủ từng mục, mỗi mục có nhãn và nơi điền", () => {
    const empty: MaterialStock = { ...sheet, stockWidthMm: null, stockHeightMm: null, stockPrice: null, processes: null };
    const r = computeQuote(input({ material: empty, config: parseQuoteConfig(null) }));
    expect(r.ok).toBe(false);
    if (r.ok || r.reason !== "MISSING") throw new Error("phải báo thiếu");
    expect(r.missing.map((m) => m.code)).toEqual(["stockWidthMm", "stockHeightMm", "stockPrice", "lastSheetPolicy", "processes", "roundTo", "quantities"]);
    expect(r.missing.every((m) => m.label && m.hint)).toBe(true);
  });

  it("lề và khe trống thì dùng mặc định chung, không còn là thiếu", () => {
    const r = computeQuote(input({ material: { ...sheet, edgeMarginMm: null, gapMm: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error();
    expect(r.stock).toMatchObject({ edgeMarginMm: 5, gapMm: 5 });
    expect(r.params).toMatchObject({ edgeMarginMm: 5, gapMm: 5, wastePct: QUOTE_DEFAULTS.wastePct });
  });

  it("chưa biết nhóm kích thước thì không kiểm tra đơn giá phút (dùng cho trang tình trạng vật liệu)", () => {
    expect(findMissing({ material: sheet, config, rates: {}, sizeClass: null, quantities: [1] })).toEqual([]);
    expect(findMissing({ material: sheet, config, rates: {}, sizeClass: "LOGO", quantities: [1] }).map((m) => m.code)).toEqual(["rate:CUT:LOGO"]);
  });
});

describe("tính báo giá đầy đủ", () => {
  it("logo 50x50 trên tấm 600x400 khe 15: 54 logo/tấm, giá theo từng mốc", () => {
    const r = computeQuote(input());
    if (!r.ok) throw new Error();
    expect(r.perSheet).toBe(54);
    expect(r.lines.map((l) => l.quantity)).toEqual([50, 100, 500]);
    expect(r.lines.map((l) => l.sheetsNeeded)).toEqual([1, 2, 10]);
    // mốc 100: vật liệu 240.000 + cắt 100 giây x 190.000/60 = 316.666,67 → 5.566,67 → 5.570
    expect(r.lines[1].unitPrice).toBe(5570);
    expect(r.lines[1].totalPrice).toBe(557_000);
  });

  it("tính theo phần dùng của tấm cuối: 120.000 x 100 / 54", () => {
    const r = computeQuote(input({ config: { ...config, lastSheetPolicy: "PRO_RATA" }, quantities: [100] }));
    if (!r.ok) throw new Error();
    expect(r.lines[0].materialAmount).toBeCloseTo(222_222.22, 2);
  });

  it("dùng mốc số lượng tùy chọn thay cho mặc định, bỏ số trùng", () => {
    const r = computeQuote(input({ quantities: [30, 7, 30] }));
    expect(r.ok && r.lines.map((l) => l.quantity)).toEqual([7, 30]);
  });

  it("logo lớn hơn tấm: báo lỗi của bộ xếp hình, không ra giá", () => {
    const r = computeQuote(input({ logo: { ...logo, widthMm: 700, heightMm: 500 } }));
    expect(!r.ok && r.reason === "NESTING" && r.error).toMatch(/lớn hơn vùng dùng được/);
  });

  it("không cho xoay thì không xoay", () => {
    const r = computeQuote(input({ material: { ...sheet, allowRotate: false, gapMm: 5 }, logo: { ...logo, widthMm: 100, heightMm: 30 } }));
    expect(r.ok && r.nesting?.placements.every((p) => p.rotation === 0)).toBe(true);
  });

  it("đổi giá tấm thì giá bán đổi theo", () => {
    const a = computeQuote(input());
    const b = computeQuote(input({ material: { ...sheet, stockPrice: 240_000 } }));
    if (!a.ok || !b.ok) throw new Error();
    expect(b.lines[1].unitPrice).toBeGreaterThan(a.lines[1].unitPrice as number);
  });
});

describe("góc nhìn của sale và admin", () => {
  function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
    if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        out.add(k);
        keysDeep(x, out);
      }
    }
    return out;
  }

  it("sale thấy đủ thứ cần để báo khách: phí từng công đoạn, giây/cái, nguồn, nhãn trạng thái, phương án khổ", () => {
    const sale = toSaleView(computeQuote(input({ material: rollMat, quantities: [1000] })));
    if (!sale.ok) throw new Error();
    expect(sale).toMatchObject({ form: "ROLL", sizeClass: "LOGO", status: "TAM_TINH", needsMeasure: false, tolerancePct: 10, layout: null });
    expect(sale.processes).toEqual([{ process: "CUT", secPerPiece: 1, source: "TABLE", minuteRate: 190_000 }]);
    expect(sale.lines[0]).toMatchObject({ quantity: 1000, unitPrice: 3860, totalPrice: 3_860_000, status: "TAM_TINH", roll: { widthMm: 450, perRow: 8 } });
    expect(sale.lines[0].rollOptions).toHaveLength(1);
  });

  it("sale không nhận bảng thông số đã dùng (bảng giá vật liệu, bảng đơn giá phút, cấu hình) và số nội bộ", () => {
    const keys = keysDeep(JSON.parse(JSON.stringify(toSaleView(computeQuote(input())))));
    for (const k of ["params", "config", "rates", "complexityTable", "material", "exact", "stockPrice", "rollWidths", "pricePerMeter", "adjustTiers"]) expect(keys.has(k), `khóa bị cấm: ${k}`).toBe(false);
  });

  it("vật liệu tấm: sale nhận bố cục để xem hình", () => {
    const sale = toSaleView(computeQuote(input()));
    if (!sale.ok) throw new Error();
    expect(sale.layout?.placements).toHaveLength(54);
    expect(sale.layout?.stock.widthMm).toBe(600);
  });

  it("admin thấy thêm thông số đã dùng", () => {
    const admin = toAdminView(computeQuote(input()));
    if (!admin.ok) throw new Error();
    expect(admin.params.material.stockPrice).toBe(120_000);
    expect(admin.params.rates.CUT?.LOGO).toBe(190_000);
  });

  it("khi thiếu thông số hoặc lỗi đầu vào: chỉ có thông báo, không có số nào", () => {
    const sale = toSaleView(computeQuote(input({ material: { ...sheet, stockPrice: null } })));
    if (sale.ok || sale.reason !== "MISSING") throw new Error();
    expect(sale.message).toBe("Thiếu thông số, chưa tính được giá");
    expect(sale.missing.map((m) => m.code)).toEqual(["stockPrice"]);
    expect(JSON.stringify(sale)).not.toMatch(/unitPrice|totalPrice/);
    expect(toSaleView(computeQuote(input({ quantities: [0] })))).toEqual({ ok: false, reason: "INVALID", error: "Số lượng phải là số nguyên lớn hơn 0." });
  });

  it("bảng giá gửi khách: số lượng, đơn giá, thành tiền; giá tạm tính kèm câu giữ giá", () => {
    const lines = [
      { quantity: 100, unitPrice: 5570, totalPrice: 557_000, status: "TAM_TINH" as const },
      { quantity: 500, unitPrice: null, totalPrice: null, status: "CHO_DO" as const },
    ];
    const text = customerPriceText(lines, { title: "Logo ABC", tolerancePct: 10 });
    expect(text.split("\n")).toEqual([
      "Logo ABC",
      "100 cái: 5.570 đ/cái, thành tiền 557.000 đ",
      "500 cái: chờ đo thời gian máy, báo giá sau",
      "Giá trên là giá tạm tính. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%.",
    ]);
    expect(text).not.toMatch(/vật liệu|phút|giây/i);
    // một mốc: đúng câu của mục 5.4
    expect(customerPriceText([lines[0]], { tolerancePct: 10 })).toContain("Giá tạm tính 5.570 đ/cái. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%.");
    expect(provisionalNote(3860, 10)).toBe("Giá tạm tính 3.860 đ/cái. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%.");
    // giá chốt thì không kèm câu tạm tính
    expect(customerPriceText([{ ...lines[0], status: "CHOT" }], { tolerancePct: 10 })).toBe("100 cái: 5.570 đ/cái, thành tiền 557.000 đ");
  });
});

describe("trạng thái giá và yêu cầu đo", () => {
  const p = (secPerPiece: number | null, source: "MEASURED" | "HISTORY" | "TABLE" | null) => ({ secPerPiece, source });

  it("trạng thái theo nguồn thời gian", () => {
    expect(priceStatusOf([])).toBe("CHOT");
    expect(priceStatusOf([p(1, "MEASURED"), p(2, "HISTORY")])).toBe("CHOT");
    expect(priceStatusOf([p(1, "MEASURED"), p(2, "TABLE")])).toBe("TAM_TINH");
    expect(priceStatusOf([p(1, "TABLE"), p(null, null)])).toBe("CHO_DO");
  });

  it("tự tạo yêu cầu đo khi: có công đoạn chờ đo, hình to, hoặc mức rất phức tạp (và giá còn lấy từ bảng)", () => {
    expect(measureNeed([p(null, null)], "LOGO", "VUA").needed).toBe(true);
    expect(measureNeed([p(3, "TABLE")], "HINH_TO", "VUA").needed).toBe(true);
    expect(measureNeed([p(4, "TABLE")], "LOGO", "RAT_PHUC_TAP").needed).toBe(true);
    expect(measureNeed([p(1, "TABLE")], "LOGO", "PHUC_TAP").needed).toBe(false);
    expect(measureNeed([p(6, "MEASURED")], "HINH_TO", "RAT_PHUC_TAP").needed).toBe(false); // đã đo rồi
    expect(measureNeed([], "HINH_TO", "RAT_PHUC_TAP").needed).toBe(false); // không có công đoạn
  });
});

describe("hạn xử lý yêu cầu đo: 30 phút trong giờ làm (8:00-17:30, thứ 2 đến thứ 7, giờ Việt Nam)", () => {
  const w = parseQuoteConfig(null);
  /** giờ Việt Nam → Date */
  const vn = (s: string) => new Date(`${s}:00+07:00`);
  const due = (s: string) => measureDueAt(vn(s), w).toISOString();

  it("trong giờ làm: cộng thẳng 30 phút", () => {
    expect(due("2026-11-30T10:00")).toBe(vn("2026-11-30T10:30").toISOString()); // thứ Hai
  });
  it("gần hết giờ: phần còn lại tính sang sáng hôm sau", () => {
    expect(due("2026-11-30T17:20")).toBe(vn("2026-12-01T08:20").toISOString());
  });
  it("trước giờ làm và sau giờ làm: đếm từ đầu ca kế tiếp", () => {
    expect(due("2026-11-30T07:00")).toBe(vn("2026-11-30T08:30").toISOString());
    expect(due("2026-11-30T21:00")).toBe(vn("2026-12-01T08:30").toISOString());
  });
  it("cuối thứ Bảy và Chủ nhật: sang thứ Hai", () => {
    expect(due("2026-12-05T17:25")).toBe(vn("2026-12-07T08:25").toISOString());
    expect(due("2026-12-06T09:00")).toBe(vn("2026-12-07T08:30").toISOString());
  });
  it("cấu hình giờ làm hỏng: cộng thẳng số phút hạn", () => {
    expect(measureDueAt(vn("2026-12-06T09:00"), { ...w, workDays: [] }).toISOString()).toBe(vn("2026-12-06T09:30").toISOString());
  });
});

describe("hiệu chỉnh bảng mức phức tạp", () => {
  it("trung vị", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("từng ô: số lần đo, trung vị giây/cái thật và sai số của số đang dùng", () => {
    const cells = complexityCells().filter((c) => c.process === "CUT" && c.sizeClass === "LOGO");
    const samples = [
      { process: "CUT" as const, sizeClass: "LOGO" as const, complexity: "VUA" as const, secPerPiece: 0.8 },
      { process: "CUT" as const, sizeClass: "LOGO" as const, complexity: "VUA" as const, secPerPiece: 0.84 },
      { process: "CUT" as const, sizeClass: "LOGO" as const, complexity: "VUA" as const, secPerPiece: 1.2 },
      { process: "ENGRAVE" as const, sizeClass: "LOGO" as const, complexity: "VUA" as const, secPerPiece: 9 },
    ];
    const r = complexityReport(samples, table, cells);
    const vua = r.find((c) => c.complexity === "VUA")!;
    expect(vua).toMatchObject({ n: 3, current: 1, median: 0.84, errorPct: 19.05 }); // (1 - 0,84) / 0,84
    expect(r.find((c) => c.complexity === "DON_GIAN")).toMatchObject({ n: 0, current: 0.5, median: null, errorPct: null });
  });
});

describe("gợi ý đổi kích thước", () => {
  it("giảm kích thước một chút làm tăng đáng kể số logo trên tấm thì gợi ý", () => {
    const base = { stockWidthMm: 600, stockHeightMm: 400, edgeMarginMm: 0, gapMm: 15, logoWidthMm: 50, logoHeightMm: 50, allowRotate: true };
    const s = suggestSizes(base);
    expect(s.length).toBeGreaterThan(0);
    for (const x of s) {
      expect(x.perSheet).toBeGreaterThan(54);
      expect(x.gainPct).toBeGreaterThanOrEqual(10);
      expect(Math.abs(x.changePct)).toBeLessThanOrEqual(10);
    }
    expect(s[0].widthMm).toBeLessThan(50);
    for (let i = 1; i < s.length; i++) expect(Math.abs(s[i].changePct)).toBeGreaterThanOrEqual(Math.abs(s[i - 1].changePct));
  });

  it("không gợi ý khi đổi kích thước không có lợi đáng kể", () => {
    const base = { stockWidthMm: 600, stockHeightMm: 400, edgeMarginMm: 0, gapMm: 0, logoWidthMm: 100, logoHeightMm: 100, allowRotate: true }; // 6x4 = 24, khít
    expect(suggestSizes(base, { maxChangePct: 2 })).toEqual([]);
  });
});

describe("hồi quy tốc độ máy từ thời gian thực tế (số liệu cũ, không ảnh hưởng giá)", () => {
  // số liệu tổng hợp từ: setup 12 phút, đổi tấm 3 phút, cắt 25 mm/s, khắc 8 mm2/s
  const truth = { setup: 12, change: 3, cut: 25, engrave: 8 };
  const sample = (cutMm: number, engArea: number, sheets: number, noise = 0) => ({
    totalCutMm: cutMm,
    engraveAreaMm2: engArea,
    sheets,
    actualMinutes: truth.setup + truth.change * sheets + cutMm / truth.cut / 60 + engArea / truth.engrave / 60 + noise,
  });
  const good = [
    sample(10_000, 0, 1), sample(30_000, 5_000, 2), sample(55_000, 0, 3), sample(20_000, 40_000, 2),
    sample(80_000, 15_000, 5), sample(45_000, 60_000, 4), sample(15_000, 25_000, 1), sample(70_000, 10_000, 6),
    sample(25_000, 80_000, 3), sample(95_000, 30_000, 7),
  ];

  it("tìm lại đúng các thông số khi số liệu không nhiễu", () => {
    const r = calibrate(good);
    expect(r.n).toBe(10);
    expect(r.r2).toBeCloseTo(1, 6);
    expect(r.suggested.setupMinutesPerJob).toBeCloseTo(12, 4);
    expect(r.suggested.sheetChangeMinutes).toBeCloseTo(3, 4);
    expect(r.suggested.cutSpeedMmPerSec).toBeCloseTo(25, 3);
    expect(r.suggested.engraveSpeedMm2PerSec).toBeCloseTo(8, 3);
    expect(r.warnings).toEqual([]);
  });

  it("chịu được nhiễu nhỏ", () => {
    const noisy = good.map((s, i) => ({ ...s, actualMinutes: s.actualMinutes + (i % 2 ? 0.4 : -0.4) }));
    const r = calibrate(noisy);
    expect(r.r2).toBeGreaterThan(0.99);
    expect(r.suggested.cutSpeedMmPerSec).toBeGreaterThan(20);
    expect(r.suggested.cutSpeedMmPerSec).toBeLessThan(30);
  });

  it(`dưới ${MIN_SAMPLES} đơn thì không đề xuất`, () => {
    const r = calibrate(good.slice(0, MIN_SAMPLES - 1));
    expect(r.suggested.cutSpeedMmPerSec).toBeNull();
    expect(r.warnings[0]).toMatch(/cần ít nhất/);
  });

  it("chưa có đơn nào khắc thì không ước lượng tốc độ khắc, nhưng vẫn ước lượng phần còn lại", () => {
    const noEngrave = good.map((s) => sample(s.totalCutMm, 0, s.sheets));
    const r = calibrate(noEngrave);
    expect(r.suggested.engraveSpeedMm2PerSec).toBeNull();
    expect(r.suggested.cutSpeedMmPerSec).toBeCloseTo(25, 3);
    expect(r.warnings.join(" ")).toMatch(/Chưa có đơn nào có khắc/);
  });

  it("số liệu phụ thuộc lẫn nhau thì báo chưa tách được, không đoán", () => {
    const collinear = Array.from({ length: 10 }, (_, i) => ({ totalCutMm: (i + 1) * 10_000, engraveAreaMm2: 0, sheets: i + 1, actualMinutes: 10 + (i + 1) * 5 }));
    const r = calibrate(collinear);
    expect(r.suggested.cutSpeedMmPerSec).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/phụ thuộc lẫn nhau/);
  });
});
