import "server-only";
import sharp from "sharp";
import { db } from "@/lib/db";
import { computeCells } from "@/lib/grid/layout";
import { WEBP_QUALITY } from "@/lib/imaging/webp";
import { compareSessionImages } from "@/lib/jobs/order";
import { fileUrl, getStorage } from "@/lib/storage";
import { favoriteKey } from "@/lib/storage/keys";
import { designKey, materialFavKey, stylizeKey, type FavoriteKindValue } from "./keys";
import type { FavImage, FavoriteItem, FavSnapshot } from "./pick";

/**
 * Thư mục YÊU THÍCH của khách hàng (docs/DECISIONS.md D190): đọc, thêm, bỏ. Web (thả tim ở trang phiên ảnh, thư mục Yêu thích
 * trong thư mục khách) và trợ lý Zalo ("thích mẫu 3") cùng gọi các hàm ở đây, nên hai nơi luôn cho cùng một kết quả.
 */

/** Ảnh đã nạp kèm chỗ của nó trong cây thư mục, đủ để chọn món theo số và cắt riêng một mẫu. */
export type LoadedFavImage = FavImage & {
  customerId: string;
  brandId: string;
  sessionId: string;
  originalPath: string | null;
  finalPath: string | null;
  createdAt: Date;
};

/**
 * Các ảnh đã xong của những phiên này, theo thứ tự phiên đưa vào rồi thứ tự hiển thị trong phiên. Chỉ lấy bản mới nhất của mỗi
 * chỗ (ảnh đã được tạo lại thì bỏ bản cũ), đúng như trang phiên ảnh và ảnh bot gửi đi.
 */
export async function loadFavImages(sessionIds: string[]): Promise<LoadedFavImage[]> {
  const ids = [...new Set(sessionIds)];
  if (ids.length === 0) return [];
  const rows = await db.generatedImage.findMany({
    where: { sessionId: { in: ids }, retries: { none: {} } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      status: true,
      sessionId: true,
      materialId: true,
      variantIndex: true,
      createdAt: true,
      layoutSnapshot: true,
      originalPath: true,
      finalPath: true,
      sheet: { select: { sortOrder: true } },
      session: { select: { logoId: true, logo: { select: { brandId: true, brand: { select: { name: true, customerId: true } } } } } },
    },
  });
  const out: LoadedFavImage[] = [];
  for (const sessionId of ids) {
    const list = rows.filter((r) => r.sessionId === sessionId).sort(compareSessionImages);
    list.forEach((r, i) => {
      if (r.status !== "SUCCESS") return;
      out.push({
        id: r.id,
        kind: r.kind,
        brandName: r.session.logo.brand.name,
        logoId: r.session.logoId,
        snapshot: (r.layoutSnapshot ?? {}) as unknown as FavSnapshot,
        order: i + 1,
        customerId: r.session.logo.brand.customerId,
        brandId: r.session.logo.brandId,
        sessionId: r.sessionId,
        originalPath: r.originalPath,
        finalPath: r.finalPath,
        createdAt: r.createdAt,
      });
    });
  }
  return out;
}

/** Một ảnh đã xong, kèm số thứ tự của nó trong phiên. Không có, chưa xong, hoặc đã bị tạo lại: null. */
export async function loadFavImage(imageId: string): Promise<LoadedFavImage | null> {
  const row = await db.generatedImage.findUnique({ where: { id: imageId }, select: { sessionId: true } });
  if (!row) return null;
  return (await loadFavImages([row.sessionId])).find((i) => i.id === imageId) ?? null;
}

/** Khóa chống trùng của một món (lib/favorites/keys.ts). */
export function itemKeyOf(item: FavoriteItem): string {
  if (item.kind === "MATERIAL") return materialFavKey(item.material.id);
  if (item.kind === "STYLIZE") return stylizeKey(item.imageId, item.panel);
  return designKey(item.imageId);
}

/**
 * Cắt riêng một mẫu (một ô) của ảnh cách điệu từ ảnh gốc AI vẽ (chưa có số và khung), lưu vào kho. Không cắt được (ảnh gốc đã
 * mất, kho lỗi) thì trả null: món vẫn được lưu, giao diện hiện cả tấm ảnh thay vào.
 */
async function cropPanel(image: { originalPath: string | null; brandId: string; snapshot: FavSnapshot }, panel: number): Promise<string | null> {
  try {
    const data = await cropStylizePanel(image, panel);
    if (!data) return null;
    const key = favoriteKey(image.brandId);
    await getStorage().put(key, data, { contentType: "image/webp" });
    return key;
  } catch (e) {
    console.error("Cắt mẫu cách điệu cho thư mục Yêu thích lỗi:", e);
    return null;
  }
}

/**
 * Cắt một ô của ảnh cách điệu từ ảnh gốc AI (chưa có số và khung) thành ảnh WEBP trong bộ nhớ. Dùng cho thư mục Yêu thích và
 * cho "gắn mẫu N lên sản phẩm" (D194). Ảnh không phải ảnh cách điệu, ô ngoài lưới, hay ảnh gốc đã mất thì null; kho lỗi thì ném.
 */
export async function cropStylizePanel(image: { originalPath: string | null; snapshot: FavSnapshot }, panel: number): Promise<Buffer | null> {
  const grid = image.snapshot.design?.stylize;
  if (!image.originalPath || !grid) return null;
  const source = await getStorage().get(image.originalPath);
  const meta = await sharp(source).metadata();
  if (!meta.width || !meta.height) return null;
  const count = Math.min(grid.cols * grid.rows, Math.max(panel + 1, grid.ideas?.length ?? 0));
  if (panel < 0 || panel >= count) return null;
  const cell = computeCells({ width: meta.width, height: meta.height, cols: grid.cols, rows: grid.rows, count })[panel];
  if (!cell || cell.w < 8 || cell.h < 8) return null;
  return sharp(source).extract({ left: cell.x, top: cell.y, width: cell.w, height: cell.h }).webp({ quality: WEBP_QUALITY }).toBuffer();
}

const isUniqueClash = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

export type AddFavoritesResult = { added: FavoriteItem[]; existed: FavoriteItem[] };

/**
 * Thêm các món vào thư mục Yêu thích của một khách. Món đã có thì để nguyên (trả ở `existed`), không báo lỗi: hai người cùng
 * thả tim một mẫu là chuyện thường. Nơi gọi phải tự kiểm tra các món đúng là của khách này (ảnh thuộc thư mục của khách).
 */
export async function addFavorites(input: { customerId: string; items: FavoriteItem[]; userId: string; source: "WEB" | "ZALO" }): Promise<AddFavoritesResult> {
  const result: AddFavoritesResult = { added: [], existed: [] };
  const items = [...new Map(input.items.map((i) => [itemKeyOf(i), i])).values()];
  if (items.length === 0) return result;

  const keys = items.map(itemKeyOf);
  const materialIds = [...new Set(items.map((i) => i.material?.id).filter((x): x is string => !!x))];
  const imageIds = [...new Set(items.flatMap((i) => (i.kind === "MATERIAL" ? [] : [i.imageId])))];
  const [had, materials, images] = await Promise.all([
    db.customerFavorite.findMany({ where: { customerId: input.customerId, itemKey: { in: keys } }, select: { itemKey: true } }),
    // chất liệu trong bản chụp của ảnh cũ có thể đã bị xóa: khi đó chỉ giữ chữ, không giữ liên kết
    materialIds.length ? db.material.findMany({ where: { id: { in: materialIds } }, select: { id: true } }) : [],
    imageIds.length
      ? db.generatedImage.findMany({
          where: { id: { in: imageIds } },
          select: { id: true, originalPath: true, layoutSnapshot: true, session: { select: { logo: { select: { brandId: true } } } } },
        })
      : [],
  ]);
  const hadKeys = new Set(had.map((h) => h.itemKey));
  const liveMaterials = new Set(materials.map((m) => m.id));
  const imageById = new Map(images.map((i) => [i.id, i]));

  for (const item of items) {
    const itemKey = itemKeyOf(item);
    if (hadKeys.has(itemKey)) {
      result.existed.push(item);
      continue;
    }
    const materialId = item.material && liveMaterials.has(item.material.id) ? item.material.id : null;
    let thumbPath: string | null = null;
    if (item.kind === "STYLIZE" && item.panel != null) {
      const img = imageById.get(item.imageId);
      if (img) thumbPath = await cropPanel({ originalPath: img.originalPath, brandId: img.session.logo.brandId, snapshot: (img.layoutSnapshot ?? {}) as unknown as FavSnapshot }, item.panel);
    }
    try {
      await db.customerFavorite.create({
        data: {
          customerId: input.customerId,
          kind: item.kind,
          itemKey,
          imageId: item.kind === "MATERIAL" ? null : imageById.has(item.imageId) ? item.imageId : null,
          panel: item.kind === "STYLIZE" ? item.panel : null,
          number: item.number,
          materialId,
          logoId: item.kind === "MATERIAL" ? null : item.logoId,
          title: item.kind === "MATERIAL" ? `${item.material.code} - ${item.material.name}`.slice(0, 200) : item.title,
          detail: item.kind === "MATERIAL" ? null : item.detail,
          recipe: item.kind === "STYLIZE" ? item.recipe : null,
          thumbPath,
          source: input.source,
          createdById: input.userId,
        },
      });
      result.added.push(item);
    } catch (e) {
      if (thumbPath) await getStorage().delete(thumbPath).catch(() => {});
      // hai người cùng thả tim một món trong cùng một lúc: người đến sau coi như món đã có
      if (!isUniqueClash(e)) throw e;
      result.existed.push(item);
    }
  }
  return result;
}

/**
 * Bỏ các món khỏi thư mục Yêu thích của một khách, theo mã dòng hoặc theo khóa món. Trả số món đã bỏ. Ảnh cắt riêng của món
 * (file do chính thư mục Yêu thích tạo ra, không dùng ở đâu khác) được dọn theo; ảnh nguồn và chất liệu không bị đụng tới.
 */
export async function removeFavorites(input: { customerId: string; ids?: string[]; itemKeys?: string[] }): Promise<number> {
  const ids = input.ids ?? [];
  const itemKeys = input.itemKeys ?? [];
  if (ids.length === 0 && itemKeys.length === 0) return 0;
  const rows = await db.customerFavorite.findMany({
    where: { customerId: input.customerId, OR: [...(ids.length ? [{ id: { in: ids } }] : []), ...(itemKeys.length ? [{ itemKey: { in: itemKeys } }] : [])] },
    select: { id: true, thumbPath: true },
  });
  if (rows.length === 0) return 0;
  const { count } = await db.customerFavorite.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  const storage = getStorage();
  await Promise.all(rows.map((r) => (r.thumbPath ? storage.delete(r.thumbPath).catch(() => {}) : null)));
  return count;
}

/** Khóa của mọi món khách đang yêu thích, để giao diện biết ô nào, ảnh nào, chất liệu nào đang được thả tim. */
export async function favoriteKeys(customerId: string): Promise<string[]> {
  const rows = await db.customerFavorite.findMany({ where: { customerId }, select: { itemKey: true } });
  return rows.map((r) => r.itemKey);
}

/** Số món yêu thích theo loại của từng khách (khách không có món nào thì không có trong kết quả). */
export async function favoriteCounts(customerIds: string[]): Promise<Map<string, Record<FavoriteKindValue, number>>> {
  const out = new Map<string, Record<FavoriteKindValue, number>>();
  if (customerIds.length === 0) return out;
  const groups = await db.customerFavorite.groupBy({ by: ["customerId", "kind"], where: { customerId: { in: customerIds } }, _count: { _all: true } });
  for (const g of groups) {
    const row = out.get(g.customerId) ?? { STYLIZE: 0, MATERIAL: 0, DESIGN: 0 };
    row[g.kind] = g._count._all;
    out.set(g.customerId, row);
  }
  return out;
}

/** Một món trong thư mục Yêu thích, dạng gửi xuống trình duyệt. */
export type FavoriteView = {
  id: string;
  kind: FavoriteKindValue;
  itemKey: string;
  title: string;
  detail: string | null;
  /** số in trên ảnh lúc lưu ("mẫu 7") */
  number: number | null;
  /** ảnh nhỏ để xem trong thư mục: ảnh cắt riêng của mẫu, ảnh hoàn thiện của tấm ảnh, hoặc ảnh mẫu chất liệu */
  imageUrl: string | null;
  /** ảnh lớn khi bấm xem (cả tấm ảnh hoàn thiện có số và tên kiểu) */
  fullUrl: string | null;
  /** phiên ảnh chứa món này, để mở lại; null khi ảnh nguồn đã bị xóa */
  sessionId: string | null;
  brandName: string | null;
  material: { id: string; code: string; name: string } | null;
  source: "WEB" | "ZALO";
  createdByName: string;
  createdAt: string;
};

/** Mọi món trong thư mục Yêu thích của một khách, mới nhất trước. */
export async function listFavorites(customerId: string): Promise<FavoriteView[]> {
  const rows = await db.customerFavorite.findMany({
    where: { customerId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: {
      image: { select: { finalPath: true, status: true, sessionId: true } },
      material: { select: { id: true, code: true, name: true, layer1Path: true, referencePath: true } },
      logo: { select: { brand: { select: { name: true } } } },
      createdBy: { select: { name: true } },
    },
  });
  return rows.map((r) => {
    const finalUrl = r.image?.status === "SUCCESS" ? fileUrl(r.image.finalPath) : null;
    const materialUrl = r.material ? fileUrl(r.material.layer1Path ?? r.material.referencePath) : null;
    return {
      id: r.id,
      kind: r.kind,
      itemKey: r.itemKey,
      title: r.title,
      detail: r.detail,
      number: r.number,
      imageUrl: r.kind === "MATERIAL" ? materialUrl : (fileUrl(r.thumbPath) ?? finalUrl),
      fullUrl: r.kind === "MATERIAL" ? materialUrl : (finalUrl ?? fileUrl(r.thumbPath)),
      sessionId: r.image?.sessionId ?? null,
      brandName: r.logo?.brand.name ?? null,
      material: r.material ? { id: r.material.id, code: r.material.code, name: r.material.name } : null,
      source: r.source === "ZALO" ? "ZALO" : "WEB",
      createdByName: r.createdBy.name,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/**
 * Các KIỂU cách điệu khách đã ưng (mới nhất trước, mỗi tên kiểu một lần), để AI nghĩ kiểu cách điệu lần sau biết gu của khách
 * (lib/jobs/stylize.ts). Chỉ lấy chữ: tên kiểu và ý tưởng tiếng Việt.
 */
export async function loadLikedStyles(customerId: string, limit = 6): Promise<{ name: string; desc: string | null }[]> {
  const rows = await db.customerFavorite.findMany({
    where: { customerId, kind: "STYLIZE", panel: { not: null } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 40,
    select: { title: true, detail: true },
  });
  const seen = new Set<string>();
  const out: { name: string; desc: string | null }[] = [];
  for (const r of rows) {
    const key = r.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name: r.title, desc: r.detail });
    if (out.length >= limit) break;
  }
  return out;
}
