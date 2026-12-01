import { describe, expect, it } from "vitest";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "@/lib/quoting/config";
import type { MachineParams, MaterialStock, QuoteConfig } from "@/lib/quoting/types";
import { changeLine, formatChangeLog } from "./history-format";
import { configChecks, machineMissing, machineState, materialMissing, missingKind, rateChecks } from "./status";

/* ---------- Lịch sử thay đổi ---------- */

describe("formatChangeLog", () => {
  it("tấm vật liệu: kích thước hiện bằng cm, giá bằng đồng", () => {
    const out = formatChangeLog("MATERIAL_STOCK", { stockWidthMm: 600, stockPrice: 100000 }, { stockWidthMm: 610, stockPrice: 120000 });
    expect(out).toEqual([
      { field: "stockWidthMm", label: "Rộng tấm", before: "60 cm", after: "61 cm" },
      { field: "stockPrice", label: "Giá một tấm", before: "100.000 đ", after: "120.000 đ" },
    ]);
  });
  it("giá trị trống hiện Chưa có dữ liệu; công tắc hiện Có/Không", () => {
    const out = formatChangeLog("MATERIAL_STOCK", { edgeMarginMm: null, gapMm: 3, allowRotate: true }, { edgeMarginMm: 5, gapMm: null, allowRotate: false });
    expect(out.map((c) => [c.label, c.before, c.after])).toEqual([
      ["Lề tấm", "Chưa có dữ liệu", "5 mm"],
      ["Khoảng cách giữa logo", "3 mm", "Chưa có dữ liệu"],
      ["Cho xoay logo", "Có", "Không"],
    ]);
  });
  it("trường chưa có trong before (lần đầu) được coi là trống", () => {
    const out = formatChangeLog("MATERIAL_STOCK", null, { stockPrice: 50000 });
    expect(out).toEqual([{ field: "stockPrice", label: "Giá một tấm", before: "Chưa có dữ liệu", after: "50.000 đ" }]);
  });
  it("thông số máy có đơn vị đúng", () => {
    const out = formatChangeLog(
      "MACHINE_PROFILE",
      { cutSpeedMmPerSec: 20, engraveSpeedMm2PerSec: null, setupMinutesPerJob: 10, laborSecondsPerPiece: 30, machineCostPerHour: 300000 },
      { cutSpeedMmPerSec: 22.5, engraveSpeedMm2PerSec: 80, setupMinutesPerJob: 12, laborSecondsPerPiece: 45, machineCostPerHour: 350000 },
    );
    expect(out.map((c) => `${c.label}: ${c.before} → ${c.after}`)).toEqual([
      "Tốc độ cắt: 20 mm/giây → 22,5 mm/giây",
      "Tốc độ khắc: Chưa có dữ liệu → 80 mm2/giây",
      "Thời gian cài đặt mỗi đơn: 10 phút → 12 phút",
      "Công mỗi sản phẩm: 30 giây → 45 giây",
      "Chi phí máy mỗi giờ: 300.000 đ → 350.000 đ",
    ]);
  });
  it("tạo dòng thông số máy mới", () => {
    const out = formatChangeLog("MACHINE_PROFILE", {}, { tao_moi: true });
    expect(out).toHaveLength(1);
    expect(out[0].before).toBe("");
    expect(changeLine(out[0])).toMatch(/Tạo dòng thông số mới/);
  });
  it("cấu hình giá: bậc lãi, chính sách, mốc số lượng, làm tròn", () => {
    const out = formatChangeLog(
      "QUOTE_SETTINGS",
      { lastSheetPolicy: null, marginTiers: [], displayQuantities: [], roundTo: null, defaultGapMm: null },
      {
        lastSheetPolicy: "PRO_RATA",
        marginTiers: [
          { fromQty: 1, toQty: 49, markupPct: 40 },
          { fromQty: 50, toQty: null, markupPct: 30.5 },
        ],
        displayQuantities: [50, 100, 1000],
        roundTo: 100,
        defaultGapMm: 3,
      },
    );
    const by = Object.fromEntries(out.map((c) => [c.field, c]));
    expect(by.lastSheetPolicy.after).toBe("Tính theo phần dùng của tấm cuối");
    expect(by.lastSheetPolicy.before).toBe("Chưa có dữ liệu");
    expect(by.marginTiers.label).toBe("Bảng lãi cộng thêm trên giá vốn");
    expect(by.marginTiers.before).toBe("Chưa có dữ liệu");
    expect(by.marginTiers.after).toBe("1 đến 49: 40%; từ 50: 30,5%");
    expect(by.displayQuantities.after).toBe("50, 100, 1.000");
    expect(by.roundTo.after).toBe("100 đ");
    expect(by.defaultGapMm.after).toBe("3 mm");
  });
  it("% khắc: tách từng mức khác nhau", () => {
    const out = formatChangeLog("QUOTE_SETTINGS", { engraveLevels: { IT: 10, VUA: null, NHIEU: 50 } }, { engraveLevels: { IT: 15, VUA: null, NHIEU: 50 } });
    expect(out).toEqual([{ field: "engraveLevels.IT", label: "Khắc ít: % diện tích khắc", before: "10% diện tích logo", after: "15% diện tích logo" }]);
  });
  it("lần đầu lưu: cụm % khắc từ rỗng sang toàn null thì không có dòng thừa", () => {
    expect(formatChangeLog("QUOTE_SETTINGS", { engraveLevels: {} }, { engraveLevels: { IT: null, VUA: null, NHIEU: null } })).toEqual([]);
  });
  it("vật liệu: dạng, hao hụt, công đoạn, khổ cuộn", () => {
    const out = formatChangeLog(
      "MATERIAL_STOCK",
      { stockForm: "SHEET", wastePct: null, processes: null, rollWidths: [] },
      { stockForm: "ROLL", wastePct: 5, processes: "CUT", rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: null }] },
    );
    expect(out.map((c) => `${c.label}: ${c.before} → ${c.after}`)).toEqual([
      "Dạng vật liệu: Tấm → Cuộn",
      "Hao hụt vật liệu: Chưa có dữ liệu → 5 %",
      "Công đoạn: Theo công nghệ của chất liệu → Cắt laser",
      "Khổ cuộn và giá 1 mét: Chưa có khổ nào → 45 cm: 100.000 đ/m; 67 cm: chưa có giá",
    ]);
    expect(formatChangeLog("MATERIAL_STOCK", { processes: "ENGRAVE,CUT" }, { processes: "" })[0]).toMatchObject({ before: "Khắc laser + Cắt laser", after: "Không có công đoạn máy" });
  });
  it("đơn giá phút và bảng mức phức tạp", () => {
    expect(formatChangeLog("MINUTE_RATE", { pricePerMinute: 190000 }, { pricePerMinute: 200000 })).toEqual([{ field: "pricePerMinute", label: "Đơn giá 1 phút", before: "190.000 đ/phút", after: "200.000 đ/phút" }]);
    expect(formatChangeLog("COMPLEXITY_TIME", { secondsPerPiece: null }, { secondsPerPiece: 0.84 })).toEqual([{ field: "secondsPerPiece", label: "Giây mỗi cái", before: "Trống (phải đo)", after: "0,84 giây" }]);
  });
  it("cấu hình mới: % điều chỉnh, dung sai, giờ làm", () => {
    const out = formatChangeLog("QUOTE_SETTINGS", { adjustTiers: [], priceTolerancePct: null, workStartMinute: null, workDays: null }, { adjustTiers: [{ fromQty: 1000, toQty: null, pct: -10 }], priceTolerancePct: 15, workStartMinute: 450, workDays: [1, 2, 3, 4, 5] });
    expect(out.map((c) => `${c.label}: ${c.before} → ${c.after}`)).toEqual([
      "% điều chỉnh theo số lượng: Không điều chỉnh → từ 1.000: -10%",
      "Dung sai giữ giá: Mặc định → 15 %",
      "Giờ bắt đầu làm: Mặc định → 7:30",
      "Ngày làm việc: Mặc định → T2 T3 T4 T5 T6",
    ]);
    // kích thước lưu mm, hiện cm
    const size = formatChangeLog("QUOTE_SETTINGS", { commonRollWidthsMm: null, sizeClassMaxMm: null, machineWorkWidthMm: 500 }, { commonRollWidthsMm: [450, 670, 1000], sizeClassMaxMm: 120, machineWorkWidthMm: 600 });
    expect(size.map((c) => `${c.label}: ${c.before} → ${c.after}`)).toEqual(["Khổ cuộn phổ biến: Mặc định → 45 cm, 67 cm, 100 cm", "Ngưỡng logo: Mặc định → 12 cm", "Bề ngang vùng làm việc của máy: 50 cm → 60 cm"]);
  });
  it("trường lạ vẫn hiện (không mất thông tin)", () => {
    const out = formatChangeLog("MATERIAL_STOCK", { foo: 1 }, { foo: 2 });
    expect(out).toEqual([{ field: "foo", label: "foo", before: "1", after: "2" }]);
  });
  it("dữ liệu hỏng không làm vỡ", () => {
    expect(formatChangeLog("MATERIAL_STOCK", "x", null)).toEqual([]);
    expect(formatChangeLog("KHAC", { a: 1 }, { a: 2 })).toHaveLength(1);
  });
  it("changeLine", () => {
    expect(changeLine({ field: "a", label: "Rộng tấm", before: "60 cm", after: "61 cm" })).toBe("Rộng tấm: 60 cm → 61 cm");
  });
});

/* ---------- Tình trạng thông số ---------- */

const sheet: MaterialStock = { form: "SHEET", stockWidthMm: 600, stockHeightMm: 400, stockPrice: 100000, rollWidths: [], edgeMarginMm: 5, gapMm: 3, allowRotate: true, wastePct: null, processes: ["ENGRAVE", "CUT"], technique: "khac-laser" };
const roll: MaterialStock = { ...sheet, form: "ROLL", stockWidthMm: null, stockHeightMm: null, stockPrice: null, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }], processes: ["CUT"], technique: "cat-laser" };
const fullMachine: MachineParams = {
  cutSpeedMmPerSec: 20,
  engraveSpeedMm2PerSec: 80,
  setupMinutesPerJob: 10,
  sheetChangeMinutes: 2,
  machineCostPerHour: 300000,
  laborSecondsPerPiece: 30,
  laborCostPerHour: 60000,
  consumableCostPerM2: null,
};
const emptyConfig: QuoteConfig = parseQuoteConfig(null);
const fullConfig: QuoteConfig = { ...emptyConfig, lastSheetPolicy: "WHOLE_SHEET", quantities: [50, 100], roundTo: 100, adjustTiers: [{ fromQty: 1000, toQty: null, pct: -10 }] };

describe("materialMissing", () => {
  it("đủ thì không thiếu gì (tấm và cuộn)", () => {
    expect(materialMissing(sheet, fullConfig)).toEqual([]);
    expect(materialMissing(roll, emptyConfig)).toEqual([]);
  });
  it("tấm trống: thiếu rộng, cao, giá tấm; lề và khe đã có mặc định nên không thiếu", () => {
    const m = materialMissing({ ...sheet, stockWidthMm: null, stockHeightMm: null, stockPrice: null, edgeMarginMm: null, gapMm: null }, emptyConfig);
    expect(m.map((x) => x.code)).toEqual(["stockWidthMm", "stockHeightMm", "stockPrice"]);
    expect(m.every((x) => x.scope === "material")).toBe(true);
  });
  it("cuộn: chưa có khổ, hoặc khổ chưa có giá", () => {
    expect(materialMissing({ ...roll, rollWidths: [] }, emptyConfig).map((x) => x.code)).toEqual(["rollWidths"]);
    const m = materialMissing({ ...roll, rollWidths: [{ widthMm: 450, pricePerMeter: 100000 }, { widthMm: 670, pricePerMeter: null }] }, emptyConfig);
    expect(m.map((x) => x.code)).toEqual(["rollPrice:670"]);
    expect(missingKind(m[0].code)).toBe("rollPrice");
  });
  it("chưa xác định được công đoạn thì báo thiếu", () => {
    expect(materialMissing({ ...roll, processes: null }, emptyConfig).map((x) => x.code)).toEqual(["processes"]);
  });
  it("không báo cấu hình hay đơn giá phút là thiếu của vật liệu", () => {
    expect(materialMissing(sheet, emptyConfig)).toEqual([]);
  });
});

describe("machineMissing và machineState (không còn ảnh hưởng giá)", () => {
  it("chưa có dòng máy: none", () => {
    const m = machineMissing("khac-laser", null);
    expect(m.map((x) => x.code)).toEqual(["machine"]);
    expect(machineState(m)).toBe("none");
  });
  it("đủ: ok", () => {
    expect(machineMissing("khac-laser", fullMachine)).toEqual([]);
    expect(machineState([])).toBe("ok");
  });
  it("chỉ thiếu tốc độ khắc: partial", () => {
    const m = machineMissing("khac-laser", { ...fullMachine, engraveSpeedMm2PerSec: null });
    expect(m.map((x) => x.code)).toEqual(["engraveSpeedMm2PerSec"]);
    expect(machineState(m)).toBe("partial");
  });
  it("còn ô trống khác: missing; vật tư theo m2 là tùy chọn", () => {
    const m = machineMissing("khac-laser", { ...fullMachine, cutSpeedMmPerSec: null, laborCostPerHour: null });
    expect(m.map((x) => x.code)).toEqual(["cutSpeedMmPerSec", "laborCostPerHour"]);
    expect(machineState(m)).toBe("missing");
    expect(machineMissing("khac-laser", { ...fullMachine, consumableCostPerM2: null })).toEqual([]);
  });
});

describe("configChecks", () => {
  it("cấu hình trống: chỉ thiếu làm tròn, mốc số lượng, và chính sách tấm cuối khi có vật liệu tấm", () => {
    const c = configChecks(emptyConfig, 3);
    expect(c.filter((x) => x.state === "missing").map((x) => x.code)).toEqual(["roundTo", "quantities", "lastSheetPolicy"]);
    expect(c.find((x) => x.code === "lastSheetPolicy")?.detail).toMatch(/3 vật liệu dạng tấm/);
    expect(c.find((x) => x.code === "margins")?.detail).toBe("Lề 5 mm, khe 5 mm");
    expect(c.find((x) => x.code === "sizeClass")?.detail).toBe("Cả hai cạnh không quá 10 cm là logo, lớn hơn là hình to");
    expect(c.find((x) => x.code === "machineArea")?.detail).toBe("50 x 50 cm (khổ cuộn rộng hơn thì cảnh báo)");
    expect(c.find((x) => x.code === "commonWidths")?.detail).toBe("45 cm, 67 cm");
    expect(c.find((x) => x.code === "deadline")?.detail).toMatch(/30 phút trong giờ làm \(8:00 đến 17:30, T2 T3 T4 T5 T6 T7\)/);
  });
  it("chỉ có vật liệu cuộn thì không cần chính sách tấm cuối", () => {
    expect(configChecks(emptyConfig, 0).find((x) => x.code === "lastSheetPolicy")?.state).toBe("ok");
  });
  it("cấu hình đủ", () => {
    const c = configChecks(fullConfig, 5);
    expect(c.every((x) => x.state === "ok")).toBe(true);
    expect(c.find((x) => x.code === "quantities")?.detail).toBe("50, 100");
    expect(c.find((x) => x.code === "adjustTiers")?.detail).toBe("1 bậc");
    expect(configChecks(emptyConfig, 0).find((x) => x.code === "adjustTiers")?.detail).toBe("Không điều chỉnh (0%)");
  });
});

describe("rateChecks", () => {
  it("số khởi điểm của xưởng: đủ đơn giá phút, nhóm hình to để trống (luôn đo) không bị coi là thiếu", () => {
    const c = rateChecks(STARTER_MINUTE_RATES, starterComplexityTable(), ["CUT"]);
    expect(c.map((x) => [x.code, x.state])).toEqual([
      ["rate:CUT:LOGO", "ok"],
      ["rate:CUT:HINH_TO", "ok"],
      ["table:CUT:LOGO", "ok"],
      ["table:CUT:HINH_TO", "ok"],
    ]);
    expect(c[0].detail).toBe("190.000 đ/phút");
    expect(c[3].detail).toMatch(/4\/4 mức để trống/);
  });
  it("thiếu đơn giá phút thì chặn; ô mức của nhóm logo để trống thì chỉ nhắc", () => {
    const c = rateChecks({ CUT: { LOGO: null, HINH_TO: 95000 } }, { CUT: { LOGO: { VUA: 1 } } }, ["CUT"]);
    expect(c.find((x) => x.code === "rate:CUT:LOGO")?.state).toBe("missing");
    expect(c.find((x) => x.code === "table:CUT:LOGO")).toMatchObject({ state: "warn", detail: expect.stringMatching(/3\/4 mức để trống/) });
  });
  it("chỉ kiểm tra công đoạn đang dùng", () => {
    expect(rateChecks({}, {}, [])).toEqual([]);
  });
});
