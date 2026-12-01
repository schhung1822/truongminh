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

export const rollKey = (o: { widthMm: number; rotated: boolean }): string => `${o.widthMm}:${o.rotated ? 90 : 0}`;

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

/** Rẻ nhất trước; hòa thì chiều dài ngắn hơn, rồi khổ nhỏ hơn, rồi không xoay. */
function better(a: RollOptionCalc, b: RollOptionCalc): number {
  return new D(a.amountExact).cmp(b.amountExact) || a.lengthMm - b.lengthMm || a.widthMm - b.widthMm || Number(a.rotated) - Number(b.rotated);
}

/** Mọi phương án cho một số lượng, tốt nhất đứng đầu. Rỗng nghĩa là logo không lọt khổ. */
export function rollOptions(i: RollInput, quantity: number, layouts: RollLayout[] = rollLayouts(i)): RollOptionCalc[] {
  return layouts.map((l) => rollOption(l, quantity, i)).sort(better);
}
