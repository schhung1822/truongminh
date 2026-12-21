import "server-only";
import type { OnProductOptions } from "@/components/on-product/on-product-form";
import { db } from "@/lib/db";
import { computeCells } from "@/lib/grid/layout";
import { parseAspect } from "@/lib/image-options";
import { fileUrl } from "@/lib/storage";
import { isFavoriteThumbKey } from "@/lib/storage/keys";
import { compareSessionImages } from "./order";
import { readSessionMode } from "./session-mode";
import type { LayoutSnapshot } from "./snapshot";

/**
 * Các lựa chọn cho form "Gắn logo lên sản phẩm" (D194): hình nguồn và sản phẩm đã có sẵn trong kho của thương hiệu. Dùng
 * chung cho trang mở từ một phiên (`sessionId`: ảnh của phiên đó là hình nguồn chính) và trang mở thẳng từ logo.
 * Chỉ đọc; những gì trình duyệt gửi lại vẫn được lib/jobs/on-product.ts kiểm tra lại lúc tạo phiên.
 */
export async function loadOnProductOptions(input: { brandId: string; customerId: string; sessionId?: string }): Promise<OnProductOptions> {
  const { brandId, customerId, sessionId } = input;
  const [pieceRows, logoRows, favoriteRows, sessionRows] = await Promise.all([
    sessionId
      ? db.generatedImage.findMany({
          where: { sessionId, status: "SUCCESS", originalPath: { not: null }, finalPath: { not: null }, retries: { none: {} } },
          select: { id: true, layoutSnapshot: true, createdAt: true, finalPath: true, originalPath: true, aspectRatio: true, materialId: true, variantIndex: true, sheet: { select: { sortOrder: true } } },
        })
      : [],
    db.logo.findMany({ where: { brandId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, normalizedPath: true, note: true } }),
    db.customerFavorite.findMany({
      where: { customerId, thumbPath: { not: null } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 80,
      select: { id: true, thumbPath: true, title: true, number: true },
    }),
    // các lượt gắn lên sản phẩm có ảnh sản phẩm AI tạo: ảnh đó dùng lại được làm sản phẩm (vẽ khung lên nó)
    db.consultSession.findMany({
      where: { type: "DESIGN", logo: { brandId } },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: { id: true, aiAnalysis: true },
    }),
  ]);

  const pieces = [...pieceRows].sort(compareSessionImages).flatMap((img, n) => {
    const snap = img.layoutSnapshot as unknown as LayoutSnapshot;
    // ảnh sản phẩm trơn do AI tạo không phải hình để gắn: nó nằm ở danh sách sản phẩm
    if (snap.design?.productGen) return [];
    const label = `Ảnh ${snap.imageNumber ?? n + 1} · ${snap.title}`;
    const grid = snap.design?.stylize;
    if (grid && img.originalPath) {
      // ảnh cách điệu nhiều mẫu: chọn TỪNG MẪU (ô) làm hình gắn; khung của ô tính theo tỉ lệ ảnh, trình duyệt cắt bằng CSS
      const { w, h } = parseAspect(img.aspectRatio);
      const width = 1200;
      const height = Math.round((1200 * h) / w);
      const count = Math.min(grid.cols * grid.rows, Math.max(grid.count, grid.ideas?.length ?? 0));
      const first = grid.first && grid.first > 0 ? grid.first : 1;
      const panels = computeCells({ width, height, cols: grid.cols, rows: grid.rows, count }).map((c) => ({
        panel: c.index,
        number: first + c.index,
        name: grid.ideas?.[c.index]?.name ?? `Mẫu ${first + c.index}`,
        box: [c.x / width, c.y / height, (c.x + c.w) / width, (c.y + c.h) / height] as [number, number, number, number],
      }));
      return [{ id: img.id, label, url: fileUrl(img.originalPath)!, isPiece: false, panels }];
    }
    return [{ id: img.id, label, url: fileUrl(img.finalPath)!, isPiece: !!snap.design?.refLogo }];
  });

  const genSessionIds = sessionRows.filter((s) => {
    const mode = readSessionMode(s.aiAnalysis);
    return mode?.kind === "onProduct" && mode.generated.length > 0;
  });
  const productRows =
    genSessionIds.length > 0
      ? await db.generatedImage.findMany({
          where: { sessionId: { in: genSessionIds.map((s) => s.id) }, status: "SUCCESS", originalPath: { not: null }, finalPath: { not: null }, retries: { none: {} } },
          orderBy: { createdAt: "desc" },
          select: { id: true, layoutSnapshot: true, originalPath: true, sessionId: true },
        })
      : [];
  // hiện ẢNH GỐC AI (không có đầu trang, chân trang của bản hoàn thiện): khung người dùng vẽ tính theo ảnh này, và khung đỏ gửi AI
  // cũng vẽ lên chính ảnh gốc (lib/jobs/on-product.ts, lib/jobs/process.ts), nên tọa độ mới khớp
  const productImages = productRows.flatMap((img) => {
    const gen = (img.layoutSnapshot as unknown as LayoutSnapshot).design?.productGen;
    return gen ? [{ id: img.id, url: fileUrl(img.originalPath)!, label: gen.description, sessionId: img.sessionId }] : [];
  });

  return {
    pieces,
    logos: logoRows.flatMap((l) => (l.normalizedPath ? [{ id: l.id, url: fileUrl(l.normalizedPath)!, note: l.note }] : [])),
    favorites: favoriteRows.flatMap((f) =>
      f.thumbPath && isFavoriteThumbKey(f.thumbPath, brandId) ? [{ id: f.id, path: f.thumbPath, url: fileUrl(f.thumbPath)!, label: f.number ? `Mẫu ${f.number} · ${f.title}` : f.title }] : [],
    ),
    productImages,
  };
}
