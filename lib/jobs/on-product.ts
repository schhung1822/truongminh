import "server-only";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { validateOnProductRequest } from "@/lib/design/reference";
import { nearestAspect, type AspectRatio } from "@/lib/image-options";
import { DESIGN_BOARD } from "@/lib/pinterest/board-use";
import { renderOnProductPrompt } from "@/lib/prompts/reference";
import { getSettings, type Settings } from "@/lib/settings";
import { getStorage } from "@/lib/storage";
import { isRefImageKey } from "@/lib/storage/keys";
import type { BuiltImage } from "./built";
import { assertQuota, todayKey } from "./limits";
import { compareSessionImages } from "./order";
import { ensurePinterestPinUrl } from "./pinterest-reference";
import { keepLabelChoice } from "./ref-logo";
import { readSessionMode } from "./session-mode";
import type { LayoutSnapshot } from "./snapshot";

/**
 * GẮN LOGO LÊN SẢN PHẨM (docs/DECISIONS.md D146): từ một phiên "logo theo mẫu tham chiếu" đã có ảnh, người dùng chọn các ảnh
 * logo ưng ý rồi đưa ảnh sản phẩm (tải lên, hoặc chọn mẫu trong kho Pinterest). Mỗi (ảnh logo x sản phẩm) ra một ảnh: AI giữ
 * nguyên sản phẩm và khung cảnh trong ảnh sản phẩm, chỉ gắn thêm tấm logo. Phiên tạo ra là phiên DESIGN con của phiên logo
 * theo mẫu, ghi dấu `{ onProduct: ... }` ở aiAnalysis.
 *
 * Ảnh gửi AI: 1 = ảnh GỐC AI của logo đã tạo (originalPath, chưa có đầu trang và nhãn), 2 = ảnh sản phẩm. Khung ảnh lấy theo
 * tỉ lệ của chính ảnh sản phẩm để AI không phải dựng lại bố cục.
 */

/** Tên "kiểu thiết kế" của ảnh khi lượt chỉ có một logo và một sản phẩm. */
export const ON_PRODUCT_STYLE_NAME = "Gắn lên sản phẩm";

type Product = { productPath?: string; pinId?: string; aspectRatio: AspectRatio };
type Source = { id: string; materialId: string | null; snapshot: LayoutSnapshot };

/** Dựng dữ liệu MỘT ảnh gắn logo lên sản phẩm. Dùng cho tạo mới và tạo lại. */
export function buildOnProductImage(input: {
  source: Source;
  product: Product;
  /** nhãn phụ của ảnh, ví dụ "Ảnh logo 2 · Sản phẩm 1" */
  styleName: string;
  variantIndex: number;
  imageNumber: number;
  productName: string;
  note: string;
  resolution: string;
  model: string;
}): BuiltImage {
  const { source, product } = input;
  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: source.snapshot.title,
    imageNumber: input.imageNumber,
    // giữ ô chất liệu của ảnh logo nguồn để ảnh hoàn thiện vẫn dán nhãn chất liệu (logo không dùng chất liệu thì không có ô)
    cells: source.snapshot.cells,
    design: {
      productType: input.productName,
      styleName: input.styleName,
      note: input.note,
      onProduct: { sourceImageId: source.id, ...(product.pinId ? { pinId: product.pinId } : { productPath: product.productPath }) },
    },
  };
  return {
    kind: "DESIGN",
    materialId: source.materialId,
    variantIndex: input.variantIndex,
    layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    promptUsed: renderOnProductPrompt({ productName: input.productName, note: input.note }),
    model: input.model,
    resolution: input.resolution,
    aspectRatio: product.aspectRatio,
  };
}

/** Tỉ lệ khung gần nhất với ảnh đang nằm trong kho; không đọc được thì dùng tỉ lệ ảnh thiết kế trong Cấu hình. */
async function aspectOfStored(key: string, settings: Settings): Promise<AspectRatio> {
  try {
    const meta = await sharp(await getStorage().get(key)).metadata();
    return nearestAspect(meta.width ?? 0, meta.height ?? 0, settings.designAspectRatio);
  } catch {
    return settings.designAspectRatio;
  }
}

/**
 * Tạo phiên "gắn logo lên sản phẩm": với mỗi ảnh logo đã chọn và mỗi sản phẩm tạo một ảnh PENDING kèm lượt dùng. Việc gọi AI
 * chạy sau (kickSession). `productPaths` là key ảnh sản phẩm đã tải lên, `pinIds` là mẫu trong kho Pinterest.
 */
export async function createOnProductSession(
  user: SessionUser,
  input: { parentSessionId: string; sourceImageIds: string[]; productPaths: string[]; pinIds: string[]; productName: string; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const sourceIds = [...new Set(input.sourceImageIds)];
  const productPaths = [...new Set(input.productPaths)];
  const pinIds = [...new Set(input.pinIds)];
  const productName = input.productName.trim().slice(0, 200);
  const note = input.note.trim().slice(0, 1000);

  const invalid = validateOnProductRequest({ sourceCount: sourceIds.length, productCount: productPaths.length + pinIds.length });
  if (invalid) return { error: invalid };

  const parent = await db.consultSession.findUnique({
    where: { id: input.parentSessionId },
    select: { id: true, type: true, parentId: true, logoId: true, aiAnalysis: true, logo: { select: { brandId: true } } },
  });
  if (!parent) return { error: "Không tìm thấy phiên." };
  if (parent.type !== "DESIGN" || parent.parentId || readSessionMode(parent.aiAnalysis)?.kind !== "refLogo") {
    return { error: "Chỉ gắn lên sản phẩm được từ một phiên logo theo mẫu tham chiếu." };
  }

  // chỉ nhận ảnh logo đã xong của chính phiên này, bản mới nhất (không phải bản đã được tạo lại)
  const rows = await db.generatedImage.findMany({
    where: { id: { in: sourceIds }, sessionId: parent.id, status: "SUCCESS", originalPath: { not: null }, retries: { none: {} } },
    select: { id: true, materialId: true, variantIndex: true, createdAt: true, layoutSnapshot: true, sheet: { select: { sortOrder: true } } },
  });
  if (rows.length !== sourceIds.length) return { error: "Có ảnh logo đã chọn chưa tạo xong hoặc vừa được tạo lại. Hãy tải lại trang rồi chọn lại." };
  rows.sort(compareSessionImages); // cùng thứ tự với trang phiên
  const sources: Source[] = rows.map((r) => ({ id: r.id, materialId: r.materialId, snapshot: r.layoutSnapshot as unknown as LayoutSnapshot }));

  const brandId = parent.logo.brandId;
  if (productPaths.some((key) => !isRefImageKey(key, brandId))) return { error: "Có ảnh sản phẩm chưa được lưu. Hãy tải ảnh sản phẩm lên lại." };
  const storage = getStorage();
  for (const key of productPaths) {
    if (!(await storage.exists(key))) return { error: "Có ảnh sản phẩm chưa được lưu. Hãy tải ảnh sản phẩm lên lại." };
  }
  const pinRows = pinIds.length > 0 ? await db.pinterestPin.findMany({ where: { id: { in: pinIds }, board: DESIGN_BOARD } }) : [];
  if (pinRows.length !== pinIds.length) {
    return { error: "Có mẫu Pinterest đã chọn không còn trong kho mẫu dùng để tạo ảnh. Hãy chọn lại mẫu." };
  }

  const total = sources.length * (productPaths.length + pinIds.length);
  const quotaError = await assertQuota(user, total);
  if (quotaError) return { error: quotaError };

  const settings = await getSettings();
  const products: Product[] = [];
  for (const key of productPaths) products.push({ productPath: key, aspectRatio: await aspectOfStored(key, settings) });
  for (const pinId of pinIds) {
    const pin = pinRows.find((p) => p.id === pinId)!;
    // Ảnh mẫu phải tải được ngay từ bây giờ (lúc tạo ảnh cũng cần đúng ảnh này): hỏng thì dừng sớm, chưa trừ lượt nào.
    try {
      await ensurePinterestPinUrl(pin);
    } catch (e) {
      console.error(`Gắn logo lên sản phẩm: không tải được ảnh mẫu Pinterest ${pinId}:`, e);
      return { error: "Không tải được một mẫu Pinterest đã chọn (ảnh có thể đã bị gỡ trên Pinterest). Hãy chọn mẫu khác." };
    }
    const localPath = pin.localPath ?? (await db.pinterestPin.findUnique({ where: { id: pinId }, select: { localPath: true } }))?.localPath;
    products.push({ pinId, aspectRatio: localPath ? await aspectOfStored(localPath, settings) : settings.designAspectRatio });
  }

  const built: BuiltImage[] = [];
  for (const [si, source] of sources.entries()) {
    for (const [pi, product] of products.entries()) {
      const styleName = [sources.length > 1 ? `Ảnh logo ${source.snapshot.imageNumber ?? si + 1}` : "", products.length > 1 ? `Sản phẩm ${pi + 1}` : ""].filter(Boolean).join(" · ") || ON_PRODUCT_STYLE_NAME;
      built.push(
        buildOnProductImage({ source, product, styleName, variantIndex: built.length, imageNumber: built.length + 1, productName, note, resolution: settings.designResolution, model: settings.imageModel }),
      );
    }
  }

  const day = todayKey();
  const mode = { onProduct: { productPaths, pinIds } };
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({
      data: {
        type: "DESIGN",
        logoId: parent.logoId,
        parentId: parent.id,
        productType: productName || null,
        note: note || null,
        aiAnalysis: mode as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });
    for (const data of built) {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
      const pinId = (data.layoutSnapshot as unknown as LayoutSnapshot).design?.onProduct?.pinId;
      if (pinId) await tx.generatedImageStyleRefPin.create({ data: { imageId: image.id, pinId } });
    }
    return session.id;
  });
  return { sessionId };
}

/** Dựng lại dữ liệu cho "Tạo lại" một ảnh gắn logo lên sản phẩm: cùng ảnh logo, cùng sản phẩm, cùng khung, lời dặn hiện tại. */
export async function rebuildOnProductImage(old: {
  sessionId: string;
  materialId: string | null;
  variantIndex: number;
  layoutSnapshot: unknown;
  aspectRatio: string;
  resolution: string;
}): Promise<{ error: string } | { data: BuiltImage }> {
  const snap = old.layoutSnapshot as LayoutSnapshot;
  const on = snap.design?.onProduct;
  if (!on) return { error: "Ảnh này thiếu thông tin sản phẩm để tạo lại." };
  const [session, settings] = await Promise.all([
    db.consultSession.findUnique({ where: { id: old.sessionId }, select: { productType: true, note: true } }),
    getSettings(),
  ]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };

  const built = buildOnProductImage({
    source: { id: on.sourceImageId, materialId: old.materialId, snapshot: snap },
    product: { productPath: on.productPath, pinId: on.pinId, aspectRatio: old.aspectRatio as AspectRatio },
    styleName: snap.design?.styleName ?? ON_PRODUCT_STYLE_NAME,
    variantIndex: old.variantIndex,
    imageNumber: snap.imageNumber ?? 1,
    productName: session.productType ?? "",
    note: session.note ?? "",
    resolution: old.resolution,
    model: settings.imageModel,
  });
  return { data: { ...built, layoutSnapshot: keepLabelChoice(built.layoutSnapshot, snap) } };
}
