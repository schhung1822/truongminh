import { D, isNonNeg, isPos, PricingError, type Dec } from "./decimal";
import type { RollOption } from "./types";

/**
 * Giá vật liệu dạng CUỘN (decal). Thuần. Mục 4.2 của tài liệu:
 *
 *   với mỗi khổ K, mỗi hướng xếp (không xoay; thêm xoay 90° nếu vật liệu cho xoay và logo không vuông),
 *   L = lề, G = khe, ww x hh = logo theo hướng đang xét:
 *     per_row     = floor((K - 2L + G) / (ww + G))      // < 1 thì bỏ phương án
 *     row_pitch   = hh + G
 *     rows        = ceil(qty / per_row)
 *     length_mm   = rows x row_pitch - G + 2L            // gồm lề đầu và cuối đoạn cắt
 *     billable_mm = length_mm x (1 + hao hụt % / 100)
 *     amount      = billable_mm / 1000 x giá 1 mét của khổ K
 *   Chọn amount nhỏ nhất; hòa thì chiều dài ngắn hơn, rồi khổ nhỏ hơn.
 *
 * Kiểm tra tay (ca A1): khổ 450, lề 5, khe 5, logo 50 x 50, 1000 cái, 100.000 đ/m:
 *   per_row = floor(445 / 55) = 8; rows = 125; length = 125 x 55 - 5 + 10 = 6880; amount = 688.000
 */

export type RollInput = {
  /** các khổ có giá (khổ thiếu giá phải được lọc hoặc báo thiếu trước khi gọi) */
  widths: { widthMm: number; pricePerMeter: number }[];
  edgeMarginMm: number;
  gapMm: number;
  logoWidthMm: number;
  logoHeightMm: number;
  allowRotate: boolean;
  wastePct: number;
  /** bề ngang vùng làm việc của máy; khổ rộng hơn thì chỉ cảnh báo. null = không kiểm tra */
  machineWorkWidthMm: number | null;
};

/** Cách xếp của một khổ + một hướng (không phụ thuộc số lượng). */
export type RollLayout = {
  widthMm: number;
  pricePerMeter: number;
  rotated: boolean;
  perRow: number;
  rowPitchMm: number;
  overMachineWidth: boolean;
};

/** Phương án kèm số tiền chính xác (để so sánh và lưu). */
export type RollOptionCalc = RollOption & { amountExact: string };

/** Khóa của một phương án cuộn. Phương án cắt từng đoạn (xếp hàng lối) có đuôi ":c" để không lẫn với công thức hàng ngang cùng khổ. */
export const rollKey = (o: { widthMm: number; rotated: boolean; cut?: boolean }): string => `${o.widthMm}:${o.rotated ? 90 : 0}${o.cut ? ":c" : ""}`;

/** Khổ cuộn để hiển thị: lưu mm, hiện cm kiểu Việt ("45 cm", "45,5 cm"). */
export const rollWidthText = (widthMm: number): string => `${String(Math.round(widthMm * 10) / 100).replace(".", ",")} cm`;

export const LOGO_NOT_FIT_ROLL = "Logo không lọt khổ";

function check(i: RollInput): void {
  if (!isPos(i.logoWidthMm) || !isPos(i.logoHeightMm)) throw new PricingError("Kích thước logo phải là số lớn hơn 0.");
  if (!isNonNeg(i.edgeMarginMm)) throw new PricingError("Lề phải là số không âm.");
  if (!isNonNeg(i.gapMm)) throw new PricingError("Khe giữa hai logo phải là số không âm.");
  if (!isNonNeg(i.wastePct)) throw new PricingError("Hao hụt vật liệu phải là số không âm.");
  if (i.widths.length === 0) throw new PricingError("Vật liệu cuộn chưa có khổ nào.");
  for (const w of i.widths) {
    if (!isPos(w.widthMm)) throw new PricingError("Khổ cuộn phải là số lớn hơn 0.");
    if (!isPos(w.pricePerMeter)) throw new PricingError(`Khổ ${rollWidthText(w.widthMm)} chưa có giá 1 mét.`);
  }
}

/** Mọi cách xếp được (khổ x hướng). Rỗng nghĩa là logo không lọt khổ nào. */
export function rollLayouts(i: RollInput): RollLayout[] {
  check(i);
  const orientations: { rotated: boolean; ww: number; hh: number }[] = [{ rotated: false, ww: i.logoWidthMm, hh: i.logoHeightMm }];
  if (i.allowRotate && i.logoWidthMm !== i.logoHeightMm) orientations.push({ rotated: true, ww: i.logoHeightMm, hh: i.logoWidthMm });
  const out: RollLayout[] = [];
  for (const w of i.widths) {
    for (const o of orientations) {
      const usable = new D(w.widthMm).minus(new D(i.edgeMarginMm).times(2)).plus(i.gapMm);
      const perRow = usable.div(new D(o.ww).plus(i.gapMm)).floor().toNumber();
      if (perRow < 1) continue;
      out.push({
        widthMm: w.widthMm,
        pricePerMeter: w.pricePerMeter,
        rotated: o.rotated,
        perRow,
        rowPitchMm: new D(o.hh).plus(i.gapMm).toNumber(),
        overMachineWidth: i.machineWorkWidthMm !== null && w.widthMm > i.machineWorkWidthMm,
      });
    }
  }
  return out;
}

/** Số liệu của một cách xếp cho một số lượng. */
export function rollOption(l: RollLayout, quantity: number, i: Pick<RollInput, "edgeMarginMm" | "gapMm" | "wastePct">): RollOptionCalc {
  if (!Number.isInteger(quantity) || quantity < 1) throw new PricingError("Số lượng phải là số nguyên lớn hơn 0.");
  const rows = Math.ceil(quantity / l.perRow);
  const length: Dec = new D(rows).times(l.rowPitchMm).minus(i.gapMm).plus(new D(i.edgeMarginMm).times(2));
  const billable = length.times(new D(1).plus(new D(i.wastePct).div(100)));
  const amount = billable.div(1000).times(l.pricePerMeter);
  const mmPerLogo = new D(l.rowPitchMm).div(l.perRow);
  return {
    widthMm: l.widthMm,
    rotated: l.rotated,
    perRow: l.perRow,
    rowPitchMm: l.rowPitchMm,
    rows,
    lengthMm: length.toNumber(),
    billableMm: billable.toNumber(),
    amount: amount.toNumber(),
    amountExact: amount.toString(),
    mmPerLogo: mmPerLogo.toNumber(),
    logosPerMeter: new D(1000).div(mmPerLogo).floor().toNumber(),
    overMachineWidth: l.overMachineWidth,
  };
}

/** Rẻ nhất trước; hòa thì chiều dài ngắn hơn, rồi khổ nhỏ hơn, rồi không xoay, rồi công thức hàng ngang trước cắt theo viền. */
export function betterRollOption(a: RollOptionCalc, b: RollOptionCalc): number {
  return new D(a.amountExact).cmp(b.amountExact) || a.lengthMm - b.lengthMm || a.widthMm - b.widthMm || Number(a.rotated) - Number(b.rotated) || Number(!!a.cut) - Number(!!b.cut);
}

/** Mọi phương án cho một số lượng, tốt nhất đứng đầu. Rỗng nghĩa là logo không lọt khổ. */
export function rollOptions(i: RollInput, quantity: number, layouts: RollLayout[] = rollLayouts(i)): RollOptionCalc[] {
  return layouts.map((l) => rollOption(l, quantity, i)).sort(betterRollOption);
}

/** Một đoạn cuộn đã xếp hàng lối: bố cục trong vùng làm việc của máy (rộng bằng khổ, dài `heightMm`). */
export type RollCutSegment = {
  widthMm: number;
  pricePerMeter: number;
  /** lề dọc theo chiều dài cuộn đã dùng khi xếp (tính theo đường cắt) */
  marginMm: number;
  /** đáy (y lớn nhất) của từng hình trong đoạn, tăng dần */
  bottomsMm: number[];
  overMachineWidth: boolean;
};

/** Chiều dài một đoạn đầy: hình thấp nhất cộng lề dưới, làm tròn lên tới mm. */
export const rollCutSegmentLength = (s: Pick<RollCutSegment, "bottomsMm" | "marginMm">): number => Math.ceil(s.bottomsMm[s.bottomsMm.length - 1] + s.marginMm - 1e-9);

/**
 * Phương án cắt TỪNG ĐOẠN, xếp hàng lối (xưởng cắt cuộn từng đoạn trong vùng làm việc của máy, nên cuộn xử lý như một chuỗi tấm).
 *
 *   n        = số logo mỗi đoạn đầy (đã xếp hàng lối, lấp đầy đoạn)
 *   seg      = chiều dài một đoạn đầy = đáy hình thấp nhất + lề
 *   đoạn đầy = floor(q / n); còn lại r = q - đoạn đầy x n
 *   đoạn cuối chỉ cần tới hình thứ r (xếp từ trên xuống) = min(seg, đáy hình thứ r + lề)
 *   chiều dài = đoạn đầy x seg + đoạn cuối;  tính tiền = chiều dài x (1 + hao hụt %), nhân giá 1 mét
 *
 * Mỗi đoạn có lề đầu và cuối riêng nên chiều dài này thận trọng hơn công thức hàng ngang (chỉ cộng lề một lần). null = đoạn không có hình nào.
 * Lề và khe của đoạn tính từ đường cắt (như công cụ Xếp hình decal), không cộng thêm phần đường cắt nới ra khỏi hình in.
 */
export function rollCutOption(s: RollCutSegment, quantity: number, wastePct: number): RollOptionCalc | null {
  if (!Number.isInteger(quantity) || quantity < 1) throw new PricingError("Số lượng phải là số nguyên lớn hơn 0.");
  const n = s.bottomsMm.length;
  if (n < 1) return null;
  const seg = rollCutSegmentLength(s);
  const full = Math.floor(quantity / n);
  const rest = quantity - full * n;
  const tail = rest > 0 ? Math.min(seg, Math.ceil(s.bottomsMm[rest - 1] + s.marginMm - 1e-9)) : 0;
  const length = new D(full).times(seg).plus(tail);
  const billable = length.times(new D(1).plus(new D(wastePct).div(100)));
  const amount = billable.div(1000).times(s.pricePerMeter);
  const mmPerLogo = new D(seg).div(n);
  return {
    widthMm: s.widthMm,
    rotated: false,
    perRow: n,
    rowPitchMm: seg,
    rows: full + (rest > 0 ? 1 : 0),
    lengthMm: length.toNumber(),
    billableMm: billable.toNumber(),
    amount: amount.toNumber(),
    amountExact: amount.toString(),
    mmPerLogo: mmPerLogo.toNumber(),
    logosPerMeter: new D(1000).div(mmPerLogo).floor().toNumber(),
    overMachineWidth: s.overMachineWidth,
    cut: true,
  };
}
