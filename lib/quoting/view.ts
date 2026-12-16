import type { Placement } from "@/lib/nesting";
import type { CutPayload } from "@/lib/nesting/types";
import { MISSING_MESSAGE } from "./missing";
import { provisionalNote } from "./price";
import type { ParamsSnapshot, QuoteComputation } from "./quote";
import type { ComplexityLevel, MissingParam, PriceStatus, ProcessTime, QuoteLine, RollOption, SizeClass, StockForm } from "./types";

/**
 * Hai góc nhìn của kết quả báo giá. Mỗi view được dựng từng trường một (danh sách trắng), không bao giờ sao chép nguyên
 * đối tượng tính toán, để thêm trường mới vào bộ tính không tự lọt ra trình duyệt.
 *  - SaleQuoteView: thứ sale cần để báo khách (mục 7): giá vật liệu, phí từng công đoạn, giây/cái, nguồn thời gian, nhãn
 *    trạng thái, phương án khổ, đơn giá, thành tiền. Đơn giá phút là giá bán nên không còn là bí mật (D135).
 *  - AdminQuoteView: thêm toàn bộ thông số đã dùng lúc tính (bảng giá vật liệu, bảng đơn giá phút, cấu hình).
 */

export type LayoutView = {
  strategy: string;
  label: string;
  stock: { widthMm: number; heightMm: number; edgeMarginMm: number; gapMm: number };
  placements: Placement[];
  candidates: { strategy: string; label: string; count: number; efficiencyPct: number }[];
  /** đã có đường cắt thật: đường cắt dùng chung và phép xoay, dời của từng logo (không có = chỉ có khung chữ nhật) */
  cut?: CutPayload;
};

export type SaleQuoteView =
  | {
      ok: true;
      form: StockForm;
      sizeClass: SizeClass;
      complexity: ComplexityLevel;
      processes: ProcessTime[];
      status: PriceStatus;
      needsMeasure: boolean;
      measureReason: string | null;
      /** dung sai giữ giá (%), để ghi vào câu báo giá tạm tính */
      tolerancePct: number;
      perSheet: number;
      efficiencyPct: number;
      /** bố cục trên tấm; null với vật liệu cuộn */
      layout: LayoutView | null;
      lines: QuoteLine[];
      warnings: string[];
    }
  | { ok: false; reason: "MISSING"; message: string; missing: MissingParam[] }
  | { ok: false; reason: "NESTING"; error: string }
  | { ok: false; reason: "INVALID"; error: string };

export type AdminQuoteView = (Extract<SaleQuoteView, { ok: true }> & { params: ParamsSnapshot }) | Extract<SaleQuoteView, { ok: false }>;

const placementsView = (ps: Placement[]): Placement[] => ps.map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height, rotation: p.rotation }));

export const cutPayloadView = (c: CutPayload): CutPayload => ({
  rings: c.rings.map((r) => r.map(([x, y]) => [x, y] as [number, number])),
  widthMm: c.widthMm,
  heightMm: c.heightMm,
  crop: [c.crop[0], c.crop[1], c.crop[2], c.crop[3]],
  offsetMm: c.offsetMm,
  items: c.items.map((i) => ({ deg: i.deg, tx: i.tx, ty: i.ty })),
});

function layoutOf(c: Extract<QuoteComputation, { ok: true }>): LayoutView | null {
  if (c.nesting && c.stock) {
    return {
      strategy: c.nesting.strategy,
      label: c.nesting.label,
      stock: { ...c.stock },
      placements: placementsView(c.nesting.placements),
      candidates: c.nesting.candidates.map((k) => ({ strategy: k.strategy, label: k.label, count: k.count, efficiencyPct: k.efficiencyPct })),
      ...(c.nesting.cut ? { cut: cutPayloadView(c.nesting.cut) } : {}),
    };
  }
  // cuộn cắt từng đoạn, xếp hàng lối: cho xem MỘT đoạn (rộng bằng khổ cuộn, dài bằng đoạn)
  if (c.rollCut) {
    return { strategy: "roll-cut", label: c.rollCut.label, stock: { ...c.rollCut.stock }, placements: placementsView(c.rollCut.placements), candidates: [], ...(c.rollCut.cut ? { cut: cutPayloadView(c.rollCut.cut) } : {}) };
  }
  return null;
}

function failure(c: Exclude<QuoteComputation, { ok: true }>): Extract<SaleQuoteView, { ok: false }> {
  if (c.reason === "MISSING") {
    return { ok: false, reason: "MISSING", message: MISSING_MESSAGE, missing: c.missing.map((m) => ({ code: m.code, label: m.label, scope: m.scope, hint: m.hint })) };
  }
  return { ok: false, reason: c.reason, error: c.error };
}

export const rollOptionView = (o: RollOption): RollOption => ({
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

export const lineView = (l: QuoteLine): QuoteLine => ({
  quantity: l.quantity,
  sheetsNeeded: l.sheetsNeeded,
  roll: l.roll ? rollOptionView(l.roll) : null,
  rollOptions: l.rollOptions.map(rollOptionView),
  materialAmount: l.materialAmount,
  processFees: l.processFees.map((f) => ({ process: f.process, seconds: f.seconds, fee: f.fee })),
  machineSeconds: l.machineSeconds,
  machineFee: l.machineFee,
  subtotal: l.subtotal,
  adjustPct: l.adjustPct,
  unitPrice: l.unitPrice,
  totalPrice: l.totalPrice,
  status: l.status,
});

export function toSaleView(c: QuoteComputation): SaleQuoteView {
  if (!c.ok) return failure(c);
  return {
    ok: true,
    form: c.form,
    sizeClass: c.sizeClass,
    complexity: c.complexity,
    processes: c.processes.map((p) => ({ process: p.process, secPerPiece: p.secPerPiece, source: p.source, minuteRate: p.minuteRate })),
    status: c.status,
    needsMeasure: c.needsMeasure,
    measureReason: c.measureReason,
    tolerancePct: c.params.config.priceTolerancePct,
    perSheet: c.perSheet,
    efficiencyPct: c.efficiencyPct,
    layout: layoutOf(c),
    lines: c.lines.map(lineView),
    warnings: [...c.warnings],
  };
}

export function toAdminView(c: QuoteComputation): AdminQuoteView {
  if (!c.ok) return failure(c);
  const sale = toSaleView(c) as Extract<SaleQuoteView, { ok: true }>;
  return { ...sale, params: c.params };
}

type PriceRow = Pick<QuoteLine, "quantity" | "unitPrice" | "totalPrice" | "status">;

/**
 * Bảng giá gửi khách: chỉ số lượng, đơn giá, thành tiền. Mốc chưa có giá ghi "chờ đo thời gian máy".
 * Có mốc tạm tính thì kèm câu giữ giá của mục 5.4.
 */
export function customerPriceText(lines: PriceRow[], opts?: { title?: string; tolerancePct?: number }): string {
  const fmt = (n: number) => n.toLocaleString("vi-VN");
  const rows = lines.map((l) =>
    l.unitPrice === null || l.totalPrice === null ? `${fmt(l.quantity)} cái: chờ đo thời gian máy, báo giá sau` : `${fmt(l.quantity)} cái: ${fmt(l.unitPrice)} đ/cái, thành tiền ${fmt(l.totalPrice)} đ`,
  );
  const provisional = lines.filter((l) => l.status === "TAM_TINH" && l.unitPrice !== null);
  const tol = opts?.tolerancePct;
  let note: string | null = null;
  if (provisional.length > 0 && tol !== undefined) {
    note = lines.length === 1 ? provisionalNote(provisional[0].unitPrice as number, tol) : `Giá trên là giá tạm tính. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±${tol}%.`;
  }
  if (note && lines.length === 1) return [opts?.title, `${fmt(lines[0].quantity)} cái, thành tiền ${fmt(lines[0].totalPrice as number)} đ`, note].filter(Boolean).join("\n");
  return [opts?.title, ...rows, note].filter(Boolean).join("\n");
}
