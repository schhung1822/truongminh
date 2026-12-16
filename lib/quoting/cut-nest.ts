import { CUTLINE_DEFAULTS } from "@/lib/nesting/cut/cutline";
import { gridSpecFor } from "@/lib/nesting/cut/quote-nest";
import type { CutSheetSpec } from "@/lib/nesting/cut/types";
import type { MaterialStock, QuoteConfig } from "./types";

/**
 * Xếp hàng lối cho báo giá (cách xếp của công cụ Xếp hình decal): phần THUẦN, không đọc ảnh. Quyết định xếp những khổ nào.
 * Phần đọc ảnh dựng đường cắt và lưu tạm nằm ở cut-nest-server.ts; phép xếp nằm ở lib/nesting/cut/quote-nest.ts.
 *
 *  - Vật liệu TẤM: một khổ = đúng khổ tấm.
 *  - Vật liệu CUỘN: mỗi khổ cuộn có giá là một "tấm" rộng bằng khổ cuộn và dài bằng vùng làm việc của máy, vì xưởng cắt cuộn từng đoạn.
 *
 * Lề tấm và khe các hình là của vật liệu (mặc định 5 mm và 5 mm), tính từ ĐƯỜNG CẮT như ô Lề tấm và Khe các hình của công cụ.
 */

/** Nới đường cắt khỏi mép hình (mm): mặc định của xưởng. */
export const CUT_OFFSET_MM = CUTLINE_DEFAULTS.offsetMm;

/** Logo có cạnh dài hơn số này thì không đọc ảnh dựng đường cắt thật (ít lợi, dựng chậm): đếm bằng khung chữ nhật quanh logo. */
export const CUT_MAX_LOGO_MM = 350;

export type CutTarget = { widthMm: number; heightMm: number; spec: CutSheetSpec };

export function cutTargets(stock: MaterialStock, config: Pick<QuoteConfig, "machineWorkHeightMm">, edgeMarginMm: number, gapMm: number): CutTarget[] {
  const mk = (widthMm: number, heightMm: number): CutTarget => ({ widthMm, heightMm, spec: gridSpecFor({ widthMm, heightMm }, edgeMarginMm, gapMm) });
  if (stock.form === "ROLL") {
    const widths = [...new Set(stock.rollWidths.filter((w) => w.pricePerMeter !== null && w.pricePerMeter > 0).map((w) => w.widthMm))].sort((a, b) => a - b);
    return widths.map((w) => mk(w, config.machineWorkHeightMm));
  }
  if (stock.stockWidthMm && stock.stockHeightMm) return [mk(stock.stockWidthMm, stock.stockHeightMm)];
  return [];
}

/** Tình trạng của việc dựng đường cắt thật cho một lần báo giá (số logo luôn tính được: chưa có đường cắt thật thì dùng khung chữ nhật). */
export const CUT_ENGINE_STATES = ["off", "none", "pending", "done", "failed"] as const;
export type CutEngineState = (typeof CUT_ENGINE_STATES)[number];

/** Cách xếp để báo giá: hàng lối (mặc định của hệ thống) hoặc lưới chữ nhật cũ. */
export type QuoteLayoutMode = "grid" | "classic";
