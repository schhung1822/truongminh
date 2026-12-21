import "server-only";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { countOnProductImages, type OnProductProduct, type OnProductSource } from "@/lib/design/on-product";
import type { LogoPlacement } from "@/lib/design/placement";
import { validateOnProductRequest } from "@/lib/design/reference";
import type { FavSnapshot } from "@/lib/favorites/pick";
import { cropStylizePanel } from "@/lib/favorites/store";
import { nearestAspect, type AspectRatio } from "@/lib/image-options";
import { drawPlacementMarker } from "@/lib/imaging/placement-marker";
import { DESIGN_BOARD } from "@/lib/pinterest/board-use";
import { renderOnGeneratedProductPrompt, renderOnProductPrompt, renderProductPhotoPrompt, type OnProductSourceKind } from "@/lib/prompts/reference";
import { getSettings, type Settings } from "@/lib/settings";
import { getStorage } from "@/lib/storage";
import { isFavoriteThumbKey, isRefImageKey, refImageKey } from "@/lib/storage/keys";
import type { BuiltImage } from "./built";
import { assertQuota, todayKey } from "./limits";
import { compareSessionImages } from "./order";
import { ensurePinterestPinUrl } from "./pinterest-reference";
import { keepLabelChoice } from "./ref-logo";
import type { LayoutSnapshot } from "./snapshot";

/**
 * GẮN LOGO LÊN SẢN PHẨM (docs/DECISIONS.md D146, mở rộng D194). Người dùng chọn các HÌNH NGUỒN (ảnh logo đã tạo, logo gốc của
 * khách, ảnh bất kỳ đã tải lên hay mẫu cắt trong Yêu thích) và các SẢN PHẨM (ảnh tải lên, mẫu Pinterest, ảnh sản phẩm AI đã tạo,
 * hoặc mô tả để AI tự tạo ảnh sản phẩm), mỗi sản phẩm có thể kèm vị trí gắn (khung vẽ trên ảnh, hoặc vùng và cỡ). Mỗi (hình x
 * sản phẩm) ra một ảnh: AI giữ nguyên sản phẩm và khung cảnh, chỉ gắn thêm logo. Phiên là phiên DESIGN ghi dấu `{ onProduct }`
 * ở aiAnalysis, có phiên cha khi mở từ một phiên (logo theo mẫu, thiết kế...), không có khi mở từ logo.
 *
 * Sản phẩm AI TỰ TẠO đi MỘT BƯỚC (chủ dự án 21/12/2026: hai bước tốn thêm một lượt): ảnh gắn ghi `onProduct.generate` = mô tả
 * sản phẩm, chỉ gửi AI hình nguồn, lời dặn bảo AI vừa vẽ sản phẩm theo mô tả vừa gắn hình lên (renderOnGeneratedProductPrompt).
 * Khung ảnh lấy theo khung thiết kế mặc định. Ảnh "sản phẩm trơn" riêng (`design.productGen`, bản hai bước cũ) không tạo mới
 * nữa, chỉ còn tạo lại được và chọn lại được làm sản phẩm ở các lượt sau.
 *
 * Ảnh gửi AI: 1 = hình nguồn (ảnh GỐC AI của logo đã tạo, hoặc logo đã chuẩn bị cho AI, hoặc ảnh trong kho), 2 = ảnh sản phẩm
 * (bản đã vẽ khung đỏ nếu người dùng vẽ khung; không có khi AI tự vẽ sản phẩm). Khung ảnh lấy theo tỉ lệ của chính ảnh sản phẩm.
 */

/** Tên "kiểu thiết kế" của ảnh khi lượt chỉ có một hình và một sản phẩm. */
export const ON_PRODUCT_STYLE_NAME = "Gắn lên sản phẩm";
/** Tên kiểu và tiêu đề của ảnh sản phẩm trơn do AI tạo (D194). */
export const PRODUCT_GEN_STYLE_NAME = "Ảnh sản phẩm AI tạo";
const PRODUCT_TITLE = "Sản phẩm";
/** Ảnh gắn lên sản phẩm AI tạo chờ ảnh sản phẩm xong: hỏi lại sau ngần này. */
export const PRODUCT_WAIT_MS = 8_000;

/** Hình nguồn đã tra cứu: đủ dữ liệu để dựng bản chụp (ô chất liệu của ảnh logo gốc giữ lại để ảnh hoàn thiện vẫn dán nhãn). */
export type ResolvedSource = {
  source: OnProductSource;
  kind: OnProductSourceKind;
  materialId: string | null;
  cells: LayoutSnapshot["cells"];
  title: string | null;
  /** nhãn ngắn ("Ảnh logo 2", "Logo gốc", "Ảnh tải lên 1") cho tên kiểu khi lượt có nhiều hình */
  label: string;
};

/** Sản phẩm đã tra cứu: ảnh nằm ở đâu, khung ảnh, vị trí gắn và bản có khung đỏ (nếu đã vẽ khung). */
export type ResolvedProduct = {
  productPath?: string;
  pinId?: string;
  productImageId?: string;
  /** AI tự vẽ sản phẩm theo mô tả này trong cùng ảnh với logo (không có ảnh sản phẩm) */
  generate?: string;
  aspectRatio: AspectRatio;
  placement?: LogoPlacement;
  markerPath?: string;
  label: string;
};

/** Dựng dữ liệu MỘT ảnh gắn logo lên sản phẩm. Dùng cho tạo mới và tạo lại. */
export function buildOnProductImage(input: {
  source: ResolvedSource;
  product: ResolvedProduct;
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
    title: source.title ?? (input.productName.trim() || PRODUCT_TITLE),
    imageNumber: input.imageNumber,
    cells: source.cells,
    design: {
      productType: input.productName,
      styleName: input.styleName,
      note: input.note,
      onProduct: {
        source: source.source,
        sourceKind: source.kind,
        ...(source.source.kind === "image" ? { sourceImageId: source.source.imageId } : {}),
        ...(product.generate
          ? { generate: product.generate }
          : product.pinId
            ? { pinId: product.pinId }
            : product.productImageId
              ? { productImageId: product.productImageId }
              : { productPath: product.productPath }),
        ...(product.placement ? { placement: product.placement } : {}),
        ...(product.markerPath ? { markerPath: product.markerPath } : {}),
      },
    },
  };
  return {
    kind: "DESIGN",
    materialId: source.materialId,
    variantIndex: input.variantIndex,
    layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    promptUsed: product.generate
      ? renderOnGeneratedProductPrompt({ description: product.generate, note: input.note, source: source.kind, placement: product.placement })
      : renderOnProductPrompt({ productName: input.productName, note: input.note, source: source.kind, placement: product.placement, marker: !!product.markerPath }),
    model: input.model,
    resolution: input.resolution,
    aspectRatio: product.aspectRatio,
  };
}

/** Dựng dữ liệu MỘT ảnh sản phẩm trơn do AI tạo theo mô tả (D194). */
export function buildProductGenImage(input: {
  description: string;
  placement?: LogoPlacement;
  note: string;
  variantIndex: number;
  imageNumber: number;
  aspectRatio: AspectRatio;
  resolution: string;
  model: string;
}): BuiltImage {
  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: PRODUCT_TITLE,
    imageNumber: input.imageNumber,
    cells: [],
    design: { productType: input.description, styleName: PRODUCT_GEN_STYLE_NAME, note: input.note, productGen: { description: input.description } },
  };
  return {
    kind: "DESIGN",
    materialId: null,
    variantIndex: input.variantIndex,
    layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    promptUsed: renderProductPhotoPrompt({ description: input.description, note: input.note, placement: input.placement }),
    model: input.model,
    resolution: input.resolution,
    aspectRatio: input.aspectRatio,
  };
}

async function aspectOfBuffer(buffer: Buffer, settings: Settings): Promise<AspectRatio> {
  try {
    const meta = await sharp(buffer).metadata();
    return nearestAspect(meta.width ?? 0, meta.height ?? 0, settings.designAspectRatio);
  } catch {
    return settings.designAspectRatio;
  }
}

/** Có khung vẽ thì tạo bản ảnh sản phẩm có khung đỏ, lưu vào thư mục ảnh tải lên của thương hiệu; trả key. */
async function storeMarker(buffer: Buffer, placement: LogoPlacement | undefined, brandId: string): Promise<string | undefined> {
  if (!placement?.box) return undefined;
  const key = refImageKey(brandId);
  await getStorage().put(key, await drawPlacementMarker(buffer, placement.box), { contentType: "image/jpeg" });
  return key;
}

const imageSelect = { id: true, materialId: true, variantIndex: true, createdAt: true, layoutSnapshot: true, originalPath: true, sheet: { select: { sortOrder: true } } } as const;

/** Tra cứu các hình nguồn: chỉ nhận hình của đúng thương hiệu và còn dùng được. Trả lỗi tiếng Việt khi có hình không hợp lệ. */
async function resolveSources(sources: OnProductSource[], brandId: string): Promise<{ error: string } | { sources: ResolvedSource[] }> {
  const storage = getStorage();
  const imageIds = [...new Set(sources.flatMap((s) => (s.kind === "image" || s.kind === "panel" ? [s.imageId] : [])))];
  const logoIds = sources.flatMap((s) => (s.kind === "logo" ? [s.logoId] : []));
  const [images, logos] = await Promise.all([
    imageIds.length > 0
      ? db.generatedImage.findMany({
          where: { id: { in: imageIds }, status: "SUCCESS", originalPath: { not: null }, retries: { none: {} }, session: { logo: { brandId } } },
          select: { ...imageSelect, sessionId: true },
        })
      : [],
    logoIds.length > 0 ? db.logo.findMany({ where: { id: { in: logoIds }, brandId }, select: { id: true } }) : [],
  ]);
  if (images.length !== imageIds.length) return { error: "Có ảnh đã chọn chưa tạo xong, vừa được tạo lại, hoặc không thuộc thương hiệu này. Hãy tải lại trang rồi chọn lại." };
  if (logos.length !== logoIds.length) return { error: "Có logo đã chọn không thuộc thương hiệu này. Hãy tải lại trang rồi chọn lại." };
  for (const s of sources) {
    if (s.kind !== "path") continue;
    if (!isRefImageKey(s.path, brandId) && !isFavoriteThumbKey(s.path, brandId)) return { error: "Có ảnh chưa được lưu vào thương hiệu này. Hãy tải ảnh lên lại." };
    if (!(await storage.exists(s.path))) return { error: "Có ảnh đã chọn không còn trong kho. Hãy tải ảnh lên lại." };
  }

  // số "Ảnh N" của ảnh nguồn đúng như số in trên ảnh ở phiên của nó
  const numberOf = new Map<string, number>();
  for (const sessionId of new Set(images.map((i) => i.sessionId))) {
    const rows = images.filter((i) => i.sessionId === sessionId).sort(compareSessionImages);
    rows.forEach((r, i) => numberOf.set(r.id, (r.layoutSnapshot as unknown as LayoutSnapshot).imageNumber ?? i + 1));
  }
  let logoN = 0;
  let pathN = 0;
  const resolved: ResolvedSource[] = [];
  for (const source of sources) {
    if (source.kind === "image") {
      const row = images.find((i) => i.id === source.imageId)!;
      const snap = row.layoutSnapshot as unknown as LayoutSnapshot;
      // ảnh của lượt gắn trước hay ảnh sản phẩm AI tạo cũng dùng được làm hình nguồn, nhưng chỉ ảnh logo thành phẩm mới chắc là "tấm logo"
      const kind: OnProductSourceKind = snap.design?.refLogo ? "piece" : "any";
      // ảnh nhiều ô (catalog, cách điệu) không mang ô sang ảnh gắn: bản chụp của ảnh gắn là lưới 1x1, nhiều ô làm bước hoàn thiện hỏng
      resolved.push({ source, kind, materialId: row.materialId, cells: snap.cells.length <= 1 ? snap.cells : [], title: snap.title, label: `Ảnh ${numberOf.get(row.id) ?? "?"}` });
    } else if (source.kind === "panel") {
      // một mẫu của ảnh cách điệu: cắt riêng ô đó từ ảnh gốc AI, lưu vào kho ảnh tải lên của thương hiệu rồi dùng như một tấm logo
      const row = images.find((i) => i.id === source.imageId)!;
      const snap = row.layoutSnapshot as unknown as LayoutSnapshot;
      const grid = snap.design?.stylize;
      if (!grid) return { error: `Ảnh ${numberOf.get(row.id) ?? "?"} không phải ảnh cách điệu nhiều mẫu nên không chọn riêng một mẫu được. Hãy chọn cả ảnh.` };
      const data = await cropStylizePanel({ originalPath: row.originalPath, snapshot: snap as unknown as FavSnapshot }, source.panel);
      if (!data) return { error: "Không cắt được mẫu đã chọn từ ảnh cách điệu (ảnh gốc không còn hoặc số mẫu không có). Hãy tải lại trang rồi chọn lại." };
      const key = refImageKey(brandId);
      await storage.put(key, await sharp(data).jpeg({ quality: 92 }).toBuffer(), { contentType: "image/jpeg" });
      const first = grid.first && grid.first > 0 ? grid.first : 1;
      const idea = grid.ideas?.[source.panel];
      resolved.push({ source: { kind: "path", path: key }, kind: "piece", materialId: row.materialId, cells: snap.cells.length <= 1 ? snap.cells : [], title: idea?.name ?? snap.title, label: `Mẫu ${first + source.panel}` });
    } else if (source.kind === "logo") {
      logoN += 1;
      resolved.push({ source, kind: "artwork", materialId: null, cells: [], title: null, label: logoIds.length > 1 ? `Logo ${logoN}` : "Logo gốc" });
    } else {
      pathN += 1;
      const favorite = isFavoriteThumbKey(source.path, brandId);
      resolved.push({ source, kind: favorite ? "piece" : "any", materialId: null, cells: [], title: null, label: `${favorite ? "Mẫu yêu thích" : "Ảnh tải lên"} ${pathN}` });
    }
  }
  return { sources: resolved };
}

/**
 * Tra cứu các sản phẩm có ảnh sẵn (tải lên, Pinterest, ảnh AI đã tạo): kiểm tra ảnh còn đó, đo khung ảnh, vẽ khung đỏ nếu có.
 * Sản phẩm AI tự tạo được xử lý lúc ghi CSDL (phải có mã ảnh sản phẩm trước). Trả lỗi tiếng Việt khi có sản phẩm không dùng được.
 */
async function resolveProducts(products: OnProductProduct[], brandId: string, settings: Settings): Promise<{ error: string } | { products: (ResolvedProduct | { toGenerate: Extract<OnProductProduct, { kind: "generate" }> })[] }> {
  const storage = getStorage();
  const pinIds = products.flatMap((p) => (p.kind === "pin" ? [p.pinId] : []));
  const imageIds = products.flatMap((p) => (p.kind === "image" ? [p.imageId] : []));
  const [pins, images] = await Promise.all([
    pinIds.length > 0 ? db.pinterestPin.findMany({ where: { id: { in: pinIds }, board: DESIGN_BOARD } }) : [],
    imageIds.length > 0
      ? db.generatedImage.findMany({ where: { id: { in: imageIds }, status: "SUCCESS", originalPath: { not: null }, retries: { none: {} }, session: { logo: { brandId } } }, select: { id: true, originalPath: true } })
      : [],
  ]);
  if (pins.length !== pinIds.length) return { error: "Có mẫu Pinterest đã chọn không còn trong kho mẫu dùng để tạo ảnh. Hãy chọn lại mẫu." };
  if (images.length !== imageIds.length) return { error: "Có ảnh sản phẩm AI đã tạo không còn dùng được (đã tạo lại hoặc bị xóa). Hãy chọn lại." };

  const out: (ResolvedProduct | { toGenerate: Extract<OnProductProduct, { kind: "generate" }> })[] = [];
  const counts = { upload: 0, pin: 0, image: 0 };
  for (const p of products) {
    if (p.kind === "generate") {
      out.push({ toGenerate: p });
      continue;
    }
    counts[p.kind] += 1;
    let buffer: Buffer;
    let where: Pick<ResolvedProduct, "productPath" | "pinId" | "productImageId">;
    try {
      if (p.kind === "upload") {
        if (!isRefImageKey(p.path, brandId) || !(await storage.exists(p.path))) return { error: "Có ảnh sản phẩm chưa được lưu. Hãy tải ảnh sản phẩm lên lại." };
        buffer = await storage.get(p.path);
        where = { productPath: p.path };
      } else if (p.kind === "pin") {
        const pin = pins.find((x) => x.id === p.pinId)!;
        // Ảnh mẫu phải tải được ngay từ bây giờ (lúc tạo ảnh cũng cần đúng ảnh này): hỏng thì dừng sớm, chưa trừ lượt nào.
        await ensurePinterestPinUrl(pin);
        const localPath = pin.localPath ?? (await db.pinterestPin.findUnique({ where: { id: p.pinId }, select: { localPath: true } }))?.localPath;
        if (!localPath) throw new Error("mẫu Pinterest chưa có bản tải về");
        buffer = await storage.get(localPath);
        where = { pinId: p.pinId };
      } else {
        const row = images.find((x) => x.id === p.imageId)!;
        buffer = await storage.get(row.originalPath!);
        where = { productImageId: p.imageId };
      }
    } catch (e) {
      console.error(`Gắn logo lên sản phẩm: không đọc được ảnh sản phẩm (${p.kind}):`, e);
      return {
        error: p.kind === "pin" ? "Không tải được một mẫu Pinterest đã chọn (ảnh có thể đã bị gỡ trên Pinterest). Hãy chọn mẫu khác." : "Không đọc được một ảnh sản phẩm đã chọn. Hãy chọn lại hoặc tải ảnh lên lại.",
      };
    }
    const aspectRatio = await aspectOfBuffer(buffer, settings);
    const markerPath = await storeMarker(buffer, p.placement, brandId);
    const label = p.kind === "pin" ? `Mẫu Pinterest ${counts.pin}` : p.kind === "image" ? `Sản phẩm AI ${counts.image}` : `Sản phẩm ${counts.upload}`;
    out.push({ ...where, aspectRatio, ...(p.placement ? { placement: p.placement } : {}), ...(markerPath ? { markerPath } : {}), label });
  }
  return { products: out };
}

/**
 * Tạo phiên "gắn logo lên sản phẩm": mỗi (hình nguồn x sản phẩm) một ảnh PENDING kèm lượt dùng; sản phẩm AI tự vẽ cũng chỉ một
 * ảnh (vẽ và gắn cùng lúc). Việc gọi AI chạy sau (kickSession). Mở từ một phiên (`parentSessionId`) hoặc từ logo (`logoId`).
 */
export async function createOnProductSession(
  user: SessionUser,
  input: { parentSessionId?: string | null; logoId?: string | null; sources: OnProductSource[]; products: OnProductProduct[]; productName: string; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const productName = input.productName.trim().slice(0, 200);
  const note = input.note.trim().slice(0, 1000);
  const invalid = validateOnProductRequest({ sourceCount: input.sources.length, productCount: input.products.length });
  if (invalid) return { error: invalid };

  let parent: { id: string; logoId: string; logo: { brandId: string } } | null = null;
  if (input.parentSessionId) {
    parent = await db.consultSession.findUnique({ where: { id: input.parentSessionId }, select: { id: true, logoId: true, logo: { select: { brandId: true } } } });
    if (!parent) return { error: "Không tìm thấy phiên." };
  }
  const logo = parent ? { id: parent.logoId, brandId: parent.logo.brandId } : input.logoId ? await db.logo.findUnique({ where: { id: input.logoId }, select: { id: true, brandId: true } }) : null;
  if (!logo) return { error: "Không tìm thấy logo." };
  const brandId = logo.brandId;

  const settings = await getSettings();
  const srcs = await resolveSources(input.sources, brandId);
  if ("error" in srcs) return srcs;
  const quotaError = await assertQuota(user, countOnProductImages(srcs.sources.length, input.products));
  if (quotaError) return { error: quotaError };
  const prods = await resolveProducts(input.products, brandId, settings);
  if ("error" in prods) return prods;

  const many = { sources: srcs.sources.length > 1, products: input.products.length > 1 };
  const styleNameOf = (source: ResolvedSource, productLabel: string) => [many.sources ? source.label : "", many.products ? productLabel : ""].filter(Boolean).join(" · ") || ON_PRODUCT_STYLE_NAME;
  const generated = input.products.flatMap((p) => (p.kind === "generate" ? [p.description] : []));
  const mode = {
    onProduct: {
      productPaths: input.products.flatMap((p) => (p.kind === "upload" ? [p.path] : [])),
      pinIds: input.products.flatMap((p) => (p.kind === "pin" ? [p.pinId] : [])),
      productImageIds: input.products.flatMap((p) => (p.kind === "image" ? [p.imageId] : [])),
      generated,
    },
  };
  const day = todayKey();
  const common = { productName, note, resolution: settings.designResolution, model: settings.imageModel };

  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({
      data: {
        type: "DESIGN",
        logoId: logo.id,
        parentId: parent?.id ?? null,
        productType: productName || generated[0] || null,
        note: note || null,
        aiAnalysis: mode as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });
    const createImage = async (data: BuiltImage) => {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
      const pinId = (data.layoutSnapshot as unknown as LayoutSnapshot).design?.onProduct?.pinId;
      if (pinId) await tx.generatedImageStyleRefPin.create({ data: { imageId: image.id, pinId } });
      return image.id;
    };

    // sản phẩm AI tự vẽ: một bước, AI vẽ sản phẩm và gắn hình trong cùng ảnh (khung ảnh theo khung thiết kế mặc định)
    let n = 0;
    let genN = 0;
    const products: ResolvedProduct[] = prods.products.map((p) => {
      if (!("toGenerate" in p)) return p;
      genN += 1;
      return { generate: p.toGenerate.description, aspectRatio: settings.designAspectRatio, ...(p.toGenerate.placement ? { placement: p.toGenerate.placement } : {}), label: generated.length > 1 ? `AI tạo ${genN}` : "AI tạo" };
    });
    for (const source of srcs.sources) {
      for (const product of products) {
        await createImage(buildOnProductImage({ source, product, styleName: styleNameOf(source, product.label), variantIndex: n, imageNumber: n + 1, ...common }));
        n += 1;
      }
    }
    return session.id;
  });
  return { sessionId };
}

/** Dựng lại dữ liệu cho "Tạo lại" một ảnh gắn logo lên sản phẩm: cùng hình, cùng sản phẩm, cùng vị trí, cùng khung, lời dặn hiện tại. */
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
  const source: OnProductSource | undefined = on.source ?? (on.sourceImageId ? { kind: "image", imageId: on.sourceImageId } : undefined);
  if (!source) return { error: "Ảnh này thiếu thông tin hình nguồn để tạo lại." };
  const [session, settings] = await Promise.all([
    db.consultSession.findUnique({ where: { id: old.sessionId }, select: { productType: true, note: true } }),
    getSettings(),
  ]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
  // loại hình nguồn ghi sẵn trong bản chụp (D194); bản chụp cũ (trước D194) chỉ có ảnh logo theo mẫu nên là tấm logo
  const sourceKind: OnProductSourceKind = on.sourceKind ?? (source.kind === "logo" ? "artwork" : source.kind === "path" ? (/\/favorites\//.test(source.path) ? "piece" : "any") : "piece");

  const built = buildOnProductImage({
    source: { source, kind: sourceKind, materialId: old.materialId, cells: snap.cells, title: snap.title, label: "" },
    product: {
      productPath: on.productPath,
      pinId: on.pinId,
      productImageId: on.productImageId,
      generate: on.generate,
      aspectRatio: old.aspectRatio as AspectRatio,
      placement: on.placement,
      markerPath: on.markerPath,
      label: "",
    },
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

/** Dựng lại dữ liệu cho "Tạo lại" một ảnh sản phẩm trơn do AI tạo (D194). Các ảnh gắn trỏ tới ảnh cũ sẽ theo bản mới nhất. */
export async function rebuildProductGenImage(old: { sessionId: string; variantIndex: number; layoutSnapshot: unknown; aspectRatio: string; resolution: string }): Promise<{ error: string } | { data: BuiltImage }> {
  const snap = old.layoutSnapshot as LayoutSnapshot;
  const gen = snap.design?.productGen;
  if (!gen) return { error: "Ảnh này thiếu mô tả sản phẩm để tạo lại." };
  const [session, settings] = await Promise.all([db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true } }), getSettings()]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
  const built = buildProductGenImage({
    description: gen.description,
    note: session.note ?? "",
    variantIndex: old.variantIndex,
    imageNumber: snap.imageNumber ?? 1,
    aspectRatio: old.aspectRatio as AspectRatio,
    resolution: old.resolution,
    model: settings.imageModel,
  });
  return { data: { ...built, layoutSnapshot: keepLabelChoice(built.layoutSnapshot, snap) } };
}
