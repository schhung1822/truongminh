import type { CutPayload, NestingStrategy, Placement } from "../types";
import { gridLayout } from "./grid-layout";
import { placedBox } from "./layout";
import type { CutPlacement, CutSheetSpec, Ring } from "./types";

/**
 * Xếp HÀNG LỐI cho BÁO GIÁ: cách xếp của công cụ Xếp hình decal ("Hàng lối"), một loại logo lấp đầy một tấm (hoặc một đoạn cuộn)
 * rồi đếm số logo. Mỗi logo chiếm khung chữ nhật bao ngoài ĐƯỜNG CẮT; lề và khe tính từ đường cắt, y như công cụ.
 * Phần thuần ở đây dùng được ở cả máy chủ lẫn kiểm thử; phần đọc ảnh dựng đường cắt ở lib/quoting/cut-nest-server.ts.
 */

/** Đường cắt của logo dùng cho báo giá. */
export type QuoteCutline = {
  rings: Ring[];
  /** khung bao nội dung logo (mm) */
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  perimeterMm: number;
  offsetMm: number;
  /** phần ảnh gốc là khung bao nội dung [x0, y0, x1, y1] (0..1) */
  crop: [number, number, number, number];
  /** đường cắt dựng tạm bằng khung chữ nhật quanh logo (chưa đọc ảnh): đủ để đếm số logo, nhưng không vẽ được đường cắt thật */
  rect?: true;
};

/** Đường cắt tạm: khung chữ nhật nới `offsetMm` quanh khung bao nội dung logo, cùng hệ tọa độ với đường cắt thật (gốc ở góc trên-trái của khung bao nội dung). */
export function rectCutline(widthMm: number, heightMm: number, offsetMm: number): QuoteCutline {
  const o = offsetMm;
  const ring: Ring = [
    [-o, -o],
    [widthMm + o, -o],
    [widthMm + o, heightMm + o],
    [-o, heightMm + o],
  ];
  return { rings: [ring], widthMm, heightMm, areaMm2: widthMm * heightMm, perimeterMm: 2 * (widthMm + heightMm + 4 * o), offsetMm: o, crop: [0, 0, 1, 1], rect: true };
}

/** Kết quả xếp cho MỘT khổ (tấm, hoặc đoạn cuộn rộng bằng khổ cuộn và dài bằng vùng làm việc của máy). */
export type CutNestEntry = {
  widthMm: number;
  heightMm: number;
  /** lề và khe tính theo ĐƯỜNG CẮT, đúng như ô Lề tấm và Khe các hình của công cụ Xếp hình decal */
  marginMm: number;
  gapMm: number;
  placements: Pick<CutPlacement, "deg" | "tx" | "ty">[];
  /** đáy (y lớn nhất) của từng hình, tăng dần: để tính chiều dài đoạn cuối của cuộn */
  bottomsMm: number[];
};

/**
 * Khổ xếp của báo giá: lề tấm và khe giữa các hình chính là lề và khe của vật liệu, tính từ đường cắt (như công cụ Xếp hình decal),
 * nên cùng một logo, cùng khổ, lề, khe thì công cụ và báo giá ra cùng một số logo.
 */
export function gridSpecFor(sheet: { widthMm: number; heightMm: number }, edgeMarginMm: number, gapMm: number): CutSheetSpec {
  return { widthMm: sheet.widthMm, heightMm: sheet.heightMm, marginMm: Math.max(0, edgeMarginMm), gapMm: Math.max(0, gapMm) };
}

/**
 * Xếp hàng lối một loại logo lấp đầy khổ `spec`. null = không xếp được hình nào (logo lớn hơn vùng dùng được của khổ, kể cả khi xoay).
 * `allowRotate`: cho xoay 90° (công cụ cũng chỉ thử 0° và 90° ở cách xếp hàng lối).
 */
export function gridEntry(cutline: Pick<QuoteCutline, "rings" | "areaMm2">, spec: CutSheetSpec, allowRotate: boolean): CutNestEntry | null {
  const out = gridLayout([{ rings: cutline.rings, qty: 1, areaMm2: cutline.areaMm2 }], spec, { fill: true, rotate: allowRotate });
  const ps = out.sheets[0]?.placements ?? [];
  if (out.tooBig.length > 0 || ps.length === 0) return null;
  // đáy của từng hình = đáy của đường cắt đã xoay + dời; chỉ có vài góc xoay nên tính mỗi góc một lần
  const lowest = new Map<number, number>();
  const bottoms = ps
    .map((p) => {
      let y1 = lowest.get(p.deg);
      if (y1 === undefined) {
        y1 = placedBox({ logo: 0, deg: p.deg, tx: 0, ty: 0, extra: false }, () => cutline.rings).y1;
        lowest.set(p.deg, y1);
      }
      return y1 + p.ty;
    })
    .sort((a, b) => a - b);
  return { widthMm: spec.widthMm, heightMm: spec.heightMm, marginMm: spec.marginMm, gapMm: spec.gapMm, placements: ps.map((p) => ({ deg: p.deg, tx: p.tx, ty: p.ty })), bottomsMm: bottoms };
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Bố cục để vẽ đường cắt thật; null với đường cắt tạm (không có đường cắt thật để vẽ). */
export function payloadOf(cutline: QuoteCutline, e: CutNestEntry): CutPayload | null {
  if (cutline.rect) return null;
  return {
    rings: cutline.rings.map((r) => r.map(([x, y]) => [r2(x), r2(y)] as [number, number])),
    widthMm: r2(cutline.widthMm),
    heightMm: r2(cutline.heightMm),
    crop: cutline.crop,
    offsetMm: cutline.offsetMm,
    items: e.placements.map((p) => ({ deg: r2(p.deg), tx: r2(p.tx), ty: r2(p.ty) })),
  };
}

/**
 * Khung bao chữ nhật của từng hình đã xếp, để các phần hiển thị cũ (ô chữ nhật) vẫn dùng được.
 * Đường cắt thật: khung bao đường cắt. Đường cắt tạm: khung bao của chính logo (thu vào `offsetMm` mỗi phía) để ảnh logo không bị kéo giãn.
 */
export function boxesOf(cutline: QuoteCutline, e: CutNestEntry): Placement[] {
  const inset = cutline.rect ? cutline.offsetMm : 0;
  return e.placements.map((p) => {
    const b = placedBox({ logo: 0, extra: false, ...p }, () => cutline.rings);
    const quarter = Math.round(p.deg / 90) % 2 !== 0 && Math.abs(p.deg / 90 - Math.round(p.deg / 90)) < 1e-6;
    return { x: b.x0 + inset, y: b.y0 + inset, width: b.x1 - b.x0 - 2 * inset, height: b.y1 - b.y0 - 2 * inset, rotation: quarter ? 90 : 0 };
  });
}

/** Mã phương án xếp hàng lối trong bộ chọn phương án xếp tấm (nest). */
export const GRID_STRATEGY_ID = "hang-loi";

/** Cắm kết quả xếp hàng lối đã tính sẵn vào bộ chọn phương án xếp tấm (nest). */
export function gridStrategy(cutline: QuoteCutline, e: CutNestEntry): NestingStrategy {
  return {
    id: GRID_STRATEGY_ID,
    complexity: 1,
    run() {
      if (e.placements.length === 0) return null;
      const payload = payloadOf(cutline, e);
      return { placements: boxesOf(cutline, e), label: gridLabel(e), ...(payload ? { cut: payload } : {}) };
    },
  };
}

const mmText = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");

/** Mô tả ngắn của một bố cục hàng lối: số logo, lề và khe. */
export function gridLabel(e: Pick<CutNestEntry, "placements" | "marginMm" | "gapMm">): string {
  return `Xếp hàng lối (${e.placements.length} logo, lề ${mmText(e.marginMm)} mm, khe ${mmText(e.gapMm)} mm tính từ đường cắt)`;
}
