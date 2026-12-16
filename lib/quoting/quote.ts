import { DEFAULT_STRATEGIES, nest, type LogoContour, type NestingInput, type NestingResult } from "@/lib/nesting";
import { boxesOf, gridEntry, gridStrategy, payloadOf, rectCutline, type CutNestEntry, type QuoteCutline } from "@/lib/nesting/cut/quote-nest";
import type { CutPayload, Placement } from "@/lib/nesting/types";
import { adjustFor } from "./config";
import { CUT_OFFSET_MM, cutTargets, type QuoteLayoutMode } from "./cut-nest";
import { isPos, PricingError } from "./decimal";
import { findMissing } from "./missing";
import { priceLine, sheetMaterial } from "./price";
import { betterRollOption, LOGO_NOT_FIT_ROLL, rollCutOption, rollCutSegmentLength, rollKey, rollLayouts, rollOptions, rollWidthText, type RollCutSegment, type RollOptionCalc } from "./roll";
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
  rollChoice?: { widthMm: number; rotated: boolean; cut?: boolean } | null;
  /**
   * Cách xếp để tính số logo: "grid" = xếp hàng lối của công cụ Xếp hình decal (khung bao đường cắt, lề và khe tính từ đường cắt),
   * "classic" = lưới chữ nhật và so le như trước. Bỏ trống = "classic" (hàm thuần giữ kết quả cũ; máy chủ truyền "grid").
   */
  layout?: QuoteLayoutMode;
  /** đường cắt thật của logo (đã dựng ở máy chủ) để xếp hàng lối và vẽ; không có thì dùng khung chữ nhật nới quanh logo */
  cutline?: QuoteCutline | null;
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
      /** cuộn cắt từng đoạn, xếp hàng lối: một đoạn của phương án đang dùng ở mốc đầu tiên (null nếu không dùng); `cut` null khi chưa có đường cắt thật để vẽ */
      rollCut: { stock: { widthMm: number; heightMm: number; edgeMarginMm: number; gapMm: number }; count: number; label: string; placements: Placement[]; cut: CutPayload | null } | null;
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

const mmText = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");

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
  ...(o.cut ? { cut: true as const } : {}),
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

  const done = (extra: { form: StockForm; nesting: NestingResult | null; rollCut?: Extract<QuoteComputation, { ok: true }>["rollCut"]; perSheet: number; efficiencyPct: number; stock: { widthMm: number; heightMm: number; edgeMarginMm: number; gapMm: number } | null; lines: QuoteLineFull[] }): QuoteComputation => ({
    rollCut: null,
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
    // Cắt từng đoạn, xếp hàng lối: mỗi khổ có giá thành một phương án (một đoạn rộng bằng khổ, dài bằng vùng làm việc của máy), đặt cạnh công thức hàng ngang
    const grid = input.layout === "grid";
    const cutline = grid ? (input.cutline ?? rectCutline(logo.widthMm, logo.heightMm, CUT_OFFSET_MM)) : null;
    const cutByWidth = new Map<number, { segment: RollCutSegment; entry: CutNestEntry }>();
    if (cutline) {
      for (const t of cutTargets(m, config, edgeMarginMm, gapMm)) {
        const price = m.rollWidths.find((w) => w.widthMm === t.widthMm)?.pricePerMeter;
        const entry = price ? gridEntry(cutline, t.spec, m.allowRotate) : null;
        if (!entry || !price) continue;
        cutByWidth.set(t.widthMm, { entry, segment: { widthMm: t.widthMm, pricePerMeter: price, marginMm: entry.marginMm, bottomsMm: entry.bottomsMm, overMachineWidth: config.machineWorkWidthMm !== null && t.widthMm > config.machineWorkWidthMm } });
      }
    }
    const rc = input.rollChoice;
    const choice = rc ? rollKey(rc) : null;
    const choiceUsable = !rc ? true : rc.cut ? cutByWidth.has(rc.widthMm) : layouts.some((l) => rollKey(l) === choice);
    if (rc && !rc.cut && !choiceUsable) {
      return { ok: false, reason: "NESTING", error: `${LOGO_NOT_FIT_ROLL} đã chọn (khổ ${rollWidthText(rc.widthMm)}${rc.rotated ? ", xoay 90°" : ""}). Hãy chọn phương án khác.` };
    }
    // Chọn "cắt từng đoạn" mà không xếp được hàng lối (logo quá to so với đoạn, hoặc đang dùng cách xếp cũ): tạm dùng phương án mặc định thay vì báo lỗi
    const wantKey = choiceUsable ? choice : null;
    const lines = quantities.map((quantity) => {
      const calc: RollOptionCalc[] = rollOptions(rollInput, quantity, layouts);
      for (const { segment } of cutByWidth.values()) {
        const o = rollCutOption(segment, quantity, wastePct);
        if (o) calc.push(o);
      }
      calc.sort(betterRollOption);
      // Mặc định: xếp hàng lối ở khổ rẻ nhất nằm trong vùng làm việc của máy (cuộn được cắt từng đoạn trong máy). Mọi khổ đều rộng hơn vùng máy thì
      // cũng lấy xếp hàng lối (chỉ cảnh báo). Còn lại (logo to quá không xếp hàng lối được ở khổ nào vừa máy) thì rẻ nhất trong mọi phương án.
      // Các phương án khác vẫn nằm trong bảng để sale đổi khổ (ví dụ hết cuộn).
      const cuts = grid ? calc.filter((o) => o.cut) : [];
      const preferred = cuts.find((o) => !o.overMachineWidth) ?? (calc.every((o) => o.overMachineWidth) ? cuts[0] : undefined);
      const used = (wantKey ? calc.find((o) => rollKey(o) === wantKey) : undefined) ?? preferred ?? calc[0];
      if (used.overMachineWidth) warnings.push(`Khổ ${rollWidthText(used.widthMm)} rộng hơn bề ngang vùng làm việc của máy (${rollWidthText(config.machineWorkWidthMm)}).`);
      return lineOf(quantity, { amountExact: used.amountExact, amount: used.amount, sheetsNeeded: 0, roll: publicOption(used), rollOptions: calc.map(publicOption) });
    });
    const first = lines[0]?.roll;
    const logoArea = logo.areaMm2 > 0 ? logo.areaMm2 : logo.widthMm * logo.heightMm;
    const efficiencyPct = first ? (first.perRow * logoArea * 100) / (first.widthMm * first.rowPitchMm) : 0;
    let rollCut: Extract<QuoteComputation, { ok: true }>["rollCut"] = null;
    const firstCut = first?.cut ? cutByWidth.get(first.widthMm) : undefined;
    if (firstCut && cutline) {
      const seg = rollCutSegmentLength(firstCut.segment);
      rollCut = {
        stock: { widthMm: firstCut.entry.widthMm, heightMm: seg, edgeMarginMm, gapMm },
        count: firstCut.entry.placements.length,
        label: `Cuộn cắt từng đoạn, xếp hàng lối (${firstCut.entry.placements.length} logo mỗi đoạn dài ${seg} mm, lề ${mmText(firstCut.entry.marginMm)} mm, khe ${mmText(firstCut.entry.gapMm)} mm)`,
        placements: boxesOf(cutline, firstCut.entry),
        cut: payloadOf(cutline, firstCut.entry),
      };
    }
    return done({ form: "ROLL", nesting: null, rollCut, perSheet: 0, efficiencyPct, stock: null, lines });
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
  // Xếp hàng lối (cách xếp của công cụ Xếp hình decal) thay cho lưới chữ nhật; các phương án lưới cũ chỉ còn để so sánh trong bảng phương án.
  // Logo không xếp hàng lối được (to sát tấm, vì đường cắt nới ra khỏi logo) thì quay về xếp lưới cũ để vẫn ra giá.
  let nesting = nest(nestInput, DEFAULT_STRATEGIES);
  let gridFallback = false;
  if (input.layout === "grid") {
    const cutline = input.cutline ?? rectCutline(logo.widthMm, logo.heightMm, CUT_OFFSET_MM);
    const target = cutTargets(m, config, edgeMarginMm, gapMm)[0];
    const entry = target ? gridEntry(cutline, target.spec, m.allowRotate) : null;
    const gridResult = entry ? nest(nestInput, [gridStrategy(cutline, entry)]) : null;
    if (gridResult && gridResult.count > 0) {
      nesting = { ...gridResult, candidates: [...gridResult.candidates, ...nesting.candidates] };
    } else {
      gridFallback = nesting.count > 0;
    }
  }
  if (nesting.count === 0) return { ok: false, reason: "NESTING", error: nesting.error ?? "Không xếp được logo nào lên tấm.", nesting };
  if (gridFallback) warnings.push(`Logo quá lớn để xếp hàng lối trên tấm (đường cắt nới ${CUT_OFFSET_MM} mm ra khỏi logo, lề ${mmText(edgeMarginMm)} mm): đã xếp lưới thường.`);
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
