import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getChatProvider, text } from "@/lib/ai/chat";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import {
  allotIdeas,
  buildStylizeMessages,
  fillStyles,
  fixSizes,
  IDEAS_PER_ASK,
  MAX_STYLE_REFS,
  MAX_TAKEN_IN_PROMPT,
  mergeIdeas,
  MIN_STYLES,
  PANELS_PER_IMAGE,
  readStylize,
  splitStyles,
  styleCount,
  STYLIZE_STYLE_NAME,
  stylizeLayout,
  takenOf,
  validateStylizeRequest,
  wayFlags,
  wayOfFlags,
  type StylizeIdea,
  type StylizePromptInput,
} from "@/lib/design/stylize";
import { logoSubjectPrompt, parseLogoSubject } from "@/lib/design/logo-subject";
import { dealSparks, keepsLogo } from "@/lib/design/stylize-approaches";
import { pickDirections, surfaceAdvice, surfaceTraits } from "@/lib/design/stylize-directions";
import { loadOptions } from "@/lib/materials/options";
import { optionLabel } from "@/lib/materials/option-types";
import { loadLikedStyles } from "@/lib/favorites/store";
import { finishKindOf } from "@/lib/prompts/finish";
import { renderStylizePrompt, type StylizeMaterialForPrompt } from "@/lib/prompts/stylize";
import { getSettings, type Settings } from "@/lib/settings";
import { getZaloSettings } from "@/lib/zalo/settings";
import type { BuiltImage } from "./built";
import { ensureStoredImageUrl, InputImageError } from "./extra-refs";
import { assertQuota, todayKey } from "./limits";
import { ensureLogoUrl, ensureMaterialUrl } from "./references";
import type { LayoutSnapshot } from "./snapshot";
import { storeSamples, type StoredSample, type StylizeSampleRef } from "./stylize-samples";
import { once } from "./throttle";
import { ensureLogoShape } from "@/lib/logos/shape";

/**
 * CÁCH ĐIỆU LOGO TRÊN CHẤT LIỆU (docs/DECISIONS.md D154): chọn chất liệu để thiết kế thì mỗi chất liệu ra vài mẫu, mỗi ảnh
 * tối đa 4 ô (trên 4 mẫu thì nhiều ảnh, D160), mỗi ô là chính logo đó trên chính chất liệu đó theo một kiểu khắc / cắt khác
 * nhau, đánh số liên tục cả phiên. Không còn gắn lên sản phẩm. Ba cách làm (StylizeWay, lib/design/stylize.ts): tự do (mặc định, D222),
 * chỉ đổi bên trong logo (D219), đặt logo trên tấm.
 *
 * Chuỗi việc của một ảnh:
 * 1. tạo phiên (ở đây): ảnh PENDING, bản chụp ghi `design.stylize` CHƯA có `ideas`, lời dặn vẽ còn là câu giữ chỗ;
 * 2. ngay trước khi gửi ảnh đi vẽ (lib/jobs/process.ts gọi ensureStylizeAnalysis): AI chat xem logo và ảnh chất liệu (và ảnh các
 *    mẫu khách chọn, nếu có) rồi tự nghĩ ý tưởng, MỘT LẦN cho mọi ảnh cùng chất liệu để các ảnh không trùng ý nhau (D218); ý của
 *    ảnh nào ghi vào bản chụp của ảnh đó cùng lời dặn vẽ hoàn chỉnh;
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

/** Mỗi lượt hỏi AI chat tối đa ngần này. */
const ANALYSIS_TIMEOUT_MS = 75_000;
/** Hỏi riêng "logo này vẽ gì" trước khi nghĩ ý tưởng (D222); quá giờ thì bỏ qua, AI tự nhìn. */
const SUBJECT_TIMEOUT_MS = 30_000;
/** 20 ý cần hai lượt hỏi (IDEAS_PER_ASK); thêm một lượt dự phòng khi không đọc được câu trả lời (D121) hay thiếu ý. */
const MAX_ASKS = 3;
/** Giữ ảnh trong lúc phân tích để nơi khác không gửi trùng: dài hơn mọi lượt hỏi AI cộng thời gian chuẩn bị ảnh tham chiếu. */
export const STYLIZE_LOCK_MS = SUBJECT_TIMEOUT_MS + MAX_ASKS * ANALYSIS_TIMEOUT_MS + 60_000;
/** Nhắc AI tránh tối đa ngần này mẫu khách đã bảo bỏ; mẫu bỏ gần nhất đứng trước. */
const MAX_AVOID = 10;
/** Xem lại ngần này ảnh thiết kế gần nhất của logo để biết ý nào đã làm. */
const TAKEN_IMAGES = 60;

type MaterialRow = StylizeMaterialForPrompt & { id: string; code: string; name: string; groupName: string; referencePath: string | null };
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
type Analysis = { ideas: StylizeIdea[]; summary: string; source: "ai" | "default"; curated?: boolean; free?: boolean };
type Batch = { seed: string; sizes: number[]; index: number };
type AvoidStyle = { name: string; desc: string };

/** Phần kết quả phân tích ghi vào bản chụp của ảnh. */
const analysisFields = (a: Analysis) => ({ ideas: a.ideas, summary: a.summary, source: a.source, ...(a.curated ? { curated: true } : {}), ...(a.free ? { free: true } : {}) });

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
  /** các mẫu khách chọn để phát triển tiếp (D218) */
  from?: StoredSample[];
  /** chỉ đổi phần cắt khắc bên trong hình logo (D219) */
  inside?: boolean;
  /** đặt logo trên tấm, nhãn, khung (D222) */
  plate?: boolean;
  /** ảnh mẫu khách gửi để làm theo phong cách (D219): đường dẫn trong kho */
  refs?: string[];
  /** sửa đúng các mẫu ở `from`, mỗi mẫu một ô (D221) */
  fix?: boolean;
  /** các mẫu khách bảo bỏ (D221) */
  avoid?: AvoidStyle[];
  note: string;
  settings: Settings;
  analysis?: Analysis | null;
}): { error: string } | { data: BuiltImage } {
  const { material, settings } = input;
  if (!material.referencePath) return { error: `Chất liệu ${material.code} chưa có ảnh tham chiếu nên chưa thiết kế được.` };
  const count = input.fix && input.from?.length ? input.from.length : input.analysis?.ideas.length || Math.min(PANELS_PER_IMAGE, styleCount(input.count));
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
        ...(input.from?.length ? { from: input.from } : {}),
        ...wayFlags(wayOfFlags(input)),
        ...(input.refs?.length ? { refs: input.refs } : {}),
        ...(input.fix ? { fix: true } : {}),
        ...(input.avoid?.length ? { avoid: input.avoid } : {}),
        ...(input.analysis ? analysisFields(input.analysis) : {}),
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
        ? renderStylizePrompt({ material, badge: input.logo.isBadge, cols: layout.cols, rows: layout.rows, ideas: input.analysis.ideas, note: input.note, curated: input.analysis.curated, free: input.analysis.free, inside: input.inside, fix: input.fix })
        : STYLIZE_PENDING_PROMPT,
      model: settings.imageModel,
      resolution: settings.designResolution,
      aspectRatio: layout.aspectRatio,
    },
  };
}

/** Làm theo kiểu nào, theo ảnh mẫu nào (D219). `refs` = ảnh mẫu khách gửi, đã lưu trong kho (storeChatImage). */
type WayInput = { inside?: boolean; plate?: boolean; refs?: string[] };

/** Cách điệu từ một phiên catalog: chất liệu phải có trong các ảnh catalog đã xong của phiên đó (giống bước 2 trước đây). */
export async function createStylizeSession(
  user: SessionUser,
  input: { parentSessionId: string; materialIds: string[]; count: number; note: string } & WayInput,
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

  return saveStylizeSession(user, { logoId: parent.logoId, parentId: parent.id, materialIds, count: input.count, note: input.note, inside: input.inside, plate: input.plate, refs: input.refs });
}

/**
 * Cách điệu đi thẳng từ một logo với các chất liệu chỉ định sẵn, không cần phiên catalog (trợ lý Zalo, giống D129). `samples` = các
 * mẫu cách điệu đã gửi mà khách chọn để phát triển tiếp (D218), phải là mẫu của chính thương hiệu này.
 */
export async function createDirectStylizeSession(
  user: SessionUser,
  input: { logoId: string; materialIds: string[]; count: number; note: string; samples?: StylizeSampleRef[]; /** làm tiếp lượt của ảnh này (D220) */ like?: string; /** SỬA đúng các mẫu ở `samples` theo `note`, `count` bỏ qua (D221) */ fix?: boolean; /** các mẫu khách bảo bỏ (D221) */ avoid?: AvoidStyle[] } & WayInput,
): Promise<{ error?: string; sessionId?: string }> {
  const materialIds = [...new Set(input.materialIds)];
  const fix = !!input.fix && !!input.samples?.length;
  const invalid = validateStylizeRequest({ materialCount: materialIds.length, count: fix ? MIN_STYLES : input.count });
  if (invalid) return { error: invalid };
  const usable = await db.material.count({ where: { id: { in: materialIds }, isActive: true, referencePath: { not: null } } });
  if (usable !== materialIds.length) return { error: "Có chất liệu đã tắt hoặc chưa có ảnh tham chiếu." };
  // "tiếp tục đi" không chọn mẫu nào (D220): theo tiếp đúng các mẫu gốc và ảnh mẫu của lượt trước, nếu lượt đó có
  const before = input.like && !input.samples?.length && !input.refs?.length ? await stylizeSource(input.like, input.logoId) : null;
  return saveStylizeSession(user, { logoId: input.logoId, parentId: null, materialIds, count: fix ? input.samples!.length : input.count, note: input.note, samples: input.samples, from: before?.from, inside: input.inside, plate: input.plate, refs: input.refs?.length ? input.refs : before?.refs, fix, avoid: [...(input.avoid ?? []), ...(before?.avoid ?? [])] });
}

/** Mẫu gốc, ảnh mẫu, và các mẫu phải tránh mà một ảnh cách điệu đã dựa vào. Ảnh của logo khác thì không lấy gì. */
async function stylizeSource(imageId: string, logoId: string): Promise<{ from?: StoredSample[]; refs?: string[]; avoid?: AvoidStyle[] } | null> {
  const row = await db.generatedImage.findFirst({ where: { id: imageId, session: { logoId } }, select: { layoutSnapshot: true } });
  const st = (row?.layoutSnapshot as unknown as LayoutSnapshot | null)?.design?.stylize;
  return st ? { from: st.from, refs: st.refs, avoid: st.avoid } : null;
}

async function saveStylizeSession(
  user: SessionUser,
  input: { logoId: string; parentId: string | null; materialIds: string[]; count: number; note: string; samples?: StylizeSampleRef[]; /** mẫu gốc đã có sẵn ảnh trong kho */ from?: StoredSample[]; fix?: boolean; avoid?: AvoidStyle[] } & WayInput,
): Promise<{ error?: string; sessionId?: string }> {
  const note = input.note.trim().slice(0, 1000);
  const [logo, rows, settings] = await Promise.all([
    db.logo.findUnique({ where: { id: input.logoId }, select: { id: true, brandId: true, width: true, height: true, isBadge: true } }),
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
  const sizes = input.fix ? fixSizes(input.count) : splitStyles(input.count);
  const quotaError = await assertQuota(user, materials.length * sizes.length);
  if (quotaError) return { error: quotaError };
  const stored = input.samples?.length ? await storeSamples(input.samples, logo.brandId) : null;
  if (stored && "error" in stored) return { error: stored.error };

  const built: BuiltImage[] = [];
  const from = stored?.samples ?? input.from;
  let first = 1;
  // đánh số theo đúng thứ tự ảnh hiện trên trang phiên và gửi vào Zalo (compareSessionImages xếp theo chất liệu)
  for (const material of [...materials].sort((a, b) => a.id.localeCompare(b.id))) {
    const seed = randomUUID();
    for (const [index, size] of sizes.entries()) {
      const batch = sizes.length > 1 ? { seed, sizes, index } : undefined;
      const r = buildStylizeImage({ logo, material, count: size, imageNumber: built.length + 1, first, batch, from: input.fix ? from?.slice(first - 1, first - 1 + size) : from, inside: input.inside, plate: input.plate, refs: input.refs?.slice(0, MAX_STYLE_REFS), fix: input.fix, avoid: input.avoid?.slice(0, MAX_AVOID), note, settings });
      if ("error" in r) return { error: r.error };
      built.push(r.data);
      first += size;
    }
  }

  const day = todayKey();
  const mode = { stylize: { count: input.count, ...wayFlags(wayOfFlags(input)) }, ...(input.parentId ? {} : { direct: true }) };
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
  const keep = st.source === "ai" && st.ideas?.length ? { ideas: st.ideas, summary: st.summary ?? "", source: "ai" as const, curated: st.curated, free: st.free } : null;
  const built = buildStylizeImage({ logo: session.logo, material, count: st.count, imageNumber: snap.imageNumber ?? 1, first: st.first, batch: st.batch, from: st.from, inside: st.inside, plate: st.plate, refs: st.refs, fix: st.fix, avoid: st.avoid, note: session.note ?? "", settings, analysis: keep });
  if ("error" in built) return built;
  const next = { ...(built.data.layoutSnapshot as object), ...(snap.labelPos ? { labelPos: snap.labelPos } : {}), ...(snap.labelStyle ? { labelStyle: snap.labelStyle } : {}) };
  return { data: { ...built.data, layoutSnapshot: next as Prisma.InputJsonValue } };
}

type StylizeJob = {
  id: string;
  sessionId: string;
  materialId: string | null;
  layoutSnapshot: unknown;
  session: { note: string | null; logo: Parameters<typeof ensureLogoUrl>[0] & { brandId: string; isBadge: boolean } };
};

/**
 * Chặng phân tích của một ảnh cách điệu, gọi ngay trước khi gửi ảnh đi vẽ. Ảnh không phải ảnh cách điệu, hoặc đã có các
 * kiểu, thì trả null (không làm gì). Ngược lại: AI chat xem logo và ảnh chất liệu rồi tự nghĩ ý tưởng; ghi các ý và lời dặn vẽ
 * hoàn chỉnh vào ảnh rồi trả về để nơi gọi gửi đi luôn.
 *
 * Các ảnh cùng chất liệu của một lượt được gửi đi song song, nhưng chỉ nghĩ ý tưởng một lần cho cả nhóm (planIdeas): ảnh tới sau chờ
 * chung kết quả. AI chat hỏng hoặc nghĩ thiếu thì bù bằng kiểu dự phòng; ảnh không có ý nào của AI thì ghi source = "default" và
 * trang phiên nói rõ là kiểu mặc định. Thiếu ảnh tham chiếu thì ném lỗi như lúc gửi ảnh.
 */
export async function ensureStylizeAnalysis(img: StylizeJob): Promise<{ promptUsed: string; layoutSnapshot: LayoutSnapshot } | null> {
  const st = (img.layoutSnapshot as LayoutSnapshot).design?.stylize;
  if (!st || (st.ideas && st.ideas.length > 0) || !img.materialId) return null;

  // phân tích lâu hơn khóa gửi ảnh thông thường: giữ ảnh thêm để lượt đồng bộ khác không gửi trùng
  await db.generatedImage.updateMany({ where: { id: img.id, status: "PENDING" }, data: { lastPolledAt: new Date(Date.now() + STYLIZE_LOCK_MS) } });

  const read = async () => {
    const row = await db.generatedImage.findUnique({ where: { id: img.id }, select: { promptUsed: true, layoutSnapshot: true } });
    const snap = row?.layoutSnapshot as unknown as LayoutSnapshot | undefined;
    return row && snap?.design?.stylize?.ideas?.length ? { promptUsed: row.promptUsed, layoutSnapshot: snap } : null;
  };
  // ảnh khác cùng nhóm có thể đã nghĩ xong cho cả ảnh này trong lúc ảnh này còn xếp hàng
  const ready = await read();
  if (ready) return ready;
  await once(`stylize-ideas:${(st.fix ? null : st.batch?.seed) ?? img.id}`, () => planIdeas(img));
  // vào đúng lúc nhóm vừa nghĩ xong mà ảnh này chưa kịp có trong nhóm (vừa bấm "Tạo lại"): nghĩ riêng cho nó
  const done = (await read()) ?? (await once(`stylize-ideas:${img.id}:own`, () => planIdeas(img)).then(read));
  if (!done) throw new Error("Không ghi được ý tưởng cách điệu vào ảnh.");
  return done;
}

/** Nghĩ ý tưởng cho mọi ảnh CHƯA có ý trong nhóm của `img` (cùng phiên, cùng chất liệu, cùng lượt), rồi ghi vào từng ảnh. */
async function planIdeas(img: StylizeJob): Promise<void> {
  const own = (img.layoutSnapshot as LayoutSnapshot).design!.stylize!;
  const [siblings, material, brand, settings, zalo, options, past] = await Promise.all([
    // sửa mẫu (D221): mỗi ảnh sửa các mẫu của riêng nó, không nghĩ chung với ảnh khác
    own.batch && !own.fix ? db.generatedImage.findMany({ where: { sessionId: img.sessionId, materialId: img.materialId, status: "PENDING", retries: { none: {} } }, select: { id: true, layoutSnapshot: true } }) : [],
    db.material.findUnique({ where: { id: img.materialId! } }),
    db.brand.findUnique({ where: { id: img.session.logo.brandId }, select: { name: true, customerId: true } }),
    getSettings(),
    getZaloSettings(),
    loadOptions(),
    // ý đã làm cho logo này, kể cả của các ảnh khác trong chính lượt này
    db.generatedImage.findMany({ where: { kind: "DESIGN", session: { logoId: img.session.logo.id } }, orderBy: { createdAt: "desc" }, take: TAKEN_IMAGES, select: { layoutSnapshot: true } }),
  ]);
  if (!material) throw new Error("Chất liệu của ảnh này đã bị xóa.");
  // các kiểu khách này đã ưng (thư mục Yêu thích, D190): AI dành một ý đi theo gu đó. Đọc lỗi thì làm như khách chưa có gu.
  const liked = brand ? await loadLikedStyles(brand.customerId).catch(() => []) : [];

  const group = [...siblings.filter((r) => r.id !== img.id), { id: img.id, layoutSnapshot: img.layoutSnapshot }]
    .map((r) => ({ id: r.id, snap: r.layoutSnapshot as unknown as LayoutSnapshot }))
    .flatMap(({ id, snap }) => {
      const st = snap.design?.stylize;
      return st && !st.ideas?.length && st.batch?.seed === own.batch?.seed ? [{ id, snap, st, count: st.fix ? st.count : Math.min(PANELS_PER_IMAGE, styleCount(st.count)) }] : [];
    })
    .sort((a, b) => (a.st.batch?.index ?? 0) - (b.st.batch?.index ?? 0));
  const total = group.reduce((sum, g) => sum + g.count, 0);

  /** Ghi các ý và lời dặn vẽ hoàn chỉnh vào một ảnh còn đang chờ. */
  const writeIdeas = async (id: string, snap: LayoutSnapshot, analysis: Analysis) => {
    const st = snap.design!.stylize!;
    const next: LayoutSnapshot = { ...snap, design: { ...snap.design!, stylize: { ...st, count: analysis.ideas.length, ...analysisFields(analysis) } } };
    const promptUsed = renderStylizePrompt({ material, badge: img.session.logo.isBadge, cols: st.cols, rows: st.rows, ideas: analysis.ideas, note: img.session.note ?? "", curated: analysis.curated, free: analysis.free, inside: st.inside, fix: st.fix });
    await db.generatedImage.updateMany({ where: { id, status: "PENDING" }, data: { promptUsed, layoutSnapshot: next as unknown as Prisma.InputJsonValue } });
  };

  const kind = finishKindOf(material);
  const [logoUrl, materialUrl, samples, refs] = await Promise.all([ensureLogoUrl(img.session.logo), ensureMaterialUrl(material), sampleUrls(own.from), refUrls(own.refs)]);
  const traits = surfaceTraits(material);
  const mode = wayOfFlags(own);
  const seed = own.batch?.seed ?? img.id;
  const subject = own.fix ? null : await once(`logo-subject:${img.session.logo.id}`, () => seeLogo({ url: logoUrl, model: zalo.chatModel, brandName: brand?.name, logoId: img.session.logo.id }));
  const colour = (name: string | null, family: string | null) => [name, optionLabel(options, "COLOR_FAMILY", family)].filter(Boolean).join(" / ");
  const { ideas, summary } = await askIdeas({
    label: `ảnh ${img.id}`,
    model: zalo.chatModel,
    total,
    urls: [logoUrl, materialUrl, ...samples.map((s) => s.url), ...refs],
    // chỉ nhắc ý cùng loại (D219): dáng tấm đã làm không nói gì về cách xẻ bên trong, và ngược lại; kiểu mặc định gồm cả hai nên nhắc hết, trừ
    // các mẫu vẽ lại logo của D222: đề tài của chúng vẫn được làm lại với logo giữ nguyên (D223)
    taken: takenOf(
      past.flatMap((p) => {
        const old = (p.layoutSnapshot as unknown as LayoutSnapshot | null)?.design?.stylize;
        const ideas = (old?.ideas ?? []).filter((i) => !i.approach || keepsLogo(i.approach));
        if (!old || mode === "free") return ideas;
        return ideas.filter((i) => (old.inside || i.approach === "DOI_TRONG" ? mode === "inside" : mode === "plate" && (!i.approach || i.approach === "TAM_THEO")));
      }),
    ),
    prompt: {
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
      brandName: brand?.name,
      subject,
      note: img.session.note,
      liked,
      samples,
      inside: own.inside,
      plate: own.plate,
      seed,
      refs: refs.length,
      fix: own.fix,
      avoid: own.avoid,
    },
  });
  if (own.fix) {
    // AI chat không viết lại được thì vẽ theo lời tả cũ kèm nguyên văn góp ý: AI vẽ vẫn đang xem ảnh mẫu cũ
    const said = clean(img.session.note);
    const done = ideas.length === total;
    // mẫu sửa giữ lối của mẫu cũ: mất lối là AI vẽ được dặn "đặt nguyên logo gốc trên tấm" (D222)
    const fixed = (done ? ideas : (own.from ?? []).map((s): StylizeIdea => ({ name: s.name, desc: s.desc, prompt: `${s.prompt} CHANGED, as the customer asked (in Vietnamese): "${said}".` }))).map((idea, k) => ({ ...idea, ...(own.from?.[k]?.approach ? { approach: own.from[k].approach } : {}) }));
    await writeIdeas(img.id, img.layoutSnapshot as LayoutSnapshot, { ideas: fixed, summary: done ? summary : "", source: done ? "ai" : "default", free: true });
    return;
  }

  // dự phòng khi AI nghĩ thiếu hay không trả lời được: biến tấu từ mẫu khách chọn; không có mẫu thì các cách xẻ bên trong dựng sẵn, riêng
  // kiểu đặt trên tấm thì theo gu xưởng đã học (D162) hoặc thư viện hướng dựng sẵn (D159)
  const learned =
    ideas.length < total && !own.from?.length && mode === "plate"
      ? await db.stylizeStyle.findMany({
          where: { usable: true, isActive: true, ...(kind === "CUT" ? { forCut: true } : {}) },
          select: { id: true, name: true, description: true, recipe: true, fine: true },
        })
      : [];
  const parts = allotIdeas(ideas, group.map((g) => g.count));
  for (const [i, { id, snap, st, count }] of group.entries()) {
    const mine = parts[i];
    const spare = mine.length < count ? pickDirections({ kind, traits, learned, imageId: id, count, batch: st.batch, samples: own.from, inside: own.inside, free: mode === "free" }) : null;
    const byAi = mine.length > 0;
    const analysis: Analysis = {
      ideas: spare ? fillStyles(mine, spare.directions, count) : mine,
      summary: byAi ? summary : "",
      source: byAi ? "ai" : "default",
      ...(byAi ? { free: true } : { curated: spare?.curated }),
    };
    await writeIdeas(id, snap, analysis);
  }
}

/** AI xem riêng logo để biết nó vẽ gì (D222, lib/design/logo-subject.ts). Lỗi hay không đọc được thì trả null, việc nghĩ ý tưởng vẫn chạy. */
async function seeLogo(input: { url: string; model: string; brandName?: string; logoId: string }): Promise<string | null> {
  const { system, user } = logoSubjectPrompt(input.brandName);
  try {
    const r = await getChatProvider().complete({
      model: input.model,
      messages: [
        { role: "system", content: [text(system)] },
        { role: "user", content: [text(user), { type: "image_url" as const, image_url: { url: input.url } }] },
      ],
      signal: AbortSignal.timeout(SUBJECT_TIMEOUT_MS),
    });
    const subject = parseLogoSubject(r.text);
    if (!subject) console.error(`Cách điệu logo: AI xem logo ${input.logoId} (model ${input.model}) trả lời không đọc được:`, r.text.slice(0, 500));
    return subject;
  } catch (e) {
    console.error(`Cách điệu logo: AI xem logo ${input.logoId} lỗi:`, e);
    return null;
  }
}

/** Địa chỉ ảnh của các mẫu gốc cho AI xem. Mẫu nào mất ảnh thì bỏ qua: còn mẫu khác thì vẫn làm được, mất hết thì AI nghĩ từ logo. */
async function sampleUrls(from: readonly StoredSample[] | undefined): Promise<(StoredSample & { url: string })[]> {
  const found = await Promise.all(
    (from ?? []).map(async (s) => {
      try {
        return { ...s, url: await ensureStoredImageUrl(s.path, "Ảnh mẫu đã chọn") };
      } catch (e) {
        if (!(e instanceof InputImageError)) throw e;
        console.error(`Cách điệu logo: mẫu gốc số ${s.number} không còn ảnh trong kho (${s.path}).`);
        return null;
      }
    }),
  );
  return found.filter((s) => s !== null);
}

/** Địa chỉ các ảnh mẫu khách gửi (D219). Ảnh nào mất thì bỏ qua: AI vẫn nghĩ được từ logo và lời dặn. */
async function refUrls(refs: readonly string[] | undefined): Promise<string[]> {
  const found = await Promise.all(
    (refs ?? []).map((path) =>
      ensureStoredImageUrl(path, "Ảnh mẫu tham khảo").catch((e) => {
        if (!(e instanceof InputImageError)) throw e;
        console.error(`Cách điệu logo: ảnh mẫu khách gửi không còn trong kho (${path}).`);
        return null;
      }),
    ),
  );
  return found.filter((u) => u !== null);
}

/** Kiểu bên trong và kiểu trên tấm không có lối: AI lỡ ghi thì bỏ, để lời dặn vẽ không lẫn sang kiểu tự do. */
function withoutApproach(idea: StylizeIdea): StylizeIdea {
  const rest = { ...idea };
  delete rest.approach;
  return rest;
}

/**
 * Hỏi AI chat cho đủ `total` ý, mỗi lượt tối đa IDEAS_PER_ASK ý; lượt sau được nhắc các ý lượt trước để không trùng. AI lỗi hay trả lời
 * không đọc được thì còn lượt nào hỏi tiếp lượt đó, hết lượt thì trả những gì đã có (có thể rỗng), nơi gọi tự bù.
 */
async function askIdeas(input: {
  label: string;
  model: string;
  total: number;
  urls: string[];
  taken: { name: string; direction: string }[];
  prompt: Omit<StylizePromptInput, "count" | "taken">;
}): Promise<{ ideas: StylizeIdea[]; summary: string }> {
  let ideas: StylizeIdea[] = [];
  let summary = "";
  const { prompt } = input;
  // kiểu tự do (D222): ý nào cũng phải có lối, đó là thứ cho AI vẽ biết ô này không có tấm nền. AI quên ghi thì lấy lối đã giao; không giao
  // lối (theo mẫu gốc, ảnh mẫu) thì lấy THEM_NGOAI, logo vẫn giữ nguyên và lời tả nói thêm gì thì vẽ nấy
  const free = !prompt.fix && wayOfFlags(prompt) === "free";
  const dealt = free && !prompt.samples?.length && !prompt.refs;
  const startedAt = Date.now();
  for (let ask = 1; ask <= MAX_ASKS && ideas.length < input.total; ask++) {
    const count = Math.min(IDEAS_PER_ASK, input.total - ideas.length);
    // ý vừa nghĩ đứng trước ý cũ: danh sách dài quá thì phần bị cắt là ý của những lần xa nhất
    const taken = [...takenOf(ideas), ...input.taken].slice(0, MAX_TAKEN_IN_PROMPT);
    const { system, user } = buildStylizeMessages({ ...prompt, count, taken, offset: ideas.length });
    const slots = dealt ? dealSparks(count, ideas.length, prompt.seed ?? "") : [];
    const where = `Cách điệu logo (${input.label}, model ${input.model}, lượt ${ask}/${MAX_ASKS})`;
    try {
      const r = await getChatProvider().complete({
        model: input.model,
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), ...input.urls.map((url) => ({ type: "image_url" as const, image_url: { url } }))] },
        ],
        signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS),
      });
      const read = readStylize(r.text, count, input.prompt.fix);
      if (!read) {
        console.error(`${where}: không đọc được câu trả lời:`, r.text.slice(0, 2000));
        continue;
      }
      if (input.prompt.fix && read.ideas.length < count) {
        // mỗi lời tả ứng với đúng một mẫu cũ: thiếu một là không biết thiếu của mẫu nào, hỏi lại cả lượt
        console.error(`${where}: sửa ${count} mẫu mà chỉ có ${read.ideas.length} lời tả.`);
        continue;
      }
      const got = free ? read.ideas.map((idea, k) => ({ ...idea, approach: idea.approach ?? slots[k]?.approach ?? ("THEM_NGOAI" as const) })) : read.ideas.map(withoutApproach);
      ideas = mergeIdeas(ideas, got, input.total);
      summary ||= read.summary;
    } catch (e) {
      console.error(`${where}, sau ${Math.round((Date.now() - startedAt) / 1000)} giây: AI phân tích lỗi:`, e);
    }
  }
  if (ideas.length < input.total) console.error(`Cách điệu logo (${input.label}): AI nghĩ được ${ideas.length}/${input.total} ý, bù bằng kiểu dự phòng.`);
  return { ideas, summary };
}
