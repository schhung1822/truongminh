import "server-only";
import { db } from "@/lib/db";
import { finishImage } from "@/lib/imaging/finish-image";
import { opaqueAiImage } from "@/lib/imaging/opaque";
import { getSettings } from "@/lib/settings";
import { compareSessionImages } from "./order";
import { sizeText } from "@/lib/design/logo-size";
import { SIZED_MODEL, sizedOf, type LayoutSnapshot } from "./snapshot";

/** Số thứ tự ảnh trong phiên (1, 2, 3...) theo đúng thứ tự hiển thị; dùng cho ảnh cũ chưa lưu số thứ tự. */
export async function fallbackImageNumber(sessionId: string, imageId: string): Promise<number | undefined> {
  const images = await db.generatedImage.findMany({
    where: { sessionId, retries: { none: {} } },
    select: { id: true, materialId: true, variantIndex: true, createdAt: true, sheet: { select: { sortOrder: true } } },
  });
  images.sort(compareSessionImages);
  const i = images.findIndex((x) => x.id === imageId);
  return i >= 0 ? i + 1 : undefined;
}

/**
 * Câu ở chân ảnh. Ảnh đúng cỡ do AI vẽ theo bản ghép (D227): giữ câu "Hình do AI tạo" của Cấu hình và ghi thêm cỡ logo, để người xem
 * biết họa tiết đang ở đúng cỡ đó. Ảnh đúng cỡ kiểu cũ (D225, máy chủ tự ghép, không qua AI): ghi là ghép từ ảnh decal thật.
 */
export function sizedFooter(size: string | null, composite: boolean, disclaimer: string): string {
  if (!size) return disclaimer;
  if (composite) return `Ghép từ ảnh decal thật, logo khoảng ${size}`;
  return [disclaimer.trim(), `Logo khoảng ${size}`].filter(Boolean).join(" • ");
}

/**
 * Vẽ ảnh hoàn thiện (đầu trang, nhãn, chân trang) từ ảnh gốc AI theo cấu hình hiện tại.
 * Dùng khi ảnh vừa tạo xong và khi vẽ lại ảnh cũ theo giao diện mới (không gọi AI, không tốn token).
 */
export async function renderFinal(
  /** model: ảnh đúng cỡ kiểu cũ (SIZED_MODEL, máy chủ tự ghép) có câu chân trang riêng; bỏ trống = ảnh AI vẽ */
  img: { id: string; sessionId: string; layoutSnapshot: unknown; model?: string },
  /** tên thương hiệu và tên khách hàng in ở đầu ảnh (số điện thoại lẫn trong tên được bỏ lúc vẽ) */
  owner: { brand: string; customer?: string | null },
  original: Buffer,
): Promise<Buffer> {
  const snapshot = img.layoutSnapshot as LayoutSnapshot;
  const settings = await getSettings();

  // Bản chụp cũ chưa có loại chất liệu / công nghệ in: lấy từ chất liệu hiện tại
  let cells = snapshot.cells;
  if (cells.some((c) => c.groupName === undefined && c.printTech === undefined)) {
    const mats = await db.material.findMany({
      where: { id: { in: cells.map((c) => c.materialId) } },
      select: { id: true, groupName: true, printTech: true },
    });
    const byId = new Map(mats.map((m) => [m.id, m]));
    cells = cells.map((c) => ({ ...c, groupName: c.groupName ?? byId.get(c.materialId)?.groupName, printTech: c.printTech ?? byId.get(c.materialId)?.printTech }));
  }

  // ảnh cách điệu (D154): đánh số từng ô, dưới ảnh chỉ ghi chất liệu (D212)
  const stylize = snapshot.design?.stylize;
  // Đầu ảnh không còn ghi "Ảnh N" (D156). Ảnh thiết kế (một ảnh một mẫu) lấy luôn số thứ tự của ảnh trong phiên làm số in
  // trên ảnh, để "ảnh 2" trong lời bot và lệnh gắn logo vẫn chỉ đúng một ảnh; ảnh catalog thì theo số mẫu liên tục (D155).
  const firstNumber = snapshot.design ? (snapshot.imageNumber ?? (await fallbackImageNumber(img.sessionId, img.id))) : snapshot.firstNumber;
  const size = sizedOf(snapshot);
  return finishImage({
    ...(stylize?.ideas?.length ? { panels: { cols: stylize.cols, rows: stylize.rows, count: stylize.ideas.length, first: stylize.first } } : {}),
    // ảnh gốc lưu trước D157 còn kênh trong suốt: "Vẽ lại" là hết loang, không phải gọi AI (ảnh đã đục thì giữ nguyên)
    original: await opaqueAiImage(original),
    brandName: owner.brand,
    customerName: owner.customer ?? undefined,
    cols: snapshot.cols,
    rows: snapshot.rows,
    cells,
    firstNumber,
    labelMode: snapshot.labelStyle ?? settings.labelMode,
    labelPos: snapshot.labelPos ?? settings.labelPos,
    workshopName: settings.workshopName,
    footerNote: settings.footerNote,
    footerDisclaimer: sizedFooter(size ? sizeText(size) : null, img.model === SIZED_MODEL, settings.footerDisclaimer),
    format: "webp", // ảnh lưu trên kho là WebP; nơi cần JPEG (tải về, ZIP, PDF, Zalo) tự đổi bằng toJpeg
  });
}
