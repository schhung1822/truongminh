import { describe, expect, it } from "vitest";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "@/lib/quoting/config";
import { machineProfileSchema } from "@/lib/quoting/schemas";
import type { QuoteConfig } from "@/lib/quoting/types";
import { CALIBRATION_KEYS, isCalibrationKey, mergeCalibration, roundSuggestion } from "./calibration-form";
import { MACHINE_FIELDS, emptyMachineRaw, machineRawToInput, machineToRaw, sameMachineRaw } from "./machine-form";
import {
  commonWidthRows,
  complexityRawToInput,
  complexityToRaw,
  inlinePriceText,
  inlineWidthRows,
  inlineWidths,
  pricingRawToInput,
  pricingToRaw,
  processMode,
  processesText,
  ratesRawToInput,
  ratesToRaw,
  rollSummary,
  type PricingRaw,
} from "./pricing-form";
import { checkTierRows, clockToMinute, configToRaw, parseQuantityList, parseWidthList, settingsRawToInput, type SettingsRaw } from "./settings-input";
import { sameRaw, stockRawToInput, stockToRaw, type StockRaw } from "./stock-form";
import { emptySampleRaw, measureRowsToEntries, previewSecPerPiece, sampleRawToInput } from "./time-form";

/* ---------- Tấm vật liệu ---------- */

describe("stock-form", () => {
  const full = { stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1500000, edgeMarginMm: 5, gapMm: null, allowRotate: true };

  it("giá trị lưu (mm, đồng) → ô nhập (cm, mm, đồng có dấu chấm)", () => {
    expect(stockToRaw(full)).toEqual({ widthCm: "60", heightCm: "40", price: "1.500.000", edgeMarginMm: "5", gapMm: "", allowRotate: true });
  });
  it("trống giữ trống, không điền số mặc định nào", () => {
    const r = stockToRaw({ stockWidthMm: null, stockHeightMm: null, stockPrice: null, edgeMarginMm: null, gapMm: null, allowRotate: false });
    expect(r).toEqual({ widthCm: "", heightCm: "", price: "", edgeMarginMm: "", gapMm: "", allowRotate: false });
  });
  it("đi một vòng không đổi giá trị", () => {
    const back = stockRawToInput(stockToRaw(full));
    expect(back).toEqual({ ok: true, input: { stockWidthMm: 600, stockHeightMm: 400, stockPrice: 1500000, edgeMarginMm: 5, gapMm: null, allowRotate: true } });
  });
  it("ô trống hết = null hết (chưa có dữ liệu)", () => {
    const r = stockRawToInput({ widthCm: "", heightCm: "", price: "", edgeMarginMm: "", gapMm: "", allowRotate: false });
    expect(r).toEqual({ ok: true, input: { stockWidthMm: null, stockHeightMm: null, stockPrice: null, edgeMarginMm: null, gapMm: null, allowRotate: false } });
  });
  it("cm sang mm không sinh sai số", () => {
    const r = stockRawToInput({ widthCm: "59,9999", heightCm: "1,1", price: "120.000", edgeMarginMm: "2,5", gapMm: "3", allowRotate: true });
    expect(r).toEqual({ ok: true, input: { stockWidthMm: 599.999, stockHeightMm: 11, stockPrice: 120000, edgeMarginMm: 2.5, gapMm: 3, allowRotate: true } });
  });
  const base: StockRaw = { widthCm: "60", heightCm: "40", price: "100.000", edgeMarginMm: "5", gapMm: "", allowRotate: true };
  it("báo lỗi rõ theo ô, có đơn vị", () => {
    expect(stockRawToInput({ ...base, widthCm: "abc" })).toEqual({ error: "Rộng tấm (cm): không phải số hợp lệ." });
    expect(stockRawToInput({ ...base, price: "x" })).toEqual({ error: "Giá tấm (đồng): không phải số hợp lệ." });
    expect(stockRawToInput({ ...base, widthCm: "10001" })).toEqual({ error: "Rộng tấm (cm): tối đa 10.000 cm." });
    expect("error" in stockRawToInput({ ...base, widthCm: "0" })).toBe(true);
    expect("error" in stockRawToInput({ ...base, price: "-5" })).toBe(true);
    expect("error" in stockRawToInput({ ...base, edgeMarginMm: "-1" })).toBe(true);
    expect("error" in stockRawToInput({ ...base, gapMm: "-1" })).toBe(true);
  });
  it("sameRaw so từng ô", () => {
    expect(sameRaw(base, { ...base })).toBe(true);
    expect(sameRaw(base, { ...base, allowRotate: false })).toBe(false);
    expect(sameRaw(base, { ...base, price: "100000" })).toBe(false);
  });
});

/* ---------- Thông số máy ---------- */

describe("machine-form", () => {
  it("các ô trùng đúng các khóa của machineProfileSchema, có đơn vị và gợi ý", () => {
    expect(MACHINE_FIELDS.map((f) => f.key).sort()).toEqual(Object.keys(machineProfileSchema.shape).sort());
    for (const f of MACHINE_FIELDS) {
      expect(f.unit.length).toBeGreaterThan(0);
      expect(f.hint.length).toBeGreaterThan(10);
    }
    expect(MACHINE_FIELDS.filter((f) => f.optional).map((f) => f.key)).toEqual(["consumableCostPerM2"]);
  });
  it("chưa có dòng thì mọi ô trống", () => {
    expect(Object.values(machineToRaw(null)).every((v) => v === "")).toBe(true);
    expect(sameMachineRaw(machineToRaw(null), emptyMachineRaw())).toBe(true);
  });
  it("giá trị lưu → ô nhập, tiền có dấu chấm", () => {
    const raw = machineToRaw({ cutSpeedMmPerSec: 20.5, machineCostPerHour: 300000, consumableCostPerM2: null });
    expect(raw.cutSpeedMmPerSec).toBe("20,5");
    expect(raw.machineCostPerHour).toBe("300.000");
    expect(raw.consumableCostPerM2).toBe("");
  });
  it("ô nhập → dữ liệu đúng schema, ô trống là null", () => {
    const r = machineRawToInput({ ...emptyMachineRaw(), cutSpeedMmPerSec: "20,5", machineCostPerHour: "300.000", laborSecondsPerPiece: "30" });
    expect(r).toEqual({
      ok: true,
      input: { cutSpeedMmPerSec: 20.5, engraveSpeedMm2PerSec: null, setupMinutesPerJob: null, sheetChangeMinutes: null, machineCostPerHour: 300000, laborSecondsPerPiece: 30, laborCostPerHour: null, consumableCostPerM2: null },
    });
  });
  it("báo lỗi rõ ô nào", () => {
    const bad = machineRawToInput({ ...emptyMachineRaw(), cutSpeedMmPerSec: "abc" });
    expect("error" in bad && bad.error).toMatch(/Tốc độ cắt/);
    const zero = machineRawToInput({ ...emptyMachineRaw(), cutSpeedMmPerSec: "0" });
    expect("error" in zero && zero.error).toMatch(/Tốc độ cắt/);
    expect("error" in machineRawToInput({ ...emptyMachineRaw(), setupMinutesPerJob: "-1" })).toBe(true);
  });
});

/* ---------- Cấu hình giá ---------- */

describe("settings-input", () => {
  const defaults = configToRaw(parseQuoteConfig(null));
  const full: SettingsRaw = {
    ...defaults,
    defaultGapMm: "3",
    lastSheetPolicy: "PRO_RATA",
    roundTo: "100",
    quantities: "50, 100, 200, 500, 1000",
    tiers: [
      { fromQty: "100", toQty: "499", pct: "-3" },
      { fromQty: "1.000", toQty: "", pct: "-10" },
    ],
  };

  it("lần đầu: mục có mặc định hiện sẵn số của xưởng, mục không có mặc định để trống", () => {
    expect(defaults).toEqual({
      defaultGapMm: "5",
      defaultEdgeMarginMm: "5",
      lastSheetPolicy: "",
      roundTo: "",
      quantities: "",
      commonWidthsCm: "45; 67",
      sizeClassMaxCm: "10",
      priceTolerancePct: "10",
      measureDeadlineMinutes: "30",
      machineWorkWidthCm: "50",
      machineWorkHeightCm: "50",
      workStart: "8:00",
      workEnd: "17:30",
      workDays: [1, 2, 3, 4, 5, 6],
      tiers: [],
    });
  });
  it("cấu hình đang lưu → ô nhập và ngược lại", () => {
    const cfg: QuoteConfig = { ...parseQuoteConfig(null), lastSheetPolicy: "PRO_RATA", roundTo: 10, quantities: [50, 100], adjustTiers: [{ fromQty: 1000, toQty: null, pct: -10.5 }] };
    const raw = configToRaw(cfg);
    expect(raw.quantities).toBe("50, 100");
    expect(raw.tiers).toEqual([{ fromQty: "1000", toQty: "", pct: "-10,5" }]);
    const back = settingsRawToInput(raw);
    expect("ok" in back && back.input.adjustTiers).toEqual(cfg.adjustTiers);
    expect("ok" in back && back.input.workStartMinute).toBe(480);
  });

  it("parseQuantityList", () => {
    expect(parseQuantityList("50, 100, 200, 500, 1000")).toEqual({ ok: true, values: [50, 100, 200, 500, 1000] });
    expect(parseQuantityList("1.000 2.000; 5000")).toEqual({ ok: true, values: [1000, 2000, 5000] });
    expect(parseQuantityList("")).toEqual({ ok: true, values: [] });
    expect("error" in parseQuantityList("50, abc")).toBe(true);
    expect("error" in parseQuantityList("0")).toBe(true);
    expect("error" in parseQuantityList("2,5x")).toBe(true);
  });

  it("khổ cuộn phổ biến gõ bằng cm: chấm phẩy hoặc dấu cách ngăn cách, dấu phẩy là phần lẻ", () => {
    expect(parseWidthList("45; 67")).toEqual({ ok: true, valuesMm: [450, 670] });
    expect(parseWidthList("45, 67")).toEqual({ ok: true, valuesMm: [450, 670] }); // phẩy rồi cách vẫn là hai khổ
    expect(parseWidthList("45,5 67 100 45,5")).toEqual({ ok: true, valuesMm: [455, 670, 1000] }); // bỏ trùng, giữ thứ tự gõ
    expect(parseWidthList("")).toEqual({ ok: true, valuesMm: [] });
    expect("error" in parseWidthList("45; abc")).toBe(true);
    expect("error" in parseWidthList("0")).toBe(true);
  });

  it("giờ làm: đọc nhiều cách gõ", () => {
    expect(clockToMinute("8:00")).toBe(480);
    expect(clockToMinute("17h30")).toBe(1050);
    expect(clockToMinute("8")).toBe(480);
    expect(clockToMinute("")).toBeNull();
    expect(clockToMinute("25:00")).toBe("invalid");
    expect(clockToMinute("8:75")).toBe("invalid");
    expect(clockToMinute("sáng")).toBe("invalid");
  });

  describe("checkTierRows (lỗi đúng dòng)", () => {
    const t = (fromQty: string, toQty: string, pct: string) => ({ fromQty, toQty, pct });
    it("bảng hợp lệ, % âm là giảm giá", () => {
      const r = checkTierRows(full.tiers);
      expect(r.ok).toBe(true);
      expect(r.tiers).toEqual([
        { fromQty: 100, toQty: 499, pct: -3 },
        { fromQty: 1000, toQty: null, pct: -10 },
      ]);
    });
    it("được để hở giữa các bậc (số lượng ở khoảng hở không điều chỉnh)", () => {
      expect(checkTierRows([t("1", "40", "5"), t("50", "99", "0")]).ok).toBe(true);
    });
    it("dòng trống hoàn toàn bị bỏ qua", () => {
      const r = checkTierRows([t("1", "", "-5"), t("", "", "")]);
      expect(r.ok).toBe(true);
      expect(r.tiers).toHaveLength(1);
    });
    it("nhập sai từng ô", () => {
      expect(checkTierRows([t("", "10", "5")]).rowErrors[0]).toMatch(/Từ SL/);
      expect(checkTierRows([t("0", "10", "5")]).rowErrors[0]).toMatch(/Từ SL/);
      expect(checkTierRows([t("1", "x", "5")]).rowErrors[0]).toMatch(/Đến SL/);
      expect(checkTierRows([t("10", "5", "5")]).rowErrors[0]).toMatch(/lớn hơn hoặc bằng/);
      expect(checkTierRows([t("1", "10", "")]).rowErrors[0]).toMatch(/Chưa nhập % điều chỉnh/);
      expect(checkTierRows([t("1", "10", "abc")]).rowErrors[0]).toMatch(/không phải số/);
      expect(checkTierRows([t("1", "10", "-100")]).rowErrors[0]).toMatch(/lớn hơn -100/);
      expect(checkTierRows([t("1", "10", "1001")]).rowErrors[0]).toMatch(/không quá 1000/);
    });
    it("chồng bậc: báo ở dòng chồng", () => {
      const r = checkTierRows([t("1", "50", "0"), t("40", "99", "-5")]);
      expect(r.ok).toBe(false);
      expect(r.rowErrors[0]).toBeNull();
      expect(r.rowErrors[1]).toMatch(/Chồng/);
    });
    it("chỉ dòng cuối được để trống Đến SL", () => {
      const r = checkTierRows([t("1", "", "0"), t("50", "", "-5")]);
      expect(r.ok).toBe(false);
      expect(r.rowErrors[0]).toMatch(/dòng cuối/);
      expect(r.rowErrors[1]).toBeNull();
    });
  });

  describe("settingsRawToInput", () => {
    it("xóa trống mọi ô vẫn hợp lệ: các mục có mặc định quay về mặc định (null)", () => {
      const blank: SettingsRaw = { ...defaults, defaultGapMm: "", defaultEdgeMarginMm: "", commonWidthsCm: "", sizeClassMaxCm: "", priceTolerancePct: "", measureDeadlineMinutes: "", machineWorkWidthCm: "", machineWorkHeightCm: "", workStart: "", workEnd: "" };
      const r = settingsRawToInput(blank);
      expect(r).toEqual({
        ok: true,
        input: {
          defaultGapMm: null,
          defaultEdgeMarginMm: null,
          lastSheetPolicy: null,
          adjustTiers: [],
          displayQuantities: [],
          roundTo: null,
          sizeClassMaxMm: null,
          priceTolerancePct: null,
          measureDeadlineMinutes: null,
          machineWorkWidthMm: null,
          machineWorkHeightMm: null,
          workStartMinute: null,
          workEndMinute: null,
          workDays: [1, 2, 3, 4, 5, 6],
          commonRollWidthsMm: null,
        },
      });
    });
    it("kích thước gõ bằng cm, lưu bằng mm", () => {
      const r = settingsRawToInput({ ...full, commonWidthsCm: "45; 67; 100", sizeClassMaxCm: "12", machineWorkWidthCm: "60", machineWorkHeightCm: "90" });
      if (!("ok" in r)) throw new Error(r.error);
      expect(r.input).toMatchObject({ commonRollWidthsMm: [450, 670, 1000], sizeClassMaxMm: 120, machineWorkWidthMm: 600, machineWorkHeightMm: 900 });
    });
    it("form đầy đủ", () => {
      const r = settingsRawToInput(full);
      if (!("ok" in r)) throw new Error(r.error);
      expect(r.input).toMatchObject({
        defaultGapMm: 3,
        defaultEdgeMarginMm: 5,
        lastSheetPolicy: "PRO_RATA",
        adjustTiers: [
          { fromQty: 100, toQty: 499, pct: -3 },
          { fromQty: 1000, toQty: null, pct: -10 },
        ],
        displayQuantities: [50, 100, 200, 500, 1000],
        roundTo: 100,
        priceTolerancePct: 10,
        workStartMinute: 480,
        workEndMinute: 1050,
        commonRollWidthsMm: [450, 670],
        sizeClassMaxMm: 100,
        machineWorkWidthMm: 500,
      });
    });
    it("lỗi bậc điều chỉnh trả kèm lỗi từng dòng", () => {
      const r = settingsRawToInput({ ...full, tiers: [full.tiers[0], { fromQty: "200", toQty: "900", pct: "-5" }] });
      expect("error" in r).toBe(true);
      if ("error" in r) {
        expect(r.error).toMatch(/dòng 2/);
        expect(r.tierErrors?.[0]).toBeNull();
        expect(r.tierErrors?.[1]).toMatch(/Chồng/);
      }
    });
    it("lỗi từng ô", () => {
      expect("error" in settingsRawToInput({ ...full, defaultGapMm: "-1" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, roundTo: "0,5" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, quantities: "50, x" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, sizeClassMaxCm: "0" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, commonWidthsCm: "45; x" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, priceTolerancePct: "150" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, workStart: "18:00", workEnd: "8:00" })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, workDays: [] })).toBe(true);
      expect("error" in settingsRawToInput({ ...full, lastSheetPolicy: "KHAC" as never })).toBe(true);
    });
  });
});

/* ---------- Vật liệu: dạng, khổ cuộn, hao hụt, công đoạn ---------- */

describe("pricing-form: vật liệu", () => {
  const roll: PricingRaw = { stockForm: "ROLL", wastePct: "5", processMode: "CUT", widths: [{ widthCm: "67", pricePerMeter: "150.000" }, { widthCm: "45", pricePerMeter: "100.000" }] };

  it("vật liệu cuộn: khổ gõ bằng cm (45, 67), lưu mm, kèm giá 1 mét", () => {
    expect(pricingRawToInput(roll)).toEqual({
      ok: true,
      input: { stockForm: "ROLL", wastePct: 5, processes: ["CUT"], rollWidths: [{ widthMm: 670, pricePerMeter: 150000 }, { widthMm: 450, pricePerMeter: 100000 }] },
    });
  });
  it("khổ chưa có giá vẫn lưu được (bộ tính giá sẽ báo thiếu); dòng trống bị bỏ", () => {
    const r = pricingRawToInput({ ...roll, widths: [{ widthCm: "45", pricePerMeter: "" }, { widthCm: "", pricePerMeter: "" }] });
    expect("ok" in r && r.input.rollWidths).toEqual([{ widthMm: 450, pricePerMeter: null }]);
    const half = pricingRawToInput({ ...roll, widths: [{ widthCm: "45,5", pricePerMeter: "90.000" }] });
    expect("ok" in half && half.input.rollWidths).toEqual([{ widthMm: 455, pricePerMeter: 90000 }]);
  });
  it("chế độ công đoạn", () => {
    const of = (processMode: PricingRaw["processMode"]) => {
      const r = pricingRawToInput({ ...roll, processMode });
      return "ok" in r ? r.input.processes : "lỗi";
    };
    expect(of("AUTO")).toBeNull(); // theo công nghệ của chất liệu
    expect(of("ENGRAVE_CUT")).toEqual(["ENGRAVE", "CUT"]);
    expect(of("NONE")).toEqual([]);
    expect([processMode(null), processMode([]), processMode(["CUT"]), processMode(["CUT", "ENGRAVE"]), processMode(["ENGRAVE"])]).toEqual(["AUTO", "NONE", "CUT", "ENGRAVE_CUT", "ENGRAVE"]);
  });
  it("báo lỗi rõ", () => {
    expect(pricingRawToInput({ ...roll, wastePct: "abc" })).toEqual({ error: "Hao hụt (%) không phải số hợp lệ." });
    expect("error" in pricingRawToInput({ ...roll, wastePct: "-1" })).toBe(true);
    expect(pricingRawToInput({ ...roll, widths: [{ widthCm: "", pricePerMeter: "100.000" }] })).toEqual({ error: "Khổ thứ 1: chưa nhập khổ (cm)." });
    expect(pricingRawToInput({ ...roll, widths: [{ widthCm: "45", pricePerMeter: "x" }] })).toEqual({ error: "Khổ 45 cm: giá 1 mét không phải số hợp lệ." });
    expect("error" in pricingRawToInput({ ...roll, widths: [{ widthCm: "45", pricePerMeter: "0" }] })).toBe(true);
    expect("error" in pricingRawToInput({ ...roll, widths: [{ widthCm: "0", pricePerMeter: "1" }] })).toBe(true);
    expect(pricingRawToInput({ ...roll, widths: [{ widthCm: "45", pricePerMeter: "1" }, { widthCm: "45", pricePerMeter: "2" }] })).toEqual({ error: "Khổ 45 cm bị nhập hai lần." });
  });
  it("giá trị đang lưu → ô nhập và ngược lại", () => {
    const raw = pricingToRaw({ form: "ROLL", wastePct: null, processesSet: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: null }] });
    expect(raw).toEqual({ stockForm: "ROLL", wastePct: "", processMode: "AUTO", widths: [{ widthCm: "45", pricePerMeter: "100.000" }, { widthCm: "67", pricePerMeter: "" }] });
    expect(pricingRawToInput(raw)).toEqual({ ok: true, input: { stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: null }] } });
  });
  it("tóm tắt để hiện trong bảng", () => {
    expect(rollSummary([])).toBe("Chưa có khổ nào");
    expect(rollSummary([{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: null }])).toBe("45 cm: 100.000 đ/m · 67 cm: chưa có giá");
    expect([processesText(null), processesText([]), processesText(["CUT"]), processesText(["ENGRAVE", "CUT"])]).toEqual(["chưa rõ", "không có công đoạn máy", "cắt", "khắc + cắt"]);
  });
});

describe("pricing-form: nhập giá 1 mét ngay trên bảng vật liệu", () => {
  const common = [450, 670];

  it("vật liệu chưa có khổ nào: hiện các khổ phổ biến; chỉ khổ đã gõ giá mới được lưu", () => {
    const shown = inlineWidths([], common);
    expect(shown).toEqual({ explicit: false, widths: [{ widthMm: 450, pricePerMeter: null }, { widthMm: 670, pricePerMeter: null }] });
    expect(inlinePriceText(shown.widths)).toEqual({ "450": "", "670": "" });
    expect(inlineWidthRows(shown, { "450": "100.000", "670": "" })).toEqual([{ widthCm: "45", pricePerMeter: "100.000" }]);
    expect(inlineWidthRows(shown, { "450": "", "670": "" })).toEqual([]);
    expect(commonWidthRows(common)).toEqual([{ widthCm: "45", pricePerMeter: "" }, { widthCm: "67", pricePerMeter: "" }]);
  });

  it("vật liệu đã có khổ riêng: giữ đủ các khổ, xóa trống ô giá nghĩa là chưa có giá", () => {
    const shown = inlineWidths([{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 1000, pricePerMeter: null }], common);
    expect(shown.explicit).toBe(true);
    expect(inlinePriceText(shown.widths)).toEqual({ "450": "100.000", "1000": "" });
    expect(inlineWidthRows(shown, { "450": "", "1000": "250.000" })).toEqual([{ widthCm: "45", pricePerMeter: "" }, { widthCm: "100", pricePerMeter: "250.000" }]);
  });

  it("đi một vòng: giá gõ trên bảng thành dữ liệu lưu được", () => {
    const shown = inlineWidths([], common);
    const r = pricingRawToInput({ stockForm: "ROLL", wastePct: "", processMode: "AUTO", widths: inlineWidthRows(shown, { "450": "100000", "670": "150.000" }) });
    expect(r).toEqual({ ok: true, input: { stockForm: "ROLL", wastePct: null, processes: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: 150000 }] } });
  });
});

describe("pricing-form: đơn giá phút và bảng mức phức tạp", () => {
  it("đơn giá phút đi một vòng", () => {
    const raw = ratesToRaw(STARTER_MINUTE_RATES);
    expect(raw).toEqual({ "ENGRAVE:LOGO": "45.000", "ENGRAVE:HINH_TO": "40.000", "CUT:LOGO": "190.000", "CUT:HINH_TO": "95.000" });
    const back = ratesRawToInput(raw);
    if (!("ok" in back)) throw new Error(back.error);
    expect(back.input).toHaveLength(4);
    expect(back.input.find((r) => r.process === "CUT" && r.sizeClass === "LOGO")?.pricePerMinute).toBe(190000);
  });
  it("ô trống là chưa có; số sai báo đúng ô", () => {
    const back = ratesRawToInput({ "CUT:LOGO": "" });
    expect("ok" in back && back.input.every((r) => r.pricePerMinute === null)).toBe(true);
    const bad = ratesRawToInput({ "CUT:LOGO": "abc" });
    expect("error" in bad && bad.error).toMatch(/Cắt laser, Logo/);
    expect("error" in ratesRawToInput({ "CUT:LOGO": "0" })).toBe(true);
  });
  it("bảng mức phức tạp: nhóm hình to để trống nghĩa là phải đo", () => {
    const raw = complexityToRaw(starterComplexityTable());
    expect(raw["CUT:LOGO:DON_GIAN"]).toBe("0,5");
    expect(raw["CUT:LOGO:RAT_PHUC_TAP"]).toBe("4");
    expect(raw["CUT:HINH_TO:VUA"]).toBe("");
    const back = complexityRawToInput(raw);
    if (!("ok" in back)) throw new Error(back.error);
    expect(back.input).toHaveLength(16);
    expect(back.input.find((r) => r.process === "ENGRAVE" && r.sizeClass === "LOGO" && r.level === "PHUC_TAP")?.secondsPerPiece).toBe(2);
    expect(back.input.filter((r) => r.sizeClass === "HINH_TO").every((r) => r.secondsPerPiece === null)).toBe(true);
    const bad = complexityRawToInput({ ...raw, "CUT:LOGO:VUA": "-1" });
    expect("error" in bad).toBe(true);
  });
});

/* ---------- Số đo thời gian máy ---------- */

describe("time-form", () => {
  it("tổng giây và số cái của từng công đoạn", () => {
    expect(measureRowsToEntries([{ process: "CUT", totalSeconds: "8,4", pieces: "10" }])).toEqual({ ok: true, entries: [{ process: "CUT", totalSeconds: 8.4, pieces: 10 }] });
  });
  it("công đoạn để trống cả hai ô thì bỏ qua; trống hết thì báo", () => {
    const r = measureRowsToEntries([
      { process: "ENGRAVE", totalSeconds: "", pieces: "" },
      { process: "CUT", totalSeconds: "60", pieces: "10" },
    ]);
    expect("ok" in r && r.entries.map((e) => e.process)).toEqual(["CUT"]);
    expect(measureRowsToEntries([{ process: "CUT", totalSeconds: "", pieces: "" }])).toEqual({ error: "Chưa nhập số đo của công đoạn nào." });
    expect("error" in measureRowsToEntries([{ process: "CUT", totalSeconds: "", pieces: "" }], { requireAll: true })).toBe(true);
  });
  it("chặn số vô lý, nói rõ công đoạn nào", () => {
    const bad = (totalSeconds: string, pieces: string) => measureRowsToEntries([{ process: "CUT", totalSeconds, pieces }]);
    expect(bad("8,4", "0")).toEqual({ error: "Cắt laser: số cái phải là số nguyên lớn hơn 0." });
    expect("error" in bad("8,4", "2,5")).toBe(true);
    expect(bad("0", "10")).toEqual({ error: "Cắt laser: tổng số giây phải lớn hơn 0." });
    expect("error" in bad("abc", "10")).toBe(true);
    expect(bad("8,4", "")).toEqual({ error: "Cắt laser: chưa nhập số cái." });
    expect("error" in measureRowsToEntries([{ process: "LA", totalSeconds: "1", pieces: "1" }])).toBe(true);
    const twice = measureRowsToEntries([{ process: "CUT", totalSeconds: "1", pieces: "1" }, { process: "CUT", totalSeconds: "2", pieces: "1" }]);
    expect("error" in twice && twice.error).toMatch(/nhập hai lần/);
  });
  it("xem trước giây mỗi cái", () => {
    expect(previewSecPerPiece("8,4", "10")).toBe(0.84);
    expect(previewSecPerPiece("60", "10")).toBe(6);
    expect(previewSecPerPiece("", "10")).toBeNull();
    expect(previewSecPerPiece("8,4", "0")).toBeNull();
  });
  it("mẫu đo không gắn báo giá: kích thước nhập bằng cm", () => {
    const ok = { ...emptySampleRaw(), description: "Logo ABC", widthCm: "5", heightCm: "4,8", totalSeconds: "8,4" };
    expect(sampleRawToInput(ok)).toEqual({ ok: true, input: { description: "Logo ABC", process: "CUT", widthMm: 50, heightMm: 48, complexity: "VUA", totalSeconds: 8.4, pieces: 10, source: "QUICK" } });
    expect("error" in sampleRawToInput({ ...ok, description: " " })).toBe(true);
    expect("error" in sampleRawToInput({ ...ok, widthCm: "0" })).toBe(true);
    expect("error" in sampleRawToInput({ ...ok, heightCm: "" })).toBe(true);
    expect("error" in sampleRawToInput({ ...ok, complexity: "KHAC" })).toBe(true);
    expect("error" in sampleRawToInput({ ...ok, pieces: "0" })).toBe(true);
  });
});

/* ---------- Hiệu chỉnh ---------- */

describe("calibration-form", () => {
  it("làm tròn đề xuất 4 chữ số có nghĩa", () => {
    expect(roundSuggestion(36.28471)).toBe(36.28);
    expect(roundSuggestion(0.0123456)).toBe(0.01235);
    expect(roundSuggestion(1234.5678)).toBe(1235);
  });
  it("gộp: chỉ trường được chọn bị đổi, trường khác giữ nguyên", () => {
    const current = { cutSpeedMmPerSec: 10, engraveSpeedMm2PerSec: 5, setupMinutesPerJob: 8, machineCostPerHour: 300000, laborCostPerHour: 60000 };
    const merged = mergeCalibration(current, { cutSpeedMmPerSec: 20 });
    expect(merged.cutSpeedMmPerSec).toBe(20);
    expect(merged.engraveSpeedMm2PerSec).toBe(5);
    expect(merged.setupMinutesPerJob).toBe(8);
    expect(merged.machineCostPerHour).toBe(300000);
    expect(merged.laborCostPerHour).toBe(60000);
    expect(merged.sheetChangeMinutes).toBeNull();
    expect(merged.consumableCostPerM2).toBeNull();
    expect(Object.keys(merged).sort()).toEqual(Object.keys(machineProfileSchema.shape).sort());
  });
  it("chưa có dòng máy thì chỉ các trường được chọn có giá trị", () => {
    const merged = mergeCalibration(null, { setupMinutesPerJob: 7.5 });
    expect(Object.entries(merged).filter(([, v]) => v !== null)).toEqual([["setupMinutesPerJob", 7.5]]);
    expect(machineProfileSchema.safeParse(merged).success).toBe(true);
  });
  it("khóa hợp lệ", () => {
    expect(CALIBRATION_KEYS.every(isCalibrationKey)).toBe(true);
    expect(isCalibrationKey("machineCostPerHour")).toBe(false);
    expect(isCalibrationKey(undefined)).toBe(false);
  });
});
