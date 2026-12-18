import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getChatProvider, text } from "@/lib/ai/chat";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import {
  buildStylizeMessages,
  defaultStyles,
  fillStyles,
  PANELS_PER_IMAGE,
  readStylize,
  splitStyles,
  styleCount,
  STYLIZE_STYLE_NAME,
  stylizeLayout,
  validateStylizeRequest,
  type StylizeIdea,
} from "@/lib/design/stylize";
import { pickDirections, surfaceAdvice, surfaceTraits } from "@/lib/design/stylize-directions";
import { loadOptions } from "@/lib/materials/options";
import { optionLabel } from "@/lib/materials/option-types";
import { loadLikedStyles } from "@/lib/favorites/store";
import { finishKindOf } from "@/lib/prompts/finish";
import { renderStylizePrompt, type StylizeMaterialForPrompt } from "@/lib/prompts/stylize";
import { getSettings, type Settings } from "@/lib/settings";
import { getZaloSettings } from "@/lib/zalo/settings";
import type { BuiltImage } from "./built";
import { assertQuota, todayKey } from "./limits";
import { ensureLogoUrl, ensureMaterialUrl } from "./references";
import type { LayoutSnapshot } from "./snapshot";
import { ensureLogoShape } from "@/lib/logos/shape";

/**
 * CÁCH ĐIỆU LOGO TRÊN CHẤT LIỆU (docs/DECISIONS.md D154): chọn chất liệu để thiết kế thì mỗi chất liệu ra vài mẫu, mỗi ảnh
 * tối đa 4 ô (trên 4 mẫu thì nhiều ảnh, D160), mỗi ô là chính logo đó trên chính chất liệu đó theo một kiểu khắc / cắt khác
 * nhau, đánh số liên tục cả phiên. Không còn gắn lên sản phẩm.
 *
 * Chuỗi việc của một ảnh:
 * 1. tạo phiên (ở đây): ảnh PENDING, bản chụp ghi `design.stylize` CHƯA có `ideas`, lời dặn vẽ còn là câu giữ chỗ;
 * 2. ngay trước khi gửi ảnh đi vẽ (lib/jobs/process.ts gọi ensureStylizeAnalysis): AI chat xem logo và ảnh chất liệu, đề xuất
 *    các kiểu; kết quả ghi vào bản chụp cùng lời dặn vẽ hoàn chỉnh;
 * 3. AI vẽ ảnh như mọi ảnh thiết kế (ảnh tham chiếu 1 = logo, 2 = chất liệu), rồi hệ thống đánh số ô và in tên từng kiểu.
 *
 * Phân tích nằm ở bước gửi ảnh chứ không nằm trong request tạo phiên: AI xem ảnh mất 10-60 giây, request thì phải xong ngay
 * (D119), và nhờ đó mọi nơi tạo phiên (web, trợ lý Zalo) đều tự có bước này. Ảnh hỏng được tự thử lại hay bấm "Tạo lại" thì
 * dùng lại các kiểu đã có, không hỏi AI lần nữa.
 *
 * Phiên là phiên DESIGN ghi dấu `{ stylize: { count } }` (số mẫu mỗi chất liệu) ở cột aiAnalysis (lib/jobs/session-mode.ts); ảnh là ảnh loại DESIGN
 * nên đi chung hàng đợi, hạn mức, tải về, gửi Zalo với ảnh thiết kế.
 */

/** Lời dặn giữ chỗ của ảnh chưa được AI phân tích (cột promptUsed không được trống). */
export const STYLIZE_PENDING_PROMPT = "(Chờ AI phân tích mẫu để đề xuất các kiểu cách điệu)";

/** Mỗi lượt hỏi AI chat tối đa ngần này; hỏi tối đa hai lượt (lượt hai khi không đọc được câu trả lời, D121). */
const ANALYSIS_TIMEOUT_MS = 75_000;
const ANALYSIS_ATTEMPTS = 2;
/** Giữ ảnh trong lúc phân tích để nơi khác không gửi trùng: dài hơn hai lượt hỏi AI cộng thời gian chuẩn bị ảnh tham chiếu. */
export const STYLIZE_LOCK_MS = ANALYSIS_ATTEMPTS * ANALYSIS_TIMEOUT_MS + 60_000;

type MaterialRow = StylizeMaterialForPrompt & { id: string; code: string; name: string; groupName: string; referencePath: string | null };
type Analysis = { ideas: StylizeIdea[]; summary: string; source: "ai" | "default"; curated?: boolean };
type Batch = { seed: string; sizes: number[]; index: number };

/** Dựng dữ liệu MỘT ảnh cách điệu. Chưa có `analysis` thì ảnh chờ AI phân tích ở bước gửi. Dùng cho tạo mới và tạo lại. */
export function buildStylizeImage(input: {
  logo: { width: number; height: number; isBadge: boolean };
  material: MaterialRow;
  /** số ô của ảnh này */
  count: number;
  imageNumber: number;
  /** số in trên ô đầu tiên; bỏ trống = đánh số từ 1 */
  first?: number;
  /** có khi chất liệu này được chia thành nhiều ảnh */
  batch?: Batch;
  note: string;
  settings: Settings;
  analysis?: Analysis | null;
}): { error: string } | { data: BuiltImage } {
  const { material, settings } = input;
  if (!material.referencePath) return { error: `Chất liệu ${material.code} chưa có ảnh tham chiếu nên chưa thiết kế được.` };
  const count = input.analysis?.ideas.length || Math.min(PANELS_PER_IMAGE, styleCount(input.count));
  const layout = stylizeLayout(count, input.logo.width, input.logo.height);

  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: `${material.code} - ${material.name}`,
    imageNumber: input.imageNumber,
    cells: [{ materialId: material.id, code: material.code, name: material.name, groupName: material.groupName, printTech: material.printTech }],
    design: {
      productType: "",
      styleName: STYLIZE_STYLE_NAME,
      note: input.note,
      stylize: {
        count,
        cols: layout.cols,
        rows: layout.rows,
        ...(input.first ? { first: input.first } : {}),
        ...(input.batch ? { batch: input.batch } : {}),
        ...(input.analysis ? { ideas: input.analysis.ideas, summary: input.analysis.summary, source: input.analysis.source, ...(input.analysis.curated ? { curated: true } : {}) } : {}),
      },
    },
  };
  return {
    data: {
      kind: "DESIGN",
      materialId: material.id,
      variantIndex: input.batch?.index ?? 0,
      layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      promptUsed: input.analysis
        ? renderStylizePrompt({ material, badge: input.logo.isBadge, cols: layout.cols, rows: layout.rows, ideas: input.analysis.ideas, note: input.note, curated: input.analysis.curated })
        : STYLIZE_PENDING_PROMPT,
      model: settings.imageModel,
      resolution: settings.designResolution,
      aspectRatio: layout.aspectRatio,
    },
  };
}

/** Cách điệu từ một phiên catalog: chất liệu phải có trong các ảnh catalog đã xong của phiên đó (giống bước 2 trước đây). */
export async function createStylizeSession(
  user: SessionUser,
  input: { parentSessionId: string; materialIds: string[]; count: number; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const materialIds = [...new Set(input.materialIds)];
  const invalid = validateStylizeRequest({ materialCount: materialIds.length, count: input.count });
  if (invalid) return { error: invalid };

  const parent = await db.consultSession.findUnique({
    where: { id: input.parentSessionId },
    include: { images: { where: { status: "SUCCESS", retries: { none: {} } }, select: { layoutSnapshot: true } } },
  });
  if (!parent) return { error: "Không tìm thấy phiên." };
  if (parent.type !== "CATALOG") return { error: "Chỉ thiết kế được từ phiên catalog (bước 1)." };
  const allowed = new Set<string>();
  for (const img of parent.images) {
    for (const c of (img.layoutSnapshot as unknown as LayoutSnapshot).cells) allowed.add(c.materialId);
  }
  if (materialIds.some((id) => !allowed.has(id))) return { error: "Có chất liệu không thuộc phiên catalog này." };

  return saveStylizeSession(user, { logoId: parent.logoId, parentId: parent.id, materialIds, count: input.count, note: input.note });
}

/** Cách điệu đi thẳng từ một logo với các chất liệu chỉ định sẵn, không cần phiên catalog (trợ lý Zalo, giống D129). */
export async function createDirectStylizeSession(
  user: SessionUser,
  input: { logoId: string; materialIds: string[]; count: number; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const materialIds = [...new Set(input.materialIds)];
  const invalid = validateStylizeRequest({ materialCount: materialIds.length, count: input.count });
  if (invalid) return { error: invalid };
  const usable = await db.material.count({ where: { id: { in: materialIds }, isActive: true, referencePath: { not: null } } });
  if (usable !== materialIds.length) return { error: "Có chất liệu đã tắt hoặc chưa có ảnh tham chiếu." };
  return saveStylizeSession(user, { logoId: input.logoId, parentId: null, materialIds, count: input.count, note: input.note });
}

async function saveStylizeSession(
  user: SessionUser,
  input: { logoId: string; parentId: string | null; materialIds: string[]; count: number; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const note = input.note.trim().slice(0, 1000);
  const [logo, rows, settings] = await Promise.all([
    db.logo.findUnique({ where: { id: input.logoId }, select: { id: true, width: true, height: true, isBadge: true } }),
    db.material.findMany({ where: { id: { in: input.materialIds } } }),
    getSettings(),
  ]);
  if (!logo) return { error: "Không tìm thấy logo." };
  // logo chưa ai xét hình dạng (cách điệu thẳng từ logo, chưa qua catalog) thì AI xem một lần (D191)
  logo.isBadge = await ensureLogoShape(logo.id);
  // giữ đúng thứ tự người dùng đã chọn
  const byId = new Map(rows.map((m) => [m.id, m]));
  const materials = input.materialIds.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
  if (materials.length !== input.materialIds.length) return { error: "Có chất liệu không còn tồn tại." };

  // mỗi chất liệu một ảnh cho mỗi nhóm tối đa 4 mẫu, mỗi ảnh một lượt
  const sizes = splitStyles(input.count);
  const quotaError = await assertQuota(user, materials.length * sizes.length);
  if (quotaError) return { error: quotaError };

  const built: BuiltImage[] = [];
  let first = 1;
  // đánh số theo đúng thứ tự ảnh hiện trên trang phiên và gửi vào Zalo (compareSessionImages xếp theo chất liệu)
  for (const material of [...materials].sort((a, b) => a.id.localeCompare(b.id))) {
    const seed = randomUUID();
    for (const [index, size] of sizes.entries()) {
      const batch = sizes.length > 1 ? { seed, sizes, index } : undefined;
      const r = buildStylizeImage({ logo, material, count: size, imageNumber: built.length + 1, first, batch, note, settings });
      if ("error" in r) return { error: r.error };
      built.push(r.data);
      first += size;
    }
  }

  const day = todayKey();
  const mode = { stylize: { count: input.count }, ...(input.parentId ? {} : { direct: true }) };
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({
      data: { type: "DESIGN", logoId: logo.id, parentId: input.parentId, aiAnalysis: mode as unknown as Prisma.InputJsonValue, variantsPerMaterial: 1, note: note || null, createdById: user.id },
    });
    await tx.sessionSelectedMaterial.createMany({ data: materials.map((m) => ({ sessionId: session.id, materialId: m.id })) });
    for (const data of built) {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
    }
    return session.id;
  });
  return { sessionId };
}

/**
 * "Tạo lại" một ảnh cách điệu: cùng chất liệu, cùng số kiểu và cùng số thứ tự, lời dặn theo bản hiện tại. Các kiểu AI đã đề xuất được giữ
 * nguyên để ảnh mới vẽ lại đúng những kiểu khách đang xem; riêng ảnh từng phải dùng bộ kiểu dựng sẵn (AI không phân tích
 * được) thì để AI phân tích lại.
 */
export async function rebuildStylizeImage(old: { sessionId: string; materialId: string | null; layoutSnapshot: unknown }): Promise<{ error: string } | { data: BuiltImage }> {
  const snap = old.layoutSnapshot as LayoutSnapshot;
  const st = snap.design?.stylize;
  if (!st || !old.materialId) return { error: "Ảnh này thiếu thông tin để tạo lại." };
  const [session, material, settings] = await Promise.all([
    db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true, logo: { select: { width: true, height: true, isBadge: true } } } }),
    db.material.findUnique({ where: { id: old.materialId } }),
    getSettings(),
  ]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
  if (!material) return { error: "Chất liệu của ảnh này đã bị xóa." };
  const keep = st.source === "ai" && st.ideas?.length ? { ideas: st.ideas, summary: st.summary ?? "", source: "ai" as const, curated: st.curated } : null;
  const built = buildStylizeImage({ logo: session.logo, material, count: st.count, imageNumber: snap.imageNumber ?? 1, first: st.first, batch: st.batch, note: session.note ?? "", settings, analysis: keep });
  if ("error" in built) return built;
  const next = { ...(built.data.layoutSnapshot as object), ...(snap.labelPos ? { labelPos: snap.labelPos } : {}), ...(snap.labelStyle ? { labelStyle: snap.labelStyle } : {}) };
  return { data: { ...built.data, layoutSnapshot: next as Prisma.InputJsonValue } };
}

/**
 * Chặng phân tích của một ảnh cách điệu, gọi ngay trước khi gửi ảnh đi vẽ. Ảnh không phải ảnh cách điệu, hoặc đã có các
 * kiểu, thì trả null (không làm gì). Ngược lại: AI chat xem logo và ảnh chất liệu, đề xuất các kiểu; ghi các kiểu và lời
 * dặn vẽ hoàn chỉnh vào ảnh rồi trả về để nơi gọi gửi đi luôn.
 *
 * AI chat hỏng hoặc trả lời không đọc được sau hai lượt thì dùng bộ kiểu dựng sẵn theo công nghệ của chất liệu, ghi
 * source = "default": ảnh vẫn ra, trang phiên nói rõ là kiểu mặc định. Thiếu ảnh tham chiếu thì ném lỗi như lúc gửi ảnh.
 */
export async function ensureStylizeAnalysis(img: {
  id: string;
  materialId: string | null;
  layoutSnapshot: unknown;
  session: { note: string | null; logo: Parameters<typeof ensureLogoUrl>[0] & { brandId: string; isBadge: boolean } };
}): Promise<{ promptUsed: string; layoutSnapshot: LayoutSnapshot } | null> {
  const snap = img.layoutSnapshot as LayoutSnapshot;
  const st = snap.design?.stylize;
  if (!st || (st.ideas && st.ideas.length > 0) || !img.materialId) return null;

  // phân tích lâu hơn khóa gửi ảnh thông thường: giữ ảnh thêm để lượt đồng bộ khác không gửi trùng
  await db.generatedImage.updateMany({ where: { id: img.id, status: "PENDING" }, data: { lastPolledAt: new Date(Date.now() + STYLIZE_LOCK_MS) } });

  const [material, brand, settings, zalo, options] = await Promise.all([
    db.material.findUnique({ where: { id: img.materialId } }),
    db.brand.findUnique({ where: { id: img.session.logo.brandId }, select: { name: true, customerId: true } }),
    getSettings(),
    getZaloSettings(),
    loadOptions(),
  ]);
  // các kiểu khách này đã ưng (thư mục Yêu thích, D190): AI dành một mẫu đi theo gu đó. Đọc lỗi thì làm như khách chưa có gu.
  const liked = brand ? await loadLikedStyles(brand.customerId).catch(() => []) : [];
  if (!material) throw new Error("Chất liệu của ảnh này đã bị xóa.");
  const kind = finishKindOf(material);
  const count = Math.min(PANELS_PER_IMAGE, styleCount(st.count));
  const [logoUrl, materialUrl] = await Promise.all([ensureLogoUrl(img.session.logo), ensureMaterialUrl(material)]);

  // xưởng đã học gu từ mẫu thật thì làm theo gu (D162), chưa có thì lấy thư viện hướng dựng sẵn hợp bề mặt chất liệu
  // (D159). Xáo theo mã ảnh nên mỗi lượt khách thấy tổ hợp khác; ảnh thuộc bộ nhiều ảnh chỉ được phần của riêng nó (D160)
  const traits = surfaceTraits(material);
  const learned = await db.stylizeStyle.findMany({
    where: { usable: true, isActive: true, ...(kind === "CUT" ? { forCut: true } : {}) },
    select: { id: true, name: true, description: true, recipe: true, fine: true },
  });
  const { directions, curated } = pickDirections({ kind, traits, learned, imageId: img.id, count, batch: st.batch });
  const colour = (name: string | null, family: string | null) => [name, optionLabel(options, "COLOR_FAMILY", family)].filter(Boolean).join(" / ");
  const { system, user } = buildStylizeMessages({
    directions,
    curated,
    advice: surfaceAdvice(traits),
    workshopName: settings.workshopName,
    kind,
    badge: img.session.logo.isBadge,
    material: {
      code: material.code,
      name: material.name,
      groupName: optionLabel(options, "BASE_MATERIAL", material.baseMaterial) || material.groupName,
      printTech: optionLabel(options, "TECHNIQUE", material.technique) || material.printTech,
      frontColor: colour(material.frontColorName, material.frontColorFamily),
      backColor: colour(material.backColorName, material.backColorFamily),
      thicknessMm: material.thicknessMm,
      pattern: optionLabel(options, "SURFACE_PATTERN", material.surfacePattern),
      finish: optionLabel(options, "SURFACE_FINISH", material.surfaceFinish),
      description: material.descHuman,
    },
    count,
    brandName: brand?.name,
    note: img.session.note,
    liked,
  });

  let analysis: Analysis | null = null;
  const startedAt = Date.now();
  try {
    for (let attempt = 1; attempt <= ANALYSIS_ATTEMPTS && !analysis; attempt++) {
      const r = await getChatProvider().complete({
        model: zalo.chatModel,
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), { type: "image_url", image_url: { url: logoUrl } }, { type: "image_url", image_url: { url: materialUrl } }] },
        ],
        signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS),
      });
      const read = readStylize(r.text, count);
      if (read) analysis = { ideas: fillStyles(read.ideas, directions, count), summary: read.summary, source: "ai" };
      else console.error(`Cách điệu logo (ảnh ${img.id}, model ${zalo.chatModel}, lần ${attempt}/${ANALYSIS_ATTEMPTS}): không đọc được câu trả lời:`, r.text.slice(0, 2000));
    }
  } catch (e) {
    console.error(`Cách điệu logo (ảnh ${img.id}, model ${zalo.chatModel}, sau ${Math.round((Date.now() - startedAt) / 1000)} giây): AI phân tích lỗi, dùng bộ kiểu dựng sẵn:`, e);
  }
  if (!analysis) analysis = { ideas: defaultStyles(directions, count), summary: "", source: "default" };
  analysis.curated = curated;

  const layout = { cols: st.cols, rows: st.rows };
  const next: LayoutSnapshot = { ...snap, design: { ...snap.design!, stylize: { ...st, count: analysis.ideas.length, ideas: analysis.ideas, summary: analysis.summary, source: analysis.source, ...(curated ? { curated } : {}) } } };
  const promptUsed = renderStylizePrompt({ material, badge: img.session.logo.isBadge, cols: layout.cols, rows: layout.rows, ideas: analysis.ideas, note: img.session.note ?? "", curated });
  await db.generatedImage.updateMany({ where: { id: img.id, status: "PENDING" }, data: { promptUsed, layoutSnapshot: next as unknown as Prisma.InputJsonValue } });
  return { promptUsed, layoutSnapshot: next };
}
