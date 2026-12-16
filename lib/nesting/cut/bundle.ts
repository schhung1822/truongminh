import { strToU8, zipSync } from "fflate";
import { toDxf, toPlt, toSvg } from "./export";
import { ringsArea, sheetArea, sheetRings } from "./layout";
import { buildSheetPdf } from "./pdf";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

/**
 * Đóng gói kết quả xếp hình thành một file zip: mỗi tấm có file cắt (DXF, PLT, SVG), file in PDF tỉ lệ 1:1 và (nếu có) ảnh xem trước.
 * Thuần (không chạm DOM), chạy được ở trình duyệt lẫn máy chủ; ảnh xem trước PNG do nơi gọi vẽ rồi đưa vào.
 */

export type BundleLogo = {
  name: string;
  rings: Ring[];
  /** kích thước ảnh khi đặt lên tấm (mm) */
  widthMm: number;
  heightMm: number;
  /** ảnh gốc PNG hoặc JPEG để in; không có thì bỏ qua file PDF */
  image: Uint8Array | null;
};

export type BundleOptions = {
  /** các định dạng cần xuất */
  formats: { dxf: boolean; plt: boolean; svg: boolean; pdf: boolean };
  /** thêm khung tấm vào DXF (lớp KHUNG, phải tắt trước khi cắt) */
  frame: boolean;
  /** vẽ thêm đường cắt đỏ trong file PDF */
  cutLinesInPdf: boolean;
  title: string;
  /** ảnh xem trước PNG của từng tấm (cùng thứ tự) */
  previews?: (Uint8Array | null)[];
};

export type SheetStat = { index: number; count: number; usedPct: number; perLogo: number[] };

/** Tỉ lệ diện tích tấm do các hình (tính theo đường cắt) chiếm, và số hình của từng loại logo. */
export function sheetStats(sheets: CutSheet[], logos: Pick<BundleLogo, "rings">[], spec: CutSheetSpec): SheetStat[] {
  const areas = logos.map((l) => ringsArea(l.rings));
  return sheets.map((s, index) => {
    const perLogo = logos.map(() => 0);
    for (const p of s.placements) perLogo[p.logo]++;
    return { index, count: s.placements.length, usedPct: (sheetArea(s, (li) => areas[li]) * 100) / (spec.widthMm * spec.heightMm), perLogo };
  });
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

export async function buildBundle(sheets: CutSheet[], logos: BundleLogo[], spec: CutSheetSpec, o: BundleOptions): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const stats = sheetStats(sheets, logos, spec);
  for (let i = 0; i < sheets.length; i++) {
    const tag = `tam-${pad2(i + 1)}`;
    const sheet = sheets[i];
    const file = { widthMm: spec.widthMm, heightMm: spec.heightMm, rings: sheetRings(sheet, (li) => logos[li].rings) };
    if (o.formats.dxf) files[`${tag}-cat.dxf`] = strToU8(toDxf(file, { frame: o.frame }));
    if (o.formats.plt) files[`${tag}-cat.plt`] = strToU8(toPlt(file));
    if (o.formats.svg) files[`${tag}-cat.svg`] = strToU8(toSvg(file));
    if (o.formats.pdf && logos.every((l) => l.image)) {
      files[`${tag}-in.pdf`] = await buildSheetPdf(
        { widthMm: spec.widthMm, heightMm: spec.heightMm, placements: sheet.placements },
        logos.map((l) => ({ image: l.image as Uint8Array, widthMm: l.widthMm, heightMm: l.heightMm, rings: l.rings })),
        { cutLines: o.cutLinesInPdf, title: `${o.title} - tấm ${i + 1}` },
      );
    }
    const preview = o.previews?.[i];
    if (preview) files[`${tag}-xem-truoc.png`] = preview;
  }
  const lines = [
    o.title,
    `Khổ tấm: ${spec.widthMm} x ${spec.heightMm} mm, lề ${spec.marginMm} mm, khoảng cách giữa các đường cắt ${spec.gapMm} mm`,
    `Số tấm: ${sheets.length}`,
    ...stats.map((s) => `Tấm ${s.index + 1}: ${s.count} hình, chiếm ${s.usedPct.toFixed(1)}% diện tích tấm` + (logos.length > 1 ? ` (${s.perLogo.map((n, li) => `${logos[li].name} x${n}`).join(", ")})` : "")),
    "",
    "Đơn vị mm. Gốc toạ độ file cắt ở góc dưới-trái của tấm. Đường cắt là đường nới ra khỏi logo, nét đỏ (lớp CAT).",
    "Phải thử mở file trong CorelDRAW và 3DLaser_S7 trước khi cắt hàng thật.",
  ];
  files["thong-tin.txt"] = strToU8(lines.join("\r\n") + "\r\n");
  return zipSync(files, { level: 6 });
}
