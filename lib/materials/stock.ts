/**
 * Thông số báo giá của chất liệu (khổ cuộn và giá 1 mét, hoặc tấm): hiển thị, đổi đơn vị chữ <-> số, tình trạng đủ/thiếu.
 * File này không import gì để dùng được cả ở trình duyệt lẫn máy chủ. Việc đọc và kiểm tra số người dùng gõ nằm ở stock-input.ts.
 *
 * Đơn vị lưu trữ: kích thước tấm, lề, khoảng cách tính bằng mm; giá bằng đồng. Form chất liệu nhập kích thước tấm bằng cm.
 */

export type StockSnapshot = {
  stockWidthMm: number | null;
  stockHeightMm: number | null;
  /** giá một tấm (đồng) */
  stockPrice: number | null;
  edgeMarginMm: number | null;
};

export type StockStatus = {
  /** đủ để báo giá: cuộn có ít nhất một khổ và mọi khổ đều có giá 1 mét; tấm có rộng, cao và giá tấm */
  complete: boolean;
  /** tên các thông số còn thiếu (chữ thường, để ghép vào câu) */
  missing: string[];
  /** "Cuộn 45, 67 cm" hoặc "60 x 40 cm"; chưa có khổ hay kích thước thì null */
  sizeText: string | null;
};

/** Một khổ cuộn và giá 1 mét dài của khổ đó (trống = chưa có giá). */
export type RollWidthSnapshot = { widthMm: number; pricePerMeter: number | null };

/** Giá trị trong ô nhập của form thông số tấm (toàn chữ, để trống = chưa có dữ liệu). */
export type StockFormValues = {
  widthCm: string;
  heightCm: string;
  /** đồng */
  price: string;
  /** mm */
  edgeMarginMm: string;
  /** mm */
  gapMm: string;
  allowRotate: boolean;
};

export type StockFull = StockSnapshot & { gapMm: number | null; allowRotate: boolean };

const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** Số thập phân (Decimal của Prisma hoặc số thường) -> số; trống thì null. */
export function decimalToNumber(d: { toString(): string } | number | null | undefined): number | null {
  if (d === null || d === undefined) return null;
  const n = Number(d.toString());
  return Number.isFinite(n) ? n : null;
}

/** Làm tròn giá một tấm về 2 chữ số thập phân cho khớp cột trong CSDL (Decimal 14,2). */
export const roundPrice = (n: number): number => round(n, 2);

/** mm -> cm, làm tròn tối đa 4 chữ số thập phân, dạng chữ để điền vào ô nhập ("60", "59.9"). Trống thì "". */
export function mmToCmText(mm: number | null | undefined): string {
  if (mm == null || !Number.isFinite(mm)) return "";
  return String(round(mm / 10, 4));
}

/** Số thường dạng chữ để điền vào ô nhập (không dấu ngăn nghìn). Trống thì "". */
export function numberText(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "";
  return String(n);
}

/** "1.500.000" (dấu chấm ngăn nghìn, giữ phần lẻ nếu có), để xem trước số tiền người dùng đang gõ. */
export function formatDong(n: number): string {
  if (!Number.isFinite(n)) return "";
  const [int, frac] = String(round(n, 2)).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac ? `${grouped},${frac}` : grouped;
}

/** Vật liệu dạng TẤM: bắt buộc có rộng, cao, giá tấm. Lề và khoảng cách trống thì dùng mặc định chung nên không tính là thiếu. */
export function describeStock(s: StockSnapshot): StockStatus {
  const missing: string[] = [];
  if (s.stockWidthMm == null) missing.push("rộng tấm");
  if (s.stockHeightMm == null) missing.push("cao tấm");
  if (s.stockPrice == null) missing.push("giá tấm");
  const sizeText = s.stockWidthMm != null && s.stockHeightMm != null ? `${mmToCmText(s.stockWidthMm)} x ${mmToCmText(s.stockHeightMm)} cm` : null;
  return { complete: missing.length === 0, missing, sizeText };
}

/** Khổ cuộn kiểu Việt để hiển thị: 450 mm -> "45", 455 mm -> "45,5" (cm). */
const widthCm = (mm: number): string => String(round(mm / 10, 2)).replace(".", ",");

/** Vật liệu dạng CUỘN (mặc định của xưởng): đủ khi có ít nhất một khổ và mọi khổ đều có giá 1 mét dài. */
export function describeRollStock(widths: RollWidthSnapshot[]): StockStatus {
  if (widths.length === 0) return { complete: false, missing: ["khổ cuộn và giá 1 mét"], sizeText: null };
  const sorted = [...widths].sort((a, b) => a.widthMm - b.widthMm);
  const missing = sorted.filter((w) => w.pricePerMeter == null).map((w) => `giá 1 mét khổ ${widthCm(w.widthMm)} cm`);
  return { complete: missing.length === 0, missing, sizeText: `Cuộn ${sorted.map((w) => widthCm(w.widthMm)).join(", ")} cm` };
}

/** Tóm tắt khổ và giá của vật liệu cuộn: "45 cm: 100.000 đ/m · 67 cm: chưa có giá". Chưa có khổ nào thì null. */
export function rollPriceText(widths: RollWidthSnapshot[]): string | null {
  if (widths.length === 0) return null;
  return [...widths]
    .sort((a, b) => a.widthMm - b.widthMm)
    .map((w) => `${widthCm(w.widthMm)} cm: ${w.pricePerMeter == null ? "chưa có giá" : `${formatDong(w.pricePerMeter)} đ/m`}`)
    .join(" · ");
}

export function stockToForm(s: StockFull): StockFormValues {
  return {
    widthCm: mmToCmText(s.stockWidthMm),
    heightCm: mmToCmText(s.stockHeightMm),
    price: numberText(s.stockPrice),
    edgeMarginMm: numberText(s.edgeMarginMm),
    gapMm: numberText(s.gapMm),
    allowRotate: s.allowRotate,
  };
}
