import {
  PDFDocument,
  clip,
  closePath,
  concatTransformationMatrix,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFImage,
  type PDFOperator,
} from "pdf-lib";
import { transformRings } from "./rings";
import type { CutPlacement, Ring } from "./types";

/**
 * File in PDF khổ đúng bằng tấm, tỉ lệ 1:1: ảnh logo gốc đặt ĐÚNG vị trí và góc xoay của file cắt, cắt gọn theo đường cắt.
 * Dùng chung toán tử của pdf-lib nên ảnh chỉ nhúng một lần dù xếp bao nhiêu bản. Gốc toạ độ PDF ở góc dưới-trái.
 */

const PT = 72 / 25.4;

export type PdfLogo = {
  /** ảnh gốc (PNG hoặc JPEG) */
  image: Uint8Array;
  /** kích thước ảnh khi đặt lên tấm (mm); tâm ảnh là khung chứa đường cắt */
  widthMm: number;
  heightMm: number;
  rings: Ring[];
};

async function embed(doc: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return doc.embedPng(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return doc.embedJpg(bytes);
  throw new Error("Ảnh logo phải là PNG hoặc JPEG.");
}

export async function buildSheetPdf(
  sheet: { widthMm: number; heightMm: number; placements: Pick<CutPlacement, "logo" | "deg" | "tx" | "ty">[] },
  logos: PdfLogo[],
  opt?: { cutLines?: boolean; title?: string },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (opt?.title) doc.setTitle(opt.title);
  const page = doc.addPage([sheet.widthMm * PT, sheet.heightMm * PT]);
  const H = sheet.heightMm;
  const images = new Map<number, PDFImage>();
  const imageOf = async (li: number): Promise<PDFImage> => {
    let img = images.get(li);
    if (!img) {
      img = await embed(doc, logos[li].image);
      images.set(li, img);
    }
    return img;
  };
  const cutPath = (rings: Ring[]) => {
    const ops: PDFOperator[] = [];
    for (const r of rings) {
      r.forEach(([x, y], i) => ops.push(i ? lineTo(x * PT, (H - y) * PT) : moveTo(x * PT, (H - y) * PT)));
      ops.push(closePath());
    }
    return ops;
  };

  for (const p of sheet.placements) {
    const L = logos[p.logo];
    const img = await imageOf(p.logo);
    const th = (p.deg * Math.PI) / 180;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const w = L.widthMm;
    const h = L.heightMm;
    // ô vuông đơn vị của ảnh PDF (trục y hướng lên) -> tấm: u = a·w, v = (1 - b)·h, rồi xoay và dời như file cắt
    const mat = [PT * w * c, -PT * w * s, PT * h * s, PT * h * c, PT * (p.tx - h * s), PT * (H - p.ty - h * c)] as const;
    page.pushOperators(pushGraphicsState(), ...cutPath(transformRings(L.rings, p.deg, p.tx, p.ty)), clip(), endPath(), concatTransformationMatrix(...mat));
    page.drawImage(img, { x: 0, y: 0, width: 1, height: 1 });
    page.pushOperators(popGraphicsState());
  }

  if (opt?.cutLines) {
    page.pushOperators(pushGraphicsState(), setStrokingRgbColor(0.76, 0.07, 0.12), setLineWidth(0.3));
    for (const p of sheet.placements) page.pushOperators(...cutPath(transformRings(logos[p.logo].rings, p.deg, p.tx, p.ty)), stroke());
    page.pushOperators(popGraphicsState());
  }
  return doc.save();
}
