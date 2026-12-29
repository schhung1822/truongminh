import "server-only";
import type { GeneratedImage, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getProvider } from "@/lib/providers";
import { ProviderFatalError, ProviderRateLimitError } from "@/lib/providers/types";
import { FRAME_VERSION } from "@/lib/imaging/geometry";
import { opaqueAiImage } from "@/lib/imaging/opaque";
import { stitchTiles } from "@/lib/imaging/stitch";
import { toWebp } from "@/lib/imaging/webp";
import { drawPlacementMarker } from "@/lib/imaging/placement-marker";
import { getStorage } from "@/lib/storage";
import { mockupKey, refImageKey } from "@/lib/storage/keys";
import { mapLimit } from "./async";
import { renderFinal } from "./finish";
import { ensureStoredImageUrl, InputImageError } from "./extra-refs";
import { PRODUCT_WAIT_MS } from "./on-product";
import { ensurePinterestPinUrl, PinterestReferenceError } from "./pinterest-reference";
import { finishKindOf } from "@/lib/prompts/finish";
import { ensureLogoUrl, ensureMaterialUrl, ensureTaggedMaterialUrl, MissingReferenceFileError, missingReferenceMessage, NoReferenceError } from "./references";
import { refLogoBrandLabel } from "./ref-logo";
import { composeSizedImage, sizedGuide } from "./sized";
import { getRefLogoOwnIds, getStyleRefPinIds, MAX_ATTEMPTS, SIZED_MODEL, sizedOf, type LayoutSnapshot } from "./snapshot";
import { ensureStylizeAnalysis } from "./stylize";
import { readTiles, TILE_ASPECT, type ImageTile } from "./tiles";
import { MAX_REFERENCE_IMAGES } from "@/lib/image-options";
import {
  ACTIVE_CAP_WAIT_MS,
  MAX_ACTIVE_TASKS,
  clearDeferred,
  noteDeferred,
  noteRateLimited,
  reserveSubmitSlot,
  shared,
} from "./throttle";

const POLL_INTERVAL_MS = 5_000; // mỗi tác vụ tối đa 1 lần hỏi trạng thái / 5 giây, dù có nhiều người cùng xem (ảnh mất 1-3 phút nên đủ mịn)
const SUBMIT_LOCK_MS = 90_000;
const FINALIZE_LOCK_MS = 180_000;
const PROCESSING_TIMEOUT_MS = 10 * 60_000; // chờ tạo ảnh quá 10 phút kể từ lúc tạo thì báo lỗi luôn, không thử lại
const MAX_FINALIZE_FAILURES = 3;
const CONCURRENCY = 4;
const KICK_INTERVAL_MS = 4_000;
const KICK_MAX_MS = 12 * 60_000; // hơi dài hơn thời gian hoãn tối đa của một ảnh (MAX_DEFER_MS)

// Đếm số lần xử lý ảnh kết quả thất bại (một bản app duy nhất nên lưu trong bộ nhớ là đủ).
const finalizeFailures = new Map<string, number>();

/** Địa chỉ để kie.ai báo kết quả về (chỉ khi bật callback). Polling vẫn luôn chạy song song. */
function callbackUrl(): string | undefined {
  const env = getEnv();
  return env.KIE_CALLBACK_ENABLED ? `${env.APP_URL.replace(/\/$/, "")}/api/webhooks/kie` : undefined;
}

function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 500);
}

/**
 * Ghi nhận lỗi: nếu còn lượt tự thử lại thì đưa về PENDING (tạo tác vụ mới, KHÔNG tính vào hạn mức ngày),
 * hết lượt thì FAILED để hiện nút "Tạo lại" cho sale.
 */
async function failOrRetry(id: string, attempt: number, message: string, retryable: boolean) {
  clearDeferred(shared().throttle, id);
  if (retryable && attempt < MAX_ATTEMPTS) {
    await db.generatedImage.updateMany({
      where: { id, status: { in: ["PENDING", "PROCESSING"] } },
      data: { status: "PENDING", attempt: attempt + 1, taskId: null, lastPolledAt: null, errorMessage: message },
    });
  } else {
    await db.generatedImage.updateMany({
      where: { id, status: { in: ["PENDING", "PROCESSING"] } },
      data: { status: "FAILED", errorMessage: message, lastPolledAt: null },
    });
  }
}

/** Nhích thêm 0-1,5 giây để nhiều ảnh cùng bị hoãn không đồng loạt thức dậy một lúc. */
function jitter(): number {
  return Math.floor(Math.random() * 1_500);
}

/**
 * Ảnh chưa tới lượt gửi (hệ thống đang giữ nhịp, hoặc bị kie.ai báo 429): giữ nguyên PENDING, hẹn giờ gửi lại.
 * KHÔNG tăng số lần thử và không tính hạn mức. Hoãn tổng cộng quá lâu thì báo lỗi để sale bấm Tạo lại.
 */
async function deferImage(id: string, waitMs: number, reason: string) {
  if (noteDeferred(shared().throttle, id)) {
    await failOrRetry(id, MAX_ATTEMPTS, `${reason} Đã chờ quá lâu, vui lòng bấm Tạo lại.`, false);
    return;
  }
  await db.generatedImage.updateMany({
    where: { id, status: "PENDING" },
    data: { lastPolledAt: new Date(Date.now() + waitMs + jitter()) },
  });
}

/**
 * Cổng giữ nhịp trước khi gửi sang kie.ai (chỉ áp dụng khi dùng kie): đủ số tác vụ đang chạy và còn suất gửi trong
 * cửa sổ 10 giây. Trả số ms phải chờ, 0 = được gửi ngay.
 */
async function submitGate(): Promise<number> {
  // đếm theo TÁC VỤ: ảnh chất lượng cao (D120) chạy nhiều tác vụ cùng lúc, mỗi mảnh chưa xong là một tác vụ
  const rows = await db.generatedImage.findMany({ where: { status: "PROCESSING" }, select: { tiles: true, taskId: true } });
  // ảnh máy chủ tự ghép (ảnh đúng cỡ cũ, trước D227) không có mã tác vụ nào ở nhà cung cấp nên không chiếm chỗ
  const active = rows.reduce((n, r) => n + (readTiles(r.tiles)?.filter((t) => !t.path).length ?? (r.taskId ? 1 : 0)), 0);
  if (active >= MAX_ACTIVE_TASKS) return ACTIVE_CAP_WAIT_MS;
  return reserveSubmitSlot(shared().throttle);
}

/**
 * Ảnh tham chiếu chất liệu của các ô [from, from + count): mỗi CHẤT LIỆU một ảnh. Ô biến thể b, c, d (D170) dùng chung ảnh của ô a
 * nên trong `urls` là null và không gửi thêm lần nữa.
 */
function refUrls(urls: (string | null)[], from: number, count: number): string[] {
  return urls.slice(from, from + count).filter((u): u is string => u !== null);
}

/** Lưu trạng thái các mảnh của một ảnh chất lượng cao (mã tác vụ, ảnh đã tải về). */
async function saveTiles(imageId: string, tiles: ImageTile[]): Promise<void> {
  await db.generatedImage.update({ where: { id: imageId }, data: { tiles: tiles as unknown as Prisma.InputJsonValue } });
}

/**
 * Gửi các mảnh CHƯA gửi của một ảnh chất lượng cao, mỗi mảnh một tác vụ AI với prompt và ảnh tham chiếu riêng của nó.
 * Mã tác vụ được lưu ngay sau từng lần gửi: lỗi giữa chừng (429, mất mạng) thì lần sau chỉ gửi nốt mảnh còn thiếu, không
 * gửi trùng mảnh đã gửi (không tốn tiền hai lần). Mảnh đã có ảnh (path) hoặc đang chạy (taskId) được giữ nguyên.
 * Trả false nếu phải dừng giữa chừng để chờ tới lượt (ảnh đã được hẹn giờ gửi lại).
 */
async function submitTiles(img: { id: string; model: string; resolution: string }, tiles: ImageTile[], logoUrl: string, materialUrls: (string | null)[]): Promise<boolean> {
  let first = true; // suất gửi của mảnh đầu đã được giữ ở cổng giữ nhịp chung của submitImage
  for (const tile of tiles) {
    if (tile.path || tile.taskId) continue;
    if (!first && getProvider().name === "kie") {
      const wait = await submitGate();
      if (wait > 0) {
        await deferImage(img.id, wait, "Hệ thống đang đông, ảnh đang xếp hàng.");
        return false;
      }
    }
    first = false;
    const { taskId } = await getProvider().createTask({
      model: img.model,
      prompt: tile.prompt,
      inputUrls: [logoUrl, ...refUrls(materialUrls, tile.from, tile.count)], // ảnh 1 là logo, sau đó đúng các chất liệu của mảnh
      aspectRatio: TILE_ASPECT,
      resolution: img.resolution,
      callbackUrl: callbackUrl(),
    });
    tile.taskId = taskId;
    await saveTiles(img.id, tiles);
  }
  return true;
}

type OnProductRef = NonNullable<NonNullable<LayoutSnapshot["design"]>["onProduct"]>;

/** Bản mới nhất của một ảnh đã có thể được "Tạo lại" nhiều lần: đi theo chuỗi retries tới ảnh chưa bị tạo lại. */
async function latestVersion(imageId: string) {
  let id = imageId;
  for (let hops = 0; hops < 20; hops++) {
    const next = await db.generatedImage.findFirst({ where: { parentImageId: id }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (!next) break;
    id = next.id;
  }
  return db.generatedImage.findUnique({ where: { id }, select: { id: true, status: true, originalPath: true } });
}

/** Địa chỉ hình nguồn (ảnh 1) của một ảnh gắn logo lên sản phẩm: ảnh gốc AI của ảnh đã tạo, logo đã chuẩn bị cho AI, hay ảnh trong kho. */
async function onProductSourceUrl(on: OnProductRef): Promise<string> {
  const source = on.source ?? (on.sourceImageId ? ({ kind: "image", imageId: on.sourceImageId } as const) : null);
  if (!source) throw new InputImageError("Ảnh logo đã tạo dùng để gắn lên sản phẩm không tìm thấy. Hãy tạo lượt gắn mới.");
  if (source.kind === "image") {
    const row = await db.generatedImage.findUnique({ where: { id: source.imageId }, select: { originalPath: true } });
    if (!row?.originalPath) throw new InputImageError("Ảnh logo đã tạo dùng để gắn lên sản phẩm không tìm thấy. Hãy tạo lượt gắn mới.");
    return ensureStoredImageUrl(row.originalPath, "Ảnh logo đã tạo");
  }
  if (source.kind === "logo") {
    const logo = await db.logo.findUnique({ where: { id: source.logoId } });
    if (!logo) throw new InputImageError("Ảnh logo đã tạo dùng để gắn lên sản phẩm không tìm thấy: logo gốc đã bị xóa. Hãy tạo lượt gắn mới.");
    return ensureLogoUrl(logo);
  }
  // mẫu cách điệu (panel) đã được cắt thành ảnh trong kho lúc tạo phiên (lib/jobs/on-product.ts), bản chụp chỉ còn đường dẫn
  if (source.kind === "panel") throw new InputImageError("Ảnh mẫu cách điệu dùng để gắn lên sản phẩm chưa được cắt riêng. Hãy tạo lượt gắn mới.");
  return ensureStoredImageUrl(source.path, "Ảnh logo đã tạo");
}

/**
 * Ảnh tham chiếu của một ảnh "gắn logo lên sản phẩm" (D146, D194): 1 = hình nguồn, 2 = ảnh sản phẩm (bản đã vẽ khung đỏ nếu
 * người dùng vẽ khung; ảnh tải lên, mẫu Pinterest, hoặc ảnh sản phẩm do AI tạo). Không gửi logo gốc hay ảnh chất liệu.
 * Sản phẩm do AI TỰ VẼ theo mô tả (`generate`) thì chỉ có hình nguồn: AI vẽ và gắn trong cùng một ảnh.
 * Sản phẩm là ảnh AI đang tạo (bản hai bước cũ) thì trả `wait`: ảnh này chờ rồi hỏi lại.
 */
async function onProductInputUrls(img: { id: string; layoutSnapshot: unknown }, on: OnProductRef): Promise<{ urls: string[] } | { wait: true }> {
  const sourceUrl = await onProductSourceUrl(on);
  if (on.generate) return { urls: [sourceUrl] };
  if (on.markerPath) return { urls: [sourceUrl, await ensureStoredImageUrl(on.markerPath, "Ảnh sản phẩm")] };
  if (on.pinId) {
    const pin = await db.pinterestPin.findUnique({ where: { id: on.pinId } });
    if (!pin) throw new PinterestReferenceError("Ảnh Pinterest chọn làm sản phẩm không còn trong thư viện. Hãy tạo lượt gắn mới và chọn mẫu khác.");
    return { urls: [sourceUrl, await ensurePinterestPinUrl(pin)] };
  }
  if (on.productImageId) {
    // ảnh sản phẩm do AI tạo (D194): theo bản mới nhất nếu nó đã được tạo lại; chưa xong thì chờ
    const product = await latestVersion(on.productImageId);
    if (!product) throw new InputImageError("Ảnh sản phẩm của lượt này (do AI tạo) không còn trong hệ thống. Hãy tạo lượt mới.");
    if (product.status === "PENDING" || product.status === "PROCESSING") return { wait: true };
    if (product.status !== "SUCCESS" || !product.originalPath) {
      throw new InputImageError("Ảnh sản phẩm của lượt này (do AI tạo) bị lỗi nên chưa gắn được. Hãy bấm Tạo lại ở ảnh sản phẩm đó trước, rồi Tạo lại ảnh này.");
    }
    // người dùng đã vẽ khung lên ảnh sản phẩm AI tạo ở lượt trước nhưng bản có khung chưa có: vẽ bây giờ và ghi vào bản chụp
    if (on.placement?.box) {
      const brand = await db.generatedImage.findUnique({ where: { id: img.id }, select: { session: { select: { logo: { select: { brandId: true } } } } } });
      const key = refImageKey(brand?.session.logo.brandId ?? "shared");
      await getStorage().put(key, await drawPlacementMarker(await getStorage().get(product.originalPath), on.placement.box), { contentType: "image/jpeg" });
      const snap = img.layoutSnapshot as LayoutSnapshot;
      const next = { ...snap, design: { ...snap.design!, onProduct: { ...on, markerPath: key } } };
      await db.generatedImage.update({ where: { id: img.id }, data: { layoutSnapshot: next as unknown as Prisma.InputJsonValue } });
      return { urls: [sourceUrl, await ensureStoredImageUrl(key, "Ảnh sản phẩm")] };
    }
    return { urls: [sourceUrl, await ensureStoredImageUrl(product.originalPath, "Ảnh sản phẩm")] };
  }
  if (!on.productPath) throw new InputImageError("Ảnh sản phẩm của lượt này không tìm thấy trong kho. Hãy tạo lượt mới và tải ảnh lên lại.");
  return { urls: [sourceUrl, await ensureStoredImageUrl(on.productPath, "Ảnh sản phẩm")] };
}

/** Gửi tác vụ sang nhà cung cấp cho một ảnh PENDING. An toàn khi nhiều nơi cùng gọi (chỉ một nơi "chiếm" được). */
export async function submitImage(imageId: string): Promise<void> {
  const claim = await db.generatedImage.updateMany({
    where: { id: imageId, status: "PENDING", OR: [{ lastPolledAt: null }, { lastPolledAt: { lt: new Date() } }] },
    data: { lastPolledAt: new Date(Date.now() + SUBMIT_LOCK_MS) },
  });
  if (claim.count === 0) return;

  const img = await db.generatedImage.findUnique({
    where: { id: imageId },
    include: { session: { include: { logo: true } } },
  });
  if (!img) return;

  // Ảnh đúng cỡ kiểu cũ (D225, trước D227 bản ghép được gửi thẳng cho khách): máy chủ tự ghép ngay tại đây, không gửi cho nhà cung cấp
  // nào nên không phải chờ tới lượt gửi. Ảnh đúng cỡ tạo từ D227 mang model thật và đi đường thường ở dưới.
  if (img.model === SIZED_MODEL) {
    await db.generatedImage.updateMany({ where: { id: imageId, status: "PENDING" }, data: { status: "PROCESSING", taskId: null, lastPolledAt: new Date(Date.now() + FINALIZE_LOCK_MS) } });
    clearDeferred(shared().throttle, imageId);
    await shared().finalizeLimit(() => finalizeSized(imageId));
    return;
  }

  if (getProvider().name === "kie") {
    const wait = await submitGate();
    if (wait > 0) {
      await deferImage(imageId, wait, "Hệ thống đang đông, ảnh đang xếp hàng.");
      return;
    }
  }

  try {
    // Ảnh cách điệu (D154) chưa có các kiểu: AI chat xem logo và chất liệu, đề xuất kiểu khắc / cắt, rồi mới có lời dặn vẽ
    const stylized = img.kind === "DESIGN" ? await ensureStylizeAnalysis(img) : null;
    const snapshot = stylized?.layoutSnapshot ?? (img.layoutSnapshot as unknown as LayoutSnapshot);
    const promptUsed = stylized?.promptUsed ?? img.promptUsed;
    /**
     * Gửi một tác vụ thường (không chia mảnh) với đúng các ảnh tham chiếu đã chuẩn bị, rồi chuyển ảnh sang PROCESSING.
     * `prompt` = lời dặn chỉ dựng được lúc gửi (ảnh đúng cỡ, D227): gửi lời dặn đó và ghi vào dòng ảnh thay cho câu giữ chỗ.
     */
    const send = async (inputUrls: string[], prompt = promptUsed) => {
      const { taskId } = await getProvider().createTask({
        model: img.model,
        prompt,
        inputUrls,
        aspectRatio: img.aspectRatio,
        resolution: img.resolution,
        callbackUrl: callbackUrl(),
      });
      await db.generatedImage.updateMany({
        where: { id: imageId, status: "PENDING" },
        data: { status: "PROCESSING", taskId, lastPolledAt: null, ...(prompt !== img.promptUsed ? { promptUsed: prompt } : {}) },
      });
      clearDeferred(shared().throttle, imageId);
    };

    // Gắn logo lên sản phẩm (D146): bộ ảnh tham chiếu hoàn toàn khác (hình nguồn + ảnh sản phẩm)
    const onProduct = img.kind === "DESIGN" ? snapshot.design?.onProduct : undefined;
    if (onProduct) {
      const refs = await onProductInputUrls(img, onProduct);
      if ("wait" in refs) {
        // chờ ảnh sản phẩm không tính vào hạn hoãn 10 phút: ảnh sản phẩm có hàng chờ và lần thử lại riêng của nó, xong là ảnh này đi ngay
        clearDeferred(shared().throttle, imageId);
        await deferImage(imageId, PRODUCT_WAIT_MS, "Đang chờ ảnh sản phẩm do AI tạo xong.");
        return;
      }
      await send(refs.urls);
      return;
    }
    // Ảnh sản phẩm trơn do AI tạo theo mô tả (D194): không có ảnh tham chiếu nào
    if (img.kind === "DESIGN" && snapshot.design?.productGen) {
      await send([]);
      return;
    }

    const pinterestPinIds = img.kind === "DESIGN" ? getStyleRefPinIds(snapshot) : [];
    // Logo theo mẫu tham chiếu (D146): ảnh mẫu người dùng tải lên là ảnh tham chiếu số 2, ngay sau logo (kiểu biến tấu D211 gửi mẫu trước)
    const sampleRef = img.kind === "DESIGN" ? snapshot.design?.refLogo : undefined;
    // Ảnh gộp (D192): nhiều logo của một khách vẽ chung một ảnh, mỗi logo là một ảnh tham chiếu, theo đúng thứ tự đã ghi.
    // Ảnh ghép nhiều kiểu (D193) và bộ "mỗi logo một ảnh" (D205) cũng lấy logo ghi trong bản chụp: một phiên có thể mỗi ảnh một logo khác nhau.
    const groupLogoIds = sampleRef ? getRefLogoOwnIds(snapshot) : null;
    const distinctMaterials = new Set(snapshot.cells.map((c) => c.materialId)).size; // biến thể của một chất liệu dùng chung một ảnh
    // ảnh ghép nhiều kiểu (D193) gửi các mẫu đã cắt thay cho cả tấm mẫu
    const samplePaths = sampleRef ? (sampleRef.styles?.length ? sampleRef.styles : [sampleRef.samplePath]) : [];
    // ảnh catalog đúng cỡ (D227) gửi thêm một ảnh dẫn bố cục
    const guided = img.kind === "SHEET" && !readTiles(img.tiles) && sizedOf(snapshot) !== null;
    if ((groupLogoIds?.length ?? 1) + samplePaths.length + distinctMaterials + pinterestPinIds.length + (guided ? 1 : 0) > MAX_REFERENCE_IMAGES) {
      throw new NoReferenceError(`(quá giới hạn ${MAX_REFERENCE_IMAGES} ảnh tham chiếu)`);
    }
    const materials = await db.material.findMany({ where: { id: { in: snapshot.cells.map((c) => c.materialId) } } });
    const byId = new Map(materials.map((m) => [m.id, m]));

    // Ảnh catalog: mỗi ảnh tham chiếu được gắn dải nhãn "CELL n / FRONT / BACK" đúng với số ô ghi trong prompt (D123).
    // Ảnh chất lượng cao: mỗi mảnh có prompt riêng đánh số ô lại từ 1, nên số trên nhãn tính theo vị trí trong mảnh.
    const tilesForRefs = img.kind === "SHEET" ? readTiles(img.tiles) : null;
    const cellNumber = (i: number): number => {
      const tile = tilesForRefs?.find((t) => i >= t.from && i < t.from + t.count);
      return tile ? i - tile.from + 1 : i + 1;
    };
    // Chờ MỌI ảnh tham chiếu rồi mới xét lỗi: chất liệu nào mất file trong kho thì gom hết vào một câu báo, để quản trị viên
    // sửa một lượt thay vì mỗi lần bấm Tạo lại chỉ biết thêm một chất liệu (D128).
    // Ô biến thể b, c, d (D170) nối tiếp ô a của cùng chất liệu: dùng chung ảnh tham chiếu của ô a (dải nhãn ghi "CELLS n-m"), không có ảnh riêng.
    const continuesPrev = (i: number) => i > 0 && !!snapshot.cells[i].variant && snapshot.cells[i].variant !== "a";
    const spanOf = (i: number) => {
      let n = 1;
      while (i + n < snapshot.cells.length && continuesPrev(i + n)) n++;
      return n;
    };
    const prepared = await Promise.allSettled([
      ensureLogoUrl(img.session.logo),
      ...snapshot.cells.map(async (c, i): Promise<string | null> => {
        if (continuesPrev(i)) return null;
        const m = byId.get(c.materialId);
        if (!m) throw new NoReferenceError(c.code);
        return img.kind === "SHEET" ? ensureTaggedMaterialUrl(m, cellNumber(i), finishKindOf(m), spanOf(i)) : ensureMaterialUrl(m);
      }),
    ]);
    const lostFiles = prepared.flatMap((p) => (p.status === "rejected" && p.reason instanceof MissingReferenceFileError ? [p.reason.code] : []));
    if (lostFiles.length > 0) throw new NoReferenceError(lostFiles[0], missingReferenceMessage(lostFiles));
    const [logoUrl, ...materialUrls] = prepared.map((p) => {
      if (p.status === "rejected") throw p.reason;
      return p.value;
    }) as [string, ...(string | null)[]];

    // Ảnh thiết kế có chọn (các) ảnh phong cách tham khảo (Pinterest): thêm làm ảnh tham chiếu cuối cùng, đúng thứ
    // tự đã chọn. Không được âm thầm bỏ qua vì prompt đang trỏ đúng tới các ảnh này; thiếu ảnh thì kết quả sẽ sai
    // phong cách đã chọn.
    let styleRefUrls: string[] = [];
    if (pinterestPinIds.length > 0) {
      const pins = await db.pinterestPin.findMany({ where: { id: { in: pinterestPinIds } } });
      if (pins.length !== pinterestPinIds.length) {
        throw new PinterestReferenceError("Một ảnh phong cách Pinterest đã chọn không còn trong thư viện. Hãy chọn lại ảnh rồi tạo thiết kế mới.");
      }
      const pinById = new Map(pins.map((p) => [p.id, p]));
      styleRefUrls = await Promise.all(pinterestPinIds.map((id) => ensurePinterestPinUrl(pinById.get(id)!)));
    }

    // Ảnh chất lượng cao (D120): gửi từng mảnh thành tác vụ riêng, chuyển sang PROCESSING khi mọi mảnh đã được gửi
    const tiles = readTiles(img.tiles);
    if (tiles) {
      if (!(await submitTiles(img, tiles, logoUrl, materialUrls))) return;
      await db.generatedImage.updateMany({
        where: { id: imageId, status: "PENDING" },
        data: { status: "PROCESSING", taskId: tiles.find((t) => t.taskId && !t.path)?.taskId ?? tiles.find((t) => t.taskId)?.taskId ?? null, lastPolledAt: null },
      });
      clearDeferred(shared().throttle, imageId);
      return;
    }

    // Ảnh catalog đúng cỡ (D227): máy chủ ghép bản đúng cỡ từ ảnh chụp tấm decal rồi gửi nó làm ẢNH DẪN BỐ CỤC, là ảnh số 2 ngay
    // sau logo, kèm lời dặn riêng (lib/prompts/sized.ts). Ghép tốn CPU nên xếp chung hàng với việc hoàn thiện ảnh.
    if (guided) {
      const { guide, prompt } = await shared().finalizeLimit(() => sizedGuide(img));
      const provider = getProvider();
      const up = await shared().uploadLimit(() => provider.uploadReference({ buffer: guide, fileName: `guide-${imageId}.jpg`, contentType: "image/jpeg" }));
      await send([logoUrl, up.url, ...refUrls(materialUrls, 0, materialUrls.length)], prompt);
      return;
    }

    const sampleUrls = await Promise.all(samplePaths.map((p) => ensureStoredImageUrl(p, "Ảnh mẫu tham chiếu")));
    // ảnh gộp: lời dặn đánh số các logo theo thứ tự này, thiếu một logo (đã bị xóa) thì không gửi được, người dùng bấm Tạo lại để vẽ với các logo còn lại
    let logoUrls = [logoUrl];
    if (groupLogoIds) {
      const rows = await db.logo.findMany({ where: { id: { in: groupLogoIds } } });
      const ordered = groupLogoIds.map((id) => rows.find((l) => l.id === id));
      if (ordered.some((l) => !l)) throw new NoReferenceError("logo", groupLogoIds.length > 1 ? "Một logo của ảnh gộp đã bị xóa. Hãy bấm Tạo lại để vẽ với các logo còn lại." : "Logo của ảnh này đã bị xóa nên không vẽ lại được.");
      logoUrls = await Promise.all(ordered.map((l) => ensureLogoUrl(l!)));
    }
    // ảnh 1 là logo (ảnh gộp: các logo), (ảnh mẫu tham chiếu nếu là logo theo mẫu), sau đó theo đúng thứ tự ô, cuối cùng (các) ảnh phong cách tham khảo nếu có.
    // Riêng kiểu biến tấu theo mẫu (D211): lời dặn coi ảnh mẫu là ảnh 1 (tấm để sửa), logo là ảnh 2.
    const artwork = sampleRef?.sampleFirst ? [...sampleUrls, ...logoUrls] : [...logoUrls, ...sampleUrls];
    // sửa mẫu cách điệu (D221): ảnh từng mẫu cũ đứng sau logo và chất liệu, đúng thứ tự ô mà lời dặn nhắc tới
    const st = snapshot.design?.stylize;
    const fixUrls = st?.fix ? await Promise.all((st.from ?? []).map((s) => ensureStoredImageUrl(s.path, `Ảnh mẫu số ${s.number}`))) : [];
    await send([...artwork, ...refUrls(materialUrls, 0, materialUrls.length), ...styleRefUrls, ...fixUrls]);
  } catch (e) {
    if (e instanceof ProviderRateLimitError) {
      // kie.ai báo gửi quá nhanh: cả hệ thống nghỉ một lúc, ảnh này chờ lâu dần rồi gửi lại (không tính lần thử lại)
      const wait = noteRateLimited(shared().throttle, imageId);
      console.warn(`submitImage ${imageId}: kie.ai báo 429, hẹn gửi lại sau ${Math.round(wait / 1000)}s`);
      await deferImage(imageId, wait, errorText(e));
      return;
    }
    console.error(`submitImage ${imageId} lỗi:`, errorText(e));
    const retryable = !(e instanceof NoReferenceError || e instanceof PinterestReferenceError || e instanceof InputImageError || e instanceof ProviderFatalError);
    await failOrRetry(imageId, img.attempt, errorText(e), retryable);
  }
}

/** Hỏi nhà cung cấp về một ảnh PROCESSING; xong thì tải về, hoàn thiện và lưu. */
export async function pollImage(img: GeneratedImage): Promise<void> {
  if (Date.now() - img.createdAt.getTime() > PROCESSING_TIMEOUT_MS) {
    await failOrRetry(img.id, MAX_ATTEMPTS, "Quá thời gian chờ nhà cung cấp tạo ảnh.", false);
    return;
  }
  // ảnh đúng cỡ kiểu cũ (trước D227) do máy chủ tự ghép, không có mã tác vụ
  const sized = img.model === SIZED_MODEL;
  const tiles = readTiles(img.tiles);
  if (!sized && !tiles && !img.taskId) {
    await failOrRetry(img.id, img.attempt, "Thiếu mã tác vụ.", true);
    return;
  }

  const claim = await db.generatedImage.updateMany({
    where: {
      id: img.id,
      status: "PROCESSING",
      OR: [{ lastPolledAt: null }, { lastPolledAt: { lt: new Date(Date.now() - POLL_INTERVAL_MS) } }],
    },
    data: { lastPolledAt: new Date(Date.now() + (sized ? FINALIZE_LOCK_MS : 0)) },
  });
  if (claim.count === 0) return;
  if (sized) {
    // ghép dở (máy chủ khởi động lại, kho ảnh lỗi thoáng qua): ghép lại từ đầu
    await shared().finalizeLimit(() => finalizeSized(img.id));
    return;
  }
  if (tiles) {
    await pollTiles(img, tiles);
    return;
  }
  if (!img.taskId) return; // không xảy ra (đã kiểm tra ở trên), để kiểu dữ liệu chắc chắn

  let info;
  try {
    info = await getProvider().getTask(img.taskId);
  } catch (e) {
    console.error(`getTask ${img.id} lỗi (sẽ hỏi lại):`, errorText(e));
    return; // lỗi mạng thoáng qua: hỏi lại ở lượt sau, đã có giới hạn thời gian chờ tổng
  }

  if (info.status === "PROCESSING") return;
  if (info.status === "FAILED") {
    await failOrRetry(img.id, img.attempt, info.error ?? "Nhà cung cấp báo lỗi.", true);
    return;
  }

  // SUCCESS: khóa lâu hơn trong lúc tải và xử lý ảnh để request khác không làm trùng
  await db.generatedImage.updateMany({
    where: { id: img.id, status: "PROCESSING" },
    data: { lastPolledAt: new Date(Date.now() + FINALIZE_LOCK_MS) },
  });
  // xử lý ảnh bằng sharp tốn RAM/CPU: toàn hệ thống chỉ làm vài ảnh cùng lúc, còn lại xếp hàng
  await shared().finalizeLimit(() => finalizeImage(img.id, info.resultUrl ?? "", info.credits));
}

/**
 * Hỏi nhà cung cấp về từng mảnh đang chạy của một ảnh chất lượng cao (D120). Mảnh xong thì tải về kho ngay (link của nhà
 * cung cấp sẽ hết hạn). Mảnh lỗi thì chỉ mảnh đó được gửi lại ở lần thử sau, các mảnh đã xong giữ nguyên (không tốn tiền
 * lại). Khi mọi mảnh đã có ảnh thì ghép và hoàn thiện như một ảnh thường.
 */
async function pollTiles(img: GeneratedImage, tiles: ImageTile[]): Promise<void> {
  for (const [i, tile] of tiles.entries()) {
    if (tile.path) continue;
    if (!tile.taskId) {
      await failOrRetry(img.id, img.attempt, `Thiếu mã tác vụ của mảnh ${i + 1}.`, true);
      return;
    }
    let info;
    try {
      info = await getProvider().getTask(tile.taskId);
    } catch (e) {
      console.error(`getTask ${img.id} mảnh ${i + 1} lỗi (sẽ hỏi lại):`, errorText(e));
      continue; // lỗi mạng thoáng qua: hỏi lại ở lượt sau
    }
    if (info.status === "PROCESSING") continue;
    if (info.status === "FAILED") {
      tile.taskId = null; // lần thử sau chỉ gửi lại mảnh này
      await saveTiles(img.id, tiles);
      await failOrRetry(img.id, img.attempt, info.error ?? `Nhà cung cấp báo lỗi ở mảnh ${i + 1}.`, true);
      return;
    }

    // SUCCESS: khóa lâu hơn trong lúc tải ảnh để request khác không làm trùng
    await db.generatedImage.updateMany({ where: { id: img.id, status: "PROCESSING" }, data: { lastPolledAt: new Date(Date.now() + FINALIZE_LOCK_MS) } });
    try {
      if (!info.resultUrl) throw new Error("Nhà cung cấp không trả về đường dẫn ảnh.");
      const resultUrl = info.resultUrl;
      const brand = await db.consultSession.findUnique({ where: { id: img.sessionId }, select: { logo: { select: { brandId: true } } } });
      const key = mockupKey(brand?.logo.brandId ?? "tiles");
      await shared().finalizeLimit(async () => {
        const { buffer } = await getProvider().downloadResult(resultUrl);
        // nén nhẹ tay hơn ảnh thường: mảnh còn được ghép và nén thêm một lần nữa khi ra ảnh hoàn thiện
        await getStorage().put(key, await toWebp(buffer, TILE_WEBP_QUALITY), { contentType: "image/webp" });
      });
      tile.path = key;
      tile.credits = info.credits ?? null;
      await saveTiles(img.id, tiles);
    } catch (e) {
      console.error(`Tải mảnh ${i + 1} của ảnh ${img.id} lỗi (sẽ thử lại):`, errorText(e));
      await db.generatedImage.updateMany({ where: { id: img.id, status: "PROCESSING" }, data: { lastPolledAt: null } });
      return;
    }
  }

  if (tiles.every((t) => t.path)) {
    await db.generatedImage.updateMany({ where: { id: img.id, status: "PROCESSING" }, data: { lastPolledAt: new Date(Date.now() + FINALIZE_LOCK_MS) } });
    await shared().finalizeLimit(() => finalizeTiles(img.id));
  } else {
    // còn mảnh đang chạy: nhả khóa tải ảnh (nếu vừa đặt) về nhịp hỏi bình thường
    await db.generatedImage.updateMany({ where: { id: img.id, status: "PROCESSING" }, data: { lastPolledAt: new Date() } });
  }
}

/** Chất lượng WebP khi lưu từng mảnh của ảnh chất lượng cao. */
const TILE_WEBP_QUALITY = 95;

/** Mọi mảnh đã tải về: ghép thành một ảnh 2 cột rồi lưu ảnh gốc và ảnh hoàn thiện như ảnh thường. */
async function finalizeTiles(imageId: string): Promise<void> {
  await finalizeWith(imageId, async (img) => {
    const tiles = readTiles(img.tiles);
    if (!tiles || tiles.some((t) => !t.path)) throw new Error("Thiếu ảnh của một mảnh.");
    const storage = getStorage();
    const buffers = await Promise.all(tiles.map(async (t) => ({ buffer: await storage.get(t.path!), count: t.count })));
    const known = tiles.filter((t) => typeof t.credits === "number");
    return { buffer: await stitchTiles(buffers), credits: known.length > 0 ? known.reduce((n, t) => n + (t.credits ?? 0), 0) : undefined };
  });
}

async function finalizeImage(imageId: string, resultUrl: string, credits?: number): Promise<void> {
  await finalizeWith(imageId, async () => {
    if (!resultUrl) throw new Error("Nhà cung cấp không trả về đường dẫn ảnh.");
    const { buffer } = await getProvider().downloadResult(resultUrl);
    return { buffer, credits };
  });
}

/** Ảnh catalog đúng cỡ (D225): "ảnh gốc" là bản máy chủ ghép từ ảnh chụp tấm decal, phần còn lại như ảnh AI. */
async function finalizeSized(imageId: string): Promise<void> {
  await finalizeWith(imageId, async (img) => ({ buffer: await composeSizedImage(img), credits: 0 }));
}

type FinalizeRow = NonNullable<Awaited<ReturnType<typeof loadForFinalize>>>;

function loadForFinalize(imageId: string) {
  return db.generatedImage.findUnique({
    where: { id: imageId },
    include: { session: { include: { logo: { include: { brand: { include: { customer: { select: { name: true } } } } } } } } },
  });
}

/**
 * Phần chung của việc hoàn thiện: lấy ảnh gốc AI (`getOriginal`: tải từ nhà cung cấp, hoặc ghép từ các mảnh), lưu lên kho,
 * vẽ ảnh hoàn thiện và đánh dấu SUCCESS. Hỏng thì đếm số lần và thử lại ở lượt hỏi sau, quá số lần thì báo lỗi.
 */
async function finalizeWith(imageId: string, getOriginal: (img: FinalizeRow) => Promise<{ buffer: Buffer; credits?: number }>): Promise<void> {
  try {
    const img = await loadForFinalize(imageId);
    if (!img || img.status !== "PROCESSING") return;

    const { buffer: received, credits } = await getOriginal(img);
    // model thỉnh thoảng trả ảnh có kênh trong suốt làm nền bị loang: làm đục ngay từ đầu để ảnh gốc lưu kho cũng sạch (D157)
    const buffer = await opaqueAiImage(received);
    const storage = getStorage();
    // Nén WebP rồi lưu lên kho (không lưu link của nhà cung cấp vì sẽ hết hạn); CSDL chỉ lưu key.
    const brandId = img.session.logo.brandId;
    const originalKey = mockupKey(brandId);
    await storage.put(originalKey, await toWebp(buffer), { contentType: "image/webp" }); // giữ ảnh gốc ngay: link của nhà cung cấp sẽ hết hạn

    const { brand } = img.session.logo;
    const final = await renderFinal(img, { brand: await refLogoBrandLabel(img.layoutSnapshot, brand.name), customer: brand.customer.name }, buffer); // vẽ từ ảnh gốc chưa nén, đã ra WebP
    const finalKey = mockupKey(brandId);
    await storage.put(finalKey, final, { contentType: "image/webp" });

    await db.generatedImage.updateMany({
      where: { id: imageId, status: "PROCESSING" },
      data: {
        status: "SUCCESS",
        originalPath: originalKey,
        finalPath: finalKey,
        // phiên bản khung vừa vẽ (đầu trang cao bao nhiêu), để web đặt vùng bấm lên từng ô cho đúng
        layoutSnapshot: { ...(img.layoutSnapshot as object), frame: FRAME_VERSION } as Prisma.InputJsonValue,
        errorMessage: null,
        lastPolledAt: null,
        ...(credits !== undefined ? { costCredits: credits } : {}),
      },
    });
    finalizeFailures.delete(imageId);
  } catch (e) {
    if (e instanceof NoReferenceError) {
      // chất liệu mất ảnh: thử lại không tự hết, báo luôn đúng mã chất liệu
      finalizeFailures.delete(imageId);
      await failOrRetry(imageId, MAX_ATTEMPTS, errorText(e), false);
      return;
    }
    const n = (finalizeFailures.get(imageId) ?? 0) + 1;
    console.error(`finalizeImage ${imageId} lỗi lần ${n}:`, errorText(e));
    if (n >= MAX_FINALIZE_FAILURES) {
      finalizeFailures.delete(imageId);
      await failOrRetry(imageId, MAX_ATTEMPTS, `Không xử lý được ảnh kết quả: ${errorText(e)}`, false);
    } else {
      finalizeFailures.set(imageId, n);
      // nhả khóa để lượt hỏi sau xử lý lại (không tạo tác vụ mới, không tốn thêm tiền)
      await db.generatedImage.updateMany({ where: { id: imageId, status: "PROCESSING" }, data: { lastPolledAt: null } });
    }
  }
}

/** Đẩy một phiên đi tiếp: gửi các ảnh đang chờ, hỏi các ảnh đang xử lý. */
export async function syncSession(sessionId: string): Promise<void> {
  const open = await db.generatedImage.findMany({
    where: { sessionId, status: { in: ["PENDING", "PROCESSING"] } },
  });
  await mapLimit(open, CONCURRENCY, (img) => (img.status === "PENDING" ? submitImage(img.id) : pollImage(img)));
}

/**
 * Chạy ngay sau khi tạo phiên (qua after()), không giữ request mở.
 * Nếu còn ảnh đang xếp hàng chờ tới lượt gửi (hệ thống giữ nhịp, xem throttle.ts) thì tiếp tục đẩy tới khi gửi hết
 * hoặc hết KICK_MAX_MS, để ảnh vẫn được gửi dù sale đã đóng trang. Sau khi đã gửi hết, việc hỏi kết quả do màn hình
 * kết quả (hoặc callback) lo như cũ.
 */
export async function kickSession(sessionId: string): Promise<void> {
  try {
    const deadline = Date.now() + KICK_MAX_MS;
    for (;;) {
      await syncSession(sessionId);
      const waiting = await db.generatedImage.count({ where: { sessionId, status: "PENDING" } });
      if (waiting === 0 || Date.now() > deadline) break;
      await new Promise((resolve) => setTimeout(resolve, KICK_INTERVAL_MS));
    }
  } catch (e) {
    console.error(`kickSession ${sessionId} lỗi:`, errorText(e));
  }
}
