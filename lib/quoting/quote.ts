import { nest, type LogoContour, type NestingInput, type NestingResult } from "@/lib/nesting";
import { adjustFor } from "./config";
import { isPos, PricingError } from "./decimal";
import { findMissing } from "./missing";
import { priceLine, sheetMaterial } from "./price";
import { LOGO_NOT_FIT_ROLL, rollKey, rollLayouts, rollOptions, rollWidthText, type RollOptionCalc } from "./roll";
import { measureNeed, priceStatusOf, resolveProcessTime, sizeClassOf, type TimeHistoryEntry } from "./time";
import {
  QUOTE_DEFAULTS,
  type ComplexityLevel,
  type ComplexityTable,
  type LogoMeasure,
  type MaterialStock,
  type MinuteRates,
  type MissingParam,
  type PriceStatus,
  type Process,
  type ProcessTime,
  type QuoteConfig,
  type QuoteLineFull,
  type RollOption,
  type SizeClass,
  type StockForm,
} from "./types";

export type QuoteInput = {
  material: MaterialStock;
  config: QuoteConfig;
  rates: MinuteRates;
  complexityTable: ComplexityTable;
  logo: LogoMeasure;
  /** mã logo, để tìm lịch sử đo */
  logoId?: string | null;
  /** đường viền thật của logo (nếu có) để xếp so le trên tấm */
  contour?: LogoContour;
  complexity: ComplexityLevel;
  /** giây/cái đã đo cho chính báo giá này, theo công đoạn */
  measured?: Partial<Record<Process, number | null>>;
  /** các lần đo đã lưu (lọc theo logo trong hàm) */
  history?: readonly TimeHistoryEntry[];
  /** sale tự chọn khổ + hướng cho vật liệu cuộn (ví dụ hết cuộn khổ rẻ nhất); bỏ trống = tự chọn rẻ nhất cho từng mốc */
  rollChoice?: { widthMm: number; rotated: boolean } | null;
  /** các mốc số lượng; mặc định lấy từ cấu hình */
  quantities?: number[];
};

/** Thông số đã dùng lúc tính: lưu kèm báo giá để về sau biết giá này tính từ số nào, và để tính lại khi có số đo. */
export type ParamsSnapshot = {
  material: MaterialStock;
  config: QuoteConfig;
  rates: MinuteRates;
  complexityTable: ComplexityTable;
  edgeMarginMm: number;
  gapMm: number;
  wastePct: number;
};

export type QuoteComputation =
  | {
      ok: true;
      form: StockForm;
      sizeClass: SizeClass;
      complexity: ComplexityLevel;
      /** giây/cái, nguồn và đơn giá phút của từng công đoạn (chung cho mọi mốc số lượng) */
      processes: ProcessTime[];
      /** trạng thái giá chung: tạm tính, chốt hoặc chờ đo */
      status: Extract<PriceStatus, "TAM_TINH" | "CHOT" | "CHO_DO">;
      /** lưu báo giá thì tự tạo yêu cầu đo */
      needsMeasure: boolean;
      measureReason: string | null;
      /** kết quả xếp hình (chỉ có với vật liệu tấm) */
      nesting: NestingResult | null;
      /** số logo mỗi tấm (0 với cuộn) */
      perSheet: number;
      efficiencyPct: number;
      /** kích thước tấm đã dùng (null với cuộn) */
      stock: { widthMm: number; heightMm: number; edgeMarginMm: number; gapMm: number } | null;
      lines: QuoteLineFull[];
      params: ParamsSnapshot;
      warnings: string[];
    }
  | { ok: false; reason: "MISSING"; missing: MissingParam[] }
  | { ok: false; reason: "NESTING"; error: string; nesting?: NestingResult }
  | { ok: false; reason: "INVALID"; error: string };

const publicOption = (o: RollOptionCalc): RollOption => ({
  widthMm: o.widthMm,
  rotated: o.rotated,
  perRow: o.perRow,
  rowPitchMm: o.rowPitchMm,
  rows: o.rows,
  lengthMm: o.lengthMm,
  billableMm: o.billableMm,
  amount: o.amount,
  mmPerLogo: o.mmPerLogo,
  logosPerMeter: o.logosPerMeter,
  overMachineWidth: o.overMachineWidth,
});

/**
 * Tính báo giá: kiểm tra đầu vào và thông số, tính giá vật liệu (xếp logo lên tấm, hoặc chọn khổ cuộn), lấy thời gian máy
 * của từng công đoạn, rồi tính giá từng mốc số lượng. Thiếu thông số thì KHÔNG ra giá (trả về danh sách thiếu).
 * Có công đoạn chưa có thời gian thì trạng thái là "chờ đo": vật liệu vẫn tính, đơn giá để trống.
 */
export function computeQuote(input: QuoteInput): QuoteComputation {
  try {
    return compute(input);
  } catch (e) {
    if (e instanceof PricingError) return { ok: false, reason: "INVALID", error: e.message };
    throw e;
  }
}

function compute(input: QuoteInput): QuoteComputation {
  const { material: m, config, logo } = input;
  if (!isPos(logo.widthMm) || !isPos(logo.heightMm)) return { ok: false, reason: "INVALID", error: "Kích thước logo phải là số lớn hơn 0." };
  const requested = input.quantities ?? config.quantities;
  if (requested.some((q) => !Number.isInteger(q) || q < 1)) return { ok: false, reason: "INVALID", error: "Số lượng phải là số nguyên lớn hơn 0." };
  const quantities = [...new Set(requested)].sort((a, b) => a - b);

  const sizeClass = sizeClassOf(logo.widthMm, logo.heightMm, config.sizeClassMaxMm);
  const missing = findMissing({ material: m, config, rates: input.rates, sizeClass, quantities });
  if (missing.length > 0) return { ok: false, reason: "MISSING", missing };

  const edgeMarginMm = m.edgeMarginMm ?? config.defaultEdgeMarginMm;
  const gapMm = m.gapMm ?? config.defaultGapMm;
  const wastePct = m.wastePct ?? QUOTE_DEFAULTS.wastePct;
  const roundTo = config.roundTo as number;

  // Thời gian máy của từng công đoạn (không phụ thuộc số lượng)
  const processes: ProcessTime[] = (m.processes as Process[]).map((process) => {
    const t = resolveProcessTime({
      process,
      sizeClass,
      complexity: input.complexity,
      table: input.complexityTable,
      measured: input.measured,
      history: input.history,
      logoId: input.logoId,
      widthMm: logo.widthMm,
      heightMm: logo.heightMm,
    });
    return { process, secPerPiece: t.secPerPiece, source: t.source, minuteRate: input.rates[process]![sizeClass] as number };
  });
  const status = priceStatusOf(processes);
  const need = measureNeed(processes, sizeClass, input.complexity);
  const params: ParamsSnapshot = { material: m, config, rates: input.rates, complexityTable: input.complexityTable, edgeMarginMm, gapMm, wastePct };
  const warnings: string[] = [];

  const lineOf = (quantity: number, mat: { amountExact: string; amount: number; sheetsNeeded: number; roll: RollOption | null; rollOptions: RollOption[] }): QuoteLineFull => {
    const adjustPct = adjustFor(config.adjustTiers, quantity);
    const p = priceLine({ quantity, materialAmount: mat.amountExact, processes, adjustPct, roundTo });
    return {
      quantity,
      sheetsNeeded: mat.sheetsNeeded,
      roll: mat.roll,
      rollOptions: mat.rollOptions,
      materialAmount: mat.amount,
      processFees: p.processFees,
      machineSeconds: p.machineSeconds,
      machineFee: p.machineFee,
      subtotal: p.subtotal,
      adjustPct,
      unitPrice: p.unitPrice,
      totalPrice: p.totalPrice,
      status,
      exact: { materialAmount: mat.amountExact },
    };
  };

  const done = (extra: { form: StockForm; nesting: NestingResult | null; perSheet: number; efficiencyPct: number; stock: { widthMm: number; heightMm: number; edgeMarginMm: number; gapMm: number } | null; lines: QuoteLineFull[] }): QuoteComputation => ({
    ok: true,
    sizeClass,
    complexity: input.complexity,
    processes,
    status,
    needsMeasure: need.needed,
    measureReason: need.reason,
    params,
    warnings: [...new Set(warnings)],
    ...extra,
  });

  if (m.form === "ROLL") {
    const rollInput = {
      widths: m.rollWidths.map((w) => ({ widthMm: w.widthMm, pricePerMeter: w.pricePerMeter as number })),
      edgeMarginMm,
      gapMm,
      logoWidthMm: logo.widthMm,
      logoHeightMm: logo.heightMm,
      allowRotate: m.allowRotate,
      wastePct,
      machineWorkWidthMm: config.machineWorkWidthMm,
    };
    const layouts = rollLayouts(rollInput);
    if (layouts.length === 0) {
      const widest = Math.max(...m.rollWidths.map((w) => w.widthMm));
      return { ok: false, reason: "NESTING", error: `${LOGO_NOT_FIT_ROLL}: logo ${rollWidthText(logo.widthMm)} x ${rollWidthText(logo.heightMm)} không xếp được trên khổ ${rollWidthText(widest)} (lề ${edgeMarginMm} mm mỗi bên)${m.allowRotate ? ", kể cả khi xoay" : ", vật liệu này không cho xoay"}.` };
    }
    const choice = input.rollChoice ? rollKey(input.rollChoice) : null;
    if (choice && !layouts.some((l) => rollKey(l) === choice)) {
      return { ok: false, reason: "NESTING", error: `${LOGO_NOT_FIT_ROLL} đã chọn (khổ ${rollWidthText(input.rollChoice!.widthMm)}${input.rollChoice!.rotated ? ", xoay 90°" : ""}). Hãy chọn phương án khác.` };
    }
    const lines = quantities.map((quantity) => {
      const options = rollOptions(rollInput, quantity, layouts);
      const used = (choice ? options.find((o) => rollKey(o) === choice) : undefined) ?? options[0];
      if (used.overMachineWidth) warnings.push(`Khổ ${rollWidthText(used.widthMm)} rộng hơn bề ngang vùng làm việc của máy (${rollWidthText(config.machineWorkWidthMm)}).`);
      return lineOf(quantity, { amountExact: used.amountExact, amount: used.amount, sheetsNeeded: 0, roll: publicOption(used), rollOptions: options.map(publicOption) });
    });
    const first = lines[0]?.roll;
    const logoArea = logo.areaMm2 > 0 ? logo.areaMm2 : logo.widthMm * logo.heightMm;
    const efficiencyPct = first ? (first.perRow * logoArea * 100) / (first.widthMm * first.rowPitchMm) : 0;
    return done({ form: "ROLL", nesting: null, perSheet: 0, efficiencyPct, stock: null, lines });
  }

  // Vật liệu TẤM: giữ cách xếp hình hiện có
  const nestInput: NestingInput = {
    stockWidthMm: m.stockWidthMm as number,
    stockHeightMm: m.stockHeightMm as number,
    edgeMarginMm,
    gapMm,
    logoWidthMm: logo.widthMm,
    logoHeightMm: logo.heightMm,
    allowRotate: m.allowRotate,
    contour: input.contour,
    logoAreaMm2: logo.areaMm2 > 0 ? logo.areaMm2 : undefined,
  };
  const nesting = nest(nestInput);
  if (nesting.count === 0) return { ok: false, reason: "NESTING", error: nesting.error ?? "Không xếp được logo nào lên tấm.", nesting };
  warnings.push(...nesting.warnings);

  const lines = quantities.map((quantity) => {
    const mat = sheetMaterial({ quantity, perSheet: nesting.count, stockPrice: m.stockPrice as number, policy: config.lastSheetPolicy!, wastePct });
    return lineOf(quantity, { amountExact: mat.amountExact, amount: mat.amount, sheetsNeeded: mat.sheetsNeeded, roll: null, rollOptions: [] });
  });
  return done({
    form: "SHEET",
    nesting,
    perSheet: nesting.count,
    efficiencyPct: nesting.efficiencyPct,
    stock: { widthMm: m.stockWidthMm as number, heightMm: m.stockHeightMm as number, edgeMarginMm, gapMm },
    lines,
  });
}

/* ---------- Tính lại một báo giá đã lưu khi có số đo (mục 5.3, 5.4) ---------- */

/** Phần của báo giá đã lưu cần để tính lại: giữ nguyên giá vật liệu, đơn giá phút, % điều chỉnh và bước làm tròn lúc báo. */
export type RepriceSnapshot = {
  roundTo: number;
  processes: ProcessTime[];
  lines: { quantity: number; materialAmount: string; adjustPct: number }[];
};

export type RepricedLine = { quantity: number; processFees: QuoteLineFull["processFees"]; machineSeconds: number | null; machineFee: number | null; subtotal: number | null; unitPrice: number | null; totalPrice: number | null };

/**
 * Thay giây/cái của các công đoạn vừa đo rồi tính lại giá từng mốc. Công đoạn không có trong `measured` giữ thời gian cũ.
 * Trả về thời gian mới của từng công đoạn (nguồn = đo cho báo giá này) và giá mới; chưa so với giá đã gửi (xem settleAfterMeasure).
 */
export function repriceWithMeasure(s: RepriceSnapshot, measured: Partial<Record<Process, number>>): { processes: ProcessTime[]; status: Extract<PriceStatus, "TAM_TINH" | "CHOT" | "CHO_DO">; lines: RepricedLine[] } {
  const processes: ProcessTime[] = s.processes.map((p) => {
    const sec = measured[p.process];
    if (sec === undefined) return p;
    if (!isPos(sec)) throw new PricingError("Giây/cái đã đo phải là số lớn hơn 0.");
    return { ...p, secPerPiece: sec, source: "MEASURED" };
  });
  const lines = s.lines.map((l) => {
    const p = priceLine({ quantity: l.quantity, materialAmount: l.materialAmount, processes, adjustPct: l.adjustPct, roundTo: s.roundTo });
    return { quantity: l.quantity, processFees: p.processFees, machineSeconds: p.machineSeconds, machineFee: p.machineFee, subtotal: p.subtotal, unitPrice: p.unitPrice, totalPrice: p.totalPrice };
  });
  return { processes, status: priceStatusOf(processes), lines };
}
