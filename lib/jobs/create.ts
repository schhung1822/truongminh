import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { rebuildDesignImage } from "./design";
import type { BuiltImage } from "./built";
import { getActiveTemplate, type Template } from "./template";
import { db } from "@/lib/db";
import { renderCatalogPrompt } from "@/lib/prompts/render";
import { getSettings } from "@/lib/settings";
import { ALL_MATERIALS_SHEET_NAME, AUTO_SHEET_LAYOUT, AUTO_SHEET_NAME, autoSheetLayout, MAX_REFERENCE_IMAGES } from "@/lib/image-options";
import { sizeText, type LogoSize, type SizeSkipped, type SizeWish } from "@/lib/design/logo-size";
import type { LabelPos, LabelStyle } from "@/lib/imaging/label-pos";
import { partTitle } from "@/lib/sheets/split";
import { planImages, type PlannedImage } from "@/lib/sheets/plan";
import { numberCount } from "@/lib/imaging/cell-labels";
import type { VariantLetter } from "@/lib/materials/variants";
import { combinedPrompt, planTiles, stitchedAspect, stitchedGrid, taskCount, TILE_COLS, TILE_ROWS, type ImageTile } from "./tiles";
import { canEditOwned } from "@/lib/permissions";
import { fallbackImageNumber } from "./finish";
import { assertQuota, todayKey } from "./limits";
import { planLogoSize, SIZED_RESOLUTION } from "./sized";
import { getUsedPinIds, MAX_IMAGES_PER_SESSION, SIZED_MODEL, sizedOf, type LayoutSnapshot } from "./snapshot";
import { ensureLogoShape } from "@/lib/logos/shape";

type SheetRow = NonNullable<Awaited<ReturnType<typeof findSheet>>>;
type UsableMaterial = SheetRow["materials"][number]["material"];

function findSheet(sheetId: string) {
  return db.sheet.findUnique({
    where: { id: sheetId },
    include: { materials: { orderBy: { position: "asc" }, include: { material: true } } },
  });
}

/**
 * Các chất liệu sẽ vẽ từ trang mẫu HIỆN TẠI: chỉ lấy chất liệu đang bật và đã có ảnh tham chiếu (theo thứ tự trong trang).
 * `onlyMaterialIds`: chỉ xét các chất liệu này (dùng khi tạo lại đúng một ảnh của trang dài).
 */
async function loadSheetMaterials(
  sheetId: string,
  onlyMaterialIds?: string[],
): Promise<{ error: string } | { sheet: SheetRow; usable: UsableMaterial[] }> {
  const sheet = await findSheet(sheetId);
  if (!sheet) return { error: "Không tìm thấy trang mẫu." };
  if (!sheet.isActive) return { error: `Trang mẫu "${sheet.name}" đang tắt.` };

  const only = onlyMaterialIds ? new Set(onlyMaterialIds) : null;
  const usable = sheet.materials
    .map((sm) => sm.material)
    .filter((m) => m.isActive && m.referencePath && (!only || only.has(m.id)));
  if (usable.length === 0) {
    return { error: `Trang mẫu "${sheet.name}" chưa có chất liệu nào đang bật và có ảnh tham chiếu.` };
  }
  return { sheet, usable };
}

/**
 * Chia các chất liệu của một trang mẫu thành các ảnh (D170): theo số ô của bố cục, mỗi lần gửi AI tối đa 2 nhóm prompt,
 * chất liệu có biến thể chiếm nhiều ô. Trang ngắn ra một ảnh; trang dài (ví dụ 80 chất liệu, 8 ô) ra nhiều ảnh.
 */
function planSheet(sheet: SheetRow, usable: UsableMaterial[], quality: boolean): { error: string } | { parts: PlannedImage<UsableMaterial>[] } {
  const parts = planImages(usable, { cols: sheet.cols, rows: sheet.rows, quality });
  if (parts.some((p) => 1 + new Set(p.cells.map((c) => c.material.id)).size > MAX_REFERENCE_IMAGES)) {
    return { error: `Trang mẫu "${sheet.name}" vượt giới hạn ${MAX_REFERENCE_IMAGES} ảnh tham chiếu.` };
  }
  return { parts };
}

/** Các ô của một ảnh đã chia, dạng dữ liệu buildPartImage nhận: mỗi ô là chất liệu kèm chữ cái biến thể (nếu có). */
export function partCells<T extends object>(image: PlannedImage<T>): (T & { variant?: VariantLetter })[] {
  return image.cells.map((c) => (c.variant ? { ...c.material, variant: c.variant } : { ...c.material }));
}

/** Bố cục của một ảnh catalog: lấy từ trang mẫu, hoặc cố định cho phiên AI chọn chất liệu (sheetId = null, D115). */
export type PartLayout = { sheetId: string | null; name: string; cols: number; rows: number; resolution: string; aspectRatio: string };
/** Các trường màu hai mặt (không bắt buộc) được ghi vào prompt để AI không tráo ô và không khắc nhầm mặt (D123). */
export type PartMaterial = {
  id: string;
  code: string;
  name: string;
  groupName: string;
  printTech: string;
  technique?: string | null;
  frontColorName?: string | null;
  frontColorFamily?: string | null;
  backColorName?: string | null;
  backColorFamily?: string | null;
  surfaceFinish?: string | null;
  /** số biến thể đã chọn của chất liệu (D170), chỉ để lập kế hoạch chia ảnh; ô thật mang `variant` */
  variantCount?: number | null;
  /** chữ cái biến thể của ô này (a-d), có khi chất liệu được vẽ nhiều ô */
  variant?: VariantLetter;
};

const sheetLayout = (sheet: SheetRow): PartLayout => ({
  sheetId: sheet.id,
  name: sheet.name,
  cols: sheet.cols,
  rows: sheet.rows,
  resolution: sheet.resolution,
  aspectRatio: sheet.aspectRatio,
});

/** Cỡ logo người ra lệnh nói (D225): ghép được thì có `logoSize`, không ghép được thì `sizeSkipped` là lý do và ảnh do AI vẽ như thường. */
export type SizeOpts = { logoSize?: LogoSize; sizeSkipped?: SizeSkipped; cutRound?: number };

/** Lệnh có nói cỡ thì tính cỡ đủ hai cạnh cho logo này; không nói cỡ thì không có gì thay đổi. */
export async function sizeOptsFor(logo: { normalizedPath: string }, isBadge: boolean, wish: SizeWish | null | undefined): Promise<SizeOpts> {
  if (!wish) return {};
  const r = await planLogoSize(logo, isBadge, wish);
  return "size" in r ? { logoSize: r.size } : { sizeSkipped: r.skipped };
}

/**
 * Dựng dữ liệu một ảnh catalog (một đoạn chất liệu của trang mẫu hoặc của danh sách AI chọn): đánh số mẫu liên tục, sinh prompt
 * từ mẫu. `materials` là các Ô theo thứ tự đọc (D170): chất liệu có biến thể chiếm nhiều ô liền nhau, mỗi ô mang `variant`.
 * Mỗi lần gửi AI chỉ mang lời dặn của các nhóm có mặt trong nó (xem lib/prompts/groups.ts).
 */
export function buildPartImage(
  sheet: PartLayout,
  materials: PartMaterial[],
  template: Template,
  model: string,
  imageNumber: number | undefined,
  part: { index: number; total: number },
  /** logo dạng huy hiệu/bảng (Logo.isBadge): quyết định hình dạng tấm (khắc và cắt đều giữ hình bảng, D175), xem lib/prompts/finish.ts */
  logoIsBadge: boolean,
  label?: { pos?: LabelPos; style?: LabelStyle },
  /** quality = chế độ chất lượng cao (D120): AI vẽ từng mảnh 2 x 2 rồi ghép thành ảnh 2 cột; bỏ qua cols/rows/tỉ lệ của trang mẫu */
  /**
   * firstNumber = số mẫu đầu tiên, đánh liên tục qua các ảnh của phiên (D155); bỏ trống = ảnh cũ đánh số riêng từ 1.
   * tiles = số ô của từng mảnh ở chế độ chất lượng cao, lấy từ kế hoạch chia ảnh (lib/sheets/plan.ts): biến thể của một chất
   * liệu không được bị cắt đôi giữa hai mảnh nên mảnh không phải lúc nào cũng 4 ô; bỏ trống = chia đều từng 4 ô như trước
   */
  opts: { quality?: boolean; firstNumber?: number; tiles?: number[] } & SizeOpts = {},
): { error: string } | { data: BuiltImage } {
  const { logoSize } = opts;
  const quality = opts.quality === true && materials.length > 0 && !logoSize;
  const grid = quality ? stitchedGrid(materials.length) : { cols: sheet.cols, rows: sheet.rows };
  const snapshot: LayoutSnapshot = {
    cols: grid.cols,
    rows: grid.rows,
    title: partTitle(sheet.name, part.index, part.total),
    imageNumber,
    ...(opts.firstNumber && opts.firstNumber > 0 ? { firstNumber: opts.firstNumber } : {}),
    ...(quality ? { quality: true } : {}),
    ...(logoSize ? { logoSize, ...(opts.cutRound ? { cutRound: opts.cutRound } : {}) } : opts.sizeSkipped ? { sizeSkipped: opts.sizeSkipped } : {}),
    ...(part.total > 1 ? { part } : {}),
    ...(label?.pos ? { labelPos: label.pos } : {}),
    ...(label?.style ? { labelStyle: label.style } : {}),
    cells: materials.map((m) => ({
      materialId: m.id,
      code: m.code,
      name: m.name,
      groupName: m.groupName,
      printTech: m.printTech,
      ...(m.variant ? { variant: m.variant } : {}),
    })),
  };
  let promptUsed: string;
  let tiles: ImageTile[] | null = null;
  try {
    if (logoSize) {
      promptUsed = `Máy chủ ghép từ ảnh chụp tấm decal mẫu, logo cỡ thật ${sizeText(logoSize)}. Không gọi AI.`;
    } else if (quality) {
      // mỗi mảnh có prompt riêng cho lưới 2 x 2 của nó, đánh số ô và ảnh tham chiếu lại từ đầu: ảnh số 1 vẫn là logo, các ảnh sau
      // là chất liệu của mảnh (biến thể của một chất liệu dùng chung một ảnh)
      const sizes = opts.tiles && opts.tiles.reduce((n, k) => n + k, 0) === materials.length ? opts.tiles : planTiles(materials.length).map((t) => t.count);
      let from = 0;
      tiles = sizes.map((count) => {
        const tile = {
          from,
          count,
          prompt: renderCatalogPrompt(template.body, { cols: TILE_COLS, rows: TILE_ROWS }, materials.slice(from, from + count), { badge: logoIsBadge }),
        };
        from += count;
        return tile;
      });
      promptUsed = combinedPrompt(tiles);
    } else {
      promptUsed = renderCatalogPrompt(template.body, { cols: sheet.cols, rows: sheet.rows }, materials, { badge: logoIsBadge });
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Không sinh được prompt." };
  }

  return {
    data: {
      kind: "SHEET",
      sheetId: sheet.sheetId,
      layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      promptUsed,
      ...(logoSize ? {} : { promptTemplateId: template.id, promptVersion: template.version }),
      model: logoSize ? SIZED_MODEL : model,
      resolution: logoSize ? SIZED_RESOLUTION : sheet.resolution,
      // ảnh chất lượng cao: tỉ lệ của phần ảnh AI SAU khi ghép (mỗi mảnh gửi AI luôn là khung vuông)
      aspectRatio: tiles ? stitchedAspect(materials.length) : sheet.aspectRatio,
      ...(tiles ? { tiles: tiles as unknown as Prisma.InputJsonValue } : {}),
    },
  };
}

/** Tổng số tác vụ AI (= số lượt tính vào hạn mức) của các ảnh sắp tạo. */
export function totalTasks(images: BuiltImage[]): number {
  return images.reduce((n, b) => n + tasksOf(b), 0);
}

/** Số lượt của một ảnh: bằng số tác vụ AI; ảnh ghép đúng cỡ từ ảnh decal (D225) không gọi AI nên không tính lượt. */
function tasksOf(image: Pick<BuiltImage, "tiles" | "layoutSnapshot">): number {
  return sizedOf(image.layoutSnapshot) ? 0 : taskCount(image.tiles);
}

/** Ghi lượt dùng cho một ảnh vừa tạo: mỗi tác vụ AI một dòng (ảnh chất lượng cao có nhiều dòng). */
export function usageRows(userId: string, imageId: string, kind: "SHEET" | "DESIGN", day: string, image: Pick<BuiltImage, "tiles" | "layoutSnapshot">) {
  return Array.from({ length: tasksOf(image) }, () => ({ userId, imageId, kind, day }));
}

/**
 * Tạo phiên catalog: một ảnh PENDING cho mỗi đoạn chất liệu của mỗi trang mẫu được chọn
 * (trang ngắn = một ảnh, trang dài tự chia thành nhiều ảnh). Việc gọi AI chạy sau (xem kickSession).
 */
export async function createCatalogSession(
  user: SessionUser,
  /** quality: bật chế độ chất lượng cao (D120); bỏ trống = theo mặc định ở Quản trị > Cấu hình */
  /** size: cỡ thật của logo nếu người ra lệnh có nói (D225); bỏ trống = ảnh do AI vẽ như thường */
  input: { logoId: string; sheetIds: string[]; quality?: boolean; size?: SizeWish | null },
): Promise<{ error?: string; sessionId?: string }> {
  const sheetIds = [...new Set(input.sheetIds)];
  if (sheetIds.length === 0) return { error: "Vui lòng chọn ít nhất một trang mẫu." };
  if (sheetIds.length > MAX_IMAGES_PER_SESSION) {
    return { error: `Một phiên tối đa ${MAX_IMAGES_PER_SESSION} ảnh.` };
  }

  const logo = await db.logo.findUnique({ where: { id: input.logoId } });
  if (!logo) return { error: "Không tìm thấy logo." };

  const sheets = await db.sheet.findMany({ where: { id: { in: sheetIds } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  if (sheets.length === 0) return { error: "Không tìm thấy trang mẫu nào để tạo." };
  const settings = await getSettings();
  // logo chưa ai xét hình dạng thì AI xem một lần: logo dạng nhãn phải giữ tấm nền, không cắt ôm theo chữ (D191)
  const logoIsBadge = await ensureLogoShape(logo.id);
  const sizeOpts = await sizeOptsFor(logo, logoIsBadge, input.size);
  const quality = !sizeOpts.logoSize && (input.quality ?? settings.qualityDefault);
  const loaded: { sheet: SheetRow; parts: PlannedImage<UsableMaterial>[] }[] = [];
  for (const s of sheets) {
    const r = await loadSheetMaterials(s.id);
    if ("error" in r) return { error: r.error };
    const planned = planSheet(r.sheet, r.usable, quality);
    if ("error" in planned) return { error: planned.error };
    loaded.push({ sheet: r.sheet, parts: planned.parts });
  }

  const totalImages = loaded.reduce((n, l) => n + l.parts.length, 0);
  if (totalImages > MAX_IMAGES_PER_SESSION) {
    return {
      error: `Các trang mẫu đã chọn sẽ tạo ${totalImages} ảnh, một phiên tối đa ${MAX_IMAGES_PER_SESSION} ảnh. Hãy chọn ít trang hơn.`,
    };
  }
  let template: Template;
  try {
    template = await getActiveTemplate("CATALOG");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Thiếu prompt." };
  }

  const built: BuiltImage[] = [];
  // số của mẫu chạy liên tục qua mọi ảnh của phiên (D155): ảnh 1 là 1-8, ảnh 2 là 9-16...; mỗi chất liệu một số dù có nhiều biến thể (D170)
  let firstNumber = 1;
  for (const { sheet, parts } of loaded) {
    for (const [i, part] of parts.entries()) {
      const cells = partCells(part);
      // số thứ tự ảnh trong phiên chạy liên tục qua các trang mẫu: Ảnh 1, Ảnh 2...
      const r = buildPartImage(sheetLayout(sheet), cells, template, settings.imageModel, built.length + 1, { index: i + 1, total: parts.length }, logoIsBadge, undefined, { quality, firstNumber, tiles: part.tiles, ...sizeOpts });
      if ("error" in r) return { error: r.error };
      built.push(r.data);
      firstNumber += numberCount(cells);
    }
  }
  // hạn mức tính theo số tác vụ AI: ảnh chất lượng cao tốn mỗi mảnh một lượt
  const quotaError = await assertQuota(user, totalTasks(built));
  if (quotaError) return { error: quotaError };

  const day = todayKey();
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({
      data: { type: "CATALOG", logoId: logo.id, createdById: user.id },
    });
    for (const data of built) {
      const image = await tx.generatedImage.create({
        data: { ...data, sessionId: session.id, createdById: user.id },
      });
      await tx.usageLog.createMany({ data: usageRows(user.id, image.id, "SHEET", day, data) });
    }
    return session.id;
  });
  return { sessionId };
}

/**
 * Phiên ảnh mẫu với TẤT CẢ chất liệu đang bật và có ảnh tham chiếu (nút "Tất cả chất liệu", D126), không cần trang mẫu:
 * xếp theo thứ tự chất liệu ở Quản trị, chia 8 ô mỗi ảnh, bố cục ô theo hình dạng logo như phiên AI chọn chất liệu.
 */
export async function createAllMaterialsSession(
  user: SessionUser,
  /** quality: bật chế độ chất lượng cao (D120); bỏ trống = theo mặc định ở Quản trị > Cấu hình */
  /** size: cỡ thật của logo nếu người ra lệnh có nói (D225) */
  input: { logoId: string; quality?: boolean; size?: SizeWish | null },
): Promise<{ error?: string; sessionId?: string }> {
  const logo = await db.logo.findUnique({ where: { id: input.logoId } });
  if (!logo) return { error: "Không tìm thấy logo." };

  const materials = await db.material.findMany({ where: { isActive: true, referencePath: { not: null } }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  if (materials.length === 0) return { error: "Chưa có chất liệu nào đang bật và có ảnh tham chiếu." };
  const settings = await getSettings();
  // logo chưa ai xét hình dạng thì AI xem một lần: logo dạng nhãn phải giữ tấm nền, không cắt ôm theo chữ (D191)
  const logoIsBadge = await ensureLogoShape(logo.id);
  const sizeOpts = await sizeOptsFor(logo, logoIsBadge, input.size);
  const quality = !sizeOpts.logoSize && (input.quality ?? settings.qualityDefault);
  const parts = planImages(materials, { cols: AUTO_SHEET_LAYOUT.cols, rows: AUTO_SHEET_LAYOUT.rows, quality });
  if (parts.length > MAX_IMAGES_PER_SESSION) {
    return { error: `Tất cả ${materials.length} chất liệu sẽ tạo ${parts.length} ảnh, một phiên tối đa ${MAX_IMAGES_PER_SESSION} ảnh. Hãy dùng "Chọn bộ chất liệu" để tạo từng phần.` };
  }
  let template: Template;
  try {
    template = await getActiveTemplate("CATALOG");
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Thiếu prompt." };
  }

  const layout = autoSheetLayout(logo.width, logo.height);
  const built: BuiltImage[] = [];
  let firstNumber = 1;
  for (const [i, part] of parts.entries()) {
    const cells = partCells(part);
    const r = buildPartImage(
      { sheetId: null, name: ALL_MATERIALS_SHEET_NAME, cols: layout.cols, rows: layout.rows, resolution: settings.defaultResolution, aspectRatio: layout.aspectRatio },
      cells,
      template,
      settings.imageModel,
      i + 1,
      { index: i + 1, total: parts.length },
      logoIsBadge,
      undefined,
      { quality, firstNumber, tiles: part.tiles, ...sizeOpts },
    );
    if ("error" in r) return { error: r.error };
    built.push(r.data);
    firstNumber += numberCount(cells);
  }
  // hạn mức tính theo số tác vụ AI: ảnh chất lượng cao tốn mỗi mảnh một lượt
  const quotaError = await assertQuota(user, totalTasks(built));
  if (quotaError) return { error: quotaError };

  const day = todayKey();
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({ data: { type: "CATALOG", logoId: logo.id, createdById: user.id } });
    for (const data of built) {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.createMany({ data: usageRows(user.id, image.id, "SHEET", day, data) });
    }
    return session.id;
  });
  return { sessionId };
}

/** "Tạo lại": ảnh mới trỏ về ảnh cũ (parentImageId), dựng từ trạng thái hiện tại. Tính 1 lượt (ảnh chất lượng cao: mỗi mảnh 1 lượt; ảnh ghép đúng cỡ: không tính). */
export async function retryImage(user: SessionUser, imageId: string): Promise<{ error?: string; sessionId?: string }> {
  const old = await db.generatedImage.findUnique({ where: { id: imageId }, include: { retries: { select: { id: true } } } });
  if (!old) return { error: "Không tìm thấy ảnh." };
  if (!canEditOwned(user, old.createdById)) return { error: "Bạn chỉ tạo lại được ảnh do mình tạo." };
  if (old.status === "PENDING" || old.status === "PROCESSING") return { error: "Ảnh này đang được tạo, vui lòng chờ." };
  if (old.retries.length > 0) return { error: "Ảnh này đã được tạo lại. Hãy tải lại trang để thấy bản mới." };

  const settings = await getSettings();
  // ảnh cũ tạo ở chế độ chất lượng cao thì bản tạo lại cũng vậy
  const quality = (old.layoutSnapshot as unknown as LayoutSnapshot).quality === true;
  /** ảnh ghép đúng cỡ (D225): tạo lại vẫn đúng cỡ đó, cắt ở chỗ khác trên tấm mẫu; ảnh cũ bị lỗi thì giữ nguyên chỗ cắt */
  const resize = async (logoIsBadge: boolean): Promise<SizeOpts> => {
    const snap = old.layoutSnapshot as unknown as LayoutSnapshot;
    const size = sizedOf(snap);
    if (!size) return snap.sizeSkipped ? { sizeSkipped: snap.sizeSkipped } : {};
    const { logo } = await db.consultSession.findUniqueOrThrow({ where: { id: old.sessionId }, select: { logo: { select: { normalizedPath: true } } } });
    return { ...(await sizeOptsFor(logo, logoIsBadge, { w: size.w })), cutRound: (snap.cutRound ?? 0) + (old.status === "SUCCESS" ? 1 : 0) };
  };
  let built: BuiltImage;
  if (old.kind === "SHEET" && old.sheetId) {
    let template: Template;
    try {
      template = await getActiveTemplate("CATALOG");
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Thiếu prompt." };
    }
    // tạo lại giữ nguyên số thứ tự của ảnh cũ
    const oldNumber =
      (old.layoutSnapshot as unknown as LayoutSnapshot).imageNumber ?? (await fallbackImageNumber(old.sessionId, old.id));
    const oldSnap = old.layoutSnapshot as unknown as LayoutSnapshot;
    const oldIds = oldSnap.cells.map((c) => c.materialId);
    // ảnh thuộc trang dài (chia nhiều ảnh) thì chỉ tạo lại đúng đoạn chất liệu của ảnh đó; ảnh của trang ngắn dựng lại từ cả trang như cũ
    let loaded = await loadSheetMaterials(old.sheetId, oldSnap.part ? oldIds : undefined);
    if ("error" in loaded) return { error: loaded.error };
    let planned = planSheet(loaded.sheet, loaded.usable, quality);
    if ("error" in planned) return { error: planned.error };
    // trang vừa được sửa dài ra: giữ đúng các chất liệu của ảnh cũ thay vì tạo thêm ảnh ngoài ý muốn
    if (planned.parts.length > 1) {
      loaded = await loadSheetMaterials(old.sheetId, oldIds);
      if ("error" in loaded) return { error: loaded.error };
      planned = planSheet(loaded.sheet, loaded.usable, quality);
      if ("error" in planned) return { error: planned.error };
    }
    if (planned.parts.length !== 1) return { error: "Trang mẫu đã đổi bố cục (hoặc có chất liệu vừa được đổi số biến thể), hãy tạo phiên mới thay vì tạo lại ảnh này." };
    // tạo lại cũng xét hình dạng logo nếu chưa ai xét (D191): ảnh cũ ra sai vì logo dạng nhãn chưa được đánh dấu thì bấm "Tạo lại" là đúng
    const session = await db.consultSession.findUnique({ where: { id: old.sessionId }, select: { logoId: true } });
    const logoIsBadge = session ? await ensureLogoShape(session.logoId) : false;
    const r = buildPartImage(
      sheetLayout(loaded.sheet),
      partCells(planned.parts[0]),
      template,
      settings.imageModel,
      oldNumber,
      oldSnap.part ?? { index: 1, total: 1 },
      logoIsBadge,
      { pos: oldSnap.labelPos, style: oldSnap.labelStyle },
      { quality, firstNumber: oldSnap.firstNumber, tiles: planned.parts[0].tiles, ...(await resize(logoIsBadge)) },
    );
    if ("error" in r) return { error: r.error };
    built = r.data;
  } else if (old.kind === "SHEET") {
    // Ảnh của phiên AI chọn chất liệu (không thuộc trang mẫu nào, D115): dựng lại từ đúng các chất liệu của ảnh cũ còn dùng được,
    // giữ bố cục, số thứ tự và nhãn; prompt và ô "logo dạng huy hiệu" lấy theo hiện tại như mọi lần tạo lại khác.
    let template: Template;
    try {
      template = await getActiveTemplate("CATALOG");
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Thiếu prompt." };
    }
    const oldSnap = old.layoutSnapshot as unknown as LayoutSnapshot;
    // chất liệu có biến thể chiếm nhiều ô cùng materialId: mỗi chất liệu chỉ lấy một lần
    const oldIds = [...new Set(oldSnap.cells.map((c) => c.materialId))];
    const [rows, session] = await Promise.all([
      db.material.findMany({ where: { id: { in: oldIds }, isActive: true, referencePath: { not: null } } }),
      db.consultSession.findUnique({ where: { id: old.sessionId }, select: { logoId: true } }),
    ]);
    // tạo lại cũng xét hình dạng logo nếu chưa ai xét (D191)
    const logoIsBadge = session ? await ensureLogoShape(session.logoId) : false;
    const byId = new Map(rows.map((m) => [m.id, m]));
    const materials = oldIds.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
    if (materials.length === 0) return { error: "Các chất liệu của ảnh này không còn dùng được, hãy tạo phiên mới." };
    // sức chứa lấy theo lưới của ảnh cũ (ảnh chất lượng cao: lưới đã ghép, vừa đủ số ô của nó)
    const planned = planImages(materials, { cols: oldSnap.cols, rows: oldSnap.rows, quality });
    if (planned.length !== 1) return { error: "Có chất liệu vừa được đổi số biến thể nên ảnh này không còn vừa một ảnh, hãy tạo phiên mới." };
    const r = buildPartImage(
      { sheetId: null, name: AUTO_SHEET_NAME, cols: oldSnap.cols, rows: oldSnap.rows, resolution: old.resolution, aspectRatio: old.aspectRatio },
      partCells(planned[0]),
      template,
      settings.imageModel,
      oldSnap.imageNumber ?? (await fallbackImageNumber(old.sessionId, old.id)),
      oldSnap.part ?? { index: 1, total: 1 },
      logoIsBadge,
      { pos: oldSnap.labelPos, style: oldSnap.labelStyle },
      { quality, firstNumber: oldSnap.firstNumber, tiles: planned[0].tiles, ...(await resize(logoIsBadge)) },
    );
    if ("error" in r) return { error: r.error };
    built = r.data;
  } else if (old.kind === "DESIGN") {
    const r = await rebuildDesignImage(old);
    if ("error" in r) return { error: r.error };
    built = r.data;
  } else {
    return { error: "Loại ảnh này chưa hỗ trợ tạo lại." };
  }

  const quotaError = await assertQuota(user, totalTasks([built]));
  if (quotaError) return { error: quotaError };

  await db.$transaction(async (tx) => {
    const image = await tx.generatedImage.create({
      data: { ...built, sessionId: old.sessionId, createdById: old.createdById, parentImageId: old.id },
    });
    await tx.usageLog.createMany({ data: usageRows(user.id, image.id, old.kind, todayKey(), built) });
    if (old.kind === "DESIGN") {
      // pin dùng làm ảnh phong cách, hoặc làm mẫu sản phẩm để gắn logo (D146)
      const usedPinIds = getUsedPinIds(built.layoutSnapshot as unknown as LayoutSnapshot);
      if (usedPinIds.length > 0) {
        await tx.generatedImageStyleRefPin.createMany({ data: usedPinIds.map((pinId) => ({ imageId: image.id, pinId })) });
      }
    }
  });
  return { sessionId: old.sessionId };
}
