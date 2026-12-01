import { rollWidthText } from "./roll";
import { PROCESS_LABEL, SIZE_CLASS_LABEL, type MaterialStock, type MinuteRates, type MissingParam, type QuoteConfig, type SizeClass } from "./types";

const miss = (code: string, label: string, scope: MissingParam["scope"], hint: string): MissingParam => ({ code, label, scope, hint });
const pos = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v) && v > 0;

export type MissingInput = {
  material: MaterialStock;
  config: QuoteConfig;
  rates: MinuteRates;
  /** nhóm kích thước của logo đang báo giá; null = chưa biết (khi đó không kiểm tra đơn giá phút) */
  sizeClass: SizeClass | null;
  quantities: number[];
};

export const HINT_MATERIAL = "Quản trị > Báo giá > Vật liệu";
export const HINT_RATES = "Quản trị > Báo giá > Đơn giá và mức phức tạp";
export const HINT_CONFIG = "Quản trị > Báo giá > Cấu hình giá";

/**
 * Liệt kê mọi thông số còn thiếu để tính giá. Rỗng nghĩa là đủ để ra giá.
 * Giá vật liệu, đơn giá phút, bước làm tròn không có mặc định: thiếu là phải báo, không bao giờ ra giá 0.
 * Lề, khe, hao hụt, % điều chỉnh đã có mặc định của xưởng nên không nằm trong danh sách này.
 */
export function findMissing(i: MissingInput): MissingParam[] {
  const out: MissingParam[] = [];
  const m = i.material;

  if (m.form === "ROLL") {
    if (m.rollWidths.length === 0) out.push(miss("rollWidths", "Khổ cuộn và giá 1 mét", "material", HINT_MATERIAL));
    for (const w of m.rollWidths) {
      if (!pos(w.pricePerMeter)) out.push(miss(`rollPrice:${w.widthMm}`, `Giá 1 mét của khổ ${rollWidthText(w.widthMm)}`, "material", HINT_MATERIAL));
    }
  } else {
    if (!pos(m.stockWidthMm)) out.push(miss("stockWidthMm", "Chiều rộng tấm", "material", HINT_MATERIAL));
    if (!pos(m.stockHeightMm)) out.push(miss("stockHeightMm", "Chiều cao tấm", "material", HINT_MATERIAL));
    if (!pos(m.stockPrice)) out.push(miss("stockPrice", "Giá một tấm", "material", HINT_MATERIAL));
    if (i.config.lastSheetPolicy === null) out.push(miss("lastSheetPolicy", "Chính sách tính tấm cuối", "config", HINT_CONFIG));
  }

  if (m.processes === null) {
    out.push(miss("processes", "Công đoạn của vật liệu (chỉ cắt, hay khắc + cắt)", "material", HINT_MATERIAL));
  } else if (i.sizeClass) {
    for (const p of m.processes) {
      if (!pos(i.rates[p]?.[i.sizeClass])) {
        out.push(miss(`rate:${p}:${i.sizeClass}`, `Đơn giá 1 phút: ${PROCESS_LABEL[p]}, nhóm ${SIZE_CLASS_LABEL[i.sizeClass]}`, "rate", HINT_RATES));
      }
    }
  }

  if (i.config.roundTo === null) out.push(miss("roundTo", "Làm tròn giá tới (đồng)", "config", HINT_CONFIG));
  if (i.quantities.length === 0) out.push(miss("quantities", "Các mốc số lượng", "config", HINT_CONFIG));
  return out;
}

export const MISSING_MESSAGE = "Thiếu thông số, chưa tính được giá";
