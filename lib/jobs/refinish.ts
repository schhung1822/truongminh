import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { FRAME_VERSION } from "@/lib/imaging/geometry";
import type { LabelPos, LabelStyle } from "@/lib/imaging/label-pos";
import { getStorage } from "@/lib/storage";
import { mockupKey, thumbKey } from "@/lib/storage/keys";
import { mapLimit } from "./async";
import { renderFinal } from "./finish";
import { refLogoBrandLabel } from "./ref-logo";
import { compareSessionImages } from "./order";
import { numberCount, type LayoutSnapshot } from "./snapshot";

/**
 * Vẽ lại ảnh hoàn thiện của các ảnh ĐÃ XONG trong một phiên từ ảnh gốc AI đang lưu, theo giao diện và cấu hình hiện tại
 * (đầu trang, nhãn chất liệu, chân trang). KHÔNG gọi AI nên không tốn token. Trả về số ảnh đã vẽ lại.
 */
export async function refinishSession(
  sessionId: string,
  opts: { imageId?: string; labelPos?: LabelPos; labelStyle?: LabelStyle } = {},
): Promise<number> {
  const images = await db.generatedImage.findMany({
    where: {
      sessionId,
      status: "SUCCESS",
      originalPath: { not: null },
      retries: { none: {} },
      ...(opts.imageId ? { id: opts.imageId } : {}),
    },
    include: { session: { include: { logo: { include: { brand: { include: { customer: { select: { name: true } } } } } } } } },
  });
  const storage = getStorage();
  let done = 0;

  // Vẽ lại CẢ PHIÊN catalog tạo trước D155 (mỗi ảnh đánh số riêng từ 1): nhân tiện chuyển sang đánh số liên tục cả phiên,
  // ghi vào bản chụp của từng ảnh để web và bot đọc cùng một số. Vẽ lại riêng một ảnh thì giữ nguyên cách đánh số của nó.
  const renumber = new Map<string, number>();
  if (!opts.imageId) {
    const all = await db.generatedImage.findMany({
      where: { sessionId, kind: "SHEET", retries: { none: {} } },
      select: { id: true, materialId: true, variantIndex: true, createdAt: true, layoutSnapshot: true, sheet: { select: { sortOrder: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (all.some((i) => !(i.layoutSnapshot as unknown as LayoutSnapshot).firstNumber)) {
      // theo số "Ảnh N" in trên ảnh (ảnh tạo lại vẫn giữ số cũ); ảnh rất cũ chưa có số thì theo thứ tự hiển thị
      const imageNo = (i: (typeof all)[number]) => (i.layoutSnapshot as unknown as LayoutSnapshot).imageNumber ?? Number.MAX_SAFE_INTEGER;
      all.sort((a, b) => imageNo(a) - imageNo(b) || compareSessionImages(a, b));
      let next = 1;
      for (const i of all) {
        renumber.set(i.id, next);
        next += numberCount((i.layoutSnapshot as unknown as LayoutSnapshot).cells);
      }
    }
  }

  await mapLimit(images, 3, async (img) => {
    try {
      const original = await storage.get(img.originalPath!);
      // đổi kiểu hoặc vị trí nhãn: ghi vào bản chụp của ảnh để các lần vẽ lại và tạo lại sau này vẫn giữ
      const firstNumber = renumber.get(img.id);
      // bản chụp luôn được ghi lại: ít nhất là phiên bản khung vừa vẽ (đầu trang cao bao nhiêu, D156)
      const snapshot = {
        ...(img.layoutSnapshot as object),
        ...(firstNumber ? { firstNumber } : {}),
        ...(opts.labelPos ? { labelPos: opts.labelPos } : {}),
        ...(opts.labelStyle ? { labelStyle: opts.labelStyle } : {}),
        frame: FRAME_VERSION,
      };
      const { brand } = img.session.logo;
      const final = await renderFinal({ ...img, layoutSnapshot: snapshot }, { brand: await refLogoBrandLabel(snapshot, brand.name), customer: brand.customer.name }, original);
      // key mới mỗi lần (ngẫu nhiên) để trình duyệt không dùng lại ảnh cũ đã lưu đệm
      const key = mockupKey(img.session.logo.brandId);
      await storage.put(key, final, { contentType: "image/webp" });
      await db.generatedImage.update({
        where: { id: img.id },
        data: { finalPath: key, layoutSnapshot: snapshot as Prisma.InputJsonValue },
      });
      if (img.finalPath && img.finalPath !== key) {
        await storage.delete(img.finalPath).catch(() => {});
        await storage.delete(thumbKey(img.finalPath)).catch(() => {}); // ảnh thu nhỏ cũ
      }
      done++;
    } catch (e) {
      console.error(`refinish ${img.id} lỗi:`, e instanceof Error ? e.message : e);
    }
  });
  return done;
}
