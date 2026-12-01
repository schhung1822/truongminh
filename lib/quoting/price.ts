import { D, isPos, PricingError, type DecValue } from "./decimal";
import type { LastSheetPolicy, PriceStatus, Process, ProcessFee } from "./types";

/**
 * Công thức giá cho MỘT mốc số lượng (thuần). Mục 4.3 và 4.4 của tài liệu:
 *
 *   phí công đoạn  = giây/cái x số lượng / 60 x đơn giá 1 phút (theo công đoạn và nhóm kích thước)
 *   phí máy        = tổng phí các công đoạn
 *   tổng dòng      = giá vật liệu + phí máy
 *   sau điều chỉnh = tổng dòng x (1 + % điều chỉnh theo bậc số lượng / 100)
 *   đơn giá        = làm tròn LÊN (sau điều chỉnh / số lượng) tới bội số của bước làm tròn
 *   thành tiền     = đơn giá x số lượng
 * Có công đoạn chờ đo (chưa có giây/cái) thì không ra đơn giá.
 *
 * Kiểm tra tay (ca B1): vật liệu 688.000, cắt 1 giây/cái, 1000 cái, 190.000 đ/phút, làm tròn 10 đ:
 *   phí cắt = 1 x 1000 / 60 x 190.000 = 3.166.666,67; tổng = 3.854.666,67; mỗi cái 3.854,67 → 3.860; thành tiền 3.860.000
 *
 * Mọi phép tính tiền dùng số thập phân chính xác (decimal.js). Chỉ làm tròn ở bước đơn giá.
 */

/** Làm tròn LÊN tới bội số của `roundTo` (đồng). */
export function ceilPrice(value: DecValue, roundTo: number): number {
  if (!Number.isInteger(roundTo) || roundTo < 1) throw new PricingError("Bước làm tròn giá phải là số nguyên từ 1 đồng.");
  return new D(value).div(roundTo).ceil().times(roundTo).toNumber();
}

/** Giá vật liệu dạng TẤM: số tấm theo chính sách tấm cuối, nhân (1 + hao hụt %). */
export function sheetMaterial(i: { quantity: number; perSheet: number; stockPrice: number; policy: LastSheetPolicy; wastePct: number }): { sheetsNeeded: number; amountExact: string; amount: number } {
  if (!Number.isInteger(i.quantity) || i.quantity < 1) throw new PricingError("Số lượng phải là số nguyên lớn hơn 0.");
  if (!Number.isInteger(i.perSheet) || i.perSheet < 1) throw new PricingError("Số logo mỗi tấm phải lớn hơn 0.");
  if (!isPos(i.stockPrice)) throw new PricingError("Vật liệu chưa có giá một tấm.");
  if (!(i.wastePct >= 0)) throw new PricingError("Hao hụt vật liệu phải là số không âm.");
  const sheetsNeeded = Math.ceil(i.quantity / i.perSheet);
  const base = i.policy === "WHOLE_SHEET" ? new D(sheetsNeeded).times(i.stockPrice) : new D(i.stockPrice).times(i.quantity).div(i.perSheet);
  const amount = base.times(new D(1).plus(new D(i.wastePct).div(100)));
  return { sheetsNeeded, amountExact: amount.toString(), amount: amount.toNumber() };
}

export type LinePriceInput = {
  quantity: number;
  /** giá vật liệu của cả lô (đã gồm hao hụt) */
  materialAmount: DecValue;
  /** secPerPiece = null nghĩa là công đoạn chờ đo */
  processes: { process: Process; secPerPiece: number | null; minuteRate: number }[];
  /** % điều chỉnh theo bậc số lượng, áp lên cả vật liệu và phí máy */
  adjustPct: number;
  roundTo: number;
};

export type LinePrice = {
  processFees: ProcessFee[];
  machineSeconds: number | null;
  machineFee: number | null;
  subtotal: number | null;
  afterAdjust: number | null;
  unitPrice: number | null;
  totalPrice: number | null;
  /** có công đoạn chờ đo: chưa có đơn giá */
  pending: boolean;
};

export function priceLine(i: LinePriceInput): LinePrice {
  if (!Number.isInteger(i.quantity) || i.quantity < 1) throw new PricingError("Số lượng phải là số nguyên lớn hơn 0.");
  const material = new D(i.materialAmount);
  if (!material.isFinite() || material.lte(0)) throw new PricingError("Chưa có giá vật liệu, không tính được giá.");
  if (!Number.isFinite(i.adjustPct) || i.adjustPct <= -100) throw new PricingError("% điều chỉnh phải lớn hơn -100.");
  if (!Number.isInteger(i.roundTo) || i.roundTo < 1) throw new PricingError("Bước làm tròn giá phải là số nguyên từ 1 đồng.");

  let pending = false;
  let feeSum = new D(0);
  let secSum = new D(0);
  const processFees: ProcessFee[] = i.processes.map((p) => {
    if (!isPos(p.minuteRate)) throw new PricingError("Công đoạn chưa có đơn giá 1 phút.");
    if (p.secPerPiece === null) {
      pending = true;
      return { process: p.process, seconds: null, fee: null };
    }
    if (!isPos(p.secPerPiece)) throw new PricingError("Giây/cái của công đoạn phải là số lớn hơn 0.");
    const seconds = new D(p.secPerPiece).times(i.quantity);
    const fee = seconds.times(p.minuteRate).div(60);
    secSum = secSum.plus(seconds);
    feeSum = feeSum.plus(fee);
    return { process: p.process, seconds: seconds.toNumber(), fee: fee.toNumber() };
  });

  if (pending) return { processFees, machineSeconds: null, machineFee: null, subtotal: null, afterAdjust: null, unitPrice: null, totalPrice: null, pending: true };

  const subtotal = material.plus(feeSum);
  const afterAdjust = subtotal.times(new D(1).plus(new D(i.adjustPct).div(100)));
  const unitPrice = ceilPrice(afterAdjust.div(i.quantity), i.roundTo);
  if (!(unitPrice > 0)) throw new PricingError("Đơn giá tính ra không lớn hơn 0, kiểm tra lại thông số.");
  return {
    processFees,
    machineSeconds: secSum.toNumber(),
    machineFee: feeSum.toNumber(),
    subtotal: subtotal.toNumber(),
    afterAdjust: afterAdjust.toNumber(),
    unitPrice,
    totalPrice: new D(unitPrice).times(i.quantity).toNumber(),
    pending: false,
  };
}

/* ---------- Giữ giá khi chênh ít (mục 5.4) ---------- */

/** % chênh của giá mới so với giá đã gửi khách, làm tròn 2 chữ số: (mới - đã gửi) / đã gửi x 100. */
export function diffPct(sentUnitPrice: number, newUnitPrice: number): number {
  if (!isPos(sentUnitPrice)) throw new PricingError("Giá đã gửi phải lớn hơn 0.");
  return new D(newUnitPrice).minus(sentUnitPrice).div(sentUnitPrice).times(100).toDecimalPlaces(2).toNumber();
}

export type SettleInput = {
  quantity: number;
  /** đơn giá đã gửi khách; null = phiếu nháp chưa gửi (hoặc lúc gửi chưa có giá) */
  sentUnitPrice: number | null;
  /** đơn giá tính lại theo số đo */
  measuredUnitPrice: number;
  tolerancePct: number;
};

export type SettleResult = {
  unitPrice: number;
  totalPrice: number;
  status: Extract<PriceStatus, "CHOT" | "CAN_BAO_LAI">;
  sentUnitPrice: number | null;
  measuredUnitPrice: number;
  diffPct: number | null;
};

/**
 * Áp số đo mới cho một mốc số lượng:
 *  - phiếu nháp chưa gửi: lấy thẳng giá mới, chốt;
 *  - đã gửi khách, chênh trong ±dung sai: GIỮ giá đã gửi, chốt;
 *  - đã gửi khách, chênh ngoài dung sai: "cần báo lại", đơn giá là giá mới để sale báo lại khách.
 * Luôn giữ cả giá đã gửi, giá sau đo và % chênh.
 */
export function settleAfterMeasure(i: SettleInput): SettleResult {
  if (!isPos(i.measuredUnitPrice)) throw new PricingError("Giá sau đo phải lớn hơn 0.");
  const total = (unit: number) => new D(unit).times(i.quantity).toNumber();
  if (i.sentUnitPrice === null) {
    return { unitPrice: i.measuredUnitPrice, totalPrice: total(i.measuredUnitPrice), status: "CHOT", sentUnitPrice: null, measuredUnitPrice: i.measuredUnitPrice, diffPct: null };
  }
  const exact = new D(i.measuredUnitPrice).minus(i.sentUnitPrice).div(i.sentUnitPrice).times(100);
  const within = exact.abs().lte(i.tolerancePct);
  const unit = within ? i.sentUnitPrice : i.measuredUnitPrice;
  return {
    unitPrice: unit,
    totalPrice: total(unit),
    status: within ? "CHOT" : "CAN_BAO_LAI",
    sentUnitPrice: i.sentUnitPrice,
    measuredUnitPrice: i.measuredUnitPrice,
    diffPct: diffPct(i.sentUnitPrice, i.measuredUnitPrice),
  };
}

/** Câu gửi khách kèm giá tạm tính (mục 5.4). */
export function provisionalNote(unitPrice: number, tolerancePct: number): string {
  return `Giá tạm tính ${unitPrice.toLocaleString("vi-VN")} đ/cái. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±${tolerancePct}%.`;
}
