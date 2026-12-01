import Decimal from "decimal.js";

/**
 * Số thập phân chính xác cho tiền và kích thước (không dùng số thực trần cho tiền). Bản sao riêng để không đổi cấu hình
 * Decimal toàn cục của nơi khác. Chỉ làm tròn ở bước đơn giá (xem price.ts).
 */
export const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;
export type DecValue = Dec | number | string;

/** Lỗi đầu vào của phép tính giá: lời báo tiếng Việt, hiển thị được cho người dùng. Không bao giờ thay bằng giá 0. */
export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingError";
  }
}

export const isPos = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
export const isNonNeg = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
