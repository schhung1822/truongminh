import "server-only";
import { z } from "zod";
import type { ZaloBotTask, ZaloContact } from "@/generated/prisma/client";
import type { ZaloBotAccess } from "@/generated/prisma/enums";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { DEFAULT_VARIANTS, MAX_VARIANTS } from "@/lib/design/assign";
import { cleanWish, MAX_SIZE_CM, sizeText, type SizeWish } from "@/lib/design/logo-size";
import { asksForIdeas, ideaCount, ideasLabel } from "@/lib/design/ideas";
import { designMode, fixSizes, MAX_SAMPLES, MAX_STYLE_REFS, MAX_STYLES, pointsAtStyleImage, sampleNumbers, splitStyles, styleCount, wayFlags, wayNamed, wayOf, wayOfFlags, type StylizeWay } from "@/lib/design/stylize";
import { ON_PRODUCT_MAX_PRODUCTS, refLogoImagesPerLogo, validateOnProductRequest, validateRefLogoRequest } from "@/lib/design/reference";
import { countOnProductImages, PRODUCT_DESCRIPTION_MAX, type OnProductProduct, type OnProductSource } from "@/lib/design/on-product";
import { placementFromText, placementLabel } from "@/lib/design/placement";
import { AUTO_SHEET_LAYOUT, MAX_STYLE_REF_PINS } from "@/lib/image-options";
import { runAutoCatalogAnalysis, startAutoCatalogSession, USABLE_MATERIAL } from "@/lib/jobs/auto";
import { createAllMaterialsSession, createCatalogSession, sizeOptsFor } from "@/lib/jobs/create";
import { createDesignSession, createDirectDesignSession } from "@/lib/jobs/design";
import { createDirectStylizeSession, createStylizeSession } from "@/lib/jobs/stylize";
import { assertQuota, getQuotaInfo } from "@/lib/jobs/limits";
import { createOnProductSession } from "@/lib/jobs/on-product";
import { refinishSession } from "@/lib/jobs/refinish";
import { suggestProducts } from "@/lib/jobs/product-ideas";
import { compareSessionImages } from "@/lib/jobs/order";
import { runPinDesignAnalysis, startPinDesignSession } from "@/lib/jobs/pin-design";
import { createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { readSessionMode } from "@/lib/jobs/session-mode";
import { sizedOf, type LayoutSnapshot } from "@/lib/jobs/snapshot";
import { mapLimit } from "@/lib/jobs/async";
import { shared } from "@/lib/jobs/throttle";
import { chatErrorNotice } from "@/lib/ai/chat";
import { answerWithKnowledge, getKnowledgeForAI, getMaterialsText, type recordKnowledgeUse } from "@/lib/knowledge";
import { UNKNOWN_MARKER } from "@/lib/knowledge/rules";
import { createLogoFromBuffer, LogoError } from "@/lib/logos/create";
import { extractLogoFromPhoto } from "@/lib/logos/extract";
import { clearOriginalLogo, setOriginalLogo } from "@/lib/logos/original";
import { matchByName, namesVariant, originalChoice, originalFor, originalKey, originalSpokenOf, pointsAtSentImage, preferOriginal, relevantWords, saysOriginal, saysSentImageIsLogo, soleOriginal, type NamedLogo } from "@/lib/logos/original-name";
import { readRegion } from "@/lib/logos/region";
import { favoriteRemovedText, favoriteSavedText, isStylizeImage, itemOfImage, pickFavorites, type FavoriteItem } from "@/lib/favorites/pick";
import { addFavorites, favoriteCounts, favoriteKeys, itemKeyOf, loadFavImages, removeFavorites, type LoadedFavImage } from "@/lib/favorites/store";
import { canEditCustomer } from "@/lib/permissions";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import { getQuoteConfig, probeLogo, quoteForUser, saveQuote } from "@/lib/quoting/store";
import type { ComplexityLevel } from "@/lib/quoting/types";
import type { SaleQuoteView } from "@/lib/quoting/view";
import { getEnv } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import { dayKey } from "@/lib/time";
import { countSheetTasks } from "@/lib/sheets/split";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import { normalizeRefImage } from "@/lib/imaging/ref-image";
import { toJpeg } from "@/lib/imaging/webp";
import { findMaterials, materialInfoText } from "@/lib/materials/describe";
import { loadOptions } from "@/lib/materials/options";
import { BOT_ACCESS_LABELS, CARE_WRITE_TOOLS, toolAllowed } from "../access";
import { roleAllows, roleHas, roleRefusal, TOOL_CAPABILITY, type BotRole } from "../bot-roles";
import { publishPost } from "../care";
import { getChatClient } from "../index";
import { groupSendEnabled, type ZaloSettings } from "../settings";
import { fold, preview } from "../text";
import { changeLogoBrand } from "./brand-change-run";
import { inferBrandName } from "./brand-infer-run";
import { asksSelfMade, assignImages, ROLE_IMAGES_MAX, shouldAskRoles, type ImageRole } from "./image-roles";
import { askedStyles, lastStyleCount, mentionsNumber, type SentBack } from "./continue-from";
import { catalogNumberIn, rejectedInstead, saysCatalogCell } from "./sample-numbers";
import { readImageRoles, readSampleWay, readSentBack } from "./image-roles-run";
import { matchFolderLogos } from "./folder-match";
import { loadCustomerHistory, type CustomerHistory } from "./history";
import { isContinuous, resolvePicks, type CatalogImageCells } from "./parse";
import { imageWhen, isStaleImage, lostImageText, sentAtText } from "./image-note";
import { pickUsableImages } from "./image-batch";
import { catalogTemplate, type Template } from "./quick";
import { askerImageFilter, withPinnedImage, type PinnedImage, type SenderRef } from "./sender";
import { sentImageWins, wantsSavedLogo } from "./catalog-logo";
import { ASK_NAMES, checkCaption, newFlow, SAMPLE_TAKEN, sentTogether, startText } from "./ref-flow";
import { isCommandPair, namedInWords, swapFromKinds } from "./ref-pair";
import type { ImageKind } from "./mcp/manifest";
import { addCarePost, approveCare, editCarePost, planCare, preparePublish, showCare, skipCarePosts } from "./care-tools";
import { confirmQuestion, DONE_TAIL, execCapability, HISTORY_AI_MATERIALS, joinStarted, matchGroups, needsConfirm, planFromHistory, rankMaterials, whyMaterial, type DeliveryTarget, type PendingPlan, type PhotoLogoItem, type PlanExec, type SinglePlanExec } from "./plan";
import { clip, lastSaid, refFor, resolveRef, type RefType, type ToolSpec } from "./protocol";
import { MEMORY_KINDS, memoryPerson, isMemoryKind, readDay, searchTerms, type MemoryKind } from "./memory";
import { rememberNote, searchGroupTalk } from "./memory-store";
import {
  cmToMm,
  groupQuoteText,
  levelOf,
  MAX_QUOTE_MATERIALS,
  MAX_QUOTE_QUANTITIES,
  numberish,
  quantityish,
  quoteAlive,
  REFERENCE_QUANTITIES,
  savedQuoteText,
  staffQuoteText,
  type FailedSave,
  type QuoteBlock,
  type SavedQuote,
} from "./quote-text";
import { linkTaskPhoto, logoPhotoOf, rememberLogoPhoto } from "../personal/photo-quote";
import { retryLostImage } from "../personal/image-retry";
import { logIssue } from "./issues";
import { MATCH_FAILED, MATCH_LOGOS_MAX, MATCH_SAMPLES_MAX, matchText, noLogosText, type MatchedLogo } from "./logo-match";
import { matchLogos } from "./logo-match-run";
import { catalogBatch, catalogHint, distinctNames, PHOTO_LOGOS_MAX, savedLogosText, saveLogosStarted, saveLogosSummary, saveTarget, skippedLogosText } from "./photo-logos";
import { reportSavedLogos, sayToChat, startTaskWatch } from "./tasks";
import { duplicateOf, duplicateQuestion, guestQuotaError, planFingerprint } from "../personal/commander";
import { guestImagesToday } from "./guest-quota";
import type { Thread } from "./thread";

/**
 * Bộ công cụ của trợ lý Zalo (docs/DECISIONS.md D129). Mỗi công cụ là một hàm chạy dưới QUYỀN của tài khoản web gắn với
 * người ra lệnh: quyền sửa khách, hạn mức lượt, giới hạn số ảnh đều do các hàm nghiệp vụ sẵn có kiểm tra, không phó mặc cho AI.
 *
 * Kết quả một công cụ là một trong ba dạng:
 *  - data: dữ liệu đưa lại cho AI đọc rồi quyết định bước tiếp;
 *  - final: câu do MÁY CHỦ viết gửi thẳng người ra lệnh và kết thúc lượt (dùng cho mọi việc có con số: số ảnh, số lượt,
 *    câu hỏi xác nhận), để AI không thể nói sai con số; chuỗi rỗng = kết thúc mà không nói thêm (nơi khác sẽ báo);
 *  - error: câu báo cho AI biết vì sao không làm được, để nó sửa tham số hoặc hỏi lại người ra lệnh.
 */
export type ToolOutcome =
  | { data: unknown }
  | { final: string }
  /** `fault`: lỗi do chương trình ("crash") hoặc do AI đưa tham số sai ("args"), khác với kết quả bình thường kiểu "không tìm thấy khách"; vòng lệnh ghi các lỗi này vào nhật ký sự cố (D130) */
  | { error: string; fault?: "crash" | "args"; detail?: string };

export type ToolCtx = {
  /** tài khoản web chịu trách nhiệm (gắn với người ra lệnh ở Kết nối > Zalo > Nhân viên và quyền) */
  user: SessionUser;
  /** quyền dùng bot của tài khoản đó (D133); bỏ trống = Đầy đủ */
  access?: ZaloBotAccess;
  /** vai trò của BOT đang ở cuộc chat này (D138): bot chỉ chạy lệnh thuộc vai trò của nó; bỏ trống = Đầy đủ */
  botRole?: BotRole;
  /** tên gợi nhớ của bot đó (để nói rõ trong câu từ chối); bot trong .env thì null */
  botName?: string | null;
  /** người ra lệnh: hội thoại riêng của nhân viên đã ghép nối, hoặc một bản dựng tạm cho người chưa ghép nối trong nhóm (D199) */
  staff: AskerContact;
  /**
   * Người ra lệnh trong nhóm của tài khoản Zalo cá nhân (D199): mã Zalo thật và tên đã làm sạch. Có giá trị = cả nhóm dùng chung một
   * mạch việc. `guest` = người CHƯA ghép nối: `user` là tài khoản của người phụ trách nhóm, và việc tạo ảnh tính vào hạn mức riêng của nhóm.
   */
  asker?: { uid: string; name: string; guest: boolean } | null;
  /** cuộc chat đang nhắn (nhóm hoặc chat riêng với bot): kết quả gửi về đây */
  chat: ZaloContact;
  isGroup: boolean;
  /**
   * Cuộc chat có thể có KHÁCH đọc: nhóm thường. Chat riêng và nhóm nội bộ của xưởng (D151) thì false. Bỏ trống = theo isGroup.
   * Mọi chỗ giấu thông tin nội bộ (không liệt kê khách khác, báo giá không kèm giá vốn) xét cờ này qua hàm `guarded`, không xét isGroup.
   */
  guarded?: boolean;
  /**
   * Nhóm nhận kết quả THAY cho cuộc chat đang nhắn (D151): ra lệnh ở chat riêng, nhờ "xong gửi vào nhóm X". runTool đặt theo
   * tham số chung "gui_nhom" của lệnh, hoặc lấy lại từ việc đang chờ khi người ra lệnh đồng ý. null = kết quả về cuộc chat này.
   */
  target?: DeliveryTarget | null;
  settings: ZaloSettings;
  thread: Thread;
  /** tên nhóm Zalo do quản trị viên đặt (null nếu là chat riêng hoặc nhóm chưa đặt tên) */
  groupName: string | null;
  /** ảnh gần nhất gửi lên cuộc chat trong 24 giờ (dùng làm logo mới) */
  logoMsg: { id: string; mediaPath: string | null; createdAt?: Date } | null;
  /** ảnh người ra lệnh trả lời (reply) vào (D168): đứng đầu các ảnh gần đây, kể cả ảnh của người khác */
  pinnedImage?: PinnedImage | null;
  /** thư mục khách của nhóm (D171): có thì mọi lệnh trong nhóm chỉ làm trong khách này; chỉ có ở nhóm của tài khoản Zalo cá nhân đã bật cho khách */
  folder?: { customerId: string; name: string } | null;
  /** vài tin gần nhất của nhóm (D168), để bot đọc tên thương hiệu của logo mới (D171) */
  groupContext?: string | null;
  /** ảnh mới nhất của cuộc chat tải hỏng: giờ gửi của nó. Khi đó logoMsg là null, không lùi về ảnh cũ hơn (D158). */
  lostImageAt?: Date | null;
  /** phiên catalog gần nhất bot đã làm trong cuộc chat này */
  lastCatalog: ZaloBotTask | null;
  /** gửi một tin chữ vào cuộc chat; `usage` = số token AI đã dùng cho lượt này (ghi kèm tin để thống kê) */
  say: (text: string, usage?: { promptTokens: number; completionTokens: number }) => Promise<unknown>;
  /** mã tin đang xử lý trong bảng tin nhắn (ảnh vừa gửi, câu lệnh vừa nhắn) */
  messageId?: string;
  /** lời nhắn của người ra lệnh ở lượt này (đã bỏ tag): để lệnh đối chiếu cờ AI tự bật với điều họ thật sự nói (D195); bỏ trống = không biết */
  commandText?: string;
  /**
   * Bước phân tích (D200) tự nhận là CHƯA CHẮC về lệnh tạo ảnh nó chọn: việc lập xong không chạy luôn mà lưu lại, hỏi người ra lệnh
   * xác nhận (planOrRun). Vòng lệnh bật cờ này quanh đúng một lời gọi rồi tắt ngay.
   */
  forceConfirm?: boolean;
  /**
   * Vai của các ảnh trong cuộc chat theo điều bước phân tích (D200) đã NHÌN THẤY, theo mã tin ảnh. Lệnh gắn logo lên sản phẩm dùng
   * thay cho lượt nhờ AI nhìn ảnh của riêng nó (D195) khi mọi ảnh nó định dùng đều đã có vai ở đây.
   */
  seenRoles?: Record<string, ImageRole>;
  /**
   * Mã tin của các ảnh bước phân tích (D200) đã NHÌN, đúng thứ tự "Ảnh 1", "Ảnh 2"... nó được đưa. Lệnh làm catalog từ ảnh chụp
   * (D202) nhận số thứ tự ảnh từ bước phân tích rồi tra ra đúng tin ảnh ở đây; không có (lệnh do model chat thường gọi, vốn không
   * nhìn được ảnh) thì lệnh đó từ chối.
   */
  seenImages?: readonly string[];
  /**
   * Loại của từng ảnh (logo, mẫu tham chiếu, sản phẩm...) theo điều bước phân tích (D200) đã NHÌN, theo mã tin ảnh. Lệnh làm logo
   * theo mẫu dùng để biết trong hai ảnh vừa gửi ảnh nào là logo, ảnh nào là mẫu (D203). Giữ tới hết lượt.
   */
  seenKinds?: Record<string, ImageKind>;
  /**
   * Người ra lệnh đang trả lời (reply) vào một ẢNH KẾT QUẢ trợ lý đã gửi (D208): tên logo của kết quả đó. Lệnh chọn mẫu theo số dùng
   * làm logo mặc định khi lệnh không nêu logo, để "cách điệu số 50" nói vào ảnh catalog nào thì làm đúng catalog đó.
   */
  quotedBrand?: string | null;
  /** Giờ gửi của tin kết quả họ đang trả lời (D218): số mẫu họ nói là số in trên đúng lượt ảnh đó, xem sentBatchOf. */
  quotedAt?: Date | null;
  /** Các số mẫu in trên đúng ảnh cách điệu họ đang trả lời (D220): "tiếp tục đi" không kèm số là nói các mẫu này. */
  quotedNumbers?: readonly number[] | null;
  /** nhóm này dùng trí nhớ dài hạn (D214): có thì trợ lý mới được thấy lệnh ghi_nho và tim_tin_cu */
  memory?: boolean;
  /**
   * Đang trong chế độ TRÒ CHUYỆN (D215): Claude tự viết câu trả lời, nên lệnh hỏi kiến thức đưa tài liệu cho nó đọc thay vì nhờ một AI
   * khác trả lời hộ. Các bài đã đưa được ghi vào `used`, để lượt xong thì ghi sổ kho kiến thức.
   */
  converse?: { used: Omit<Parameters<typeof recordKnowledgeUse>[0], "unknown">[] } | null;
  /**
   * Chế độ GOM VIỆC (D208, planForEach): có giá trị thì planOrRun không chạy và không lưu việc chờ, chỉ bỏ việc đã lập vào đây.
   * Dùng khi một lệnh làm cùng một việc cho nhiều logo: lập đủ từng việc rồi mới gộp thành một việc, kiểm hạn mức và chạy một lần.
   */
  collect?: CollectedPlan[];
};

/** Một việc đã lập xong, chờ gộp (xem ToolCtx.collect). */
export type CollectedPlan = { plan: Omit<PendingPlan, "createdAt">; opts: PlanOpts };
type PlanOpts = { inferred: boolean; oldImage?: boolean; notice?: string; /** tên logo của việc này, cho lời nhận việc khi gộp nhiều logo */ label?: string };

/** Phần của hội thoại người ra lệnh mà các lệnh dùng tới (người chưa ghép nối không có dòng hội thoại thật, D199). */
export type AskerContact = Pick<ZaloContact, "id" | "chatId" | "accountId" | "threadId" | "displayName"> & { coUids?: readonly string[] };

type ToolDef<A> = ToolSpec & { schema: z.ZodType<A>; run: (ctx: ToolCtx, args: A) => Promise<ToolOutcome> };

/* ---------- Tiện ích chung ---------- */

const clean = (v: string | null | undefined, max = 150) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};
const day = (d: Date) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
const ref = (ctx: ToolCtx, type: RefType, id: string, label: string) => refFor(ctx.thread.state, type, id, label);
const text = (max: number) => z.string().trim().max(max);
/** AI hay đưa một chuỗi thay cho mảng một phần tử, hoặc số dạng chữ: nhận cả hai. */
const list = <T extends z.ZodType>(item: T, max: number) => z.preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : [v]), z.array(item).max(max));
const variantsArg = z.coerce.number().int().min(1).max(MAX_VARIANTS).optional();
/** số mẫu cách điệu cho mỗi chất liệu (D154, D160); số ngoài khoảng cho phép được styleCount gò lại và nói rõ trong câu trả lời */
const stylesArg = z.coerce.number().int().min(1).max(1000).optional();
/** AI hay đưa null hoặc chuỗi rỗng cho tham số không dùng: coi như bỏ trống. */
const opt = (max: number) => z.preprocess((v) => (v == null || v === "" ? undefined : v), text(max).optional());
/** Cờ đúng/sai: AI có lúc viết "true", "có", 1 thay cho true. */
const flag = z.preprocess((v) => (typeof v === "string" ? /^(true|co|có|yes|1)$/i.test(v.trim()) : v === 1 ? true : (v ?? undefined)), z.boolean().optional());
/**
 * Độ dài tối đa của tham số "khach" và "logo": chúng nhận mã (K1, L2) HOẶC thẳng tên khách / thương hiệu. Trước D151 giới hạn
 * là 20 ký tự (cỡ của một mã), nên tên dài hơn như "Cà phê Gió Biển Đà Nẵng" bị báo "tham số chưa đúng" thay vì được tra.
 */
const NAME_ARG_MAX = 150;

/* ---------- Ngữ cảnh của cuộc chat ---------- */

const LOGO_MAX_AGE_MS = 24 * 3600_000;

/** Cuộc chat có thể có khách đọc không (xem ToolCtx.guarded). */
export const guarded = (ctx: Pick<ToolCtx, "isGroup" | "guarded">) => ctx.guarded ?? ctx.isGroup;

/** Tên nhóm dùng làm tên KHÁCH khi lệnh không nêu khách: chỉ nhóm của khách mới vậy, nhóm nội bộ của xưởng thì không. */
const groupCustomer = (ctx: ToolCtx) => (ctx.isGroup && guarded(ctx) ? ctx.groupName : null);

/** Thư mục khách của nhóm (D171). Chat riêng và nhóm nội bộ không có: ở đó lệnh vẫn tự nêu khách như trước. */
const folderOf = (ctx: ToolCtx) => (ctx.isGroup && guarded(ctx) ? (ctx.folder ?? null) : null);

/** Câu từ chối khi lệnh trong nhóm có thư mục nhắc tới khách khác. Không nêu tên khách nào khác: nhóm có khách đọc. */
const outsideFolder = (f: { name: string }) => `Nhóm này chỉ làm việc trong thư mục khách "${f.name}". Việc của khách khác thì nhờ người ra lệnh nhắn riêng cho bot, hoặc làm trong nhóm của khách đó.`;

/**
 * Việc của một cuộc chat: việc có kết quả gửi về đó, và việc RA LỆNH từ đó nhưng nhờ gửi kết quả sang nhóm (D151). Nhờ vậy
 * sau khi nhắn riêng "làm catalog rồi gửi vào nhóm X", cả ở chat riêng lẫn trong nhóm X đều nói tiếp được "ảnh 2 số 3...".
 */
const tasksOf = (chatId: string) => ({ OR: [{ chatId }, { notifyChatId: chatId }] });

export function lastCatalogTask(chatId: string) {
  return db.zaloBotTask.findFirst({ where: { kind: "CATALOG", ...tasksOf(chatId) }, orderBy: { createdAt: "desc" } });
}

export type RecentCatalog = { task: ZaloBotTask; brandName: string; logoId: string | null };

/**
 * Các catalog gần đây của cuộc chat, mỗi logo một dòng (catalog mới nhất của logo đó), mới nhất trước. Lệnh "catalog từ ảnh chụp"
 * (D202) lên mỗi logo một catalog, mỗi catalog đánh số mẫu riêng: "số 3" lúc đó phải biết là số 3 của logo nào.
 */
export async function recentCatalogs(chatId: string): Promise<RecentCatalog[]> {
  const tasks = await db.zaloBotTask.findMany({ where: { kind: "CATALOG", ...tasksOf(chatId) }, orderBy: { createdAt: "desc" }, take: 20 });
  if (tasks.length === 0) return [];
  const sessions = await db.consultSession.findMany({ where: { id: { in: tasks.map((t) => t.sessionId) } }, select: { id: true, logoId: true, logo: { select: { brand: { select: { name: true } } } } } });
  const byId = new Map(sessions.map((x) => [x.id, x]));
  const seen = new Set<string>();
  const out: RecentCatalog[] = [];
  for (const task of tasks) {
    const session = byId.get(task.sessionId);
    const key = task.logoId ?? session?.logoId ?? task.sessionId;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ task, brandName: session?.logo.brand.name ?? "", logoId: task.logoId ?? session?.logoId ?? null });
  }
  return out;
}

/**
 * Catalog mà lệnh chọn mẫu theo số đang nói tới (D202). Nêu tên logo thì lấy catalog của logo đó; không nêu thì lấy catalog gần nhất,
 * TRỪ KHI vừa có catalog của nhiều logo cùng đợt: khi đó không đoán, báo lỗi để hỏi lại là mẫu của logo nào. `null` = chưa có catalog.
 */
async function catalogForPick(ctx: ToolCtx, logoArg: string | undefined): Promise<{ task: ZaloBotTask; brandName: string } | { error: string } | null> {
  if (!ctx.lastCatalog) return null;
  const recent = await recentCatalogs(ctx.chat.chatId);
  const names = (list: readonly RecentCatalog[]) => list.filter((c) => c.brandName).map((c) => `"${c.brandName}"`).join(", ");
  // lệnh không nêu logo mà họ đang reply vào một ảnh catalog trợ lý đã gửi: lấy logo của ảnh đó (D208), nếu nhóm còn catalog của logo ấy
  const quoted = clean(ctx.quotedBrand);
  const want = clean(logoArg) ?? (quoted && recent.some((c) => squash(c.brandName) === squash(quoted)) ? quoted : null);
  if (want && looksLikeCode(want)) {
    // AI điền MÃ logo (L1, L2 trong hồ sơ thư mục hay mạch việc) thay cho tên: tìm catalog theo đúng logo đó (D208)
    const l = await resolveLogo(ctx, want, { asIs: true });
    if (!("error" in l)) {
      const hit = recent.find((c) => c.logoId === l.id);
      if (hit) return { task: hit.task, brandName: hit.brandName };
      return { error: `Cuộc chat này không có catalog nào của ${l.label}. Các catalog gần đây: ${names(recent) || "(không có)"}. Gọi lại với đúng một tên trong đó ở tham số logo, hoặc hỏi lại người ra lệnh.` };
    }
  }
  if (want) {
    const q = squash(want);
    const exact = recent.filter((c) => squash(c.brandName) === q);
    const loose = exact.length ? exact : recent.filter((c) => c.brandName && (squash(c.brandName).includes(q) || q.includes(squash(c.brandName))));
    if (loose.length === 1) return { task: loose[0].task, brandName: loose[0].brandName };
    if (loose.length > 1) return { error: `Có ${loose.length} catalog khớp tên "${want}": ${names(loose)}. Hỏi người ra lệnh là logo nào rồi gọi lại với đúng tên đó ở tham số logo.` };
    return { error: `Cuộc chat này không có catalog nào của logo "${want}". Các catalog gần đây: ${names(recent) || "(không có)"}. Gọi lại với đúng một tên trong đó ở tham số logo, hoặc hỏi lại người ra lệnh.` };
  }
  const batch = catalogBatch(recent);
  if (batch.length > 1) return { error: `Cuộc chat vừa có catalog của ${batch.length} logo: ${names(batch)}; mỗi catalog đánh số mẫu riêng. Người ra lệnh chưa nói rõ chọn mẫu của logo nào thì HỎI LẠI họ; đã rõ thì gọi lại kèm tham số logo (tên logo); họ muốn làm cho NHIỀU logo ("cả hai", "tất cả các logo") thì gọi lại kèm tham số logos (danh sách tên).` };
  return { task: ctx.lastCatalog, brandName: recent.find((c) => c.task.id === ctx.lastCatalog!.id)?.brandName ?? "" };
}

/**
 * Câu nói thẳng khi người ra lệnh nhắc một logo mà hệ thống không có VÀ cuộc chat cũng không có ảnh nào (D151). Hay gặp nhất
 * trong nhóm: họ gửi ảnh logo không kèm tag nên Zalo không đưa ảnh đó cho bot, rồi tag bot bảo "làm cho logo trên". Trước đây
 * bot chỉ báo "chưa tìm thấy <tên>" nên người ra lệnh không biết lỗi nằm ở tấm ảnh.
 */
function noLogoAnywhere(ctx: ToolCtx, name: string): string {
  const head = `Em chưa tìm thấy khách hay thương hiệu nào tên "${name}" trong hệ thống`;
  if (ctx.isGroup && ctx.chat.accountId) {
    // tài khoản Zalo cá nhân (D166) thấy mọi tin trong nhóm, nên không cần tag ảnh; nhưng chỉ lấy ảnh do người ra lệnh (và người đang cùng ra lệnh, D199) gửi
    return `${head}, và em cũng chưa thấy ảnh logo nào do anh/chị (hay người đang cùng ra lệnh với em) gửi trong nhóm này (trong 24 giờ qua).\nAnh/chị gửi ảnh logo vào nhóm rồi tag em kèm tên khách và thương hiệu, hoặc bấm trả lời (reply) vào đúng tin ảnh rồi tag em; em không tự lấy ảnh của người chưa từng ra lệnh.\nNếu là thương hiệu đã có sẵn thì anh/chị cho em tên chính xác ạ.`;
  }
  if (ctx.isGroup) {
    return `${head}, và em cũng không nhận được ảnh logo nào trong nhóm này (trong 24 giờ qua).\nTrong nhóm em chỉ thấy những tin có tag em: nếu anh/chị vừa gửi ảnh logo thì gửi lại ảnh đó KÈM TAG em, ghi luôn tên khách và thương hiệu; hoặc nhắn riêng cho em thì không cần tag.\nNếu là thương hiệu đã có sẵn thì anh/chị cho em tên chính xác ạ.`;
  }
  return `${head}, và cuộc chat này cũng chưa có ảnh logo nào (trong 24 giờ qua).\nNếu là logo mới, anh/chị gửi ảnh logo kèm tên khách và thương hiệu; nếu đã có sẵn thì cho em tên chính xác ạ.`;
}

/** Lời nhắc thêm cho AI khi đang ở trong nhóm mà bot không nhận được ảnh nào: nguyên nhân thường là ảnh gửi không kèm tag. */
const untaggedImageHint = (ctx: ToolCtx) =>
  ctx.isGroup && !ctx.logoMsg && ctx.chat.accountId
    ? ' Lưu ý: em chỉ dùng ảnh do người ra lệnh (hoặc người đang cùng ra lệnh trong mạch) gửi trong nhóm (trong 24 giờ qua) và chưa thấy ảnh nào; nếu họ nói tới ảnh hay logo "ở trên", "vừa gửi" thì nói rõ em chưa thấy ảnh đó và nhờ họ gửi ảnh vào nhóm, hoặc bấm trả lời (reply) vào đúng tin ảnh, rồi tag em.'
    : ctx.isGroup && !ctx.logoMsg
      ? ' Lưu ý: trong nhóm bot KHÔNG thấy ảnh gửi không kèm tag; nếu người ra lệnh nói tới ảnh hay logo "ở trên", "vừa gửi" thì nói rõ em không nhận được ảnh đó và nhờ gửi lại ảnh kèm tag em.'
      : "";

/** Tin ảnh MỚI NHẤT của cuộc chat (trong 24 giờ), kể cả tin tải ảnh hỏng (mediaPath trống) để nơi gọi biết mà không lùi về ảnh cũ. `asker` = người ra lệnh: nhóm của tài khoản cá nhân chỉ lấy ảnh của họ (xem askerImageFilter). */
export function latestImageMessage(chat: ImageChat, asker: SenderRef) {
  return db.zaloMessage.findFirst({
    where: { contactId: chat.id, direction: "IN", kind: "IMAGE", createdAt: { gte: new Date(Date.now() - LOGO_MAX_AGE_MS) }, ...askerImageFilter(chat, asker) },
    orderBy: { createdAt: "desc" },
    select: { id: true, mediaPath: true, createdAt: true },
  });
}

type ImageChat = Pick<ZaloContact, "id" | "accountId" | "chatType">;

/**
 * Các ảnh gần nhất gửi lên cuộc chat (trong 24 giờ), MỚI NHẤT TRƯỚC: ảnh mẫu tham chiếu, logo mới, ảnh sản phẩm (D147).
 * Gặp một tin tải ảnh hỏng thì dừng ở đó (`lostAt` = giờ gửi tin ấy): ảnh cũ hơn không được thế chỗ nó (D158).
 * `sameBatch` (D208): các ảnh tải được gửi CÙNG ĐỢT với ảnh hỏng vẫn được lấy (xem image-batch.ts); `lost` = các ảnh hỏng đã gặp.
 * Trước khi xét, ảnh hỏng còn nhớ link (image-retry.ts) được thử tải lại một lần.
 */
async function recentImageMessages(chat: ImageChat, take: number, asker: SenderRef, pinned?: PinnedImage | null, opts: { sameBatch?: boolean } = {}) {
  const found = await db.zaloMessage.findMany({
    where: { contactId: chat.id, direction: "IN", kind: "IMAGE", createdAt: { gte: new Date(Date.now() - LOGO_MAX_AGE_MS) }, ...askerImageFilter(chat, asker) },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, mediaPath: true, createdAt: true },
  });
  const rows = withPinnedImage(found, pinned, take);
  // ảnh tải hỏng lúc nhận: thử lại một lần ngay khi có lệnh cần ảnh (lỗi mạng, quá giờ thường qua sau vài giây)
  for (const r of rows) if (!r.mediaPath) r.mediaPath = await retryLostImage(r.id).catch(() => null);
  if (opts.sameBatch) return pickUsableImages(rows, pinned?.id);
  const lost = rows.findIndex((r) => !r.mediaPath);
  return { images: lost < 0 ? rows : rows.slice(0, lost), lostAt: lost < 0 ? null : rows[lost].createdAt, lost: lost < 0 ? [] : [rows[lost]] };
}

/**
 * Các ảnh của cuộc chat mà các lệnh CÓ THỂ lấy, theo đúng thứ tự chúng lấy (ảnh được reply trước, rồi mới nhất trước), để bước phân
 * tích (D200) nhìn đúng những ảnh đó. `lostAt` = giờ gửi của ảnh tải hỏng mới nhất (D158); `lost` = các ảnh hỏng cùng đợt với các
 * ảnh trả về, hoặc chắn trước các ảnh cũ hơn. Loạt ảnh có một ảnh hỏng thì các ảnh còn lại của loạt vẫn được đưa ra (D208).
 */
export function chatImagesForAnalysis(ctx: Pick<ToolCtx, "chat" | "staff" | "pinnedImage">, take: number) {
  return recentImageMessages(ctx.chat, take, ctx.staff, ctx.pinnedImage, { sameBatch: true });
}

/**
 * Số ảnh người ra lệnh VỪA gửi (trong `withinMs` trước lúc này, tải được): đưa vào lời dặn để model chat biết họ vừa gửi một hay
 * hai ảnh, vì nó chỉ đọc chữ và lời nhắn "gắn logo trên lên áo như ảnh" không nói có mấy ảnh (D195).
 */
export function freshImageCount(chat: ImageChat, asker: SenderRef, withinMs: number): Promise<number> {
  return db.zaloMessage.count({
    where: { contactId: chat.id, direction: "IN", kind: "IMAGE", mediaPath: { not: null }, createdAt: { gte: new Date(Date.now() - withinMs) }, ...askerImageFilter(chat, asker) },
  });
}

/** Số ảnh dùng được gần đây của cuộc chat, đếm tới 2 là đủ: lệnh rút gọn "theo mẫu" cần biết đã có cả logo lẫn mẫu chưa (D161). */
export async function recentImageCount(chat: ImageChat, asker: SenderRef, pinned?: PinnedImage | null): Promise<number> {
  return (await recentImageMessages(chat, 2, asker, pinned)).images.length;
}

/** Trả lời bằng tin mẫu để chép (D161): lời dặn gửi trước, câu lệnh đứng riêng thành tin cuối. */
async function sendTemplate(ctx: ToolCtx, template: Template): Promise<ToolOutcome> {
  await ctx.say(template.intro);
  return { final: template.body };
}

/** Ảnh người ra lệnh đã đưa theo từng bước (D164), xếp [logo, mẫu] như "mới nhất trước"; chưa đưa ảnh nào thì null. */
async function steppedImages(ctx: ToolCtx) {
  const ids = ctx.thread.state.flow?.images ?? [];
  if (ids.length === 0) return null;
  const rows = await db.zaloMessage.findMany({ where: { id: { in: ids }, contactId: ctx.chat.id }, select: { id: true, mediaPath: true, createdAt: true } });
  const found = ids.map((id) => rows.find((r) => r.id === id && r.mediaPath)).filter((r) => !!r);
  return found.length === ids.length ? found.reverse() : null;
}

/**
 * Hai ảnh tới cùng lúc (D164): gửi lại ảnh bot định lấy làm logo để người ra lệnh kiểm trước khi làm. Gửi ảnh không được
 * thì vẫn hỏi bằng chữ.
 */
export async function showLogoCheck(ctx: ToolCtx, messageId: string, named: boolean): Promise<void> {
  const caption = checkCaption(named);
  try {
    const msg = await db.zaloMessage.findUnique({ where: { id: messageId }, select: { mediaPath: true } });
    const client = await getChatClient(ctx.chat.chatId);
    if (!client || !msg?.mediaPath) throw new Error("không có bot hoặc không còn ảnh");
    const image = await toJpeg(await getStorage().get(msg.mediaPath));
    const sent = await shared().zaloSend(() => client.sendPhoto({ chatId: ctx.chat.chatId, image, fileName: "logo.jpg", caption }));
    await db.zaloMessage.create({ data: { contactId: ctx.chat.id, direction: "OUT", author: "BOT", kind: "IMAGE", text: caption, mediaPath: msg.mediaPath, zaloMessageId: sent?.message_id ?? null } }).catch((e) => {
      // Zalo cá nhân dội lại ảnh vừa gửi và bộ nghe có thể ghi trước (D165): ảnh đã gửi rồi, không được quay sang báo bằng chữ
      if ((e as { code?: string }).code !== "P2002") throw e;
    });
  } catch (e) {
    console.error("Zalo agent: không gửi được ảnh để kiểm lại:", e instanceof Error ? e.message : e);
    await ctx.say(checkCaption(named).replace("ảnh này làm LOGO, ảnh kia làm mẫu", "ảnh đến sau làm LOGO, ảnh đến trước làm mẫu"));
  }
}

/** Giờ gửi một tin, viết cho người đọc ("10:32"), để câu xác nhận nói rõ bot lấy ảnh nào. */
const clock = (d: Date) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" }).format(d);

/** Các ảnh catalog đã xong của một phiên, theo thứ tự hiển thị, kèm số ảnh và các ô (số ô theo chiều đọc). */
export async function catalogImagesOf(sessionId: string): Promise<CatalogImageCells[]> {
  const rows = await db.generatedImage.findMany({
    where: { sessionId, kind: "SHEET", status: "SUCCESS", retries: { none: {} } },
    select: { id: true, materialId: true, variantIndex: true, createdAt: true, layoutSnapshot: true, sheet: { select: { sortOrder: true } } },
  });
  rows.sort(compareSessionImages);
  return rows.map((r, i) => {
    const snap = r.layoutSnapshot as unknown as LayoutSnapshot;
    return { imageNumber: snap.imageNumber ?? i + 1, ...(snap.firstNumber ? { firstNumber: snap.firstNumber } : {}), cells: snap.cells.map((c) => ({ materialId: c.materialId, code: c.code, name: c.name, ...(c.variant ? { variant: c.variant } : {}) })) };
  });
}

/* ---------- Tìm khách ---------- */

type FoundCustomer = {
  id: string;
  name: string;
  owner: { name: string };
  brands: { id: string; name: string; logos: { id: string; note: string | null; createdAt: Date; brandId: string; originalOfBrand: string | null; _count: { sessions: number } }[] }[];
};

/** Phần của một logo trong hồ sơ khách. */
const LOGO_CARD = { id: true, note: true, createdAt: true, brandId: true, originalOfBrand: true, _count: { select: { sessions: true } } } as const;

/** Logo gốc (D211) luôn có mặt trong hồ sơ khách, dù cũ hơn 3 logo mới nhất của thương hiệu chứa nó. */
async function addOriginals(customers: FoundCustomer[]): Promise<void> {
  const brands = new Map(customers.flatMap((c) => c.brands.map((b) => [b.id, b] as const)));
  if (brands.size === 0) return;
  const originals = await db.logo.findMany({ where: { originalOfBrand: { not: null }, ...(customers.length === 1 ? { brand: { customerId: customers[0].id } } : {}) }, select: LOGO_CARD });
  for (const l of originals) {
    const b = brands.get(l.brandId);
    if (b && !b.logos.some((x) => x.id === l.id)) b.logos.push(l);
  }
}

const squash = (s: string) => fold(s).replace(/\s+/g, " ").trim();

/** Điểm khớp của một khách với chữ cần tìm: khớp đúng tên > đúng tên thương hiệu > bắt đầu bằng > có chứa. 0 = không khớp. */
function matchScore(c: FoundCustomer, q: string): number {
  let best = 0;
  const name = squash(c.name);
  if (name === q) best = 100;
  else if (name.startsWith(q)) best = 60;
  else if (name.includes(q)) best = 30;
  for (const b of c.brands) {
    // tên thư mục thương hiệu, và tên thương hiệu của logo gốc nằm trong đó (D211): "Gió" của thư mục "Gió chữ ký"
    for (const bn of [b.name, ...b.logos.flatMap((l) => (l.originalOfBrand ? [l.originalOfBrand] : []))].map(squash)) {
      if (bn === q) best = Math.max(best, 90);
      else if (bn.startsWith(q)) best = Math.max(best, 50);
      else if (bn.includes(q)) best = Math.max(best, 25);
    }
  }
  return best;
}

async function searchCustomers(query: string): Promise<{ customer: FoundCustomer; score: number }[]> {
  const q = squash(query);
  if (!q) return [];
  // Số khách của một xưởng chỉ vài trăm: đọc hết rồi so khớp bỏ dấu ở đây cho chắc (CSDL so chữ "đ" với "d" là khác nhau).
  const rows = await db.customer.findMany({
    take: 3000,
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      owner: { select: { name: true } },
      brands: { select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, take: 3, select: LOGO_CARD } } },
    },
  });
  await addOriginals(rows);
  return rows
    .map((customer) => ({ customer, score: matchScore(customer, q) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

function describeCustomer(ctx: ToolCtx, c: FoundCustomer, q: string) {
  // thương hiệu khớp chữ cần tìm đứng trước
  const brands = [...c.brands].sort((a, b) => Number(squash(b.name).includes(q)) - Number(squash(a.name).includes(q)));
  return {
    ma: ref(ctx, "K", c.id, c.name),
    ten: c.name,
    phu_trach: c.owner.name,
    thuong_hieu: brands.slice(0, 6).map((b) => ({
      ma: ref(ctx, "T", b.id, b.name),
      ten: b.name,
      logo: b.logos.map((l) => ({ ma: ref(ctx, "L", l.id, logoLabel({ ...l, brandName: b.name })), ...(l.originalOfBrand ? { logo_goc_cua: l.originalOfBrand } : {}), ...(l.note ? { ghi_chu: preview(l.note, 50) } : {}), ngay_tai: day(l.createdAt), so_phien: l._count.sessions })),
    })),
  };
}

/* ---------- Chọn logo: logo gốc của thương hiệu đi trước (D211) ---------- */

/** Một logo để chọn. */
type LogoRow = NamedLogo & { createdAt: Date };

/**
 * Logo đã chốt cho một lệnh. `brandName` = tên thương hiệu để gọi (tên đã đặt cho logo gốc, không thì tên thư mục thương hiệu);
 * `names` = các tên người ra lệnh có thể dùng để chỉ thương hiệu của nó.
 */
type LogoPick = { id: string; label: string; brandName: string; original: boolean; names: string[] };

const logoLabel = (l: NamedLogo) => (l.originalOfBrand ? `logo gốc ${l.originalOfBrand}` : `logo ${l.brandName}`);

function pickOf(l: NamedLogo, logos: readonly NamedLogo[]): LogoPick {
  const family = originalFor(l, logos)?.originalOfBrand;
  return { id: l.id, label: logoLabel(l), brandName: l.originalOfBrand ?? l.brandName, original: !!l.originalOfBrand, names: [l.brandName, ...(family ? [family] : [])] };
}

/**
 * `asIs` = lệnh đang cần đúng logo được chỉ, không đổi sang logo gốc (tra catalog đã làm, làm cho nhiều logo). `forSample` = làm theo
 * MẪU: logo đang làm dở không được giữ lại chỉ vì nó đang làm dở.
 */
type ResolveOpts = { asIs?: boolean; forSample?: boolean };

/** Logo của một khách để chọn: 40 logo mới nhất, cộng mọi logo gốc dù cũ. */
async function customerLogos(customerId: string) {
  const select = { id: true, createdAt: true, originalOfBrand: true, brand: { select: { name: true } } } as const;
  const [recent, originals] = await Promise.all([
    db.logo.findMany({ where: { brand: { customerId } }, orderBy: { createdAt: "desc" }, take: 40, select }),
    db.logo.findMany({ where: { brand: { customerId }, originalOfBrand: { not: null } }, orderBy: { createdAt: "desc" }, select }),
  ]);
  const seen = new Set(recent.map((l) => l.id));
  return [...recent, ...originals.filter((l) => !seen.has(l.id))].map((l) => ({ ...l, brandName: l.brand.name }));
}

/**
 * Lời người ra lệnh để đối chiếu logo, mới nhất trước. Trợ lý vừa hỏi lại thì lời này là câu trả lời, đọc liền với lời nhờ trước đó
 * ("làm logo khiên theo mẫu" rồi "Gió Coffee" vẫn là bản khiên). null = không biết họ nói gì.
 */
function userWords(ctx: ToolCtx): string[] | null {
  if (ctx.commandText === undefined) return null;
  const { messages } = ctx.thread.state;
  const before = messages.filter((m) => m.r === "u").slice(-3).reverse().map((m) => m.c);
  const answering = !saysOriginal(ctx.commandText) && !!messages.filter((m) => m.r !== "u").at(-1)?.c.includes("?");
  return answering && before.length > 0 ? [`${ctx.commandText}. ${before[0]}`, ...before.slice(1)] : [ctx.commandText, ...before];
}

/** Sau khi người ra lệnh đưa một logo (gửi ảnh để làm, nhờ lưu), trong khoảng này "làm theo mẫu này" còn là đang nói về chính nó. */
const JUST_GIVEN_MS = 2 * 3600_000;

/**
 * Người ra lệnh có đang CHỈ vào logo này ngoài lời nói không: họ trả lời vào ảnh kết quả của nó, ảnh được reply hay vừa gửi chính là
 * ảnh đã thành logo này, họ vừa nhờ lưu nó, hoặc đó là logo họ vừa đưa để làm. `ongoing` = tính cả logo của việc bot làm gần nhất
 * (lệnh nối tiếp việc cũ). Làm theo MẪU thì không tính: ở đó logo gốc đi trước.
 */
async function pointedAt(ctx: ToolCtx, logo: LogoRow, ongoing: boolean): Promise<boolean> {
  const quoted = clean(ctx.quotedBrand);
  if (quoted && squash(quoted) === squash(logo.brandName)) return true;
  const batch = savedBatches().get(ctx.chat.chatId);
  if (batch && Date.now() - batch.at <= JUST_GIVEN_MS && batch.logos.some((l) => l.id === logo.id)) return true;
  const sent = ctx.logoMsg?.createdAt && !isStaleImage(ctx.logoMsg.createdAt) ? ctx.logoMsg : null;
  for (const msg of [ctx.pinnedImage, sent]) if (msg && (await logoMadeFrom(msg.id)) === logo.id) return true;
  const last = await latestTask(ctx.chat.chatId);
  if (last?.logoId !== logo.id) return false;
  return ongoing ? Date.now() - last.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS : Date.now() - logo.createdAt.getTime() <= JUST_GIVEN_MS;
}

/**
 * LOGO GỐC đi trước: lệnh hay một bước tự chọn định dùng `pick`; đổi sang logo gốc cùng thương hiệu, trừ khi người ra lệnh chỉ đích
 * danh biến thể khác hoặc đang chỉ vào `pick` (pointedAt). Không biết họ nói gì thì giữ nguyên.
 */
async function originalFirst<T extends LogoRow>(ctx: ToolCtx, logos: readonly T[], pick: T, ongoing: boolean): Promise<T> {
  const words = userWords(ctx);
  if (!words) return pick;
  const said = relevantWords(words, logos, pick);
  const chosen = preferOriginal(pick, logos, said);
  // chỉ tra xem họ đang chỉ vào gì khi câu trả lời phụ thuộc vào điều đó
  if (chosen.id === pick.id || preferOriginal(pick, logos, said, true).id !== pick.id) return chosen;
  return (await pointedAt(ctx, pick, ongoing)) ? pick : chosen;
}

/** Chốt một logo đã tìm ra: áp ưu tiên logo gốc (trừ khi `asIs`), cấp mã để lệnh sau trong mạch gọi được. */
async function choose<T extends LogoRow>(ctx: ToolCtx, logos: readonly T[], row: T, opts: ResolveOpts = {}): Promise<LogoPick> {
  const chosen = opts.asIs ? row : await originalFirst(ctx, logos, row, !opts.forSample);
  ref(ctx, "L", chosen.id, logoLabel(chosen));
  return pickOf(chosen, logos);
}

/** Một logo theo id, cùng mọi logo để chọn của khách nó. null = không còn trong hệ thống. */
async function logoWithFamily(id: string) {
  const one = await db.logo.findUnique({ where: { id }, select: { id: true, createdAt: true, originalOfBrand: true, brand: { select: { name: true, customerId: true } } } });
  if (!one) return null;
  const logos = await customerLogos(one.brand.customerId);
  return { logos, row: logos.find((l) => l.id === id) ?? { ...one, brandName: one.brand.name } };
}

/** Logo chốt bằng mã: lấy tên hiện tại của nó trong hệ thống. */
async function logoById(ctx: ToolCtx, id: string, opts: ResolveOpts = {}): Promise<LogoPick | { error: string }> {
  const found = await logoWithFamily(id);
  return found ? choose(ctx, found.logos, found.row, opts) : { error: "Logo này không còn trong hệ thống." };
}

/** Lời người ra lệnh có nhắc phần riêng của logo này không ("kiểu chữ ký"), so trong thương hiệu đã đánh dấu logo gốc. */
async function spokeVariant(ctx: ToolCtx, logoId: string): Promise<boolean> {
  const words = userWords(ctx);
  const found = words ? await logoWithFamily(logoId) : null;
  const original = found ? originalFor(found.row, found.logos) : null;
  return !!original && namesVariant(words![0], found!.row, original);
}

/**
 * Thương hiệu `brand` mà lệnh nêu đã có LOGO GỐC: logo nên dùng (logo gốc, hoặc biến thể người ra lệnh chỉ đích danh). null = chưa
 * có, khi đó ảnh họ gửi có thể là logo MỚI của thương hiệu này.
 */
async function originalOfNamed(ctx: ToolCtx, brand: string): Promise<LogoPick | null> {
  const words = userWords(ctx);
  if (!words) return null;
  let customerId = folderOf(ctx)?.customerId;
  if (!customerId) {
    const who = await customerByName(ctx, brand);
    if ("error" in who) return null;
    customerId = who.customer.id;
  }
  const logos = await customerLogos(customerId);
  const hit = originalChoice(brand, words[0], logos);
  return hit ? choose(ctx, logos, hit, { asIs: true }) : null;
}

const timKhach: ToolDef<{ ten: string }> = {
  name: "tim_khach",
  usage: "ten*",
  description: "Tìm khách theo tên khách hoặc tên thương hiệu (không cần dấu). Trả về khách, thương hiệu, logo kèm mã.",
  schema: z.object({ ten: text(100).min(1) }),
  async run(ctx, args) {
    const q = squash(args.ten);
    // nhóm có thư mục khách (D171): chỉ nói về khách của thư mục, không tra khách khác
    const folder = folderOf(ctx);
    if (folder) {
      const c = await folderCustomer(folder.customerId);
      if (!c) return { error: "Thư mục khách của nhóm này không còn trong hệ thống." };
      return { data: { so_ket_qua: 1, khach: [describeCustomer(ctx, c, q)], ghi_chu: "Nhóm này chỉ làm việc trong thư mục khách này; không tra khách khác ở đây." } };
    }
    const found = await searchCustomers(args.ten);
    if (guarded(ctx)) {
      // Trong nhóm có thể có khách đọc: chỉ nhận khi tên khớp ĐÚNG một khách, không bao giờ liệt kê khách khác ra nhóm.
      const exact = found.filter((f) => f.score >= 90);
      if (exact.length !== 1) return { error: `Trong nhóm chỉ tra được khi tên khớp đúng một khách hoặc thương hiệu (đang khớp ${exact.length}). Không nêu tên khách nào khác; nhờ người ra lệnh nhắn riêng bot để tra, hoặc gõ đúng tên đầy đủ.${exact.length === 0 ? untaggedImageHint(ctx) : ""}` };
      return { data: { so_ket_qua: 1, khach: [describeCustomer(ctx, exact[0].customer, q)] } };
    }
    if (found.length === 0) return { data: { so_ket_qua: 0, ghi_chu: "Không thấy khách hay thương hiệu nào tên như vậy. Hỏi lại tên, hoặc nếu là khách mới thì cần ảnh logo để tạo." } };
    // có kết quả khớp đúng tên thì chỉ lấy các kết quả đó, khỏi bắt người ra lệnh chọn giữa những cái na ná
    const exact = found.filter((f) => f.score >= 90);
    const shown = (exact.length > 0 ? exact : found).slice(0, 5);
    return {
      data: {
        so_ket_qua: shown.length,
        khach: shown.map((f) => describeCustomer(ctx, f.customer, q)),
        ...(exact.length === 0 && found.length > shown.length ? { ghi_chu: `Còn ${found.length - shown.length} khách khác cũng khớp; nhờ người ra lệnh nói rõ tên hơn.` } : {}),
      },
    };
  },
};

/* ---------- Lịch sử khách ---------- */

const looksLikeCode = (raw: string) => /^[A-Za-z]\d+$/.test(raw.trim());

/**
 * AI đưa một cái TÊN vào chỗ cần mã (đỡ một lượt tra): tìm đúng MỘT khách khớp tên đó. Trong nhóm phải khớp đúng tên khách
 * hoặc thương hiệu, và câu báo lỗi không bao giờ nêu tên khách nào (nhóm có thể có khách đọc).
 */
async function customerByName(ctx: ToolCtx, name: string): Promise<{ customer: FoundCustomer } | { error: string; notFound?: boolean }> {
  const found = await searchCustomers(name);
  const exact = found.filter((f) => f.score >= 90);
  const strict = guarded(ctx);
  const hit = exact.length === 1 ? exact[0] : !strict && found.length === 1 ? found[0] : null;
  if (!hit) {
    const n = strict ? exact.length : found.length;
    // `notFound`: không có ai tên như vậy (khác với "khớp nhiều người"), để lệnh tạo ảnh biết mà nói rõ về tấm ảnh còn thiếu
    if (n === 0) return { error: `Không có khách hay thương hiệu nào tên "${name}"${strict ? " (trong nhóm phải gõ đúng tên đầy đủ)" : ""}. Hỏi lại người ra lệnh tên đúng.${untaggedImageHint(ctx)}`, notFound: true };
    return { error: `Tên "${name}" khớp ${n} khách. Ra lệnh tim_khach để xem các khách đó rồi hỏi người ra lệnh chọn ai.` };
  }
  describeCustomer(ctx, hit.customer, squash(name)); // cấp mã cho khách, thương hiệu, logo vừa nhận ra
  return { customer: hit.customer };
}

/**
 * Tham số "logo": mã L…, hoặc tên thương hiệu / tên khách khi tên đó dẫn tới đúng MỘT logo. Logo gốc đi trước biến thể (D211), trừ
 * khi `asIs`: lệnh đang cần đúng logo được chỉ (tra catalog đã làm, làm cho nhiều logo, đánh dấu logo gốc).
 */
async function resolveLogo(ctx: ToolCtx, raw: string, opts: ResolveOpts = {}): Promise<LogoPick | { error: string; notFound?: boolean }> {
  if (folderOf(ctx)) return resolveFolderLogo(ctx, raw, opts);
  const byCode = resolveRef(ctx.thread.state, raw, "L");
  if (!("error" in byCode)) return logoById(ctx, byCode.id, opts);
  if (looksLikeCode(raw)) return byCode; // trông như mã nhưng mã đó không có
  const who = await customerByName(ctx, raw);
  if ("error" in who) return who;
  const logos = await customerLogos(who.customer.id);
  const named = matchByName(logos, raw, (all, name) => all.filter((l) => squash(l.brandName) === squash(name)));
  // tên đó không phải thương hiệu nào (tên khách): khách chỉ có một logo, hoặc một logo gốc, thì là logo đó
  const originals = logos.filter((l) => l.originalOfBrand);
  const pick = named.length === 1 ? named[0] : named.length === 0 && logos.length === 1 ? logos[0] : named.length === 0 && originals.length === 1 ? originals[0] : null;
  if (pick) return choose(ctx, logos, pick, opts);
  const open = named.length > 0 ? named : logos;
  if (open.length === 0) return { error: `Khách ${who.customer.name} chưa có logo nào trong hệ thống.` };
  return { error: `"${raw}" có ${open.length} logo, cần hỏi người ra lệnh làm logo nào rồi dùng mã: ${open.slice(0, 8).map((x) => `${ref(ctx, "L", x.id, logoLabel(x))} (${x.brandName})`).join(", ")}.` };
}

/** Từ tham số "khach" / "logo" (mã hoặc tên) ra khách hàng và (nếu có) logo đang nói tới. */
async function resolveCustomer(ctx: ToolCtx, args: { khach?: string; logo?: string }): Promise<{ customerId: string; logoId: string | null } | { error: string }> {
  if (folderOf(ctx)) return resolveFolderCustomer(ctx, args);
  if (args.logo) {
    const l = await resolveLogo(ctx, args.logo);
    if ("error" in l) return l;
    const row = await db.logo.findUnique({ where: { id: l.id }, select: { brand: { select: { customerId: true } } } });
    if (!row) return { error: "Logo này không còn trong hệ thống." };
    return { customerId: row.brand.customerId, logoId: l.id };
  }
  if (args.khach) {
    const name = args.khach;
    const k = resolveRef(ctx.thread.state, name, "K");
    if (!("error" in k)) return { customerId: k.id, logoId: null };
    if (looksLikeCode(name)) return k;
    const who = await customerByName(ctx, name);
    if ("error" in who) return who;
    // tên trùng đúng một thương hiệu có logo gốc, hoặc chỉ có một logo: lấy luôn logo đó làm trọng tâm
    const logos = who.customer.brands.flatMap((b) => b.logos.map((l) => ({ id: l.id, brandName: b.name, originalOfBrand: l.originalOfBrand })));
    const hit = matchByName(logos, name, (all, n) => all.filter((l) => squash(l.brandName) === squash(n)));
    return { customerId: who.customer.id, logoId: hit.length === 1 ? hit[0].id : null };
  }
  return { error: 'Cần "khach" (mã K… hoặc tên) hoặc "logo" (mã L… hoặc tên thương hiệu).' };
}

/* ---------- Thư mục khách của nhóm (D171) ---------- */

/** Mẫu hỏi tên thương hiệu khi bot không đọc được từ ảnh và tin nhắn. */
const ASK_BRAND = "Dạ, logo này là của thương hiệu nào ạ? Em chưa đọc được tên từ ảnh và tin nhắn trong nhóm. Anh/chị nhắn tên thương hiệu, em làm tiếp ngay.";
const ASK_BRAND_REF = "Dạ, logo này là của thương hiệu nào ạ? Em chưa đọc được tên từ ảnh và tin nhắn trong nhóm. Anh/chị nhắn tên thương hiệu, em làm tiếp ngay với đúng hai ảnh vừa rồi.";

async function folderCustomer(id: string) {
  const c = await db.customer.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      owner: { select: { name: true } },
      brands: { select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, take: 3, select: LOGO_CARD } } },
    },
  });
  if (c) await addOriginals([c]);
  return c;
}

/** Các logo của thư mục khách (mới nhất trước, logo gốc luôn có mặt), kèm tên thương hiệu. Chat không có thư mục thì rỗng. */
async function folderLogos(ctx: ToolCtx) {
  const f = folderOf(ctx);
  return f ? customerLogos(f.customerId) : [];
}

type FolderLogoRow = Awaited<ReturnType<typeof folderLogos>>[number];
const folderLogoRef = (ctx: ToolCtx, l: FolderLogoRow, logos: readonly FolderLogoRow[]) => ({ ...pickOf(l, logos), code: ref(ctx, "L", l.id, logoLabel(l)) });

/** Logo này có nằm trong thư mục khách của nhóm không (chat không có thư mục thì luôn đúng). */
async function inFolder(ctx: ToolCtx, logoId: string): Promise<boolean> {
  const f = folderOf(ctx);
  if (!f) return true;
  return !!(await db.logo.findFirst({ where: { id: logoId, brand: { customerId: f.customerId } }, select: { id: true } }));
}

/** Logo bot đã tạo từ đúng tấm ảnh này, và (trong nhóm có thư mục) phải nằm trong thư mục đó. */
async function scopedLogoMadeFrom(ctx: ToolCtx, imageMessageId: string): Promise<string | null> {
  const id = await logoMadeFrom(imageMessageId);
  return id && (await inFolder(ctx, id)) ? id : null;
}

/** "logo" trong lệnh của nhóm có thư mục: mã L… (phải thuộc thư mục) hoặc tên thương hiệu của thư mục. Không bao giờ tra khách khác. Xem resolveLogo. */
async function resolveFolderLogo(ctx: ToolCtx, raw: string, opts: ResolveOpts = {}): Promise<LogoPick | { error: string; notFound?: boolean }> {
  const f = folderOf(ctx)!;
  const byCode = resolveRef(ctx.thread.state, raw, "L");
  if (!("error" in byCode)) {
    const row = await db.logo.findUnique({ where: { id: byCode.id }, select: { brand: { select: { customerId: true } } } });
    if (!row) return { error: "Logo này không còn trong hệ thống." };
    return row.brand.customerId === f.customerId ? logoById(ctx, byCode.id, opts) : { error: outsideFolder(f) };
  }
  if (looksLikeCode(raw)) return byCode;
  const logos = await folderLogos(ctx);
  let pool = matchByName(logos, raw, (all, name) => matchFolderLogos([...all], name, f.name));
  // tên thư mục khách (mọi logo) mà khách chỉ có một logo gốc: đó là logo của khách
  const originals = logos.filter((l) => l.originalOfBrand);
  if (pool.length > 1 && originals.length === 1 && squash(raw) === squash(f.name)) pool = originals;
  if (pool.length === 1) return choose(ctx, logos, pool[0], opts);
  if (pool.length > 1) {
    return { error: `"${raw}" có ${pool.length} logo trong thư mục "${f.name}", cần hỏi người ra lệnh làm logo nào rồi dùng mã: ${pool.slice(0, 8).map((l) => `${folderLogoRef(ctx, l, logos).code} (${l.brand.name})`).join(", ")}.` };
  }
  const brands = [...new Set(logos.map((l) => l.originalOfBrand ?? l.brand.name))].slice(0, 8);
  return {
    error: `Thư mục khách của nhóm này ("${f.name}") không có thương hiệu hay logo nào tên "${raw}". ${brands.length > 0 ? `Đang có: ${brands.join(", ")}.` : "Thư mục chưa có logo nào."} Nếu đây là logo MỚI (ảnh vừa gửi trong nhóm) thì bỏ trống "logo".`,
    notFound: true,
  };
}

/** "khach" / "logo" trong lệnh tra cứu của nhóm có thư mục: luôn là thư mục này; nêu khách khác thì từ chối. */
async function resolveFolderCustomer(ctx: ToolCtx, args: { khach?: string; logo?: string }): Promise<{ customerId: string; logoId: string | null } | { error: string }> {
  const f = folderOf(ctx)!;
  if (args.logo) {
    const l = await resolveFolderLogo(ctx, args.logo);
    return "error" in l ? l : { customerId: f.customerId, logoId: l.id };
  }
  if (args.khach) {
    const k = resolveRef(ctx.thread.state, args.khach, "K");
    if (!("error" in k)) return k.id === f.customerId ? { customerId: f.customerId, logoId: null } : { error: outsideFolder(f) };
    if (looksLikeCode(args.khach)) return k;
    if (squash(args.khach) === squash(f.name)) return { customerId: f.customerId, logoId: null };
    const l = await resolveFolderLogo(ctx, args.khach); // có thể là tên một thương hiệu của thư mục
    if (!("error" in l)) return { customerId: f.customerId, logoId: l.id };
    return l.notFound ? { error: outsideFolder(f) } : l;
  }
  return { customerId: f.customerId, logoId: null };
}

/**
 * Lệnh không nêu logo và không có ảnh mới để lưu (D171): thư mục có đúng một logo thì lấy; lời họ nhắc tên một thương hiệu có logo
 * gốc thì lấy logo gốc đó; rồi tới logo bot đang làm gần đây trong nhóm; rồi logo gốc khi cả thư mục là một thương hiệu (D211). Còn
 * lại thì bảo hỏi người ra lệnh. `empty` = thư mục chưa có logo nào.
 */
async function folderDefaultLogo(ctx: ToolCtx): Promise<(LogoPick & { code: string }) | { error: string; empty?: boolean }> {
  const f = folderOf(ctx);
  if (!f) return { error: 'Thiếu "logo" (mã L… hoặc tên thương hiệu).' };
  const logos = await folderLogos(ctx);
  if (logos.length === 0) return { error: `Thư mục khách "${f.name}" chưa có logo nào. Nhờ người ra lệnh gửi ảnh logo vào nhóm rồi nhắn lại.`, empty: true };
  if (logos.length === 1) return folderLogoRef(ctx, logos[0], logos);
  const words = userWords(ctx);
  const spoken = words ? originalSpokenOf(words[0], logos) : null;
  if (spoken) return folderLogoRef(ctx, spoken, logos);
  const latest = await latestTask(ctx.chat.chatId);
  const recent = latest?.logoId && Date.now() - latest.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS ? logos.find((l) => l.id === latest.logoId) : undefined;
  if (recent) return folderLogoRef(ctx, await originalFirst(ctx, logos, recent, true), logos);
  const sole = soleOriginal(logos);
  if (sole) return folderLogoRef(ctx, sole, logos);
  const options = logos.slice(0, 8).map((l) => `${folderLogoRef(ctx, l, logos).code}: ${l.brand.name}${l.originalOfBrand ? ` (logo gốc ${l.originalOfBrand})` : ""}, tải ${day(l.createdAt)}`);
  return { error: `Thư mục khách "${f.name}" có ${logos.length} logo, cần hỏi người ra lệnh làm logo nào rồi gọi lại với "logo": ${options.join("; ")}` };
}

/**
 * tao_catalog không nêu logo, trong nhóm có thư mục khách: logo ĐÃ CÓ của thư mục cần dùng, hoặc null nếu phải lưu logo MỚI từ ảnh vừa
 * gửi (hoặc thư mục chưa có logo nào và chưa có ảnh). Ảnh vừa gửi mà bot đã lưu thành logo của thư mục thì dùng lại logo đó.
 * `brandHint` = tên thương hiệu lệnh nêu: thương hiệu đã có logo gốc mà ảnh trong cuộc chat đã gửi từ lâu thì làm logo gốc (D211).
 */
async function folderKnownLogo(ctx: ToolCtx, brandHint: string | null): Promise<(LogoPick & { code: string }) | { error: string } | null> {
  const f = folderOf(ctx);
  if (!f) return null;
  const words = userWords(ctx);
  const named = async () => {
    const logos = await folderLogos(ctx);
    const hit = words ? ((brandHint ? originalChoice(brandHint, words[0], logos) : null) ?? originalSpokenOf(words[0], logos)) : null;
    return hit ? folderLogoRef(ctx, hit, logos) : null;
  };
  if (ctx.logoMsg?.mediaPath) {
    const made = await scopedLogoMadeFrom(ctx, ctx.logoMsg.id);
    if (made) {
      const logos = await folderLogos(ctx);
      const row = logos.find((l) => l.id === made);
      return row ? folderLogoRef(ctx, row, logos) : null;
    }
    // ảnh gửi đã lâu, không được reply, họ cũng không bảo đó là logo: không lưu nó thành logo mới của một thương hiệu đã có logo gốc
    const old = !!ctx.logoMsg.createdAt && isStaleImage(ctx.logoMsg.createdAt) && ctx.logoMsg.id !== ctx.pinnedImage?.id;
    return old && words && !saysSentImageIsLogo(words[0]) ? named() : null;
  }
  if (ctx.lostImageAt) return null; // ảnh vừa gửi tải hỏng: để nơi gọi nói đúng việc đó
  if (brandHint) {
    const hit = await named();
    if (hit) return hit;
  }
  const d = await folderDefaultLogo(ctx);
  if ("error" in d) return d.empty ? null : { error: d.error };
  return d;
}

/** Bot tự đọc tên thương hiệu của logo mới từ ảnh và tin nhắn gần đây của nhóm (tốn một lượt chat có ảnh); null = không chắc. */
async function guessBrand(ctx: ToolCtx, mediaPath: string | null | undefined): Promise<string | null> {
  const f = folderOf(ctx);
  if (!f || !mediaPath) return null;
  const brands = await db.brand.findMany({ where: { customerId: f.customerId }, select: { name: true }, take: 30 });
  return inferBrandName({ mediaPath, messages: ctx.groupContext ?? null, folderName: f.name, existingBrands: brands.map((b) => b.name), model: ctx.settings.chatModel });
}

/** Tên gọi ngắn của một phiên trong lịch sử: catalog, thiết kế, logo theo mẫu (D146), gắn logo lên sản phẩm (D146). */
const sessionKindLabel = (s: Pick<CustomerHistory["sessions"][number], "type" | "mode">) =>
  s.type === "CATALOG" ? "catalog" : s.mode === "refLogo" ? "logo theo mẫu" : s.mode === "onProduct" ? "gắn logo lên sản phẩm" : "thiết kế";

function describeHistory(ctx: ToolCtx, h: CustomerHistory) {
  const ranked = rankMaterials(h.signals);
  const logoName = new Map(h.logos.map((l) => [l.id, l.brandName]));
  return {
    khach: h.customer.name,
    // logo gốc của thương hiệu (D211) đứng trước
    logo: [...h.logos]
      .sort((a, b) => Number(!!b.originalOfBrand) - Number(!!a.originalOfBrand))
      .slice(0, 6)
      .map((l) => ({ ma: ref(ctx, "L", l.id, logoLabel(l)), thuong_hieu: l.brandName, ...(l.originalOfBrand ? { logo_goc_cua: l.originalOfBrand } : {}), ...(l.note ? { ghi_chu: preview(l.note, 50) } : {}) })),
    chat_lieu_tung_ung: ranked.slice(0, 8).map((m) => ({ ma_chat_lieu: m.code, ten: m.name, ly_do: whyMaterial(m) })),
    mau_pinterest_da_thich: h.favoritePins.slice(0, 6).map((p) => ({ ma: ref(ctx, "M", p.id, p.title), tieu_de: preview(p.title, 60), board: p.boardName })),
    phien_gan_day: h.sessions.slice(0, 6).map((s) => ({
      ma: ref(ctx, "P", s.id, `${sessionKindLabel(s)} ${logoName.get(s.logoId) ?? ""} ${day(s.createdAt)}`),
      loai: s.type === "CATALOG" ? "catalog chất liệu" : sessionKindLabel(s),
      thuong_hieu: logoName.get(s.logoId) ?? null,
      ngay: day(s.createdAt),
      ...(s.productType ? { san_pham: s.productType } : {}),
      so_anh_da_xong: s.images,
      ...(s.materialCodes.length ? { chat_lieu: s.materialCodes } : {}),
    })),
    san_pham_gan_nhat: h.lastProductType,
    // thư mục Yêu thích của khách (D190): các kiểu cách điệu, chất liệu và ảnh thiết kế khách đã ưng
    ...(h.favorites.total > 0
      ? {
          thu_muc_yeu_thich: {
            tong_so: h.favorites.total,
            mau_cach_dieu: h.favorites.styles.slice(0, 8).map((s) => ({ kieu: preview(s.name, 60), ...(s.desc ? { y_tuong: preview(s.desc, 90) } : {}), ...(s.brandName ? { thuong_hieu: s.brandName } : {}), ...(s.materialCode ? { ma_chat_lieu: s.materialCode } : {}) })),
            chat_lieu: h.favorites.materials.slice(0, 8).map((m) => ({ ma_chat_lieu: m.code, ten: m.name })),
            thiet_ke: h.favorites.designs.slice(0, 6).map((d) => ({ anh: preview(d.title, 60), ...(d.detail ? { san_pham: preview(d.detail, 60) } : {}), ...(d.brandName ? { thuong_hieu: d.brandName } : {}) })),
          },
        }
      : {}),
  };
}

const xemLichSu: ToolDef<{ khach?: string; logo?: string }> = {
  name: "xem_lich_su",
  usage: "khach: mã K hoặc tên | logo: mã L",
  description: "Lịch sử một khách: chất liệu từng ưng, mẫu Pinterest đã thích, thư mục Yêu thích (mẫu cách điệu, chất liệu, thiết kế khách đã ưng), các phiên ảnh gần đây (kèm mã P). Dùng để TRẢ LỜI câu hỏi về lịch sử; muốn tạo ảnh theo lịch sử thì ra thẳng lệnh tao_theo_lich_su.",
  schema: z.object({ khach: text(NAME_ARG_MAX).optional(), logo: text(NAME_ARG_MAX).optional() }),
  async run(ctx, args) {
    const who = await resolveCustomer(ctx, args);
    if ("error" in who) return who;
    const h = await loadCustomerHistory(who.customerId, who.logoId);
    if (!h) return { error: "Khách này không còn trong hệ thống." };
    return { data: describeHistory(ctx, h) };
  },
};

/* ---------- Mẫu trong ảnh đã có trong thư mục khách chưa (D210) ---------- */

type MatchArgs = { logos: { anh: number; ten: string; vung?: unknown }[]; khach?: string };

/** Các logo của khách kèm mọi lượt ảnh đã làm, mới nhất trước. */
function logosWithWork(customerId: string) {
  return db.logo.findMany({
    where: { brand: { customerId }, normalizedPath: { not: "pending" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MATCH_LOGOS_MAX,
    select: {
      id: true,
      normalizedPath: true,
      brand: { select: { name: true } },
      sessions: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, type: true, createdAt: true, aiAnalysis: true, images: { where: { retries: { none: {} } }, select: { status: true } } },
      },
    },
  });
}

/** Logo khớp với mẫu, kèm việc đã làm cho nó; cấp mã L và mã P để câu "gửi lại catalog ..." ở tin sau chạy được ngay. */
async function describeMatch(ctx: ToolCtx, logo: Awaited<ReturnType<typeof logosWithWork>>[number], level: MatchedLogo["level"]): Promise<MatchedLogo> {
  // phiên AI còn đang chọn chất liệu thì chưa có ảnh nào: chỉ việc của bot cho biết nó đang chạy
  const busy = new Set((await db.zaloBotTask.findMany({ where: { sessionId: { in: logo.sessions.map((s) => s.id) }, status: "RUNNING" }, select: { sessionId: true } })).map((t) => t.sessionId));
  const rows = logo.sessions.map((s) => {
    const mode = readSessionMode(s.aiAnalysis)?.kind ?? null;
    const running = s.images.some((i) => i.status === "PENDING" || i.status === "PROCESSING") || (s.images.length === 0 && busy.has(s.id));
    return {
      id: s.id,
      label: `${sessionKindLabel({ type: s.type, mode })} ${logo.brand.name} ${day(s.createdAt)}`,
      kind: mode === "stylize" ? "cách điệu" : sessionKindLabel({ type: s.type, mode }),
      catalog: s.type === "CATALOG",
      day: day(s.createdAt),
      // lượt đang tạo dở thì chưa tính là đã có: gửi lại lúc này là gửi thiếu ảnh
      images: running ? 0 : s.images.filter((i) => i.status === "SUCCESS").length,
      running,
    };
  });
  ref(ctx, "L", logo.id, `logo ${logo.brand.name}`);
  const done = rows.filter((r) => r.images > 0);
  // cấp mã cho catalog SAU CÙNG: mã mới dùng nhất nằm cuối bảng mã, không bị cắt khỏi lời dặn
  for (const r of [done.find((x) => !x.catalog), done.find((x) => x.catalog)]) if (r) ref(ctx, "P", r.id, r.label);
  return { brandName: logo.brand.name, level, sessions: rows.map(({ kind, catalog, day: at, images, running }) => ({ kind, catalog, day: at, images, running })) };
}

const timLogoGiong: ToolDef<MatchArgs> = {
  name: "tim_logo_giong",
  usage: 'khach: mã K hoặc tên, logos[{"anh","ten","vung"[4 số]}] (logos CHỈ điền khi đã NHÌN ảnh ở chính lượt này; không nhìn được ảnh thì bỏ trống)',
  description:
    'SO ẢNH vừa gửi (hoặc ảnh được reply) với các logo ĐÃ CÓ của khách để trả lời "mẫu này có catalog chưa", "logo này làm chưa", "mẫu này mình có chưa". Hệ thống tự nhìn ảnh, báo logo nào trùng, đã làm catalog hay ảnh gì, ngày nào. Không tạo ảnh, không tốn lượt. Nhóm có thư mục khách thì bỏ trống khach. Lệnh tự trả lời.',
  schema: z.object({
    logos: list(z.object({ anh: z.coerce.number().int().min(1).max(20), ten: text(150).min(1), vung: z.unknown().optional() }), MATCH_SAMPLES_MAX),
    khach: opt(NAME_ARG_MAX),
  }),
  async run(ctx, args) {
    if (args.logos.length > 0 && !ctx.seenImages?.length) return { error: "Tham số logos chỉ dùng được khi bước phân tích đã NHÌN ảnh ở chính lượt này. Gọi lại tim_logo_giong KHÔNG kèm logos: hệ thống tự nhìn ảnh vừa gửi." };

    // tìm ở đâu: thư mục khách của nhóm, không thì khách họ nêu, rồi tới tên nhóm
    const folder = folderOf(ctx);
    const khach = clean(args.khach) ?? (folder ? null : groupCustomer(ctx));
    if (!folder && !khach) return { error: "Tìm trong các logo của khách nào? Hỏi người ra lệnh tên khách rồi gọi lại tim_logo_giong kèm khach." };
    const who = await resolveCustomer(ctx, khach ? { khach } : {});
    if ("error" in who) return who;

    // mẫu cần tìm: từng logo bước phân tích đã chỉ ra, hoặc nguyên tấm ảnh vừa gửi
    let samples: { imageId: string; name: string | null; region: ReturnType<typeof readRegion> }[];
    if (args.logos.length > 0) {
      const seen = ctx.seenImages ?? [];
      if (args.logos.some((l) => !seen[l.anh - 1])) return { error: `Số ảnh trong logos không đúng: lượt này chỉ có ${seen.length} ảnh đính kèm (Ảnh 1 đến Ảnh ${seen.length}).` };
      const names = distinctNames(args.logos.map((l) => l.ten));
      samples = args.logos.map((l, i) => ({ imageId: seen[l.anh - 1], name: names[i], region: readRegion(l.vung) }));
    } else {
      if (!ctx.logoMsg?.mediaPath) {
        if (ctx.lostImageAt) return { final: lostImageText(ctx.lostImageAt) };
        return { error: `Chưa có ảnh nào để so: cuộc chat không có ảnh nào gửi lên trong 24 giờ qua. Nhờ người ra lệnh gửi ảnh mẫu, hoặc hỏi tên thương hiệu rồi ra lệnh xem_lich_su.${untaggedImageHint(ctx)}` };
      }
      samples = [{ imageId: ctx.logoMsg.id, name: null, region: null }];
    }
    const photos = await db.zaloMessage.findMany({ where: { id: { in: samples.map((s) => s.imageId) } }, select: { id: true, mediaPath: true, createdAt: true } });
    const byId = new Map(photos.map((p) => [p.id, p]));
    if (samples.some((s) => !byId.get(s.imageId)?.mediaPath)) return { final: "Em không còn thấy tấm ảnh đó. Anh/chị gửi lại ảnh mẫu rồi tag em giúp ạ." };

    const where = folder ? "trong thư mục khách" : `của khách ${(await db.customer.findUnique({ where: { id: who.customerId }, select: { name: true } }))?.name ?? khach}`;
    const [logos, total] = await Promise.all([logosWithWork(who.customerId), db.logo.count({ where: { brand: { customerId: who.customerId }, normalizedPath: { not: "pending" } } })]);
    if (logos.length === 0) return { final: noLogosText(where) };

    const r = await matchLogos({
      samples: samples.map((s) => ({ mediaPath: byId.get(s.imageId)!.mediaPath!, region: s.region })),
      logos: logos.map((l) => ({ id: l.id, path: l.normalizedPath })),
      model: ctx.settings.chatModel,
    });
    if (!r) return { final: MATCH_FAILED };
    const answers = await Promise.all(
      r.matches.map(async (found, i) => ({ name: samples[i].name, logos: await Promise.all(found.map((m) => describeMatch(ctx, logos.find((l) => l.id === m.logoId)!, m.level))) })),
    );
    const oldest = new Date(Math.min(...photos.map((p) => p.createdAt.getTime())));
    return { final: matchText({ answers, where, searched: r.searched, total, when: isStaleImage(oldest) ? sentAtText(oldest) : null }) };
  },
};

/* ---------- Xác nhận trước khi tốn lượt ---------- */

/**
 * Hạn mức tạo ảnh của người CHƯA ghép nối (D199): mỗi nhóm một số lượt mỗi ngày, tách khỏi hạn mức của tài khoản phụ trách (tài khoản
 * đó có thể là quản trị viên, vốn không giới hạn). `needed` = số lượt việc này cần; null = chỉ xét còn lượt nào không (lúc đồng ý một
 * việc đang chờ, số lượt đã được xét khi lập việc). Người đã ghép nối thì không xét ở đây.
 */
async function guestQuotaFor(ctx: ToolCtx, needed: number | null): Promise<string | null> {
  if (!ctx.asker?.guest) return null;
  const limit = ctx.settings.groupGuestDailyImages;
  const used = limit > 0 ? await guestImagesToday(ctx.chat.chatId) : 0;
  return guestQuotaError(limit, used, needed ?? 1);
}

/**
 * Lập xong kế hoạch: chạy luôn rồi báo lại (D174), chỉ lưu lại và hỏi khi needsConfirm đòi. Hạn mức được kiểm tra ngay, trước cả
 * lúc làm. `notice` = điều cần báo kèm lời nhận việc khi chạy luôn, ví dụ tên thương hiệu bot tự đọc từ ảnh (D171): người ra
 * lệnh thấy sai thì trả lời vào tin báo đó để sửa (lệnh sua_thuong_hieu), không phải xác nhận trước.
 */
async function planOrRun(ctx: ToolCtx, plan: Omit<PendingPlan, "createdAt">, opts: PlanOpts): Promise<ToolOutcome> {
  // đang gom việc cho nhiều logo (D208): chỉ ghi lại, planForEach gộp rồi gọi lại hàm này cho cả lệnh
  if (ctx.collect) {
    ctx.collect.push({ plan, opts });
    return { final: "" };
  }
  const quotaError = (await assertQuota(ctx.user, plan.tasks)) ?? (await guestQuotaFor(ctx, plan.tasks));
  if (quotaError) return { final: `${plan.summary}\nNhưng chưa làm được: ${quotaError}` };
  // nhờ gửi kết quả vào nhóm (D151): ghi luôn vào việc chờ xác nhận để lúc đồng ý vẫn gửi đúng nhóm đó, và nói rõ trong câu hỏi
  const target = ctx.target ?? null;
  const full: PendingPlan = { ...plan, summary: target ? `${plan.summary} Xong em gửi vào nhóm "${target.name}".` : plan.summary, target, createdAt: new Date().toISOString() };
  // bước phân tích tự nhận chưa chắc (D200): hỏi trước, dù loại việc này bình thường chạy luôn
  if (!ctx.forceConfirm && !needsConfirm({ tasks: plan.tasks, toGroup: !!target, inferred: opts.inferred, oldImage: opts.oldImage })) {
    // nhiều người cùng ra lệnh (D199): việc y hệt mà người KHÁC vừa giao thì hỏi lại thay vì làm trùng
    const twice = ctx.asker ? duplicateOf(ctx.thread.state.lastRun, planFingerprint(full.exec), ctx.asker.uid, Date.now()) : null;
    if (twice) {
      ctx.thread.pending = full;
      return { final: duplicateQuestion(full.summary, twice, Date.now()) };
    }
    ctx.thread.pending = null;
    const said = await executePlan(ctx, full.exec);
    return { final: opts.notice ? `${opts.notice}\n${said}` : said };
  }
  ctx.thread.pending = full;
  const quota = await getQuotaInfo(ctx.user);
  return { final: confirmQuestion(full, quota ? quota.left : null) };
}

/** Số logo tối đa trong một lệnh làm cho nhiều logo (bằng giới hạn của lệnh catalog từ ảnh chụp). */
const MANY_LOGOS_MAX = PHOTO_LOGOS_MAX;

/** Danh sách tên logo AI đưa: bỏ trống, bỏ trùng (không kể hoa thường, dấu cách). */
function distinctLogoArgs(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = clean(raw, NAME_ARG_MAX);
    if (!name || seen.has(squash(name))) continue;
    seen.add(squash(name));
    out.push(name);
  }
  return out;
}

/**
 * MỘT lệnh làm cùng một việc cho NHIỀU logo (D208: "làm cả hai đi", "làm catalog cho các logo trên", "cách điệu số 50 của cả hai").
 * `planOne` lập việc cho một logo như bình thường; ở đây nó chạy trong chế độ gom việc nên chưa có gì được làm. Sau đó:
 * - logo nào `planOne` báo LỖI cho AI (sai tên, không có catalog) thì KHÔNG làm logo nào, trả đủ các lỗi để AI sửa rồi gọi lại:
 *   không có chuyện làm một nửa rồi AI gọi lại làm trùng nửa đó;
 * - logo nào `planOne` trả một câu nói thẳng với người ra lệnh (catalog còn đang tạo, số mẫu không có) thì bỏ riêng logo đó, các
 *   logo khác vẫn làm, và câu đó được nói lại kèm tên logo: trợ lý không lặng lẽ bỏ sót logo nào;
 * - các việc lập được gộp thành MỘT việc `many`: kiểm hạn mức một lần cho tổng số lượt, hỏi xác nhận (nếu cần) một lần.
 */
async function planForEach(ctx: ToolCtx, names: readonly string[], planOne: (sub: ToolCtx, name: string) => Promise<ToolOutcome>): Promise<ToolOutcome> {
  const done: { name: string; part: CollectedPlan }[] = [];
  const skipped: string[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const bucket: CollectedPlan[] = [];
    const out = await planOne({ ...ctx, collect: bucket }, name);
    const part = bucket[0];
    if (part) {
      // hai tên trỏ về cùng một logo: chỉ làm một lần
      const fp = planFingerprint(part.plan.exec);
      if (!seen.has(fp)) {
        seen.add(fp);
        done.push({ name: part.opts.label ?? name, part });
      }
    } else if ("error" in out) errors.push(`Logo "${name}": ${out.error}`);
    else if ("final" in out && out.final) skipped.push(`${name}: ${out.final}`);
    else errors.push(`Logo "${name}": lệnh chưa lập được việc cho logo này.`);
  }
  if (errors.length > 0) return { error: `${errors.join("\n")}\nChưa làm logo nào. Sửa lại tên các logo trên (hoặc hỏi lại người ra lệnh) rồi gọi lại với ĐỦ danh sách logos.` };
  const skippedText = skipped.length > 0 ? `\nRiêng ${skipped.length === 1 ? "logo này" : "các logo này"} em chưa làm được:\n${skipped.map((x) => `• ${x}`).join("\n")}` : "";
  if (done.length === 0) return { final: skipped.length === 1 ? skipped[0] : `Em chưa làm được logo nào ạ:\n${skipped.map((x) => `• ${x}`).join("\n")}` };
  const notices = done.flatMap((d) => (d.part.opts.notice ? [d.part.opts.notice] : []));
  const inferred = done.some((d) => d.part.opts.inferred);
  const oldImage = done.some((d) => d.part.opts.oldImage);
  let out: ToolOutcome;
  if (done.length === 1) out = await planOrRun(ctx, done[0].part.plan, done[0].part.opts);
  else {
    // việc `many` chỉ chứa các việc tạo ảnh đơn: không lồng nhau, không có việc đăng bài chăm sóc
    const items = done.map((d) => d.part.plan.exec).filter((e): e is SinglePlanExec => e.kind !== "many" && e.kind !== "care_publish");
    if (items.length !== done.length) return { error: "Việc này không gộp được cho nhiều logo. Gọi lại từng logo một." };
    out = await planOrRun(
      ctx,
      {
        exec: { kind: "many", items, labels: done.map((d) => d.name) },
        tasks: done.reduce((n, d) => n + d.part.plan.tasks, 0),
        summary: [`Em làm cho ${done.length} logo, mỗi logo gửi thành một album riêng:`, ...done.map((d) => `• ${d.part.plan.summary}`)].join("\n"),
      },
      { inferred, oldImage, notice: [...new Set(notices)].join("\n") || undefined },
    );
  }
  return "final" in out && skippedText ? { final: `${out.final}${skippedText}` } : out;
}

/* ---------- Tạo theo lịch sử ---------- */

type HistoryArgs = { khach?: string; logo?: string; san_pham?: string; so_phuong_an?: number; ghi_chu?: string };

const taoTheoLichSu: ToolDef<HistoryArgs> = {
  name: "tao_theo_lich_su",
  usage: "khach: mã K hoặc tên khách/thương hiệu | logo: mã L, san_pham, so_phuong_an=1, ghi_chu",
  description: "Tạo ảnh thiết kế theo các mẫu khách TỪNG ƯNG: tự xem lịch sử, soạn kế hoạch rồi làm luôn và báo lại. san_pham (móc khóa, tem nhãn...) bỏ trống = lấy loại của lần trước.",
  schema: z.object({ khach: text(NAME_ARG_MAX).optional(), logo: text(NAME_ARG_MAX).optional(), san_pham: text(200).optional(), so_phuong_an: variantsArg, ghi_chu: text(1000).optional() }),
  async run(ctx, args) {
    const who = await resolveCustomer(ctx, args);
    if ("error" in who) return who;
    const h = await loadCustomerHistory(who.customerId, who.logoId);
    if (!h) return { error: "Khách này không còn trong hệ thống." };

    let logo = who.logoId ? h.logos.find((l) => l.id === who.logoId) : undefined;
    if (!logo) {
      if (h.logos.length === 0) return { error: `Khách ${h.customer.name} chưa có logo nào trong hệ thống. Nhờ người ra lệnh gửi ảnh logo rồi dùng tao_catalog.` };
      if (h.logos.length > 1) {
        // khách có logo gốc cho đúng thương hiệu đang nhắc (hoặc chỉ có một thương hiệu): dùng luôn, không hỏi (D211)
        const all = await customerLogos(who.customerId);
        const words = userWords(ctx);
        const original = (words ? originalSpokenOf(words[0], all) : null) ?? soleOriginal(all);
        logo = h.logos.find((l) => l.id === original?.id);
      } else logo = h.logos[0];
      if (!logo) {
        const options = h.logos.slice(0, 8).map((l) => `${ref(ctx, "L", l.id, logoLabel(l))}: ${l.brandName}${l.originalOfBrand ? ` (logo gốc của ${l.originalOfBrand})` : ""}${l.note ? ` (${preview(l.note, 40)})` : ""}, tải ${day(l.createdAt)}`);
        return { error: `Khách ${h.customer.name} có ${h.logos.length} logo, cần hỏi người ra lệnh làm logo nào rồi gọi lại với "logo": ${options.join("; ")}` };
      }
    }
    // logo vừa được chốt từ mã khách: đọc lại lịch sử lấy logo này làm trọng tâm (dấu vết của chính logo này được ưu tiên)
    const focus = who.logoId === logo.id ? h : ((await loadCustomerHistory(who.customerId, logo.id)) ?? h);
    const ranked = rankMaterials(focus.signals);
    const plan = planFromHistory(ranked, focus.favoritePins.map((p) => p.id), MAX_STYLE_REF_PINS);
    if (plan.kind === "none") {
      return { data: { khong_co_lich_su: true, khach: h.customer.name, ma_logo: ref(ctx, "L", logo.id, `logo ${logo.brandName}`), goi_y: "Khách chưa từng chọn chất liệu, chưa có báo giá và chưa thích mẫu Pinterest nào. Có thể đề nghị để AI chọn chất liệu hợp logo (tao_catalog với kieu ai_chon)." } };
    }
    const productType = clean(args.san_pham, 200) ?? clean(focus.lastProductType, 200);
    if (!productType) return { error: `Đã thấy lịch sử của ${h.customer.name} nhưng chưa biết làm sản phẩm gì. Hỏi người ra lệnh loại sản phẩm (móc khóa, tem nhãn, bảng tên...) rồi gọi lại tao_theo_lich_su kèm san_pham.` };
    const variants = args.so_phuong_an ?? 1;
    const note = clean(args.ghi_chu, 1000) ?? "";
    const head = `Khách ${h.customer.name} (thương hiệu ${logo.brandName})`;

    if (plan.kind === "materials") {
      const tasks = plan.materials.length * variants;
      const liked = plan.materials.map((m) => `${m.code} ${m.name} (${whyMaterial(m)})`).join(", ");
      const pins = plan.pinIds.length ? ` và đã thích ${plan.pinIds.length} mẫu Pinterest` : "";
      const style = plan.pinIds.length ? ", lấy phong cách theo các mẫu Pinterest đó" : "";
      return planOrRun(
        ctx,
        {
          exec: { kind: "design_direct", logoId: logo.id, materialIds: plan.materials.map((m) => m.materialId), pinIds: plan.pinIds, productType, variants, note, labels: plan.materials.map(sampleLabel) },
          tasks,
          summary: `${head} từng ưng: ${liked}${pins}. Em sẽ tạo ${tasks} ảnh thiết kế ${productType} với ${plan.materials.length} chất liệu đó, mỗi chất liệu ${variants} phương án${style}.`,
        },
        { inferred: true },
      );
    }
    const tasks = HISTORY_AI_MATERIALS * variants;
    return planOrRun(
      ctx,
      {
        exec: { kind: "design_pins", logoId: logo.id, pinIds: plan.pinIds, materialCount: HISTORY_AI_MATERIALS, productType, variants, note },
        tasks,
        summary: `${head} chưa từng chọn chất liệu nào nhưng đã thích ${plan.pinIds.length} mẫu Pinterest. Em sẽ để AI chọn ${HISTORY_AI_MATERIALS} chất liệu hợp logo và các mẫu đó, rồi tạo ${tasks} ảnh thiết kế ${productType}.`,
      },
      { inferred: true },
    );
  },
};

/* ---------- Thiết kế với chất liệu chỉ định ---------- */

/* ---------- Ba cách thiết kế: cách điệu (D154, mặc định), một sản phẩm cụ thể, ý tưởng sản phẩm (D153) ---------- */

/** Lời mô tả dùng chung cho hai lệnh thiết kế: khi nào để trống san_pham, khi nào bật y_tuong. */
const DESIGN_HINT =
  'MẶC ĐỊNH là CÁCH ĐIỆU: họ chọn chất liệu rồi bảo "thiết kế", "cách điệu", "làm mẫu", "cho vài ý tưởng", "làm vài kiểu" mà KHÔNG nêu tên một sản phẩm thì BỎ TRỐNG cả san_pham lẫn y_tuong; chương trình tự xem logo và chất liệu, giữ nguyên logo gốc và tự nghĩ mỗi mẫu một ý thêm vào (so_kieu = số mẫu cho MỖI chất liệu, 2 đến ' +
  `${MAX_STYLES}, mặc định 4; ` +
  'họ nói "10 mẫu", "20 ý tưởng" thì so_kieu = số đó, gọi MỘT lần, đừng chia thành nhiều lệnh; mỗi ảnh chứa tối đa 4 mẫu). san_pham = MỘT sản phẩm cụ thể họ nêu ("móc khóa", "mũ lưỡi trai") thì mới đặt logo lên sản phẩm đó, mỗi chất liệu so_phuong_an ảnh. Họ hỏi gợi ý SẢN PHẨM ("chất liệu này làm được sản phẩm gì", "gợi ý vài sản phẩm phù hợp") mà không nói cách điệu: "y_tuong": true và bỏ trống san_pham. Đừng chép câu của họ vào san_pham; ngành hàng của thương hiệu ("hãng cà phê", "đồ thể thao") và ý về kiểu dáng ("sang trọng", "tối giản", "có khung tròn") ghi vào ghi_chu. ' +
  'cach: BỎ TRỐNG là giữ nguyên logo gốc, mỗi mẫu thêm một ý khác nhau ở ngoài hay ở trong, luôn dùng khi họ không dặn gì. "ben_trong" khi họ dặn giữ nguyên hình logo, chỉ đổi cách cắt / khắc BÊN TRONG hình ("không thay đổi hình thức logo, chỉ thay đổi cắt xẻ bên trong"). "tam_nen" CHỈ khi chính họ nói muốn đặt logo trên tấm, nhãn, khung. "tu_do" là đúng kiểu mặc định đó, ghi rõ khi họ chê khuôn, khung, chê vẽ khác logo gốc quá, hoặc bảo sáng tạo hơn, bỏ kiểu cũ. anh_mau = true khi họ vừa gửi, hoặc đang trả lời vào, một ẢNH MẪU và bảo làm theo phong cách ảnh đó.';

type DesignWants = { san_pham?: string; y_tuong?: boolean; so_phuong_an?: number; so_kieu?: number; ghi_chu?: string; cach?: string; anh_mau?: boolean };

/** Cách làm của một lệnh thiết kế, xem designMode ở lib/design/stylize.ts (D154). */
const designModeOf = (args: DesignWants, hasPins = false) => designMode({ product: args.san_pham, wantsIdeas: args.y_tuong === true, note: args.ghi_chu, hasPins, way: wayOf(args.cach) });

/** Ghi chú đưa cho AI phân tích kiểu cách điệu: ý về kiểu dáng, kể cả khi AI trợ lý lỡ chép nó vào san_pham. */
function stylizeNote(args: DesignWants): string {
  return [args.san_pham?.trim(), args.ghi_chu?.trim()].filter(Boolean).join(". ").slice(0, 1000);
}

/** Số mẫu và số ảnh của một lệnh cách điệu, kèm câu nói trước cho người ra lệnh vì mỗi ảnh tốn một lượt (D160). */
function stylizeShape(asked: number | undefined, materials: number): { count: number; images: number; text: string; /** họ xin quá mức: câu nói thật là làm bao nhiêu, đứng trước lời nhận việc */ notice?: string } {
  const count = styleCount(asked);
  const images = splitStyles(count).length * materials;
  const over = (asked ?? 0) > MAX_STYLES;
  const capped = over ? ` (một lần tối đa ${MAX_STYLES} mẫu cho mỗi chất liệu)` : "";
  return { count, images, text: `mỗi chất liệu ${count} mẫu khắc / cắt khác nhau${capped}, tổng ${images} ảnh`, ...(over ? { notice: `Một lần em làm tối đa ${MAX_STYLES} mẫu cho mỗi chất liệu ạ.` } : {}) };
}

/* ---------- Cách điệu kiểu nào, theo ảnh mẫu nào (D219) ---------- */

const ASK_WAY = "Anh/chị muốn em giữ nguyên dáng logo rồi chỉ đổi phần cắt xẻ bên trong, đặt logo trên tấm nền, hay giữ logo rồi mỗi mẫu thêm một ý khác nhau ạ?";
const PRODUCT_IGNORES_SAMPLE = "Ảnh đặt lên sản phẩm em chưa làm theo ảnh mẫu được, em thiết kế theo lời anh/chị dặn ạ.";

/**
 * Các ảnh mẫu người ra lệnh đang chỉ vào: ảnh họ trả lời, không thì các ảnh họ vừa gửi. Không lấy ảnh cũ trong nhóm, không lấy ảnh đã là
 * logo của một catalog. `sure` = AI trợ lý đã nói rõ có ảnh mẫu; không thì ảnh bước phân tích thấy là logo cũng bỏ qua.
 */
async function styleImages(ctx: ToolCtx, sure: boolean): Promise<{ images: { id: string; mediaPath: string }[]; lostAt: Date | null }> {
  const { images: usable, lostAt } = await pointedImages(ctx);
  const kind = (m: { id: string }) => ctx.seenKinds?.[m.id];
  const mine = usable.filter((m) => !["SAN_PHAM", "ANH_TRO_LY_GUI"].includes(kind(m) ?? ""));
  const seen = mine.filter((m) => kind(m) === "MAU_THAM_CHIEU");
  const picked = seen.length > 0 ? seen : sure ? mine : mine.filter((m) => !kind(m));
  return { images: picked.slice(0, MAX_STYLE_REFS), lostAt };
}

/** Các ảnh họ đang chỉ vào, mới nhất trước: ảnh họ trả lời, không thì các ảnh họ vừa gửi; bỏ ảnh đã là logo của một catalog. */
async function pointedImages(ctx: ToolCtx): Promise<{ images: { id: string; mediaPath: string; createdAt: Date }[]; lostAt: Date | null }> {
  const { images, lostAt } = await recentImageMessages(ctx.chat, MAX_STYLE_REFS + 3, ctx.staff, ctx.pinnedImage, { sameBatch: true });
  const pinned = images.filter((m) => m.id === ctx.pinnedImage?.id);
  const near = pinned.length > 0 ? pinned : images.filter((m) => m.id === ctx.messageId || !isStaleImage(m.createdAt));
  const logos = near.length > 0 ? await db.zaloBotTask.findMany({ where: { ...tasksOf(ctx.chat.chatId), kind: "CATALOG", imageMessageId: { in: near.map((m) => m.id) } }, select: { imageMessageId: true } }) : [];
  const usable = near.flatMap((m) => (m.mediaPath && !logos.some((l) => l.imageMessageId === m.id) ? [{ id: m.id, mediaPath: m.mediaPath, createdAt: m.createdAt }] : []));
  return { images: usable, lostAt: lostAt && !isStaleImage(lostAt) ? lostAt : null };
}

/**
 * Cách làm của một lệnh cách điệu (D219, D222): tự do (mặc định), chỉ đổi bên trong logo, hay đặt logo trên tấm. Theo thứ tự: AI trợ lý ghi
 * ra và lời người ra lệnh (wayNamed), kiểu của các mẫu gốc (`origin`, lệnh phát triển tiếp), điều AI nhìn thấy ở ảnh mẫu. Có ảnh mẫu mà vẫn
 * không rõ thì hỏi MỘT câu trước khi tốn lượt; không có ảnh mẫu và không ai nói gì thì là tự do.
 * `given` (D220): nơi gọi đã tự tìm ảnh mẫu (có thể không có ảnh nào), không tìm lại; `unsure` = kiểu dùng khi nhìn ảnh vẫn không rõ, thay
 * cho việc hỏi.
 */
async function stylizeWay(
  ctx: ToolCtx,
  args: DesignWants,
  origin: StylizeWay | null = null,
  opts: { given?: { id: string; mediaPath: string }[]; unsure?: StylizeWay } = {},
): Promise<{ way: StylizeWay; refs: string[] } | { final: string }> {
  const words = userWords(ctx)?.[0];
  const sure = args.anh_mau === true && !opts.given;
  const { images, lostAt } = opts.given ? { images: opts.given, lostAt: null } : sure || pointsAtStyleImage(words) ? await styleImages(ctx, sure) : { images: [], lostAt: null };
  if (sure && images.length === 0) {
    return { final: lostAt ? lostImageText(lostAt) : `Em chưa thấy ảnh mẫu nào vừa gửi ạ. Anh/chị gửi lại ảnh mẫu${ctx.isGroup ? " kèm tag em" : ""}${ctx.chat.accountId ? ", hoặc trả lời vào đúng tin ảnh đó" : ""} giúp em.` };
  }
  const refs = images.map((m) => m.id);
  const said = wayNamed(args.cach, [stylizeNote(args), words], refs.length > 0) ?? origin;
  if (said !== null || refs.length === 0) return { way: said ?? "free", refs };
  // vừa hỏi câu này xong mà vẫn không rõ: làm kiểu mặc định, không hỏi vòng vòng
  if (ctx.thread.state.messages.filter((m) => m.r !== "u").at(-1)?.c.includes(ASK_WAY)) return { way: "free", refs };
  const seen = await readSampleWay({ mediaPaths: images.map((m) => m.mediaPath), model: ctx.settings.chatModel });
  if (seen) return { way: seen, refs };
  if (opts.unsure !== undefined) return { way: opts.unsure, refs };
  ctx.thread.pending = null; // "ok" sau đó là trả lời cho câu hỏi này, không phải việc đang chờ cũ
  return { final: ASK_WAY };
}

const WAY_TEXT: Record<StylizeWay, string> = { free: "", inside: ", giữ nguyên dáng logo, chỉ đổi cắt xẻ bên trong", plate: ", đặt logo trên tấm nền" };

/** ", giữ nguyên dáng logo, chỉ đổi cắt xẻ bên trong, theo ảnh mẫu anh/chị gửi": đứng sau số mẫu trong lời nhận việc và câu hỏi lại. */
const wayText = (way: StylizeWay, refs = 0): string => `${WAY_TEXT[way]}${refs > 0 ? ", theo ảnh mẫu anh/chị gửi" : ""}`;

/** Phần ghi vào việc đã chốt; bỏ trống khi là kiểu mặc định, để việc cũ và việc mới giống nhau vẫn nhận ra là trùng. */
const wayExec = (way: { way: StylizeWay; refs: string[] }) => ({ ...wayFlags(way.way), ...(way.refs.length > 0 ? { refMessageIds: way.refs } : {}) });

const ASK_PRODUCT = 'Anh/chị muốn thiết kế sản phẩm gì ạ? Nói tên sản phẩm (ví dụ "móc khóa"), hoặc bảo em "gợi ý vài sản phẩm phù hợp" để em tự đề xuất theo chất liệu.';

type IdeaPlan = { variants: number; productType: string; productIdeas: Record<string, string[]>; lines: string[] };

/**
 * Người ra lệnh xin ý tưởng thay vì nêu sản phẩm: hỏi AI các sản phẩm hợp với từng chất liệu. Trả null khi đây là lệnh thường
 * (có sản phẩm cụ thể); trả `final` khi là lệnh xin ý tưởng mà chưa nghĩ ra được, để nói thẳng với người ra lệnh.
 * Xét cả chữ trong san_pham (asksForIdeas) vì AI trợ lý có lúc vẫn chép nguyên câu "vài ý tưởng sản phẩm phù hợp" vào đó.
 */
async function ideaPlanFor(
  args: { san_pham?: string; y_tuong?: boolean; so_phuong_an?: number; ghi_chu?: string },
  materialIds: string[],
  brandName: string | null,
): Promise<IdeaPlan | { final: string } | null> {
  const typed = args.san_pham?.trim() ?? "";
  // có sản phẩm cụ thể thì luôn theo sản phẩm đó, kể cả khi AI lỡ bật y_tuong
  if (typed && !asksForIdeas(typed)) return null;
  if (!typed && args.y_tuong !== true) return { final: ASK_PRODUCT };
  const variants = ideaCount(args.so_phuong_an);
  // lời xin ý tưởng và ý về kiểu dáng đều đưa cho AI nghĩ sản phẩm; riêng lời xin ý tưởng KHÔNG đưa vào ảnh (AI vẽ sẽ nhồi nhiều món vào một khung)
  const r = await suggestProducts({ materialIds, count: variants, request: [typed, args.ghi_chu?.trim()].filter(Boolean).join(". ") || null, brandName });
  if (!r.ok) return { final: `Em chưa nghĩ ra được ý tưởng sản phẩm cho chất liệu này (${r.error}) Anh/chị nói giúp em tên sản phẩm cụ thể, ví dụ "móc khóa" hay "ốp điện thoại", em làm ngay ạ.` };
  return {
    variants,
    productType: ideasLabel(Object.values(r.ideas).flat()),
    productIdeas: r.ideas,
    lines: r.materials.map((m) => `${m.code} (${m.name}): ${m.products.join(", ")}`),
  };
}

type DesignArgs = DesignWants & { logo?: string; chat_lieu: string[]; mau: string[] };

const taoThietKe: ToolDef<DesignArgs> = {
  name: "tao_thiet_ke",
  usage: "logo*: mã L hoặc tên thương hiệu (nhóm có thư mục khách: bỏ trống được), chat_lieu*[mã chất liệu], san_pham, y_tuong, so_kieu=4, cach, anh_mau, mau[mã M], so_phuong_an=1, ghi_chu",
  description: `Thiết kế cho một logo đã có với các chất liệu người ra lệnh nêu rõ bằng mã (không cần catalog trước); mau = mẫu Pinterest làm phong cách, chỉ dùng khi đặt lên sản phẩm. ${DESIGN_HINT}`,
  schema: z.object({ logo: text(NAME_ARG_MAX).optional(), chat_lieu: list(text(60).min(1), 10), mau: list(text(20), MAX_STYLE_REF_PINS), san_pham: text(200).optional(), y_tuong: flag, so_phuong_an: variantsArg, so_kieu: stylesArg, cach: opt(40), anh_mau: flag, ghi_chu: text(1000).optional() }),
  async run(ctx, args) {
    const l = args.logo ? await resolveLogo(ctx, args.logo) : folderOf(ctx) ? await folderDefaultLogo(ctx) : { error: 'Thiếu "logo" (mã L… hoặc tên thương hiệu).' };
    if ("error" in l) return { error: l.error };
    if (args.chat_lieu.length === 0) return { error: "Thiếu chat_lieu: cần ít nhất một mã chất liệu. Người ra lệnh chưa nêu thì hỏi lại, hoặc dùng tao_theo_lich_su / tao_catalog." };
    const all = await db.material.findMany({ where: USABLE_MATERIAL, select: { id: true, code: true, name: true } });
    const byCode = new Map(all.map((m) => [squash(m.code), m]));
    const picked = args.chat_lieu.map((code) => ({ code, hit: byCode.get(squash(code)) }));
    const unknown = picked.filter((p) => !p.hit).map((p) => p.code);
    if (unknown.length > 0) return { error: `Không có chất liệu đang bật nào mang mã: ${unknown.join(", ")}. Hỏi lại người ra lệnh mã đúng.` };
    const materials = [...new Map(picked.map((p) => [p.hit!.id, p.hit!])).values()];
    const pinIds: string[] = [];
    for (const m of args.mau) {
      const r = resolveRef(ctx.thread.state, m, "M");
      if ("error" in r) return r;
      pinIds.push(r.id);
    }
    const mode = designModeOf(args, pinIds.length > 0);
    if (mode === "ask") return { final: ASK_PRODUCT };
    if (mode === "stylize") {
      const way = await stylizeWay(ctx, args);
      if ("final" in way) return way;
      const shape = stylizeShape(args.so_kieu, materials.length);
      return planOrRun(
        ctx,
        {
          exec: { kind: "design_direct", logoId: l.id, materialIds: materials.map((m) => m.id), pinIds: [], productType: "", variants: 1, note: stylizeNote(args), stylize: shape.count, ...wayExec(way), labels: materials.map(sampleLabel) },
          tasks: shape.images,
          summary: `Em sẽ cách điệu ${l.label} trên chất liệu ${materials.map((m) => m.code).join(", ")}: ${shape.text}${wayText(way.way, way.refs.length)}.`,
        },
        { inferred: false, notice: shape.notice },
      );
    }
    const ideas = await ideaPlanFor(args, materials.map((m) => m.id), l.brandName);
    if (ideas && "final" in ideas) return ideas;
    const variants = ideas?.variants ?? args.so_phuong_an ?? 1;
    const tasks = materials.length * variants;
    const productType = ideas?.productType ?? args.san_pham!.trim();
    const style = pinIds.length ? `, theo phong cách ${pinIds.length} mẫu Pinterest` : "";
    return planOrRun(
      ctx,
      {
        exec: { kind: "design_direct", logoId: l.id, materialIds: materials.map((m) => m.id), pinIds, productType, variants, note: clean(args.ghi_chu, 1000) ?? "", ...(ideas ? { productIdeas: ideas.productIdeas } : {}) },
        tasks,
        summary: ideas
          ? `Em gợi ý sản phẩm hợp với từng chất liệu cho ${l.label}, mỗi sản phẩm một ảnh (${tasks} ảnh)${style}:\n${ideas.lines.map((x) => `• ${x}`).join("\n")}`
          : `Em sẽ tạo ${tasks} ảnh thiết kế ${productType} cho ${l.label} với chất liệu ${materials.map((m) => m.code).join(", ")}, mỗi chất liệu ${variants} phương án${style}.`,
      },
      { inferred: false, notice: args.anh_mau ? PRODUCT_IGNORES_SAMPLE : undefined },
    );
  },
};

/* ---------- Catalog ---------- */

/** Cỡ thật của logo họ nói (D225), tham số chung của hai lệnh làm catalog. */
const sizeCm = z.preprocess(numberish, z.number().positive().max(MAX_SIZE_CM).optional());
type SizeArgs = { rong_cm?: number; cao_cm?: number; dai_cm?: number };
/** Phần cỡ logo ghi kèm vào việc; họ không nói cỡ thì không có gì. */
const sizeOf = (a: SizeArgs): { size?: SizeWish } => {
  const size = cleanWish({ w: a.rong_cm, h: a.cao_cm, long: a.dai_cm });
  return size ? { size } : {};
};
type LogoFile = { normalizedPath: string; isBadge: boolean };
const logoFile = (logoId: string): Promise<LogoFile | null> => db.logo.findUnique({ where: { id: logoId }, select: { normalizedPath: true, isBadge: true } });
/**
 * Câu tả của một catalog. Có nói cỡ và logo làm đúng cỡ được thì nói luôn cỡ em tính ra. Ảnh đúng cỡ do AI vẽ theo bản ghép từ ảnh
 * decal thật nên tốn lượt như mọi ảnh (D227; trước đó D225 không tốn lượt).
 */
async function catalogWhat(logo: LogoFile | null, what: string, size: SizeWish | undefined): Promise<string> {
  const r = size && logo ? await sizeOptsFor(logo, logo.isBadge, size).catch(() => null) : null;
  return r?.logoSize ? `${what}. Logo khoảng ${sizeText(r.logoSize)}, họa tiết trên ảnh giữ đúng cỡ thật.` : `${what}.`;
}

type CatalogArgs = SizeArgs & { logo?: string; logos: string[]; khach?: string; thuong_hieu?: string; kieu?: "ai_chon" | "bo_mac_dinh" | "trang_mau" | "tat_ca"; trang_mau: string[] };

/** Ước tính số lượt của một lần làm catalog (bằng số tác vụ AI; chế độ chất lượng cao tốn nhiều hơn). */
async function catalogTasks(mode: "ai" | "sheets" | "all", sheetIds: string[]): Promise<number> {
  const settings = await getSettings();
  const quality = settings.qualityDefault;
  if (mode === "sheets") {
    const sheets = await db.sheet.findMany({ where: { id: { in: sheetIds } }, select: { cols: true, rows: true, materials: { where: { material: USABLE_MATERIAL }, select: { id: true } } } });
    return sheets.reduce((n, s) => n + countSheetTasks(s.materials.length, s.cols, s.rows, quality), 0);
  }
  const usable = await db.material.count({ where: USABLE_MATERIAL });
  const count = mode === "ai" ? Math.min(settings.autoMaterialCount, usable) : usable;
  return countSheetTasks(count, AUTO_SHEET_LAYOUT.cols, AUTO_SHEET_LAYOUT.rows, quality);
}

type CatalogKind = NonNullable<CatalogArgs["kieu"]>;

/**
 * Làm catalog với những chất liệu nào: đổi "kieu" / "trang_mau" của lệnh thành cách chạy (AI chọn, các trang mẫu, hay toàn bộ), kèm
 * câu tả để nói lại với người ra lệnh và số lượt của MỘT catalog. Dùng chung cho tao_catalog và tao_catalog_tu_anh_chup (D202).
 * Lệnh không nói kiểu thì làm TOÀN BỘ chất liệu (D206): xưởng gần như luôn muốn xem một mẫu trên mọi chất liệu ("tạo lại các mẫu này
 * trên các loại decal mà tôi có"); AI chọn chất liệu chỉ khi người ra lệnh nhờ chọn giúp. Trước D206 mặc định là AI chọn.
 */
async function catalogChoice(args: { kieu?: CatalogKind; trang_mau: string[] }): Promise<{ kieu: CatalogKind; mode: "ai" | "sheets" | "all"; sheetIds: string[]; what: string; tasks: number } | { error: string }> {
  const kieu = args.kieu ?? (args.trang_mau.length ? "trang_mau" : "tat_ca");
  const mode = kieu === "ai_chon" ? "ai" : kieu === "tat_ca" ? "all" : "sheets";
  let sheetIds: string[] = [];
  let sheetNames = "";
  if (mode === "sheets") {
    const sheets = await db.sheet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, isDefault: true } });
    const wanted = args.trang_mau.map(squash).filter(Boolean);
    const chosen = kieu === "trang_mau" ? sheets.filter((s) => wanted.some((w) => squash(s.name).includes(w) || w.includes(squash(s.name)))) : sheets.filter((s) => s.isDefault);
    const have = sheets.map((s) => s.name).join(", ") || "(chưa có)";
    if (chosen.length === 0) return { error: kieu === "trang_mau" ? `Không có trang mẫu nào tên như vậy. Đang có: ${have}.` : `Chưa có trang mẫu mặc định. Đang có: ${have}. Hỏi người ra lệnh dùng trang nào, hoặc dùng kieu ai_chon.` };
    sheetIds = chosen.map((s) => s.id);
    sheetNames = chosen.map((s) => s.name).join(", ");
  }
  const tasks = await catalogTasks(mode, sheetIds);
  // toàn bộ chất liệu ra nhiều ảnh: nói luôn số lượt để người ra lệnh biết việc lớn cỡ nào
  const what = mode === "ai" ? "AI chọn các chất liệu hợp logo nhất" : mode === "all" ? `TẤT CẢ chất liệu đang bật (mỗi catalog ${tasks} lượt tạo ảnh)` : `trang mẫu ${sheetNames}`;
  if (tasks === 0) return { error: "Chưa có chất liệu nào đang bật và có ảnh tham chiếu để làm catalog." };
  return { kieu, mode, sheetIds, what, tasks };
}

/* ---------- Catalog cho các logo trong ẢNH CHỤP (D202) ---------- */

/** Số logo được tách và lên catalog cùng lúc; còn lại xếp hàng. */
const PHOTO_LOGOS_PARALLEL = 2;

type PhotoLogoArg = { anh: number; ten: string; mo_ta: string; bo_qua?: string; vung?: unknown; dang_nhan?: boolean; anh_sach?: boolean };
type PhotoCatalogArgs = SizeArgs & { logos: PhotoLogoArg[]; khach?: string; kieu?: CatalogKind; trang_mau: string[] };

/** Một logo bước phân tích NHÌN THẤY trong ảnh đính kèm: khuôn chung của tao_catalog_tu_anh_chup (D202) và luu_logo (D209). */
const photoLogoArg = z.object({
  anh: z.coerce.number().int().min(1).max(20),
  ten: text(150).min(1),
  mo_ta: text(600).min(1),
  bo_qua: opt(600),
  vung: z.unknown().optional(),
  dang_nhan: flag,
  anh_sach: flag,
});

type PhotoLogoOwner = { folder: { customerId: string; name: string } | null; customerName: string; /** khách đã có trong hệ thống: mã của khách đó; null = sẽ lập khi lưu */ customerId: string | null };

/**
 * Khách của các logo trong ảnh (D202, D209): thư mục khách của nhóm (D171), không thì tên người ra lệnh nêu, rồi tới tên nhóm. Trả lỗi
 * cho AI khi lệnh nhắc khách khác thư mục, chưa biết khách nào, hoặc khách đó do người khác phụ trách.
 */
async function photoLogoOwner(ctx: ToolCtx, khach: string | undefined): Promise<PhotoLogoOwner | { error: string }> {
  const folder = folderOf(ctx);
  const asked = clean(khach);
  if (folder && asked && squash(asked) !== squash(folder.name)) return { error: outsideFolder(folder) };
  const customerName = folder?.name ?? asked ?? groupCustomer(ctx);
  if (!customerName) return { error: "Các logo này của khách hàng nào? Hỏi người ra lệnh tên khách rồi gọi lại kèm khach." };
  const existing = folder ? null : await db.customer.findFirst({ where: { name: customerName }, include: { owner: { select: { name: true } } } });
  if (existing && !canEditCustomer(ctx.user, existing)) return { error: `Khách "${existing.name}" do ${existing.owner.name} phụ trách nên ${ctx.user.name} không thêm logo vào được. Báo người ra lệnh nhờ ${existing.owner.name} hoặc quản trị viên làm.` };
  return { folder, customerName, customerId: folder?.customerId ?? existing?.id ?? null };
}

/**
 * Đổi các logo bước phân tích đã liệt kê thành mục việc (D202): tra đúng tin ảnh theo số "Ảnh N" nó được đưa, đặt tên không trùng
 * nhau, đọc vùng của từng logo. `sentAt` = giờ gửi của từng tin ảnh. Số ảnh sai, hoặc ảnh không còn trong kho, thì không đoán.
 */
async function photoLogoItems(ctx: ToolCtx, logos: readonly PhotoLogoArg[]): Promise<{ items: PhotoLogoItem[]; sentAt: Map<string, Date> } | { error: string } | { final: string }> {
  const seen = ctx.seenImages ?? [];
  const ids = [...new Set(logos.map((l) => seen[l.anh - 1]))];
  if (ids.some((id) => !id)) return { error: `Số ảnh trong logos không đúng: lượt này chỉ có ${seen.length} ảnh đính kèm (Ảnh 1 đến Ảnh ${seen.length}).` };
  const rows = await db.zaloMessage.findMany({ where: { id: { in: ids }, contactId: ctx.chat.id, kind: "IMAGE" }, select: { id: true, mediaPath: true, createdAt: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (ids.some((id) => !byId.get(id)?.mediaPath)) return { final: "Em không còn thấy một ảnh vừa gửi trong nhóm. Anh/chị gửi lại ảnh logo rồi tag em giúp ạ." };

  const names = distinctNames(logos.map((l) => l.ten));
  const items: PhotoLogoItem[] = logos.map((l, i) => ({
    imageMessageId: seen[l.anh - 1],
    brandName: names[i],
    describe: l.mo_ta,
    ignore: l.bo_qua ?? "",
    region: readRegion(l.vung) as [number, number, number, number] | null,
    badge: l.dang_nhan === true,
    clean: l.anh_sach === true,
  }));
  // ảnh đã là tệp logo sạch thì dùng nguyên, chỉ khi cả tấm ảnh là của riêng một logo: hai logo chung một ảnh thì vẫn phải tách
  const perImage = new Map<string, number>();
  for (const it of items) perImage.set(it.imageMessageId, (perImage.get(it.imageMessageId) ?? 0) + 1);
  for (const it of items) if (it.clean && (perImage.get(it.imageMessageId) ?? 0) > 1) it.clean = false;
  return { items, sentAt: new Map(rows.map((r) => [r.id, r.createdAt])) };
}

/** Giờ gửi của tấm ảnh cũ nhất trong các logo sắp làm (ảnh gửi đã lâu thì hỏi lại trước khi làm, D158). */
function oldestPhoto(items: readonly PhotoLogoItem[], sentAt: ReadonlyMap<string, Date>): Date {
  let oldest = new Date();
  for (const it of items) {
    const at = sentAt.get(it.imageMessageId);
    if (at && at < oldest) oldest = at;
  }
  return oldest;
}

const taoCatalogTuAnhChup: ToolDef<PhotoCatalogArgs> = {
  name: "tao_catalog_tu_anh_chup",
  usage: 'logos*[{"anh","ten","mo_ta","bo_qua","vung"[4 số],"dang_nhan","anh_sach"}], khach, kieu, trang_mau[tên], rong_cm, cao_cm, dai_cm',
  description:
    "Làm catalog cho MỘT hoặc NHIỀU logo nằm trong ẢNH CHỤP (ảnh chụp tấm logo thật có vật thừa, nhiều ảnh gửi một lúc, nhiều logo trong một ảnh). Hệ thống cắt từng logo khỏi ảnh, vẽ lại sạch rồi làm mỗi logo một catalog. Chỉ bước phân tích ảnh mới gọi được lệnh này (phải NHÌN ảnh mới điền được logos); không nhìn được ảnh thì dùng tao_catalog.",
  schema: z.object({
    logos: z.array(photoLogoArg).min(1).max(PHOTO_LOGOS_MAX),
    khach: opt(150),
    kieu: z.enum(["ai_chon", "bo_mac_dinh", "trang_mau", "tat_ca"]).optional(),
    trang_mau: list(text(100), 10),
    rong_cm: sizeCm,
    cao_cm: sizeCm,
    dai_cm: sizeCm,
  }),
  async run(ctx, args) {
    if (!ctx.seenImages?.length) return { error: "Lệnh này chỉ chạy được khi bước phân tích đã nhìn ảnh ở chính lượt này. Dùng tao_catalog cho ảnh logo vừa gửi, hoặc nhờ người ra lệnh gửi lại ảnh rồi tag em." };
    const choice = await catalogChoice(args);
    if ("error" in choice) return choice;
    const { mode, sheetIds, what } = choice;

    // khách: thư mục khách của nhóm (D171), không thì tên họ nêu, rồi tới tên nhóm
    const owner = await photoLogoOwner(ctx, args.khach);
    if ("error" in owner) return owner;
    const { folder, customerName } = owner;

    // từng logo trỏ tới một ảnh bước phân tích đã nhìn
    const found = await photoLogoItems(ctx, args.logos);
    if (!("items" in found)) return found;
    const { items } = found;
    const redraws = items.filter((it) => !it.clean).length;
    const n = items.length;
    const oldest = oldestPhoto(items, found.sentAt);
    const list = items.map((it) => `"${it.brandName}"`).join(", ");
    const { size } = sizeOf(args);
    return planOrRun(
      ctx,
      {
        exec: { kind: "catalog_photo_logos", items, customerName, ...(folder ? { customerId: folder.customerId } : {}), mode, sheetIds, ...(size ? { size } : {}) },
        // mỗi logo một catalog; logo nằm trong ảnh chụp tốn thêm một lượt vẽ lại sạch
        tasks: n * choice.tasks + redraws,
        summary:
          n === 1
            ? `Em thấy logo ${list} trong ảnh (khách ${customerName}). ${redraws ? "Em sẽ vẽ lại sạch logo này, bỏ nền và các vật thừa trong ảnh, rồi" : "Em sẽ"} tạo catalog: ${what}.`
            : `Em thấy ${n} logo trong các ảnh (khách ${customerName}): ${list}. ${redraws === n ? "Em sẽ vẽ lại sạch từng logo, bỏ nền và các vật thừa trong ảnh, rồi" : redraws ? `Em sẽ vẽ lại sạch ${redraws} logo nằm trong ảnh chụp (bỏ nền và vật thừa), rồi` : "Em sẽ"} tạo cho mỗi logo một catalog riêng: ${what}.`,
      },
      { inferred: false, oldImage: isStaleImage(oldest) },
    );
  },
};

type PhotoLogoSaved =
  | { ok: true; logoId: string; /** bản vẽ lại sạch của logo; null = lưu nguyên ảnh gốc */ png: Buffer | null }
  | { ok: false; why: "no_photo" | "extract"; detail: string };

/**
 * Lưu MỘT logo nằm trong ảnh gửi ở cuộc chat (D202, D209): logo trong ảnh chụp thì cắt và vẽ lại sạch (một lượt tạo ảnh), tệp logo
 * sạch thì lưu nguyên; thành logo của thương hiệu mang tên logo đó. Ảnh không còn, hoặc không tách được logo, thì trả lý do; lỗi khác
 * (kho ảnh, file không dùng làm logo được) thì ném ra cho nơi gọi.
 */
async function savePhotoLogo(ctx: ToolCtx, item: PhotoLogoItem, customer: { id: string }): Promise<PhotoLogoSaved> {
  const { user } = ctx;
  const msg = await db.zaloMessage.findUnique({ where: { id: item.imageMessageId }, select: { mediaPath: true } });
  if (!msg?.mediaPath) return { ok: false, why: "no_photo", detail: "ảnh không còn trong kho" };
  const photo = await getStorage().get(msg.mediaPath);
  let file = photo;
  // ảnh đã là tệp logo sạch của riêng logo này: dùng nguyên, không vẽ lại (không tốn lượt, không có nguy cơ vẽ lệch)
  if (!item.clean) {
    try {
      file = (await extractLogoFromPhoto({ photo, region: item.region, describe: item.describe, ignore: item.ignore, badge: item.badge, userId: user.id })).png;
    } catch (e) {
      return { ok: false, why: "extract", detail: e instanceof Error ? e.message : String(e) };
    }
  }
  const brand =
    (await db.brand.findFirst({ where: { customerId: customer.id, name: item.brandName } })) ??
    (await db.brand.create({ data: { customerId: customer.id, name: item.brandName, createdById: user.id } }));
  const { logo } = await createLogoFromBuffer({ userId: user.id, brandId: brand.id, file, note: ZALO_LOGO_NOTE, isBadge: item.badge });
  // bước phân tích đã nhìn ảnh và chốt logo có phải dạng nhãn không: ghi luôn là đã xét, khỏi nhờ AI xét lại trên bản vẽ sạch (D191).
  // Ảnh không model nào nhìn (unseen, D209) thì để AI xét ở lần tạo ảnh đầu tiên.
  if (!item.unseen) await db.logo.update({ where: { id: logo.id }, data: { badgeCheckedAt: new Date() } });
  // nhớ logo này lấy từ tấm ảnh nào: tin báo xong của mọi việc sau cho logo này trả lời đúng ảnh đó (startTask)
  rememberLogoPhoto(ctx.chat.chatId, logo.id, item.imageMessageId);
  return { ok: true, logoId: logo.id, png: item.clean ? null : file };
}

/**
 * Chạy nền việc "catalog từ ảnh chụp" (D202) sau khi đã nhận lời: từng logo được vẽ lại sạch, lưu thành logo của thương hiệu mang
 * tên logo đó, rồi lên một catalog riêng (một việc, một album, có câu báo xong riêng). Logo nào hỏng thì báo riêng logo đó vào cuộc
 * chat, các logo khác vẫn làm tiếp. Không bao giờ ném lỗi.
 */
async function runPhotoLogos(ctx: ToolCtx, exec: Extract<PlanExec, { kind: "catalog_photo_logos" }>, customer: { id: string; name: string }): Promise<void> {
  const { user } = ctx;
  const tag = ctx.asker ? { mention: { uid: ctx.asker.uid, name: ctx.asker.name } } : { mentionUserId: user.id };
  const backChat = ctx.chat.chatId;
  const fail = async (brandName: string, said: string, detail: string) => {
    await sayToChat(backChat, said, undefined, tag);
    await logIssue({ kind: "TASK_FAILED", chatId: backChat, isGroup: ctx.isGroup, chatName: ctx.groupName, staffName: user.name, detail: `Catalog từ ảnh chụp, logo "${brandName}": ${detail}` });
  };
  const one = async (item: (typeof exec.items)[number]) => {
    try {
      const saved = await savePhotoLogo(ctx, item, customer);
      if (!saved.ok) {
        const said =
          saved.why === "no_photo"
            ? `Dạ, em không còn thấy ảnh chụp của logo "${item.brandName}". Anh/chị gửi lại ảnh đó rồi tag em giúp ạ.`
            : `Dạ, logo "${item.brandName}" em chưa tách được khỏi ảnh chụp nên chưa làm catalog cho logo này. Anh/chị chụp lại riêng logo đó, thẳng góc, trên nền trơn rồi gửi giúp em ạ.`;
        return await fail(item.brandName, said, saved.detail);
      }
      const logoId = saved.logoId;
      const r =
        exec.mode === "ai"
          ? await startAutoCatalogSession(user, { logoId, decideBadge: false, size: exec.size })
          : exec.mode === "all"
            ? await createAllMaterialsSession(user, { logoId, size: exec.size })
            : await createCatalogSession(user, { logoId, sheetIds: exec.sheetIds, size: exec.size });
      if (!r.sessionId) return await fail(item.brandName, `Dạ, em đã lưu logo "${item.brandName}" nhưng chưa tạo được catalog cho logo này: ${r.error ?? "không rõ lý do"}`, r.error ?? "không tạo được phiên catalog");
      // không ghi imageMessageId: một ảnh chụp có thể chứa nhiều logo, lệnh sau không được coi ảnh đó là "logo đã lưu" của riêng logo nào
      await startTask(ctx, "CATALOG", r.sessionId, { logoId });
      if (exec.mode === "ai") void runAutoCatalogAnalysis(r.sessionId);
    } catch (e) {
      console.error(`Zalo agent: catalog từ ảnh chụp, logo "${item.brandName}" lỗi:`, e);
      await fail(item.brandName, `Dạ, em gặp lỗi khi làm catalog cho logo "${item.brandName}". Anh/chị thử nhắn lại sau ít phút giúp em ạ.`, e instanceof Error ? e.message : String(e)).catch(() => {});
    }
  };
  await mapLimit(exec.items, PHOTO_LOGOS_PARALLEL, one).catch((e) => console.error("Zalo agent: catalog từ ảnh chụp lỗi:", e));
}

/* ---------- Lưu logo vào thư mục khách, không tạo catalog (D209) ---------- */

type SaveLogoArgs = { logos: PhotoLogoArg[]; khach?: string; thuong_hieu?: string; logo_goc?: boolean };

/**
 * Các logo đang được lưu dở ở việc chạy nền (vẽ lại sạch mất vài phút): nhắc lại lệnh trong lúc đó thì không vẽ lại lần nữa. Chỉ nằm
 * trong bộ nhớ của tiến trình; mục quá lâu (việc chết giữa chừng) thì coi như không còn.
 */
const SAVING_MAX_MS = 15 * 60_000;
const savingMap = () => ((globalThis as unknown as { __zaloSavingLogos?: Map<string, number> }).__zaloSavingLogos ??= new Map<string, number>());
const savingKey = (chatId: string, it: PhotoLogoItem) => `${chatId}|${it.imageMessageId}|${squash(it.brandName)}`;
const savingNow = (chatId: string, it: PhotoLogoItem) => Date.now() - (savingMap().get(savingKey(chatId, it)) ?? 0) <= SAVING_MAX_MS;

/**
 * Các logo lệnh luu_logo vừa lưu ở từng cuộc chat (D209). Việc lưu logo không có dòng việc (ZaloBotTask) nào, nên sua_thuong_hieu
 * dựa vào đây để sửa đúng logo vừa lưu thay vì logo của lượt ảnh làm trước đó. Chỉ nằm trong bộ nhớ của tiến trình.
 */
type SavedBatch = { at: number; logos: { id: string; name: string }[] };
const savedBatches = () => ((globalThis as unknown as { __zaloSavedLogos?: Map<string, SavedBatch> }).__zaloSavedLogos ??= new Map<string, SavedBatch>());

/**
 * Trong các logo sắp lưu, logo nào ĐÃ được lưu từ đúng tấm ảnh đó ở một lệnh trước (D209): thương hiệu cùng tên của khách này có một
 * logo do trợ lý lưu (ghi chú "Nhận từ Zalo") SAU lúc tấm ảnh được gửi, và trợ lý không nhớ logo ấy lấy từ một tấm ảnh khác. Nhờ vậy
 * nhắc lại "lưu logo này", hoặc hai người cùng nhờ, không vẽ lại và không lưu trùng. Ảnh gửi lại sau đó là ảnh mới: vẫn được lưu.
 */
async function savedFromPhotos(chatId: string, customerId: string, items: readonly PhotoLogoItem[], sentAt: ReadonlyMap<string, Date>): Promise<Map<PhotoLogoItem, string>> {
  const brands = await db.brand.findMany({
    where: { customerId, name: { in: items.map((it) => it.brandName) } },
    select: { name: true, logos: { where: { note: ZALO_LOGO_NOTE }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, createdAt: true } } },
  });
  /** món đã lưu → id logo đã lưu */
  const out = new Map<PhotoLogoItem, string>();
  for (const item of items) {
    const at = sentAt.get(item.imageMessageId);
    if (!at) continue;
    const logos = brands.filter((b) => squash(b.name) === squash(item.brandName)).flatMap((b) => b.logos);
    const hit = logos.find((l) => l.createdAt >= at && (logoPhotoOf(chatId, l.id) ?? item.imageMessageId) === item.imageMessageId);
    if (hit) out.set(item, hit.id);
  }
  return out;
}

/** Câu báo đã đặt LOGO GỐC (D211). */
function originalSetText(r: Extract<Awaited<ReturnType<typeof setOriginalLogo>>, { ok: true }>): string {
  if (r.unchanged) return `Dạ, logo "${r.brandName}" đang là logo gốc của thương hiệu "${r.name}" rồi ạ.`;
  const old = r.replaced && r.replaced !== r.brandName ? `, thay cho logo "${r.replaced}"` : "";
  return `Dạ em đã đặt logo "${r.brandName}" làm LOGO GỐC của thương hiệu "${r.name}" (khách ${r.customerName})${old}. Từ giờ anh/chị chỉ cần nhắn tên "${r.name}" là em dùng logo này, không hỏi lại.`;
}

/** "Lưu logo này làm logo gốc": đặt dấu cho logo vừa lưu. Lưu nhiều logo một lúc thì không đoán logo nào là logo gốc. */
async function markSaved(logoIds: readonly string[], originalOf: string | null | undefined): Promise<string> {
  if (originalOf === undefined || logoIds.length === 0) return "";
  if (logoIds.length > 1) return "\nAnh/chị muốn đặt logo nào làm logo gốc thì nhắn em tên logo đó ạ.";
  const r = await setOriginalLogo(logoIds[0], originalOf);
  return r.ok ? `\n${originalSetText(r)}` : `\nEm chưa đặt được logo gốc: ${r.error}`;
}

/**
 * Lập việc lưu các logo đã chốt (D209). Logo đã lưu từ đúng tấm ảnh đó, hoặc đang lưu dở, thì bỏ ra và nói rõ; không còn logo nào để
 * lưu thì trả lời luôn. Mỗi logo phải vẽ lại là một lượt tạo ảnh; lưu nguyên tệp logo thì không tốn lượt. `notice` = điều báo kèm
 * (tên thương hiệu trợ lý tự đọc từ ảnh); `summary` = câu tả việc thay cho câu mặc định.
 */
async function planSaveLogos(ctx: ToolCtx, owner: PhotoLogoOwner, items: PhotoLogoItem[], sentAt: ReadonlyMap<string, Date>, opts: { notice?: string; summary?: string; originalOf?: string | null } = {}): Promise<ToolOutcome> {
  const chatId = ctx.chat.chatId;
  const into = saveTarget(owner.customerName, !!owner.folder);
  const saved = owner.customerId ? await savedFromPhotos(chatId, owner.customerId, items, sentAt) : new Map<PhotoLogoItem, string>();
  const busy = items.filter((it) => !saved.has(it) && savingNow(chatId, it));
  const todo = items.filter((it) => !saved.has(it) && !busy.includes(it));
  const savedNames = items.filter((it) => saved.has(it)).map((it) => it.brandName);
  const skipped = skippedLogosText(savedNames, busy.map((it) => it.brandName), into);
  if (todo.length === 0) return { final: `Dạ, ${skipped[0].toLowerCase()}${skipped.slice(1)}${savedNames.length > 0 ? ` ${catalogHint(savedNames)}` : ""}${await markSaved([...saved.values()], opts.originalOf)}` };
  const redraws = todo.filter((it) => !it.clean).length;
  const lead = [opts.notice, skipped].filter(Boolean).join(" ");
  const summary = opts.summary ?? saveLogosSummary(todo.map((it) => it.brandName), redraws, into);
  return planOrRun(
    ctx,
    {
      exec: { kind: "save_logos", items: todo, customerName: owner.customerName, ...(owner.folder ? { customerId: owner.folder.customerId } : {}), ...(opts.originalOf !== undefined ? { originalOf: opts.originalOf } : {}) },
      // chỉ logo nằm trong ảnh chụp mới tốn lượt (một lượt vẽ lại sạch); lưu nguyên tệp logo thì không
      tasks: redraws,
      summary: [lead, summary].filter(Boolean).join(" "),
    },
    // ảnh gửi từ lâu thì chắc gì là ảnh họ đang nói tới: hỏi lại trước khi lưu (D158)
    { inferred: false, oldImage: isStaleImage(oldestPhoto(todo, sentAt)), notice: lead || undefined },
  );
}

const luuLogo: ToolDef<SaveLogoArgs> = {
  name: "luu_logo",
  usage: 'khach: tên, thuong_hieu: tên, logos[{"anh","ten","mo_ta","bo_qua","vung"[4 số],"dang_nhan","anh_sach"}] (logos CHỈ điền khi đã NHÌN ảnh ở chính lượt này; không nhìn được ảnh thì bỏ trống), logo_goc',
  description:
    'LƯU logo trong ảnh vừa gửi vào thư mục khách để dùng sau, KHÔNG tạo catalog hay ảnh nào ("lưu lại logo này", "lưu logo này cho khách Minh, thương hiệu Gió", "đây là logo của khách, em lưu lại"). Bỏ trống logos: hệ thống lưu NGUYÊN ảnh vừa gửi (hoặc ảnh được reply) thành MỘT logo, không tốn lượt; kèm khach và thuong_hieu nếu họ nêu (trong nhóm, khach bỏ trống = tên nhóm; nhóm có thư mục khách thì bỏ trống khach, bỏ trống thuong_hieu thì hệ thống tự đọc tên từ ảnh). Họ bảo logo đang lưu là LOGO GỐC của thương hiệu ("lưu logo này làm logo gốc của Gió") thì logo_goc = true. Họ nhờ LÀM catalog hay ảnh thiết kế thì dùng lệnh tạo ảnh tương ứng: các lệnh đó tự lưu logo, không cần lưu trước. Lệnh tự trả lời.',
  schema: z.object({
    logos: list(photoLogoArg, PHOTO_LOGOS_MAX),
    khach: opt(150),
    thuong_hieu: opt(150),
    logo_goc: flag,
  }),
  async run(ctx, args) {
    /** đặt logo gốc sau khi lưu (D211): theo tên thương hiệu họ nói, không nói thì theo tên thư mục */
    const originalOf = args.logo_goc ? clean(args.thuong_hieu) : undefined;
    // bước phân tích đã NHÌN ảnh và liệt kê từng logo: nhiều ảnh, nhiều logo trong một ảnh, logo trong ảnh chụp được vẽ lại sạch
    if (args.logos.length > 0) {
      if (!ctx.seenImages?.length) return { error: "Tham số logos chỉ dùng được khi bước phân tích đã NHÌN ảnh ở chính lượt này. Gọi lại luu_logo KHÔNG kèm logos (kèm thuong_hieu nếu họ nêu tên): hệ thống lưu nguyên ảnh vừa gửi thành một logo." };
      const owner = await photoLogoOwner(ctx, args.khach);
      if ("error" in owner) return owner;
      const found = await photoLogoItems(ctx, args.logos);
      if (!("items" in found)) return found;
      return planSaveLogos(ctx, owner, found.items, found.sentAt, { originalOf });
    }

    // không ai nhìn ảnh (chat riêng với bot, bot thường): lưu NGUYÊN ảnh vừa gửi thành một logo
    if (!ctx.logoMsg?.mediaPath) {
      if (ctx.lostImageAt) return { final: lostImageText(ctx.lostImageAt) };
      return { error: `Chưa có ảnh logo nào để lưu: cuộc chat không có ảnh nào gửi lên trong 24 giờ qua. Nhờ người ra lệnh gửi ảnh logo${ctx.isGroup ? " (kèm tag bot nếu ở trong nhóm)" : ""} rồi nhắn lại.${untaggedImageHint(ctx)}` };
    }
    // ảnh này đã được lưu thành logo khi làm catalog trước đó: không lưu thêm một bản nữa
    const made = await scopedLogoMadeFrom(ctx, ctx.logoMsg.id);
    if (made) return { final: `Dạ, ảnh này em đã lưu thành logo của ${await brandOf(made)} rồi ạ. Khi cần xem logo này trên các chất liệu, anh/chị nhắn "làm catalog" kèm tên thương hiệu.${await markSaved([made], originalOf)}` };
    const folder = folderOf(ctx);
    let customerName: string | null;
    let brandName: string | null;
    let guess = "";
    if (folder) {
      // nhóm có thư mục khách (D171): khách là thư mục này; thương hiệu do người ra lệnh nói, hoặc bot tự đọc từ ảnh và tin nhắn nhóm
      const asked = clean(args.khach);
      if (asked && squash(asked) !== squash(folder.name)) return { error: `${outsideFolder(folder)} Nếu "${asked}" là tên thương hiệu thì đưa vào "thuong_hieu" và bỏ trống "khach".` };
      customerName = folder.name;
      brandName = clean(args.thuong_hieu);
      if (!brandName) {
        brandName = await guessBrand(ctx, ctx.logoMsg.mediaPath);
        if (!brandName) return { final: ASK_BRAND };
        guess = brandGuessNotice(brandName);
      }
    } else {
      customerName = clean(args.khach) ?? groupCustomer(ctx) ?? clean(args.thuong_hieu);
      brandName = clean(args.thuong_hieu) ?? customerName;
      if (!customerName || !brandName) return { error: "Logo này của khách hàng và thương hiệu nào? Hỏi người ra lệnh tên khách và tên thương hiệu rồi gọi lại luu_logo kèm khach, thuong_hieu." };
    }
    const existing = folder ? null : await db.customer.findFirst({ where: { name: customerName }, include: { owner: { select: { name: true } } } });
    if (existing && !canEditCustomer(ctx.user, existing)) return { error: `Khách "${existing.name}" do ${existing.owner.name} phụ trách nên ${ctx.user.name} không thêm logo vào được. Báo người ra lệnh nhờ ${existing.owner.name} hoặc quản trị viên làm.` };
    const owner: PhotoLogoOwner = { folder, customerName, customerId: folder?.customerId ?? existing?.id ?? null };
    const item: PhotoLogoItem = { imageMessageId: ctx.logoMsg.id, brandName, describe: "", ignore: "", region: null, badge: false, clean: true, unseen: true };
    return planSaveLogos(ctx, owner, [item], new Map([[ctx.logoMsg.id, ctx.logoMsg.createdAt ?? new Date()]]), {
      notice: guess,
      // câu hỏi xác nhận (khi ảnh gửi đã lâu) ghi rõ giờ gửi của tấm ảnh sẽ lưu (D158)
      summary: `Em sẽ lưu ảnh ${imageWhen(ctx.logoMsg.createdAt)} làm logo "${brandName}" ${saveTarget(customerName, !!folder)}. Em không tạo catalog.`,
      originalOf,
    });
  },
};

type SaveLogoResult = { item: PhotoLogoItem; logoId: string; png: Buffer | null } | { item: PhotoLogoItem; why: string };

/**
 * Lưu từng logo của việc "lưu logo" (D209), vài logo cùng lúc. Không ném lỗi: logo nào hỏng thì thành một dòng kèm lý do viết cho
 * người ra lệnh (không có dấu chấm cuối), các logo khác vẫn lưu tiếp.
 */
async function saveLogoItems(ctx: ToolCtx, items: PhotoLogoItem[], customer: { id: string }): Promise<SaveLogoResult[]> {
  const failed = async (item: PhotoLogoItem, why: string, detail: string): Promise<SaveLogoResult> => {
    await logIssue({ kind: "TASK_FAILED", chatId: ctx.chat.chatId, isGroup: ctx.isGroup, chatName: ctx.groupName, staffName: ctx.user.name, detail: `Lưu logo "${item.brandName}": ${detail}` });
    return { item, why };
  };
  const results = await mapLimit(items, PHOTO_LOGOS_PARALLEL, async (item): Promise<SaveLogoResult> => {
    try {
      const saved = await savePhotoLogo(ctx, item, customer);
      if (saved.ok) return { item, logoId: saved.logoId, png: saved.png };
      if (saved.why === "no_photo") return await failed(item, "em không còn thấy ảnh của logo này, anh/chị gửi lại ảnh giúp em", saved.detail);
      return await failed(item, "em chưa tách được logo này khỏi ảnh chụp, anh/chị chụp lại riêng logo đó, thẳng góc, trên nền trơn rồi gửi giúp em", saved.detail);
    } catch (e) {
      console.error(`Zalo agent: lưu logo "${item.brandName}" lỗi:`, e);
      const detail = e instanceof Error ? e.message : String(e);
      if (e instanceof LogoError && e.userFault) return failed(item, `ảnh này em không dùng làm logo được (${e.message.replace(/[.\s]+$/, "")})`, detail);
      return failed(item, "em gặp lỗi khi lưu, anh/chị nhắn lại sau ít phút giúp em", detail);
    } finally {
      savingMap().delete(savingKey(ctx.chat.chatId, item));
    }
  });
  // nhớ các logo vừa lưu: họ nói trợ lý đặt sai tên thì sua_thuong_hieu sửa đúng logo này
  const logos = results.flatMap((r) => ("logoId" in r ? [{ id: r.logoId, name: r.item.brandName }] : []));
  if (logos.length > 0) savedBatches().set(ctx.chat.chatId, { at: Date.now(), logos });
  return results;
}

/** Kết quả lưu từng logo, tách thành hai danh sách cho lời báo (savedLogosText). */
function saveLogoLines(results: readonly SaveLogoResult[]) {
  return {
    saved: results.flatMap((r) => ("logoId" in r ? [{ name: r.item.brandName, redrawn: !!r.png }] : [])),
    failed: results.flatMap((r) => ("why" in r ? [{ name: r.item.brandName, why: r.why }] : [])),
  };
}

/**
 * Chạy nền việc "lưu logo" (D209) khi có logo phải vẽ lại: lưu từng logo, rồi báo MỘT tin gồm danh sách đã lưu và các logo chưa lưu
 * được, kèm ảnh các logo vừa vẽ lại để người ra lệnh kiểm (mỗi ảnh mang nhãn tên logo của nó). Không bao giờ ném lỗi.
 */
async function runSaveLogos(ctx: ToolCtx, items: PhotoLogoItem[], customer: { id: string }, into: string, originalOf?: string | null): Promise<void> {
  const chatId = ctx.chat.chatId;
  const tag = ctx.asker ? { mention: { uid: ctx.asker.uid, name: ctx.asker.name } } : { mentionUserId: ctx.user.id };
  try {
    const results = await saveLogoItems(ctx, items, customer);
    // mọi logo lấy từ cùng một tấm ảnh thì tin báo trả lời (trích dẫn) đúng ảnh đó
    const photos = new Set(items.map((it) => it.imageMessageId));
    await reportSavedLogos({
      chatId,
      isGroup: ctx.isGroup,
      staffName: ctx.user.name,
      text: `${savedLogosText({ ...saveLogoLines(results), into, background: true })}${await markSaved(results.flatMap((r) => ("logoId" in r ? [r.logoId] : [])), originalOf)}`,
      tag,
      quoteMessageId: photos.size === 1 ? items[0].imageMessageId : null,
      photos: results.flatMap((r) => ("logoId" in r && r.png ? [{ id: r.logoId, brandName: r.item.brandName, image: r.png }] : [])),
    });
  } catch (e) {
    console.error("Zalo agent: lưu logo lỗi:", e);
    await sayToChat(chatId, "Dạ, em gặp lỗi khi lưu logo. Anh/chị thử nhắn lại sau ít phút giúp em ạ.", undefined, tag).catch(() => {});
  } finally {
    for (const it of items) savingMap().delete(savingKey(chatId, it));
  }
}

/* ---------- Đặt logo gốc của thương hiệu (D211) ---------- */

type OriginalArgs = { logo?: string; thuong_hieu?: string; bo?: boolean };

const ASK_ORIGINAL = 'Anh/chị muốn đặt logo nào làm logo gốc ạ? Trả lời (reply) vào ảnh logo đó, hoặc gửi ảnh logo kèm lời nhắn "đây là logo gốc của <tên thương hiệu>" giúp em.';

/** Các logo đã lưu từ đúng tấm ảnh này: khi làm catalog, hoặc bằng lệnh lưu logo (một ảnh chụp có thể chứa nhiều logo). */
async function logosOfImage(ctx: ToolCtx, imageMessageId: string): Promise<{ id: string; name: string }[]> {
  const all = [...(savedBatches().get(ctx.chat.chatId)?.logos ?? []), ...(await folderLogos(ctx)).map((l) => ({ id: l.id, name: l.brandName }))];
  const saved = [...new Map(all.filter((l) => logoPhotoOf(ctx.chat.chatId, l.id) === imageMessageId).map((l) => [l.id, l])).values()];
  if (saved.length > 0) return saved;
  const made = await scopedLogoMadeFrom(ctx, imageMessageId);
  return made ? [{ id: made, name: "" }] : [];
}

/**
 * Logo của tấm ảnh người ra lệnh đang chỉ vào: đã lưu thì lấy, chưa thì lưu ảnh đó thành logo của thương hiệu `brand` (bỏ trống:
 * nhóm có thư mục khách thì đọc tên từ ảnh). Trả id logo, hoặc câu trả lời khi chưa làm được.
 */
async function logoFromPointedImage(ctx: ToolCtx, imageMessageId: string, brand: string | null): Promise<string | ToolOutcome> {
  const known = await logosOfImage(ctx, imageMessageId);
  const named = brand ? known.filter((l) => squash(l.name) === squash(brand)) : [];
  if (known.length === 1 || named.length === 1) return (named[0] ?? known[0]).id;
  if (known.length > 1) return { final: `Dạ, ảnh đó có ${known.length} logo em đã lưu (${known.map((l) => `"${l.name}"`).join(", ")}). Anh/chị nói tên logo cần đặt làm logo gốc giúp em.` };

  const folder = folderOf(ctx);
  let customer: { id: string; name: string } | null = folder ? { id: folder.customerId, name: folder.name } : null;
  if (!customer) {
    const who = brand ? await customerByName(ctx, brand) : null;
    if (!who || "error" in who) return { error: "Ảnh này chưa được lưu thành logo và chưa biết của khách nào. Hỏi người ra lệnh tên khách và thương hiệu, gọi luu_logo kèm khach, thuong_hieu, logo_goc = true." };
    customer = { id: who.customer.id, name: who.customer.name };
  }
  const msg = await db.zaloMessage.findUnique({ where: { id: imageMessageId }, select: { mediaPath: true } });
  const name = brand ?? (await guessBrand(ctx, msg?.mediaPath));
  if (!name) return { final: ASK_BRAND };
  const made = await logoFromChatImage(ctx, { imageMessageId, customerName: customer.name, brandName: name, customerId: customer.id });
  if (typeof made === "string") return { final: made };
  rememberLogoPhoto(ctx.chat.chatId, made.logoId, imageMessageId);
  return made.logoId;
}

/** Logo người ra lệnh muốn đặt làm logo gốc: id, hoặc câu trả lời khi chưa xác định được. */
async function originalTarget(ctx: ToolCtx, wanted: string | null, brand: string | null): Promise<string | ToolOutcome> {
  const said = userWords(ctx)?.[0] ?? "";
  const byName = async (name: string) => {
    const l = await resolveLogo(ctx, name, { asIs: true });
    return "error" in l ? l : l.id;
  };
  if (wanted && looksLikeCode(wanted)) return byName(wanted);
  // ảnh họ đang chỉ vào: reply vào, gửi kèm chính lời nhắn này, hoặc vừa gửi và gọi nó là "logo này"
  const quoted = clean(ctx.quotedBrand);
  if (quoted) return byName(quoted); // reply vào ảnh KẾT QUẢ của trợ lý: logo của ảnh đó, không lưu tấm kết quả thành logo
  const attached = ctx.logoMsg && (ctx.logoMsg.id === ctx.messageId || (!!ctx.logoMsg.createdAt && !isStaleImage(ctx.logoMsg.createdAt) && pointsAtSentImage(said))) ? ctx.logoMsg : null;
  const image = ctx.pinnedImage ?? attached;
  if (image) return logoFromPointedImage(ctx, image.id, brand);
  if (wanted) return byName(wanted);
  // logo bot đang làm trong cuộc chat, khi họ không nêu thương hiệu nào khác
  const last = await latestTask(ctx.chat.chatId);
  if (last?.logoId && Date.now() - last.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS && (await inFolder(ctx, last.logoId))) {
    const row = await db.logo.findUnique({ where: { id: last.logoId }, select: { brand: { select: { name: true } } } });
    if (row && (!brand || originalKey(`${row.brand.name} `).startsWith(originalKey(brand)))) return last.logoId;
  }
  return brand ? byName(brand) : { final: ASK_ORIGINAL };
}

const datLogoGoc: ToolDef<OriginalArgs> = {
  name: "dat_logo_goc",
  usage: "logo: mã L hoặc tên logo, thuong_hieu: tên thương hiệu, bo: true = bỏ đánh dấu",
  description:
    'Đánh dấu LOGO GỐC của một thương hiệu trong thư mục khách ("đây là logo gốc của Gió", "đặt logo này làm logo gốc", "logo gốc của Gió Coffee là bản chữ ký", "lấy ảnh này làm logo gốc cho Gió"). Từ đó lệnh nói tới thương hiệu ấy tự dùng logo này, không hỏi lại chọn biến thể. logo = mã L hoặc tên logo họ chỉ ("Gió Coffee chữ ký"); họ reply vào ảnh hay gửi ảnh logo kèm lời nhắn thì bỏ trống. thuong_hieu = tên thương hiệu họ nói (bỏ trống = đọc từ tên logo). bo = true khi họ bảo BỎ logo gốc. Ảnh CHỤP có logo phải cắt và vẽ lại thì dùng luu_logo kèm logo_goc = true. Lệnh tự trả lời.',
  schema: z.object({ logo: opt(NAME_ARG_MAX), thuong_hieu: opt(150), bo: flag }),
  async run(ctx, args) {
    const brand = clean(args.thuong_hieu);
    const wanted = clean(args.logo);
    let logoId: string;
    if (args.bo) {
      // bỏ đánh dấu: tìm logo gốc theo tên họ nói; không nói thì logo gốc duy nhất của thư mục
      const name = wanted ?? brand;
      if (name) {
        const l = await resolveLogo(ctx, name, { asIs: true });
        if ("error" in l) return l;
        logoId = l.id;
      } else {
        const originals = (await folderLogos(ctx)).filter((l) => l.originalOfBrand);
        if (originals.length !== 1) return originals.length === 0 ? { final: "Dạ, em chưa thấy logo gốc nào để bỏ ạ." } : { error: `Đang có ${originals.length} logo gốc: ${originals.map((l) => `"${l.originalOfBrand}"`).join(", ")}. Hỏi người ra lệnh bỏ của thương hiệu nào rồi gọi lại kèm thuong_hieu.` };
        logoId = originals[0].id;
      }
    } else {
      const target = await originalTarget(ctx, wanted, brand);
      if (typeof target !== "string") return target;
      logoId = target;
    }
    const found = await logoWithFamily(logoId);
    const row = await db.logo.findUnique({ where: { id: logoId }, select: { brand: { select: { customer: { select: { name: true, ownerId: true, createdById: true, owner: { select: { name: true } } } } } } } });
    if (!found || !row) return { error: "Logo này không còn trong hệ thống." };
    const { customer } = row.brand;
    if (!canEditCustomer(ctx.user, customer)) return { error: `Khách "${customer.name}" do ${customer.owner.name} phụ trách nên ${ctx.user.name} không sửa được. Báo người ra lệnh nhờ ${customer.owner.name} hoặc quản trị viên làm.` };
    if (args.bo) {
      const original = originalFor(found.row, found.logos);
      const removed = original ? await clearOriginalLogo(original.id) : null;
      return { final: removed ? `Dạ em đã bỏ đánh dấu logo gốc của thương hiệu "${removed}" ạ. Logo vẫn còn trong thư mục khách.` : "Dạ, thương hiệu này chưa đặt logo gốc nên em không có gì để bỏ ạ." };
    }
    const set = await setOriginalLogo(logoId, brand);
    if (!set.ok) return { final: set.error };
    ref(ctx, "L", logoId, `logo gốc ${set.name}`);
    return { final: originalSetText(set) };
  },
};

/** Từ lúc gửi tấm ảnh này, người ra lệnh (và người đang cùng ra lệnh) đã nhắn gì khác vào cuộc chat chưa, không kể tin đang xử lý. */
async function saidSince(ctx: ToolCtx, image: { createdAt?: Date }): Promise<boolean> {
  if (!image.createdAt) return true;
  const other = await db.zaloMessage.findFirst({
    where: { contactId: ctx.chat.id, direction: "IN", createdAt: { gt: image.createdAt }, ...askerImageFilter(ctx.chat, ctx.staff), ...(ctx.messageId ? { id: { not: ctx.messageId } } : {}) },
    select: { id: true },
  });
  return !!other;
}

type NewLogoHome = { customerId: string; customerName: string; brandName: string };

/**
 * D228. AI nêu một logo ĐÃ CÓ trong khi người ra lệnh có tấm ảnh chưa lưu thành logo: làm theo tấm ảnh (`into` = khách và thương hiệu
 * để lưu ảnh thành logo mới, đúng thương hiệu vừa nêu) hay làm logo đã lưu. `unsure` = có ảnh vừa gửi mà bot vẫn làm logo đã lưu dù
 * họ không nói rõ: lời nhận việc nói ra điều đó, để họ thấy ngay nếu bot hiểu sai.
 */
async function sentImageOrSaved(ctx: ToolCtx, logoArg: string, home: () => Promise<NewLogoHome | null>): Promise<{ into: NewLogoHome } | { into: null; unsure: boolean }> {
  const saved = (unsure = false) => ({ into: null, unsure });
  const img = ctx.logoMsg;
  const said = userWords(ctx)?.[0];
  // reply vào ảnh KẾT QUẢ của trợ lý là đang nói về logo của ảnh đó, không phải ảnh mới
  if (!img?.mediaPath || said === undefined || clean(ctx.quotedBrand)) return saved();
  if (await logoMadeFrom(img.id)) return saved(); // tấm ảnh này đã được lưu thành logo từ trước
  const attached = img.id === ctx.messageId || img.id === ctx.pinnedImage?.id;
  const fresh = !!img.createdAt && !isStaleImage(img.createdAt);
  const called = saysSentImageIsLogo(said);
  if (!attached && !fresh && !called) return saved();
  // bước phân tích đã nhìn ảnh và thấy không phải logo (ảnh sản phẩm, ảnh mẫu): không lưu nó làm logo
  const kind = ctx.seenKinds?.[img.id];
  if (kind && kind !== "LOGO" && !called) return saved();
  const adjacent = fresh && !attached && !(await saidSince(ctx, img));
  if (!sentImageWins(said, logoArg, { attached, fresh, adjacent })) return saved(!wantsSavedLogo(said, logoArg));
  const into = await home();
  return into ? { into } : saved();
}

/** Khách và thương hiệu của một logo đã có: nơi lưu logo mới cùng thương hiệu. `brandArg` = tên thương hiệu lệnh nêu riêng. */
async function homeOfLogo(picked: LogoPick, brandArg: string | null): Promise<NewLogoHome | null> {
  const row = await db.logo.findUnique({ where: { id: picked.id }, select: { brand: { select: { customer: { select: { id: true, name: true } } } } } });
  return row ? { customerId: row.brand.customer.id, customerName: row.brand.customer.name, brandName: brandArg ?? picked.brandName } : null;
}

const taoCatalog: ToolDef<CatalogArgs> = {
  name: "tao_catalog",
  usage: "logo: mã L hoặc tên thương hiệu, logos[mã L hoặc tên: NHIỀU logo đã có, mỗi logo một catalog], khach: tên, thuong_hieu: tên, kieu, trang_mau[tên], rong_cm, cao_cm, dai_cm",
  description: "Tạo catalog (đặt logo lên các mẫu chất liệu). Có logo thì dùng logo đó; họ muốn làm cho NHIỀU logo đã có (\"làm cả hai\", \"làm hết các logo\") thì đưa đủ tên vào logos, không làm riêng một logo; bỏ trống logo = lấy ảnh vừa gửi làm logo MỚI, kèm khach và thuong_hieu (trong nhóm, khach bỏ trống = tên nhóm; nhóm có thư mục khách thì bỏ trống cả logo, khach, thuong_hieu: hệ thống tự dùng ảnh vừa gửi hoặc logo của thư mục và tự đặt tên thương hiệu). Họ VỪA GỬI ảnh rồi nói \"mã này\", \"mẫu này\", \"logo này\", \"cái trên\" là chỉ LOGO trong ảnh đó (không phải mã chất liệu, đừng hỏi lại mã): đó là logo MỚI kể cả khi thương hiệu họ nêu đã có logo khác, bỏ trống logo và đưa tên thương hiệu vào thuong_hieu. kieu: \"tat_ca\" (mặc định: TOÀN BỘ chất liệu của xưởng, dùng cả khi họ nói \"làm catalog\", \"các loại decal / chất liệu mà tôi có\" hay không nói gì về chất liệu) | \"ai_chon\" (CHỈ khi họ nhờ chọn giúp chất liệu hợp logo: \"AI chọn\", \"chọn giúp vài chất liệu phù hợp\") | \"bo_mac_dinh\" | \"trang_mau\".",
  schema: z.object({
    logo: text(NAME_ARG_MAX).optional(),
    logos: list(text(NAME_ARG_MAX), MANY_LOGOS_MAX),
    khach: text(150).optional(),
    thuong_hieu: text(150).optional(),
    kieu: z.enum(["ai_chon", "bo_mac_dinh", "trang_mau", "tat_ca"]).optional(),
    trang_mau: list(text(100), 10),
    rong_cm: sizeCm,
    cao_cm: sizeCm,
    dai_cm: sizeCm,
  }),
  async run(ctx, args) {
    const choice = await catalogChoice(args);
    if ("error" in choice) return choice;
    const { kieu, mode, sheetIds, what, tasks } = choice;
    const size = sizeOf(args);
    const execFor = (logoId: string): PlanExec => (mode === "ai" ? { kind: "catalog_ai", logoId, ...size } : mode === "all" ? { kind: "catalog_all", logoId, ...size } : { kind: "catalog_sheets", logoId, sheetIds, ...size });

    // NHIỀU logo đã có trong một lệnh (D208): mỗi logo một catalog, một album; cả lệnh kiểm hạn mức và báo nhận việc một lần
    const many = distinctLogoArgs([...(args.logo ? [args.logo] : []), ...args.logos]);
    if (many.length > 1) {
      return planForEach(ctx, many, async (sub, name) => {
        const l = await resolveLogo(sub, name, { asIs: true }); // họ kể ra nhiều logo: mỗi logo một catalog, không gộp về logo gốc
        if ("error" in l) return { error: l.error };
        const brand = await brandOf(l.id);
        return planOrRun(sub, { exec: execFor(l.id), tasks, summary: `Catalog cho ${brand}: ${await catalogWhat(await logoFile(l.id), what, size.size)}` }, { inferred: false, label: brand });
      });
    }
    if (!args.logo && many.length === 1) args = { ...args, logo: many[0] };

    // nhóm có thư mục khách (D171): lệnh không nêu logo thì dùng logo có sẵn của thư mục, trừ khi có ảnh logo mới để lưu
    const folderLogo = args.logo ? null : await folderKnownLogo(ctx, clean(args.thuong_hieu));
    if (folderLogo && "error" in folderLogo) return folderLogo;
    const logoArg = args.logo ?? folderLogo?.code;
    /** ảnh vừa gửi là logo MỚI của một thương hiệu đã có logo (D228): lưu vào đúng khách và thương hiệu đó */
    let into: NewLogoHome | null = null;
    if (logoArg) {
      const l = await resolveLogo(ctx, logoArg, { asIs: !args.logo }); // logo của thư mục đã chọn đúng ở trên
      // AI nêu logo đã có, nhưng tấm ảnh người ra lệnh vừa gửi mới là logo họ muốn làm (D228)
      const named = clean(args.logo, NAME_ARG_MAX);
      const brandArg = clean(args.thuong_hieu);
      const f = folderOf(ctx);
      const which = !named
        ? { into: null, unsure: false }
        : await sentImageOrSaved(ctx, named, async () => {
            if (!("error" in l)) return homeOfLogo(l, brandArg);
            // tên đó đang có NHIỀU logo trong thư mục: tấm ảnh mới vào đúng thư mục, dưới tên thương hiệu họ nêu, khỏi hỏi "làm logo nào"
            return f && !l.notFound && !looksLikeCode(named) ? { customerId: f.customerId, customerName: f.name, brandName: brandArg ?? named } : null;
          });
      if (which.into) into = which.into;
      else if ("error" in l) {
        // không có thương hiệu tên đó mà cuộc chat cũng không có ảnh nào: nói thẳng với người ra lệnh, khỏi để AI diễn đạt lại (D151)
        if (!ctx.logoMsg && l.notFound) return { final: ctx.lostImageAt ? lostImageText(ctx.lostImageAt) : noLogoAnywhere(ctx, logoArg) };
        return ctx.logoMsg ? { error: `${l.error} Nếu đây là logo MỚI (ảnh vừa gửi trong cuộc chat) thì bỏ trống "logo", đưa "khach" và "thuong_hieu".` } : l;
      } else {
        const notice = which.unsure ? `Em làm theo ${l.label} đã lưu, không phải ảnh vừa gửi.` : undefined;
        return planOrRun(ctx, { exec: execFor(l.id), tasks, summary: `Em sẽ tạo catalog cho ${l.label}: ${await catalogWhat(await logoFile(l.id), what, size.size)}` }, { inferred: false, notice });
      }
    }

    // logo mới: lấy ảnh vừa gửi trong cuộc chat
    if (!ctx.logoMsg?.mediaPath && ctx.lostImageAt) return { final: lostImageText(ctx.lostImageAt) };
    // thiếu ảnh hoặc thiếu tên thì đưa luôn tin mẫu để chép (D161); chọn trang mẫu theo tên thì tin mẫu không diễn đạt được
    const head = kieu === "tat_ca" ? "toàn bộ chất liệu" : kieu === "bo_mac_dinh" ? "bộ mặc định" : "AI chọn";
    if (!ctx.logoMsg?.mediaPath) {
      if (kieu !== "trang_mau" && !clean(args.khach) && !clean(args.thuong_hieu)) {
        const lead = `Em chưa nhận được ảnh logo nào${ctx.isGroup ? " (trong nhóm em chỉ thấy ảnh có tag em)" : ""}.`;
        return sendTemplate(ctx, catalogTemplate({ isGroup: ctx.isGroup, lead }, head));
      }
      return { error: `Chưa có logo: cuộc chat không có ảnh nào gửi lên trong 24 giờ qua. Nhờ người ra lệnh gửi ảnh logo (kèm tag bot nếu ở trong nhóm), hoặc tìm khách có sẵn bằng tim_khach rồi đưa mã L….${untaggedImageHint(ctx)}` };
    }
    const folder = folderOf(ctx);
    let customerName: string | null;
    let brandName: string | null;
    let brandGuess = false;
    if (into) {
      customerName = into.customerName;
      brandName = into.brandName;
    } else if (folder) {
      // nhóm có thư mục khách (D171): khách là thư mục này; thương hiệu do người ra lệnh nói, hoặc bot tự đọc từ ảnh và tin nhắn nhóm
      const asked = clean(args.khach);
      if (asked && squash(asked) !== squash(folder.name)) return { error: `${outsideFolder(folder)} Nếu "${asked}" là tên thương hiệu thì đưa vào "thuong_hieu" và bỏ trống "khach".` };
      customerName = folder.name;
      brandName = clean(args.thuong_hieu);
      if (!brandName) {
        brandName = await guessBrand(ctx, ctx.logoMsg.mediaPath);
        if (!brandName) return { final: ASK_BRAND };
        brandGuess = true;
      }
    } else {
      customerName = clean(args.khach) ?? groupCustomer(ctx) ?? clean(args.thuong_hieu);
      brandName = clean(args.thuong_hieu) ?? customerName;
      if (!customerName || !brandName) {
        if (kieu === "trang_mau") return { error: "Logo mới này của khách hàng và thương hiệu nào? Hỏi người ra lệnh tên khách và tên thương hiệu rồi gọi lại tao_catalog kèm khach, thuong_hieu." };
        return sendTemplate(ctx, catalogTemplate({ isGroup: ctx.isGroup, hasImage: true, lead: "Logo này của khách hàng và thương hiệu nào ạ?" }, head));
      }
    }
    const owner = { owner: { select: { name: true } } };
    const existing = into ? await db.customer.findUnique({ where: { id: into.customerId }, include: owner }) : folder ? null : await db.customer.findFirst({ where: { name: customerName }, include: owner });
    if (existing && !canEditCustomer(ctx.user, existing)) return { error: `Khách "${existing.name}" do ${existing.owner.name} phụ trách nên ${ctx.user.name} không thêm logo vào được. Báo người ra lệnh nhờ ${existing.owner.name} hoặc quản trị viên làm.` };
    if (await db.zaloBotTask.findFirst({ where: { ...tasksOf(ctx.chat.chatId), kind: "CATALOG", status: "RUNNING", imageMessageId: ctx.logoMsg.id }, select: { id: true } })) {
      return { final: "Em đang làm catalog cho logo này rồi ạ, xong em gửi ngay." };
    }
    // thương hiệu này đã có logo: nói rõ là bot lấy tấm ảnh, để họ thấy ngay nếu ý họ là logo đã lưu (D228)
    const guess = brandGuess ? brandGuessNotice(brandName) : into ? `Em lấy ảnh ${imageWhen(ctx.logoMsg.createdAt)} làm logo mới của "${brandName}" (logo đã lưu trước đó vẫn còn).` : "";
    // logo chưa lưu: tính thử cỡ ngay trên ảnh vừa gửi
    const whatText = await catalogWhat({ normalizedPath: ctx.logoMsg.mediaPath, isBadge: false }, what, size.size);
    return planOrRun(
      ctx,
      {
        exec: { kind: "catalog_new_logo", imageMessageId: ctx.logoMsg.id, customerName, brandName, ...(into ? { customerId: into.customerId } : folder ? { customerId: folder.customerId } : {}), mode, sheetIds, ...size },
        tasks,
        summary: `${guess ? `${guess} ` : ""}Em sẽ lưu ảnh ${imageWhen(ctx.logoMsg.createdAt)} làm logo của "${brandName}" (khách ${customerName}) rồi tạo catalog: ${whatText}`,
      },
      // ảnh gửi từ lâu thì chắc gì là ảnh họ đang nói tới: hỏi lại, câu hỏi ghi rõ giờ gửi (D158)
      { inferred: false, oldImage: !!ctx.logoMsg.createdAt && isStaleImage(ctx.logoMsg.createdAt), notice: guess || undefined },
    );
  },
};

type PickArgs = DesignWants & { chon: { anh?: number | null; o: number[] }[]; logo?: string; logos: string[]; ma: string[] };

const taoThietKeTuCatalog: ToolDef<PickArgs> = {
  name: "tao_thiet_ke_tu_catalog",
  usage: "chon*[{\"anh\",\"o\"[]}], logo: tên logo của catalog (chỉ khi vừa có catalog của nhiều logo), logos[tên: làm cùng các số mẫu đó cho NHIỀU catalog, khi họ nói \"cả hai\", \"tất cả các logo\"], ma[mã chất liệu], san_pham, y_tuong, so_kieu=4, cach, anh_mau, so_phuong_an=2, ghi_chu",
  description: `Thiết kế từ các mẫu chọn trên catalog gần nhất của cuộc chat, theo số in trên ảnh. Catalog đánh số mẫu liên tục qua mọi ảnh: "số 14", "mẫu 14", "ảnh 14", "số 3 và 14" đều là số mẫu → chon = [{"anh":null,"o":[14]}] hoặc [{"anh":null,"o":[3,14]}], không cần biết ảnh nào. Chỉ khi họ nói cả ảnh lẫn số ("ảnh 2 số 3, 5 và ảnh 4 số 1") thì chon = [{"anh":2,"o":[3,5]},{"anh":4,"o":[1]}]. ${DESIGN_HINT}`,
  schema: z.object({
    chon: list(z.object({ anh: z.coerce.number().int().nullish(), o: list(z.coerce.number().int(), 30) }), 20),
    logo: text(NAME_ARG_MAX).optional(),
    logos: list(text(NAME_ARG_MAX), MANY_LOGOS_MAX),
    ma: list(text(60), 20),
    san_pham: text(200).optional(),
    y_tuong: flag,
    so_phuong_an: variantsArg,
    so_kieu: stylesArg,
    cach: opt(40),
    anh_mau: flag,
    ghi_chu: text(1000).optional(),
  }),
  async run(ctx, args) {
    // cùng các số mẫu cho catalog của NHIỀU logo (D208): lập từng catalog như một lệnh riêng rồi gộp thành một việc
    const many = distinctLogoArgs([...(args.logo ? [args.logo] : []), ...args.logos]);
    if (many.length > 1) return planForEach(ctx, many, (sub, name) => taoThietKeTuCatalog.run(sub, { ...args, logo: name, logos: [] }));
    if (!args.logo && many.length === 1) args = { ...args, logo: many[0] };
    const found = await catalogForPick(ctx, args.logo);
    if (!found) return { error: "Cuộc chat này chưa có catalog nào do bot làm. Muốn thiết kế cho logo đã có thì dùng tao_thiet_ke (kèm mã chất liệu) hoặc tao_theo_lich_su; chưa có gì thì làm catalog trước." };
    if ("error" in found) return found;
    const last = found.task;
    const images = await catalogImagesOf(last.sessionId);
    if (images.length === 0) return { final: last.status === "RUNNING" ? "Catalog gần nhất còn đang tạo, xong em gửi rồi anh/chị chọn mẫu nhé." : "Catalog gần nhất chưa có ảnh nào tạo xong để chọn ạ." };
    const picked = resolvePicks(images, args.chon.map((c) => ({ image: c.anh ?? null, cells: c.o })), args.ma);
    if (!picked.ok) return { final: picked.error };
    const materialIds = picked.materials.map((m) => m.materialId);
    // ảnh catalog chỉ in số (D155): nói lại số đó là mã gì, tên gì để người ra lệnh biết bot hiểu đúng mẫu
    const labels = picked.materials.map(sampleLabel);
    if (designModeOf(args) === "stylize") {
      const way = await stylizeWay(ctx, args);
      if ("final" in way) return way;
      const shape = stylizeShape(args.so_kieu, materialIds.length);
      return planOrRun(
        ctx,
        {
          exec: { kind: "design_catalog", parentSessionId: last.sessionId, materialIds, productType: "", variants: 1, note: stylizeNote(args), stylize: shape.count, ...wayExec(way), labels },
          tasks: shape.images,
          summary: `Em sẽ cách điệu logo${found.brandName ? ` "${found.brandName}"` : ""} trên ${picked.materials.length} chất liệu: ${labels.join("; ")}. Em làm ${shape.text}${wayText(way.way, way.refs.length)}.`,
        },
        { inferred: false, label: found.brandName || undefined, notice: shape.notice },
      );
    }
    const parent = await db.consultSession.findUnique({ where: { id: last.sessionId }, select: { logo: { select: { brand: { select: { name: true } } } } } });
    const ideas = await ideaPlanFor(args, materialIds, parent?.logo.brand.name ?? null);
    if (ideas && "final" in ideas) return ideas;
    const variants = ideas?.variants ?? args.so_phuong_an ?? DEFAULT_VARIANTS;
    const tasks = picked.materials.length * variants;
    const productType = ideas?.productType ?? args.san_pham!.trim();
    return planOrRun(
      ctx,
      {
        exec: { kind: "design_catalog", parentSessionId: last.sessionId, materialIds, productType, variants, note: clean(args.ghi_chu, 1000) ?? "", labels, ...(ideas ? { productIdeas: ideas.productIdeas } : {}) },
        tasks,
        summary: ideas
          ? `Em gợi ý sản phẩm hợp với từng chất liệu, mỗi sản phẩm một ảnh (${tasks} ảnh):\n${ideas.lines.map((x) => `• ${x}`).join("\n")}`
          : `Em sẽ thiết kế ${productType}${found.brandName ? ` cho logo "${found.brandName}"` : ""} từ ${picked.materials.length} chất liệu (${labels.join("; ")}), mỗi chất liệu ${variants} phương án.`,
      },
      { inferred: false, label: found.brandName || undefined, notice: args.anh_mau ? PRODUCT_IGNORES_SAMPLE : undefined },
    );
  },
};

/* ---------- Chạy một kế hoạch đã chốt ---------- */

async function startTask(ctx: ToolCtx, kind: "CATALOG" | "DESIGN", sessionId: string, extra: { logoId: string | null; imageMessageId?: string | null; resend?: boolean }) {
  // nhờ gửi vào nhóm (D151): ảnh tới nhóm đó, còn cuộc chat đã ra lệnh được báo lại khi xong (notifyChatId)
  const to = ctx.target ? { chatId: ctx.target.chatId, chatType: "GROUP", notifyChatId: ctx.chat.chatId } : { chatId: ctx.chat.chatId, chatType: ctx.isGroup ? "GROUP" : "PRIVATE", notifyChatId: null };
  const task = await db.zaloBotTask.create({
    data: {
      ...to,
      kind,
      sessionId,
      userId: ctx.user.id,
      logoId: extra.logoId,
      imageMessageId: extra.imageMessageId ?? null,
      resend: extra.resend ?? false,
      // người ra lệnh thật trong nhóm (D199): tin báo việc xong gắn @ đúng người này; người chưa ghép nối thì tính vào hạn mức của nhóm
      ...(ctx.asker ? { askerUid: ctx.asker.uid.slice(0, 100), askerName: ctx.asker.name.slice(0, 150), askerGuest: ctx.asker.guest } : {}),
    },
  });
  // việc làm cho một logo lưu từ ảnh gửi trong chính nhóm này: tin báo xong trả lời (trích dẫn) đúng tấm ảnh gốc của logo đó (D202,
  // D208), để album nào của logo nào nhìn là biết. Kết quả gửi sang nhóm khác thì không trích dẫn được.
  if (!ctx.target && extra.logoId) {
    const photo = logoPhotoOf(ctx.chat.chatId, extra.logoId) ?? (await sourcePhotoOf(ctx.chat.chatId, extra.logoId).catch(() => null));
    if (photo) linkTaskPhoto(task.id, photo);
  }
  startTaskWatch(task.id);
  return task;
}

/** Tin ảnh mà logo này được lưu từ đó trong cuộc chat (việc catalog đầu tiên của logo ghi lại ở cột imageMessageId); null = không có. */
async function sourcePhotoOf(chatId: string, logoId: string): Promise<string | null> {
  const first = await db.zaloBotTask.findFirst({ where: { chatId, logoId, kind: "CATALOG", imageMessageId: { not: null } }, orderBy: { createdAt: "desc" }, select: { imageMessageId: true } });
  return first?.imageMessageId ?? null;
}

/**
 * Logo bot đã tạo từ đúng tấm ảnh này. Chỉ việc làm catalog ghi lại ảnh LOGO; việc loại khác ghi ảnh mẫu hay ảnh sản phẩm
 * kèm mã logo, đọc nhầm sang là lấy tấm mẫu của lần trước làm logo (D163).
 */
async function logoMadeFrom(imageMessageId: string): Promise<string | null> {
  const task = await db.zaloBotTask.findFirst({ where: { imageMessageId, kind: "CATALOG", logoId: { not: null } }, orderBy: { createdAt: "desc" }, select: { logoId: true } });
  if (!task?.logoId) return null;
  return (await db.logo.findUnique({ where: { id: task.logoId }, select: { id: true } })) ? task.logoId : null;
}

/**
 * Lưu một ảnh gửi trong cuộc chat thành logo MỚI: tạo khách và thương hiệu nếu chưa có, dùng lại logo nếu một lệnh trước đã
 * tạo từ đúng ảnh này cho đúng thương hiệu này. Trả về câu báo người ra lệnh (chuỗi) khi không làm được.
 */
async function logoFromChatImage(
  ctx: ToolCtx,
  input: { imageMessageId: string; customerName: string; brandName: string; customerId?: string },
): Promise<{ logoId: string; brand: { id: string; name: string }; customer: { id: string; name: string } } | string> {
  const { user } = ctx;
  const msg = await db.zaloMessage.findUnique({ where: { id: input.imageMessageId }, select: { mediaPath: true } });
  if (!msg?.mediaPath) return "Em không còn thấy ảnh logo vừa gửi. Anh/chị gửi lại ảnh logo giúp em.";
  // nhóm có thư mục khách (D171): dùng đúng khách đó (theo mã, không theo tên: tên có thể vừa được đổi theo nhóm)
  let customer = input.customerId ? await db.customer.findUnique({ where: { id: input.customerId } }) : await db.customer.findFirst({ where: { name: input.customerName } });
  if (customer && !canEditCustomer(user, customer)) return `Khách "${customer.name}" do người khác phụ trách nên ${user.name} chưa thêm logo vào được.`;
  customer ??= await db.customer.create({ data: { name: input.customerName, ownerId: user.id, createdById: user.id } });
  const brand =
    (await db.brand.findFirst({ where: { customerId: customer.id, name: input.brandName } })) ??
    (await db.brand.create({ data: { customerId: customer.id, name: input.brandName, createdById: user.id } }));
  // dùng lại logo nếu lệnh trước đã tạo từ đúng ảnh này cho đúng thương hiệu này
  let logoId: string | null = null;
  const prev = await logoMadeFrom(input.imageMessageId);
  if (prev && (await db.logo.findFirst({ where: { id: prev, brandId: brand.id }, select: { id: true } }))) logoId = prev;
  if (!logoId) {
    try {
      logoId = (await createLogoFromBuffer({ userId: user.id, brandId: brand.id, file: await getStorage().get(msg.mediaPath), note: ZALO_LOGO_NOTE })).logo.id;
    } catch (e) {
      return e instanceof LogoError && e.userFault ? `Ảnh này em không dùng làm logo được (${e.message}) Anh/chị gửi lại file logo khác giúp em.` : "Em không lưu được logo, anh/chị thử lại sau nhé.";
    }
  }
  refFor(ctx.thread.state, "L", logoId, `logo ${brand.name}`); // để các lệnh sau trong mạch này gọi được logo vừa tạo
  return { logoId, brand: { id: brand.id, name: brand.name }, customer: { id: customer.id, name: customer.name } };
}

/**
 * Chép một ảnh gửi trong cuộc chat (ảnh mẫu tham chiếu, ảnh sản phẩm) sang chỗ AI đọc được: chuẩn hóa như ảnh tải lên từ web
 * rồi lưu dưới thư mục ảnh tải lên của thương hiệu (D146). Ảnh Zalo gốc nằm ở kho riêng tư nên không đưa thẳng cho AI được.
 * `what` = tên gọi của ảnh trong câu báo lỗi ("ảnh mẫu", "ảnh sản phẩm").
 */
async function storeChatImage(messageId: string, brandId: string, what: string): Promise<{ key: string } | { error: string }> {
  const msg = await db.zaloMessage.findUnique({ where: { id: messageId }, select: { mediaPath: true } });
  if (!msg?.mediaPath) return { error: `Em không còn thấy ${what} đã gửi. Anh/chị gửi lại ${what} giúp em.` };
  let jpeg: Buffer;
  try {
    jpeg = (await normalizeRefImage(await getStorage().get(msg.mediaPath))).jpeg;
  } catch (e) {
    return { error: `Em chưa dùng được ${what} này (${e instanceof Error ? e.message : "ảnh không đọc được"}) Anh/chị gửi lại ảnh khác giúp em.` };
  }
  const key = refImageKey(brandId);
  await getStorage().put(key, jpeg, { contentType: "image/jpeg" });
  return { key };
}

async function brandOf(logoId: string): Promise<string> {
  const l = await db.logo.findUnique({ where: { id: logoId }, select: { originalOfBrand: true, brand: { select: { name: true, customer: { select: { name: true } } } } } });
  // logo gốc của thương hiệu thì nói rõ, để người ra lệnh biết trợ lý lấy đúng logo nào (D211)
  return l ? `"${l.originalOfBrand ?? l.brand.name}" (${l.originalOfBrand ? "logo gốc, " : ""}${l.brand.customer.name})` : "logo này";
}

/**
 * Câu báo khi logo được xét là dạng nhãn / huy hiệu (D191): ảnh mẫu sẽ giữ nguyên tấm nền thay vì cắt ôm theo chữ. Nói ra để
 * người ra lệnh biết ngay nếu AI xét sai (sửa bằng ô tick ở trang khách hàng). Logo thường thì không nói gì.
 */
async function shapeNote(logoId: string): Promise<string> {
  const l = await db.logo.findUnique({ where: { id: logoId }, select: { isBadge: true } });
  return l?.isBadge ? " Em thấy logo này là dạng nhãn có tấm nền nên các mẫu sẽ giữ nguyên hình tấm." : "";
}

/** "Đang tạo catalog cho Gió: 8 ảnh, khoảng vài phút." Ảnh đúng cỡ (D225, D227) thì nói luôn cỡ bot tính ra, để họ thấy sai thì sửa. */
async function catalogStarted(sessionId: string, brand: string): Promise<string> {
  const images = await db.generatedImage.findMany({ where: { sessionId }, select: { layoutSnapshot: true } });
  const size = sizedOf(images[0]?.layoutSnapshot);
  return `Đang tạo catalog cho ${brand}: ${images.length} ảnh${size ? `, logo khoảng ${sizeText(size)}` : ""}, khoảng vài phút.`;
}

/** Ghi chú của logo do bot lưu từ ảnh gửi trong cuộc chat: dấu hiệu để sua_thuong_hieu chỉ sửa logo bot tự tạo (D174). */
const ZALO_LOGO_NOTE = "Nhận từ Zalo";

/** Câu báo tên thương hiệu do bot tự đọc từ ảnh và tin nhắn trong nhóm (D171). Không dặn cách sửa: họ trả lời vào tin này là được (D174). */
const brandGuessNotice = (brandName: string) => `Em đọc tên thương hiệu từ ảnh và tin nhắn trong nhóm là "${brandName}".`;

/** Tên việc thiết kế trong câu "đang thiết kế ...": một sản phẩm, hoặc các ý tưởng sản phẩm bot tự đề xuất (D153). */
function designWhat(exec: { productType: string; productIdeas?: Record<string, string[]> }): string {
  if (!exec.productIdeas) return exec.productType;
  const all = [...new Set(Object.values(exec.productIdeas).flat())];
  return `các ý tưởng sản phẩm em đề xuất (${all.slice(0, 8).join(", ")}), mỗi sản phẩm một ảnh`;
}

/** "Mẫu 14: ZY-12 - Decal bạc" (chọn theo số in trên ảnh) hoặc "ZY-12 - Decal bạc" (chọn theo mã). */
function sampleLabel(m: { code: string; name: string; number?: number }): string {
  return `${m.number ? `Mẫu ${m.number}: ` : ""}${m.code} - ${m.name}`;
}

/** Câu nhắc lại các mẫu đã chọn trong lời nhận việc; không có gì để nhắc thì chuỗi rỗng. */
function pickedLine(labels: string[] | undefined): string {
  return labels?.length ? ` ${labels.join("; ")}.` : "";
}

/** Câu nhận việc cách điệu (D154), giữ ngắn (D212): mẫu đã chọn hoặc tên logo, và số mẫu sẽ làm. */
function stylizeStarted(exec: { materialIds: string[]; stylize?: number; inside?: boolean; plate?: boolean; refMessageIds?: string[] }, brand: string | null, labels?: string[]): string {
  return `Dạ em nhận rồi ạ.${pickedLine(labels)} Đang làm ${exec.stylize} mẫu cách điệu${exec.materialIds.length > 1 ? " mỗi chất liệu" : ""}${brand ? ` cho ${brand}` : ""}${wayText(wayOfFlags(exec), exec.refMessageIds?.length)}. ${DONE_TAIL}`;
}

/** Chép các ảnh mẫu họ gửi sang chỗ AI đọc được (D219). Ảnh nào không dùng được thì dừng và nói ra, không lặng lẽ làm thiếu. */
async function storeStyleRefs(messageIds: string[] | undefined, brandId: string | undefined): Promise<{ refs: string[] } | { error: string }> {
  const refs: string[] = [];
  for (const id of brandId ? (messageIds ?? []) : []) {
    const stored = await storeChatImage(id, brandId!, "ảnh mẫu");
    if ("error" in stored) return stored;
    refs.push(stored.key);
  }
  return { refs };
}

/**
 * Chạy đúng kế hoạch đã chốt (ngay, hoặc sau khi người ra lệnh xác nhận). Trả về câu báo cho người ra lệnh: đã bắt đầu, hoặc
 * lý do chưa làm được (hết lượt, thiếu trang mẫu...) do chính các hàm nghiệp vụ trả về.
 */
export async function executePlan(ctx: ToolCtx, exec: PlanExec): Promise<string> {
  // người đồng ý một việc đang chờ có thể không phải người đã lập việc đó (D199): hạn mức của người chưa ghép nối xét lúc chạy
  const guestError = await guestQuotaFor(ctx, null);
  if (guestError) return `Em chưa làm được: ${guestError}`;
  // ghi lại việc vừa chạy để người khác giao đúng việc đó thì em hỏi lại (planOrRun)
  if (ctx.asker) ctx.thread.state.lastRun = { fp: planFingerprint(exec), at: Date.now(), u: ctx.asker.uid, n: ctx.asker.name };
  const said = await runPlan(ctx, exec);
  // kết quả đi vào nhóm khác (D151): câu "xong em gửi lại ngay đây" phải nói đúng nơi ảnh sẽ tới
  return ctx.target ? said.replace(DONE_TAIL, `Xong em gửi vào nhóm "${ctx.target.name}" và báo lại anh/chị ở đây.`) : said;
}

async function runPlan(ctx: ToolCtx, exec: PlanExec): Promise<string> {
  const { user } = ctx;
  switch (exec.kind) {
    case "many": {
      // từng logo một việc, chạy lần lượt (mỗi việc tự kiểm hạn mức, chất liệu như khi chạy riêng); việc nào không bắt đầu được
      // thì lý do nằm ngay ở dòng của logo đó, các logo khác vẫn làm
      const said: string[] = [];
      for (const item of exec.items) {
        try {
          said.push(await runPlan(ctx, item));
        } catch (e) {
          console.error("Zalo agent: một việc trong lệnh nhiều logo lỗi:", e);
          said.push("Em gặp lỗi khi bắt đầu việc này, anh/chị nhắn lại riêng logo này sau ít phút giúp em.");
        }
      }
      return joinStarted(said, exec.labels);
    }
    case "catalog_ai": {
      const r = await startAutoCatalogSession(user, { logoId: exec.logoId, decideBadge: true, size: exec.size });
      if (!r.sessionId) return r.error ?? "Em chưa bắt đầu được việc này.";
      await startTask(ctx, "CATALOG", r.sessionId, { logoId: exec.logoId });
      void runAutoCatalogAnalysis(r.sessionId); // AI đọc logo 30-60 giây rồi mới có ảnh; chạy nền, không bao giờ ném lỗi
      return `Dạ em nhận rồi ạ. AI đang xem logo ${await brandOf(exec.logoId)} để chọn chất liệu hợp rồi tạo catalog, khoảng vài phút. ${DONE_TAIL}`;
    }
    case "catalog_sheets":
    case "catalog_all": {
      const r = exec.kind === "catalog_all" ? await createAllMaterialsSession(user, { logoId: exec.logoId, size: exec.size }) : await createCatalogSession(user, { logoId: exec.logoId, sheetIds: exec.sheetIds, size: exec.size });
      if (!r.sessionId) return r.error ?? "Em chưa tạo được catalog.";
      await startTask(ctx, "CATALOG", r.sessionId, { logoId: exec.logoId });
      return `Dạ em nhận rồi ạ. ${await catalogStarted(r.sessionId, await brandOf(exec.logoId))}${await shapeNote(exec.logoId)} ${DONE_TAIL}`;
    }
    case "catalog_new_logo": {
      const made = await logoFromChatImage(ctx, exec);
      if (typeof made === "string") return made;
      const { logoId, brand, customer } = made;
      const r =
        exec.mode === "ai"
          ? await startAutoCatalogSession(user, { logoId, decideBadge: true, size: exec.size })
          : exec.mode === "all"
            ? await createAllMaterialsSession(user, { logoId, size: exec.size })
            : await createCatalogSession(user, { logoId, sheetIds: exec.sheetIds, size: exec.size });
      if (!r.sessionId) return r.error ?? "Em chưa tạo được catalog.";
      rememberLogoPhoto(ctx.chat.chatId, logoId, exec.imageMessageId);
      await startTask(ctx, "CATALOG", r.sessionId, { logoId, imageMessageId: exec.imageMessageId });
      if (exec.mode === "ai") {
        void runAutoCatalogAnalysis(r.sessionId);
        return `Dạ em nhận rồi ạ. Em đã lưu logo của "${brand.name}" (${customer.name}); AI đang xem logo để chọn chất liệu hợp rồi tạo catalog, khoảng vài phút. ${DONE_TAIL}`;
      }
      return `Dạ em nhận rồi ạ. ${await catalogStarted(r.sessionId, `"${brand.name}" (${customer.name})`)}${await shapeNote(logoId)} ${DONE_TAIL}`;
    }
    case "catalog_photo_logos": {
      // khách phải có trước khi chạy nền, để lỗi về khách (không có quyền, không tìm thấy thư mục) được nói ngay trong lời đáp này
      let customer = exec.customerId ? await db.customer.findUnique({ where: { id: exec.customerId } }) : await db.customer.findFirst({ where: { name: exec.customerName } });
      if (exec.customerId && !customer) return "Em không còn thấy thư mục khách của nhóm này. Anh/chị nhờ quản trị viên kiểm tra giúp em.";
      if (customer && !canEditCustomer(user, customer)) return `Khách "${customer.name}" do người khác phụ trách nên ${user.name} chưa thêm logo vào được.`;
      customer ??= await db.customer.create({ data: { name: exec.customerName, ownerId: user.id, createdById: user.id } });
      // bản sao của bối cảnh lượt này: việc chạy nền kéo dài quá lượt, không dùng chung đối tượng với các lệnh sau
      void runPhotoLogos({ ...ctx }, exec, { id: customer.id, name: customer.name });
      const names = exec.items.map((i) => `"${i.brandName}"`).join(", ");
      const n = exec.items.length;
      const redraws = exec.items.filter((i) => !i.clean).length;
      // ảnh đã là tệp logo sạch thì không vẽ lại: chỉ nói "vẽ lại" cho các logo nằm trong ảnh chụp
      const doing = redraws === 0 ? (n === 1 ? "Em lưu logo" : `Em lưu ${n} logo`) : redraws === n ? (n === 1 ? "Em đang vẽ lại sạch logo" : `Em đang vẽ lại sạch ${n} logo từ ảnh chụp (bỏ nền và vật thừa)`) : `Em đang lưu ${n} logo, trong đó ${redraws} logo nằm trong ảnh chụp được vẽ lại sạch (bỏ nền và vật thừa)`;
      return n === 1
        ? `Dạ em nhận rồi ạ. ${doing} ${names}${redraws ? " từ ảnh chụp (bỏ nền và vật thừa)" : ""}, xong em tạo catalog cho logo này (${customer.name}), khoảng vài phút. ${DONE_TAIL}`
        : `Dạ em nhận rồi ạ. ${doing}: ${names}. Logo nào xong em tạo catalog cho logo đó (${customer.name}) và gửi thành một album riêng kèm tên logo, mỗi logo khoảng vài phút.`;
    }
    case "save_logos": {
      // khách phải có trước khi lưu, để lỗi về khách (không có quyền, không tìm thấy thư mục) được nói ngay trong lời đáp này
      let customer = exec.customerId ? await db.customer.findUnique({ where: { id: exec.customerId } }) : await db.customer.findFirst({ where: { name: exec.customerName } });
      if (exec.customerId && !customer) return "Em không còn thấy thư mục khách của nhóm này. Anh/chị nhờ quản trị viên kiểm tra giúp em.";
      if (customer && !canEditCustomer(user, customer)) return `Khách "${customer.name}" do người khác phụ trách nên ${user.name} chưa thêm logo vào được.`;
      customer ??= await db.customer.create({ data: { name: exec.customerName, ownerId: user.id, createdById: user.id } });
      const into = saveTarget(customer.name, !!exec.customerId);
      const redraws = exec.items.filter((i) => !i.clean).length;
      // đánh dấu đang lưu: ai nhắc lại lệnh trong lúc này thì không vẽ lại và không lưu trùng (planSaveLogos)
      for (const it of exec.items) savingMap().set(savingKey(ctx.chat.chatId, it), Date.now());
      if (redraws === 0) {
        // không logo nào phải vẽ lại: lưu xong ngay trong lượt này, báo luôn kết quả
        const results = await saveLogoItems(ctx, exec.items, customer);
        for (const r of results) if ("logoId" in r) refFor(ctx.thread.state, "L", r.logoId, `logo ${r.item.brandName}`); // để lệnh sau trong mạch gọi được logo vừa lưu
        return `${savedLogosText({ ...saveLogoLines(results), into, background: false })}${await markSaved(results.flatMap((r) => ("logoId" in r ? [r.logoId] : [])), exec.originalOf)}`;
      }
      // bản sao của bối cảnh lượt này: việc chạy nền kéo dài quá lượt, không dùng chung đối tượng với các lệnh sau
      void runSaveLogos({ ...ctx }, exec.items, { id: customer.id }, into, exec.originalOf);
      return saveLogosStarted(exec.items.map((i) => i.brandName), redraws, into);
    }
    case "design_catalog": {
      if (exec.stylize) {
        const parent = await db.consultSession.findUnique({ where: { id: exec.parentSessionId }, select: { logoId: true, logo: { select: { brandId: true } } } });
        const stored = await storeStyleRefs(exec.refMessageIds, parent?.logo.brandId);
        if ("error" in stored) return stored.error;
        const r = await createStylizeSession(user, { parentSessionId: exec.parentSessionId, materialIds: exec.materialIds, count: exec.stylize, note: exec.note, inside: exec.inside, plate: exec.plate, refs: stored.refs });
        if (!r.sessionId) return r.error ?? "Em chưa tạo được ảnh cách điệu.";
        await startTask(ctx, "DESIGN", r.sessionId, { logoId: parent?.logoId ?? null });
        return stylizeStarted(exec, null, exec.labels);
      }
      const r = await createDesignSession(user, { parentSessionId: exec.parentSessionId, materialIds: exec.materialIds, productType: exec.productType, variants: exec.variants, note: exec.note, productIdeas: exec.productIdeas });
      if (!r.sessionId) return r.error ?? "Em chưa tạo được ảnh thiết kế.";
      const parent = await db.consultSession.findUnique({ where: { id: exec.parentSessionId }, select: { logoId: true } });
      await startTask(ctx, "DESIGN", r.sessionId, { logoId: parent?.logoId ?? null });
      return `Dạ em nhận rồi ạ.${pickedLine(exec.labels)} Đang thiết kế ${designWhat(exec)}: ${exec.materialIds.length * exec.variants} ảnh. ${DONE_TAIL}`;
    }
    case "design_direct": {
      if (exec.stylize) {
        const brandId = (await db.logo.findUnique({ where: { id: exec.logoId }, select: { brandId: true } }))?.brandId;
        const stored = await storeStyleRefs(exec.refMessageIds, brandId);
        if ("error" in stored) return stored.error;
        const r = await createDirectStylizeSession(user, { logoId: exec.logoId, materialIds: exec.materialIds, count: exec.stylize, note: exec.note, samples: exec.samples, like: exec.like, inside: exec.inside, plate: exec.plate, refs: stored.refs, fix: exec.fix, avoid: exec.avoid?.map(({ name, desc }) => ({ name, desc })) });
        if (!r.sessionId) return r.error ?? "Em chưa tạo được ảnh cách điệu.";
        await startTask(ctx, "DESIGN", r.sessionId, { logoId: exec.logoId });
        // đang nói về mẫu của chính logo đó thì không cần nhắc lại tên logo
        if (exec.fix) return `Dạ em nhận rồi ạ.${pickedLine(exec.labels)}${(exec.samples?.length ?? 0) > 1 ? " Ảnh mới đánh số lại từ 1, đúng thứ tự đó." : ""} ${DONE_TAIL}`;
        const without = exec.avoid?.length ? `, tránh kiểu ${sampleNumbers(exec.avoid.map((x) => x.number))}` : "";
        if (exec.like) return stylizeStarted(exec, null, [`Làm thêm ý mới${without}, chất liệu ${(exec.labels ?? []).join(", ")}`]);
        if (exec.samples?.length) return stylizeStarted(exec, null, [`Phát triển từ ${sampleNumbers(exec.samples.map((x) => x.number))}${without}, chất liệu ${(exec.labels ?? []).join(", ")}`]);
        return stylizeStarted(exec, await brandOf(exec.logoId), exec.labels);
      }
      const r = await createDirectDesignSession(user, { logoId: exec.logoId, materialIds: exec.materialIds, productType: exec.productType, variants: exec.variants, note: exec.note, styleRefPinIds: exec.pinIds, productIdeas: exec.productIdeas });
      if (!r.sessionId) return r.error ?? "Em chưa tạo được ảnh thiết kế.";
      await startTask(ctx, "DESIGN", r.sessionId, { logoId: exec.logoId });
      return `Dạ em nhận rồi ạ.${pickedLine(exec.labels)} Đang thiết kế ${designWhat(exec)} cho ${await brandOf(exec.logoId)}: ${exec.materialIds.length * exec.variants} ảnh. ${DONE_TAIL}`;
    }
    case "ref_logo": {
      let logoId = exec.logoId;
      if (!logoId) {
        if (!exec.newLogo) return "Em chưa biết làm cho logo nào. Anh/chị nói rõ thương hiệu, hoặc gửi ảnh logo giúp em.";
        const made = await logoFromChatImage(ctx, exec.newLogo);
        if (typeof made === "string") return made;
        logoId = made.logoId;
      }
      const logo = await db.logo.findUnique({ where: { id: logoId }, select: { brandId: true } });
      if (!logo) return "Logo này không còn trong hệ thống.";
      const sample = await storeChatImage(exec.sampleMessageId, logo.brandId, "ảnh mẫu");
      if ("error" in sample) return sample.error;
      // cùng hàm với trang "Logo theo mẫu tham chiếu" trên web: tự kiểm tra hạn mức, chất liệu, giới hạn số ảnh
      const r = await createRefLogoSessions(user, { logoIds: [logoId], samplePath: sample.key, materialIds: exec.materialIds, variants: exec.variants, colorFrom: exec.colorFrom, note: exec.note, restyle: exec.restyle });
      const sessionId = r.sessionIds?.[0];
      if (!sessionId) return r.error ?? "Em chưa bắt đầu được việc này.";
      await startTask(ctx, "DESIGN", sessionId, { logoId, imageMessageId: exec.sampleMessageId });
      const count = await db.generatedImage.count({ where: { sessionId } });
      // nói rõ logo sẽ được sắp xếp lại (D204), để ai cần đúng nguyên logo thì dặn lại được
      const way = exec.restyle ? ' Logo được sắp xếp lại theo bố cục và kiểu chữ của mẫu; cần giữ nguyên logo thì nhắn em "giữ nguyên logo".' : "";
      return `Dạ em nhận rồi, đang làm logo ${await brandOf(logoId)} theo mẫu${count > 1 ? ` (${count} ảnh)` : ""}. ${exec.picked ? `${exec.picked} ` : ""}${DONE_TAIL}${way}`;
    }
    case "on_product": {
      const logo = await db.logo.findUnique({ where: { id: exec.logoId }, select: { id: true, brandId: true } });
      if (!logo) return "Logo này không còn trong hệ thống.";
      const place = exec.placement ? { placement: exec.placement } : {};
      const products: OnProductProduct[] = [];
      if (exec.productMessageId) {
        const product = await storeChatImage(exec.productMessageId, logo.brandId, "ảnh sản phẩm");
        if ("error" in product) return product.error;
        products.push({ kind: "upload", path: product.key, ...place });
      }
      for (const pinId of exec.pinIds) products.push({ kind: "pin", pinId, ...place });
      if (exec.generate) products.push({ kind: "generate", description: exec.generate, ...place });
      const sources: OnProductSource[] = [...exec.sourceImageIds.map((imageId) => ({ kind: "image", imageId }) as const), ...(exec.extraSources ?? []), ...(exec.useLogo ? [{ kind: "logo", logoId: logo.id } as const] : [])];
      if (exec.sourceMessageId) {
        // ảnh gửi kèm lệnh là hình cần gắn: lưu vào kho của thương hiệu rồi gắn như ảnh bất kỳ
        const sent = await storeChatImage(exec.sourceMessageId, logo.brandId, "hình cần gắn");
        if ("error" in sent) return sent.error;
        sources.unshift({ kind: "path", path: sent.key });
      }
      // cùng hàm với trang "Gắn logo lên sản phẩm" trên web
      const r = await createOnProductSession(user, { parentSessionId: exec.parentSessionId, logoId: logo.id, sources, products, productName: exec.productName, note: exec.note });
      if (!r.sessionId) return r.error ?? "Em chưa bắt đầu được việc này.";
      await startTask(ctx, "DESIGN", r.sessionId, { logoId: logo.id, imageMessageId: exec.productMessageId ?? exec.sourceMessageId ?? null });
      const count = await db.generatedImage.count({ where: { sessionId: r.sessionId } });
      const what = exec.sourceMessageId ? "hình vừa gửi" : `logo ${await brandOf(logo.id)}`;
      const made = exec.generate ? ` (sản phẩm em tự vẽ theo mô tả "${exec.generate}", logo gắn ngay trong ảnh)` : "";
      // cả hình lẫn sản phẩm đều là ảnh gửi trong cuộc chat (D195): nói rõ bot lấy ảnh nào làm gì, vì việc chạy luôn không hỏi trước
      const picked = exec.sourceMessageId && exec.productMessageId ? " Trong hai ảnh anh/chị gửi, em lấy ảnh logo làm hình gắn và ảnh còn lại làm sản phẩm." : "";
      const onto = exec.productMessageId ? "ảnh sản phẩm anh/chị gửi" : "sản phẩm";
      return `Dạ em nhận rồi ạ.${picked} Đang gắn ${what} lên ${onto}${made}: ${count} ảnh, khoảng vài phút. ${DONE_TAIL}`;
    }
    case "care_publish": {
      const r = await publishPost(exec.postId);
      return r.ok ? `Dạ em đã đăng bài vào nhóm "${exec.groupName}" rồi ạ.` : `Em chưa đăng được bài: ${r.error}`;
    }
    case "design_pins": {
      const r = await startPinDesignSession(user, { logoId: exec.logoId, pinIds: exec.pinIds, productType: exec.productType, materialCount: exec.materialCount, variants: exec.variants, note: exec.note });
      if (!r.sessionId) return r.error ?? "Em chưa bắt đầu được việc này.";
      await startTask(ctx, "DESIGN", r.sessionId, { logoId: exec.logoId });
      void runPinDesignAnalysis(r.sessionId);
      return `Dạ em nhận rồi ạ. AI đang chọn chất liệu theo các mẫu khách thích rồi thiết kế ${exec.productType} cho ${await brandOf(exec.logoId)}, khoảng vài phút. ${DONE_TAIL}`;
    }
  }
}

/** Sáu giờ gần đây là khoảng một việc làm ảnh còn đang chạy hoặc vừa xong: sửa tên thì vẽ lại khung ảnh của các việc này. */
const RECENT_TASK_MS = 6 * 3_600_000;

const suaThuongHieu: ToolDef<{ ten_moi: string; logo?: string }> = {
  name: "sua_thuong_hieu",
  usage: "ten_moi*, logo: tên hiện tại của logo cần sửa (chỉ khi bot vừa lưu NHIỀU logo một lúc)",
  description:
    'Sửa tên THƯƠNG HIỆU của logo mà bot vừa lưu từ ảnh trong cuộc chat này, khi người ra lệnh nói bot đọc SAI tên (thường họ trả lời vào tin báo "Em đọc tên thương hiệu từ ảnh... là ..." của bot: "tên đúng là X", "thương hiệu là X", "sửa lại thành X"). ten_moi = tên đúng họ nói. Không tạo lại ảnh và không tốn lượt: ảnh đang làm sẽ mang tên mới, ảnh đã xong được vẽ lại. Chỉ dùng khi họ sửa TÊN thương hiệu của việc vừa làm; muốn làm cho logo hay khách khác thì ra lệnh tạo ảnh.',
  schema: z.object({ ten_moi: text(100), logo: opt(NAME_ARG_MAX) }),
  async run(ctx, args) {
    const name = clean(args.ten_moi, 100);
    if (!name) return { error: "Thiếu tên thương hiệu đúng. Hỏi người ra lệnh tên đúng là gì." };
    // logo của việc làm ảnh gần nhất trong cuộc chat này
    const last = await db.zaloBotTask.findFirst({ where: { ...tasksOf(ctx.chat.chatId), logoId: { not: null } }, orderBy: { createdAt: "desc" }, select: { logoId: true, createdAt: true } });
    let logoId = last?.logoId ?? null;
    // lệnh luu_logo vừa lưu logo SAU việc làm ảnh đó (D209): tên họ đang sửa là của logo vừa lưu, không phải của lượt ảnh trước
    const batch = savedBatches().get(ctx.chat.chatId);
    if (batch && Date.now() - batch.at <= RECENT_TASK_MS && (!last || batch.at > last.createdAt.getTime())) {
      const want = clean(args.logo, NAME_ARG_MAX);
      const pool = want ? batch.logos.filter((l) => squash(l.name) === squash(want)) : batch.logos;
      if (pool.length !== 1) {
        return { error: `Em vừa lưu ${batch.logos.length} logo: ${batch.logos.map((l) => `"${l.name}"`).join(", ")}. Cần biết sửa tên của logo nào: hỏi người ra lệnh (nếu họ chưa nói), rồi gọi lại sua_thuong_hieu kèm "logo" = đúng một tên trong danh sách này.` };
      }
      logoId = pool[0].id;
    }
    const logo = logoId ? await db.logo.findUnique({ where: { id: logoId }, select: { id: true, note: true } }) : null;
    if (!logo) return { final: "Em chưa làm việc nào cho logo trong cuộc chat này nên chưa có tên thương hiệu nào để sửa ạ." };
    // chỉ sửa thương hiệu bot tự đặt từ ảnh: logo có sẵn của khách do người khác nhập, không tự đổi tên qua chat
    if (logo.note !== ZALO_LOGO_NOTE) return { final: "Việc gần nhất em làm cho logo có sẵn trong hệ thống (không phải logo em tự lưu từ ảnh) nên em không tự đổi tên thương hiệu được ạ. Anh/chị sửa ở trang khách hàng giúp em." };
    const r = await changeLogoBrand(logo.id, name, ctx.user.id);
    if ("error" in r) return { final: r.error };
    if (r.kind === "none") return { final: `Tên thương hiệu đã là "${r.brandName}" rồi ạ.` };
    // logo vừa lưu bằng luu_logo: các lần sửa sau gọi nó theo tên mới
    const renamed = batch?.logos.find((l) => l.id === logo.id);
    if (renamed) renamed.name = r.brandName;
    // ảnh đã xong trước lúc sửa còn mang tên cũ: vẽ lại khung từ ảnh gốc (không gọi AI). Ảnh còn đang làm lấy tên mới lúc hoàn thiện,
    // và việc đang chạy tự vẽ lại một lượt nữa trước khi giao (tasks.ts) để không sót ảnh vừa chạy qua bước hoàn thiện.
    const since = new Date(Date.now() - RECENT_TASK_MS);
    const tasks = await db.zaloBotTask.findMany({ where: { ...tasksOf(ctx.chat.chatId), logoId: logo.id, createdAt: { gt: since } }, orderBy: { createdAt: "desc" }, take: 5, select: { sessionId: true, status: true } });
    let redrawn = 0;
    for (const sessionId of new Set(tasks.map((t) => t.sessionId))) redrawn += await refinishSession(sessionId).catch(() => 0);
    const running = tasks.some((t) => t.status === "RUNNING");
    const said = r.kind === "merge" ? `Dạ em đã sửa lại: logo này thuộc thương hiệu "${r.brandName}" (khách ${r.customerName}) ạ.` : `Dạ em đã sửa tên thương hiệu thành "${r.brandName}" (khách ${r.customerName}) ạ.`;
    const tail = running ? " Ảnh đang làm sẽ mang tên mới." : redrawn > 0 ? " Ảnh đã gửi trước đó vẫn mang tên cũ, anh/chị cần thì nhắn em gửi lại bản mang tên mới." : "";
    return { final: `${said}${tail}` };
  },
};

const xacNhan: ToolDef<Record<string, never>> = {
  name: "xac_nhan",
  usage: "",
  description: "Người ra lệnh ĐỒNG Ý việc đang chờ xác nhận: chạy đúng việc đó.",
  schema: z.object({}),
  async run(ctx) {
    const p = ctx.thread.pending;
    if (!p) return { error: "Không có việc nào đang chờ xác nhận. Muốn tạo ảnh thì ra lệnh tạo ảnh tương ứng." };
    ctx.thread.pending = null;
    return { final: await executePlan(ctx, p.exec) };
  },
};

const huy: ToolDef<Record<string, never>> = {
  name: "huy",
  usage: "",
  description: 'Người ra lệnh bảo thôi, dừng, khỏi làm nữa ("thôi khỏi", "để sau", "khỏi làm nữa nhé"), dù có hay không có việc đang chờ xác nhận. Chương trình tự trả lời đúng tình hình.',
  schema: z.object({}),
  async run(ctx) {
    if (!ctx.thread.pending) {
      // không còn gì để bỏ: AI tự trả lời thì hay nói nhầm là việc cũ vẫn đang chạy (D221)
      ctx.thread.state.flow = null;
      const running = await runningTaskCount(ctx.chat.chatId);
      return { final: running > 0 ? "Dạ, ảnh đang làm dở thì em chưa dừng giữa chừng được, xong em vẫn gửi vào đây ạ." : "Dạ vâng ạ." };
    }
    ctx.thread.pending = null;
    return { final: "Dạ, em bỏ việc đó rồi ạ." };
  },
};

/* ---------- Gửi lại, tiến độ, hạn mức, hỏi kỹ thuật ---------- */

const guiLaiAnh: ToolDef<{ phien: string }> = {
  name: "gui_lai_anh",
  usage: "phien*: mã P",
  description: "Gửi lại vào cuộc chat các ảnh ĐÃ XONG của một phiên cũ (không tạo mới, không tốn lượt).",
  schema: z.object({ phien: text(20) }),
  async run(ctx, args) {
    const p = resolveRef(ctx.thread.state, args.phien, "P");
    if ("error" in p) return p;
    const session = await db.consultSession.findUnique({ where: { id: p.id }, select: { id: true, type: true, logoId: true, _count: { select: { images: { where: { status: "SUCCESS", retries: { none: {} } } } } } } });
    if (!session) return { error: "Phiên này không còn trong hệ thống." };
    if (session._count.images === 0) return { error: "Phiên này chưa có ảnh nào tạo xong để gửi lại." };
    await startTask(ctx, session.type === "CATALOG" ? "CATALOG" : "DESIGN", session.id, { logoId: session.logoId, resend: true });
    // phần giao kết quả (tasks.ts) tự báo "Xong rồi ạ..." rồi gửi ảnh; gửi sang nhóm khác thì báo một câu ở đây cho người ra lệnh
    return { final: ctx.target ? `Dạ, em gửi lại các ảnh đó vào nhóm "${ctx.target.name}" ngay ạ.` : "" };
  },
};

const MAX_PINS_PER_SEND = 6;

const guiMauPinterest: ToolDef<{ mau: string[] }> = {
  name: "gui_mau_pinterest",
  usage: "mau*[mã M]",
  description: "Gửi vào cuộc chat ảnh các mẫu Pinterest (ví dụ mẫu khách đã thích), tối đa 6.",
  schema: z.object({ mau: list(text(20), MAX_PINS_PER_SEND) }),
  async run(ctx, args) {
    if (args.mau.length === 0) return { error: "Thiếu mau: cần ít nhất một mã M… (lấy từ xem_lich_su)." };
    const ids: string[] = [];
    for (const m of args.mau) {
      const r = resolveRef(ctx.thread.state, m, "M");
      if ("error" in r) return r;
      ids.push(r.id);
    }
    const pins = await db.pinterestPin.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, pinterestPinId: true, sourceImageUrl: true, board: { select: { name: true } } } });
    const client = await getChatClient(ctx.chat.chatId);
    if (!client) return { error: "Bot của cuộc chat này đang tắt nên chưa gửi ảnh được." };
    let sent = 0;
    let lastError = "";
    for (const id of ids) {
      const pin = pins.find((p) => p.id === id);
      if (!pin) continue;
      try {
        const image = await fetchPinJpeg(pin.sourceImageUrl);
        await shared().zaloSend(async () => {
          await client.sendPhoto({ chatId: ctx.chat.chatId, image, fileName: `pinterest-${pin.pinterestPinId}.jpg`, caption: clip(`Mẫu ${sent + 1}: ${pin.title || pin.board.name}`, 300) });
          await new Promise((r) => setTimeout(r, ctx.settings.sendGapMs));
        });
        sent++;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    if (sent === 0) return { error: `Không gửi được mẫu nào (${clip(lastError, 150)}).` };
    return { data: { da_gui: sent, tong: ids.length, ...(sent < ids.length ? { loi: clip(lastError, 150) } : {}) } };
  },
};

const tienDo: ToolDef<Record<string, never>> = {
  name: "tien_do",
  usage: "",
  description: "Việc tạo ảnh bot đang làm trong cuộc chat này (\"xong chưa\").",
  schema: z.object({}),
  async run(ctx) {
    const chatId = ctx.chat.chatId;
    const running = await db.zaloBotTask.findMany({ where: { ...tasksOf(chatId), status: { in: ["RUNNING", "DELIVERING"] } }, orderBy: { createdAt: "desc" }, take: 5 });
    if (running.length === 0) {
      const last = await db.zaloBotTask.findFirst({ where: tasksOf(chatId), orderBy: { createdAt: "desc" } });
      return { final: last ? `Em không có việc nào đang chạy. Việc gần nhất (${last.kind === "CATALOG" ? "catalog" : "thiết kế"}): ${last.status === "DONE" ? "đã gửi xong" : "không hoàn tất"}${last.summary ? ` (${last.summary})` : ""}.` : "Em chưa nhận việc nào trong cuộc chat này." };
    }
    const lines: string[] = [];
    for (const t of running) {
      const [done, total] = await Promise.all([
        db.generatedImage.count({ where: { sessionId: t.sessionId, retries: { none: {} }, status: { in: ["SUCCESS", "FAILED"] } } }),
        db.generatedImage.count({ where: { sessionId: t.sessionId, retries: { none: {} } } }),
      ]);
      lines.push(total === 0 ? `• ${t.kind === "CATALOG" ? "Catalog" : "Thiết kế"}: AI đang chọn chất liệu` : `• ${t.kind === "CATALOG" ? "Catalog" : "Thiết kế"}: ${done}/${total} ảnh đã xong`);
    }
    return { final: `Em đang làm:\n${lines.join("\n")}\nXong em gửi lại ngay.` };
  },
};

const hanMuc: ToolDef<Record<string, never>> = {
  name: "han_muc",
  usage: "",
  description: "Hôm nay người ra lệnh đã dùng và còn bao nhiêu lượt tạo ảnh.",
  schema: z.object({}),
  async run(ctx) {
    // người chưa ghép nối (D199): hạn mức là của nhóm, không phải của tài khoản phụ trách
    if (ctx.asker?.guest) {
      const limit = ctx.settings.groupGuestDailyImages;
      const used = limit > 0 ? await guestImagesToday(ctx.chat.chatId) : 0;
      return { final: limit > 0 ? `Hôm nay nhóm này đã dùng ${used}/${limit} lượt tạo ảnh dành cho người chưa ghép nối với em, còn ${Math.max(0, limit - used)} lượt.` : "Nhóm này chưa mở việc tạo ảnh cho người chưa ghép nối với em." };
    }
    const q = await getQuotaInfo(ctx.user);
    return { final: q ? `Hôm nay ${ctx.user.name} đã dùng ${q.used}/${q.limit} lượt tạo ảnh, còn ${q.left} lượt.` : `Tài khoản quản trị của ${ctx.user.name} không giới hạn lượt tạo ảnh.` };
  },
};

/**
 * Tài liệu của xưởng cho chế độ trò chuyện (D215). Trong nhóm có khách, người chưa ghép nối chỉ được nghe kiến thức CÔNG KHAI; nhân viên
 * hỏi thì đọc được cả phần nội bộ như trước, kèm lời nhắc là khách cũng đọc câu trả lời.
 */
async function knowledgeForChat(ctx: ToolCtx, question: string) {
  const open = guarded(ctx);
  const role = open && ctx.asker?.guest !== false ? "DRAFT_REPLY" : "SALE_ASSISTANT";
  const [k, materials] = await Promise.all([getKnowledgeForAI({ role, question }), getMaterialsText(role, question)]);
  ctx.converse?.used.push({ role, question, usedIds: k.usedIds, droppedIds: k.droppedIds, userId: ctx.user.id });
  return {
    tai_lieu: k.text || "(chưa có tài liệu nào)",
    chat_lieu: materials || "(chưa có chất liệu nào)",
    cach_dung: `Trả lời bằng lời của em, chỉ theo tài liệu này: không bịa thông số, thời gian, số lượng tối thiểu hay chính sách. Tài liệu không có điều họ hỏi thì nói thật là chưa có thông tin, mời họ hỏi người phụ trách, và viết thêm đúng dấu ${UNKNOWN_MARKER} ở cuối câu (hệ thống tự gỡ dấu này).${open && role === "SALE_ASSISTANT" ? " Nhóm có thể có khách đọc: đừng nhắc điều chỉ để nội bộ biết." : ""}`,
  };
}

const hoiKienThuc: ToolDef<{ cau_hoi: string }> = {
  name: "hoi_kien_thuc",
  usage: "cau_hoi*",
  description:
    "Trả lời câu hỏi kỹ thuật hoặc thông tin về xưởng (độ dày, cắt/khắc được không, chất liệu nào hợp, lưu ý khi sản xuất một mẫu như bị ám muội hay bẩn sản phẩm, phương án thay thế, chính sách...) theo kho kiến thức.",
  schema: z.object({ cau_hoi: text(1500).min(1) }),
  async run(ctx, args) {
    if (ctx.converse) return { data: await knowledgeForChat(ctx, args.cau_hoi) };
    const recent = await db.zaloMessage.findMany({ where: { contactId: ctx.chat.id, failed: false, createdAt: { gt: ctx.chat.contextResetAt ?? new Date(0) } }, orderBy: { createdAt: "desc" }, take: 8 });
    const lines = recent.reverse().filter((m) => m.text).map((m) => `- ${m.author === "CONTACT" ? "Người trong nhóm" : "Bot"}: ${preview(m.text, 200)}`);
    const who = ctx.asker?.guest ? `Người hỏi là ${ctx.asker.name}, một người trong nhóm.` : `Người hỏi là nhân viên ${ctx.staff.displayName}.`;
    const context = lines.length ? `Tin nhắn gần đây trong cuộc chat (để hiểu bối cảnh):\n${lines.join("\n")}\n\n${who}` : who;
    try {
      // vai SALE_ASSISTANT: được đọc kiến thức CÔNG KHAI và NỘI BỘ (nhân viên đã ghép nối), không bao giờ đọc ADMIN_ONLY
      const r = await answerWithKnowledge({ role: "SALE_ASSISTANT", model: ctx.settings.chatModel, question: args.cau_hoi, context, userId: ctx.user.id });
      return { final: r.text || "Em chưa có câu trả lời cho câu này trong tài liệu của xưởng." };
    } catch (e) {
      console.error("Zalo agent: hỏi kiến thức lỗi:", e instanceof Error ? e.message : e);
      return { final: `Dạ em xin lỗi, em chưa trả lời được câu này. ${chatErrorNotice(e, "zalo")}` };
    }
  },
};

/* ---------- Xem thông tin chất liệu ---------- */

const MAX_MATERIALS_LISTED = 15;
/** "false", "không", 0 thì là không; mọi thứ khác (kể cả bỏ trống) là có. */
const yesNo = (v: unknown) => (v == null || v === "" ? undefined : !(v === false || v === 0 || /^(false|0|khong|không|no)$/i.test(String(v).trim())));

const xemChatLieu: ToolDef<{ chat_lieu: string; gui_anh?: boolean }> = {
  name: "xem_chat_lieu",
  usage: "chat_lieu*: mã hoặc tên, gui_anh=true",
  description:
    'Xem đầy đủ thông tin MỘT chất liệu theo mã hoặc tên ("LW102 dày bao nhiêu", "da bò nâu màu gì", "khổ cuộn của LW102", "cho xem chất liệu X"): loại, công nghệ, độ dày và làm được gì, bề mặt, màu, khổ vật liệu, mô tả, kèm ảnh mẫu. Lệnh tự gửi kết quả; tên khớp nhiều chất liệu thì lệnh tự gửi danh sách để người ra lệnh chọn. Không có giá: hỏi giá thì dùng tinh_gia.',
  schema: z.object({ chat_lieu: text(100).min(1), gui_anh: z.preprocess(yesNo, z.boolean().optional()) }),
  async run(ctx, args) {
    const all = await db.material.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }], select: { id: true, code: true, name: true, groupName: true, printTech: true, isActive: true } });
    const hits = findMaterials(all, args.chat_lieu);
    if (hits.length === 0) return { final: `Em không tìm thấy chất liệu nào khớp "${clip(args.chat_lieu, 60)}". Anh/chị gửi giúp em mã chất liệu (in dưới mỗi ô của catalog) nhé.` };
    if (hits.length > 1) {
      const shown = hits.slice(0, MAX_MATERIALS_LISTED).map((m) => `• ${m.code} · ${m.name}${m.isActive ? "" : " (đang tắt)"}`);
      const more = hits.length > MAX_MATERIALS_LISTED ? `\n… và ${hits.length - MAX_MATERIALS_LISTED} chất liệu khác` : "";
      return { final: `"${clip(args.chat_lieu, 60)}" khớp ${hits.length} chất liệu:\n${shown.join("\n")}${more}\nAnh/chị nói mã chất liệu cần xem để em gửi thông tin nhé.` };
    }

    const [m, options] = await Promise.all([
      db.material.findUniqueOrThrow({
        where: { id: hits[0].id },
        include: { styleTags: { select: { value: true } }, rollWidths: { select: { widthMm: true } } },
      }),
      loadOptions(),
    ]);
    const info = materialInfoText(
      {
        ...m,
        colorCount: m.colorCount,
        styleTags: m.styleTags.map((t) => t.value),
        rollWidthsMm: m.rollWidths.map((w) => w.widthMm),
      },
      options,
    );

    // Ảnh mẫu đi trước, chữ đi sau (chữ là câu trả lời của lượt, do vòng lệnh gửi và ghi vào mạch hội thoại).
    // Ảnh không gửi được thì vẫn trả lời bằng chữ, không làm hỏng câu trả lời.
    if (args.gui_anh !== false && m.referencePath) {
      const client = await getChatClient(ctx.chat.chatId);
      if (client) {
        try {
          const image = await toJpeg(await getStorage().get(m.referencePath));
          await shared().zaloSend(async () => {
            await client.sendPhoto({ chatId: ctx.chat.chatId, image, fileName: `chat-lieu-${m.code}.jpg` });
            await new Promise((r) => setTimeout(r, ctx.settings.sendGapMs));
          });
        } catch (e) {
          console.error(`Zalo agent: gửi ảnh chất liệu ${m.code} lỗi:`, e instanceof Error ? e.message : e);
        }
      }
    }
    return { final: info };
  },
};

/* ---------- Tính giá sản xuất, lưu báo giá (D137) ---------- */

type QuoteMaterial = { id: string; code: string; name: string };

/** Bỏ dấu, khoảng trắng, gạch nối: "LW 102", "lw-102" và "lw102" là một mã. */
const codeKey = (s: string) => squash(s).replace(/[\s\-_.]+/g, "");

/** Tìm chất liệu ĐANG BẬT theo mã (ưu tiên) hoặc theo tên; phải ra đúng một chất liệu. */
function findMaterial(all: QuoteMaterial[], raw: string): QuoteMaterial | { error: string } {
  const q = codeKey(raw);
  if (!q) return { error: "Mã chất liệu trống." };
  const exact = all.filter((m) => codeKey(m.code) === q);
  if (exact.length === 1) return exact[0];
  const byName = all.filter((m) => codeKey(m.name) === q || codeKey(`${m.code}${m.name}`) === q);
  if (byName.length === 1) return byName[0];
  const loose = all.filter((m) => codeKey(m.code).includes(q) || codeKey(m.name).includes(q));
  if (loose.length === 1) return loose[0];
  if (loose.length === 0) return { error: `Không có chất liệu đang bật nào mang mã hay tên "${raw}". Hỏi lại người ra lệnh mã chất liệu (mã in dưới mỗi ô của catalog).` };
  return { error: `"${raw}" khớp ${loose.length} chất liệu: ${loose.slice(0, 6).map((m) => `${m.code} (${m.name})`).join(", ")}. Hỏi người ra lệnh chọn mã nào.` };
}

/**
 * Chất liệu người ra lệnh nói, khi AI điền vào ô MÃ (D221). "Chất liệu số 12" là ô số 12 trên catalog của cuộc chat; tìm "12" trong các mã
 * thì ra một chất liệu khác mà không ai biết (ô 31 là YYB-047, còn "31" lại khớp YYB-031). Không có catalog, hoặc catalog không có số đó,
 * thì tìm theo mã như trước. `brand` = logo đang nói tới, khi vừa có catalog của nhiều logo.
 */
async function materialSaid(ctx: ToolCtx, all: QuoteMaterial[], raw: string, brand?: string): Promise<QuoteMaterial | { error: string }> {
  const n = ctx.lastCatalog ? catalogNumberIn(raw, userWords(ctx)?.[0]) : null;
  if (n === null) return findMaterial(all, raw);
  let found = await catalogForPick(ctx, brand);
  if (found && "error" in found && brand) found = await catalogForPick(ctx, undefined);
  if (!found) return findMaterial(all, raw);
  if ("error" in found) return found;
  const picked = resolvePicks(await catalogImagesOf(found.task.sessionId), [{ image: null, cells: [n] }], []);
  if (!picked.ok) return findMaterial(all, raw);
  const cell = picked.materials[0];
  return all.find((m) => m.id === cell.materialId) ?? { error: `Mẫu số ${n} trên catalog là ${cell.code} (${cell.name}), chất liệu này đang tắt hoặc chưa có ảnh tham chiếu. Hỏi người ra lệnh chọn chất liệu khác.` };
}

/**
 * Hỏi giá theo số MẪU của ảnh cách điệu hay ảnh thiết kế vừa gửi, hoặc đang được trả lời (D221): "mẫu 6 làm 1000 cái bao nhiêu" sau một
 * lượt cách điệu là mẫu cách điệu số 6, không phải ô số 6 trên catalog. null = các số này không nói về lượt ảnh đó.
 */
async function quotedSamples(ctx: ToolCtx, args: Pick<QuoteArgs, "chon" | "logo">): Promise<{ materials: QuoteMaterial[]; logoId: string | null } | null> {
  const numbers = args.chon.flatMap((c) => (c.o.length > 0 ? c.o : c.anh != null ? [c.anh] : []));
  // "ảnh 2 số 3" là cách nói của catalog cũ
  if (numbers.length === 0 || args.chon.some((c) => c.anh != null && c.o.length > 0) || saysCatalogCell(userWords(ctx)?.[0])) return null;
  const f = folderOf(ctx);
  let batch = (await sentBatchOf(ctx.chat.chatId, ctx.quotedAt)).filter((i) => !f || i.customerId === f.customerId);
  if (batch.length === 0 || batch.some((i) => i.kind !== "DESIGN")) return null;
  if (args.logo) {
    const l = await resolveLogo(ctx, args.logo);
    if ("error" in l) return null;
    batch = batch.filter((i) => i.logoId === l.id);
  }
  const picked = pickFavorites(batch, numbers);
  if (!picked.ok) return null;
  const materials = picked.items.flatMap((i) => (i.material ? [i.material] : []));
  if (materials.length < picked.items.length) return null;
  const logos = [...new Set(picked.items.flatMap((i) => ("logoId" in i && i.logoId ? [i.logoId] : [])))];
  return { materials, logoId: logos.length === 1 ? logos[0] : null };
}

/** Việc bot làm gần nhất trong cuộc chat (catalog, thiết kế, hoặc gửi lại ảnh cũ): cho biết đang nói về logo và mẫu nào. */
function latestTask(chatId: string) {
  return db.zaloBotTask.findFirst({ where: tasksOf(chatId), orderBy: { createdAt: "desc" }, select: { kind: true, sessionId: true, logoId: true, createdAt: true } });
}

/** "Mẫu vừa thiết kế" chỉ còn nghĩa trong ngần này thời gian; lâu hơn thì hỏi lại chất liệu cho chắc. */
const DESIGN_CONTEXT_MAX_AGE_MS = 24 * 3600_000;

type QuoteArgs = {
  logo?: string;
  chat_lieu: string[];
  chon: { anh?: number | null; o: number[] }[];
  rong_cm?: number;
  cao_cm?: number;
  so_luong: number[];
  muc?: ComplexityLevel | null;
};

const tinhGia: ToolDef<QuoteArgs> = {
  name: "tinh_gia",
  usage: 'rong_cm hoặc cao_cm*, chon[{"anh","o"[]}] hoặc chat_lieu[mã], logo: mã L hoặc tên thương hiệu, so_luong[], muc',
  // Lời mô tả viết gọn và có ví dụ là có chủ ý (đã thử với model thật): thiếu ví dụ "ngang 5cm" thì model hỏi lại "ngang có phải
  // chiều rộng không"; thiếu câu về số ô (kể cả cách nói "mẫu số 3") thì model hỏi tên chất liệu dù người ra lệnh đã nói số ô.
  description:
    'Tính giá sản xuất rồi tự gửi bảng giá. Kích thước logo đổi ra cm, có bề ngang hoặc chiều cao là đủ ("ngang 5cm" → rong_cm 5; "cao 3cm" → cao_cm 3; "40x30mm" → rong_cm 4, cao_cm 3). Chất liệu (tối đa 3): số ô trên catalog gần nhất ("ảnh 1 số 2 và 3", "hình 1 số 2 và 3" → chon = [{"anh":1,"o":[2,3]}]; "mẫu số 3" → [{"anh":null,"o":[3]}]), hoặc mã (chat_lieu), hoặc bỏ trống cả hai = các chất liệu của lần thiết kế vừa xong. Bỏ trống: logo = logo đang làm trong cuộc chat; so_luong = các mốc chuẩn; muc = "vua" (còn "don_gian", "phuc_tap", "rat_phuc_tap").',
  schema: z.object({
    logo: text(150).optional(),
    chat_lieu: list(text(60).min(1), 10),
    chon: list(z.object({ anh: z.coerce.number().int().nullish(), o: list(z.coerce.number().int(), 10) }), 10),
    rong_cm: z.preprocess(numberish, z.number().positive().max(1000).optional()),
    cao_cm: z.preprocess(numberish, z.number().positive().max(1000).optional()),
    so_luong: list(z.preprocess(quantityish, z.number().int().min(1).max(10_000_000)), 12),
    muc: z.preprocess(levelOf, z.enum(["DON_GIAN", "VUA", "PHUC_TAP", "RAT_PHUC_TAP"]).nullish()),
  }),
  async run(ctx, args) {
    if (args.muc === null) return { error: 'muc phải là một trong: "don_gian", "vua", "phuc_tap", "rat_phuc_tap". Không rõ thì bỏ trống (mặc định vua).' };
    if (args.rong_cm === undefined && args.cao_cm === undefined) return { error: "Thiếu kích thước logo. Hỏi người ra lệnh logo ngang (hoặc cao) bao nhiêu cm rồi gọi lại tinh_gia kèm rong_cm hoặc cao_cm; không tự đặt kích thước." };
    let quantities = [...new Set(args.so_luong)].sort((a, b) => a - b);
    const quantityAssumed = quantities.length === 0;
    if (quantities.length > MAX_QUOTE_QUANTITIES) return { error: `Mỗi lần tính tối đa ${MAX_QUOTE_QUANTITIES} mốc số lượng. Hỏi người ra lệnh chọn các mốc cần xem.` };
    // Không nói số lượng: tính theo mốc của Cấu hình giá, chưa đặt mốc nào thì theo mốc tham khảo, không để trong nhóm chỉ còn câu "chưa tính được giá" (D213)
    if (quantityAssumed && (await getQuoteConfig()).config.quantities.length === 0) quantities = REFERENCE_QUANTITIES;

    // chất liệu: theo ô trên catalog gần nhất và/hoặc theo mã; không nêu gì thì lấy của lần thiết kế vừa xong (nếu đó là việc gần nhất)
    // lựa chọn chỉ có số ảnh ("ảnh 14") vẫn giữ lại: với catalog đánh số liên tục (D155) đó là mẫu số 14
    const picks = args.chon.filter((c) => c.o.length > 0 || c.anh != null);
    const materials = new Map<string, QuoteMaterial>();
    let catalogLogoId: string | null = null;
    let fromDesign = false;
    const latest = args.logo && (picks.length > 0 || args.chat_lieu.length > 0) ? null : await latestTask(ctx.chat.chatId);
    const samples = await quotedSamples(ctx, { chon: picks, logo: args.logo });
    if (samples) {
      for (const m of samples.materials) materials.set(m.id, m);
      catalogLogoId = samples.logoId;
    } else if (picks.some((c) => c.o.length > 0) || (picks.length > 0 && ctx.lastCatalog)) {
      // vừa có catalog của nhiều logo (D202): tên logo ở tham số logo chỉ ra catalog nào; tên không khớp catalog nào thì xét như không nêu
      let found = await catalogForPick(ctx, args.logo);
      if (found && "error" in found && args.logo) found = await catalogForPick(ctx, undefined);
      if (!found) return { error: "Cuộc chat này chưa có catalog nào do bot làm nên không chọn theo số ô được. Hỏi người ra lệnh mã chất liệu rồi gọi lại tinh_gia với chat_lieu." };
      if ("error" in found) return found;
      const last = found.task;
      const images = await catalogImagesOf(last.sessionId);
      if (images.length === 0) return { final: last.status === "RUNNING" ? "Catalog gần nhất còn đang tạo, xong em gửi rồi anh/chị chọn mẫu để em tính giá nhé." : "Catalog gần nhất chưa có ảnh nào tạo xong để chọn ạ." };
      // catalog cũ (đánh số riêng từng ảnh): lựa chọn chỉ có số ảnh không nói lên mẫu nào, bỏ qua như trước
      const usable = isContinuous(images) ? picks : picks.filter((c) => c.o.length > 0);
      const picked = usable.length > 0 ? resolvePicks(images, usable.map((c) => ({ image: c.anh ?? null, cells: c.o })), []) : { ok: true as const, materials: [] };
      if (!picked.ok) return { final: picked.error };
      for (const m of picked.materials) materials.set(m.materialId, { id: m.materialId, code: m.code, name: m.name });
      catalogLogoId = last.logoId ?? (await db.consultSession.findUnique({ where: { id: last.sessionId }, select: { logoId: true } }))?.logoId ?? null;
    }
    if (args.chat_lieu.length > 0) {
      const all = await db.material.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true } });
      for (const raw of args.chat_lieu) {
        const hit = await materialSaid(ctx, all, raw, args.logo);
        if ("error" in hit) return hit;
        materials.set(hit.id, hit);
      }
    }
    let designLogoId: string | null = null;
    if (materials.size === 0 && latest?.kind === "DESIGN" && Date.now() - latest.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS) {
      const session = await db.consultSession.findUnique({
        where: { id: latest.sessionId },
        select: { logoId: true, selectedMaterials: { where: { material: { isActive: true } }, select: { material: { select: { id: true, code: true, name: true } } } } },
      });
      const chosen = session?.selectedMaterials.map((x) => x.material) ?? [];
      if (chosen.length > MAX_QUOTE_MATERIALS) {
        return { error: `Lần thiết kế gần nhất có ${chosen.length} chất liệu (${chosen.map((m) => m.code).join(", ")}), mỗi lần tính giá tối đa ${MAX_QUOTE_MATERIALS}. Hỏi người ra lệnh tính những chất liệu nào rồi gọi lại tinh_gia với chat_lieu.` };
      }
      for (const m of chosen) materials.set(m.id, m);
      fromDesign = materials.size > 0;
      designLogoId = session?.logoId ?? null;
    }
    if (materials.size === 0) return { error: 'Thiếu chất liệu (cuộc chat cũng chưa có lần thiết kế nào vừa xong để lấy theo). Hỏi người ra lệnh tính giá chất liệu nào: mã chất liệu, hoặc ô trên catalog ("ảnh 2 số 3"); không tự chọn thay.' };
    if (materials.size > MAX_QUOTE_MATERIALS) return { error: `Mỗi lần tính giá tối đa ${MAX_QUOTE_MATERIALS} chất liệu (đang có ${materials.size}). Hỏi người ra lệnh chọn ${MAX_QUOTE_MATERIALS} chất liệu cần báo trước.` };

    // logo: nêu rõ; không thì logo của catalog đã chọn ô, của lần thiết kế vừa lấy chất liệu, rồi tới việc gần nhất trong cuộc chat
    let logoId: string | null = null;
    if (args.logo) {
      const l = await resolveLogo(ctx, args.logo);
      if ("error" in l) return l;
      logoId = l.id;
    } else {
      logoId = catalogLogoId ?? designLogoId ?? latest?.logoId ?? ctx.lastCatalog?.logoId ?? null;
      if (!logoId && folderOf(ctx)) {
        const d = await folderDefaultLogo(ctx);
        if (!("error" in d)) logoId = d.id;
        else if (!d.empty) return { error: d.error };
      }
    }
    if (!logoId) return { error: 'Chưa biết tính giá cho logo nào: cuộc chat này chưa có catalog hay thiết kế nào do bot làm. Hỏi người ra lệnh tên thương hiệu rồi gọi lại tinh_gia kèm "logo" (logo chưa có trong hệ thống thì làm catalog trước bằng tao_catalog).' };
    const logo = await db.logo.findUnique({ where: { id: logoId }, select: { brand: { select: { name: true } } } });
    if (!logo) return { error: "Logo này không còn trong hệ thống." };

    const complexity: ComplexityLevel = args.muc ?? "VUA";
    let widthMm: number;
    let heightMm: number | null;
    if (args.rong_cm !== undefined) {
      widthMm = cmToMm(args.rong_cm);
      heightMm = args.cao_cm === undefined ? null : cmToMm(args.cao_cm);
    } else {
      // chỉ có chiều cao: suy bề ngang theo tỉ lệ khung bao thật của logo (ngược với trang web, nơi gõ bề ngang ra chiều cao)
      const shape = await probeLogo(logoId);
      if ("error" in shape) return { error: shape.error };
      heightMm = cmToMm(args.cao_cm!);
      widthMm = Math.round(heightMm * shape.ratio * 10) / 10;
    }
    // Luôn lấy góc nhìn của sale: tin Zalo không bao giờ cần bảng thông số chỉ dành cho quản trị viên.
    const actor = { id: ctx.user.id, role: "SALE" as const };
    const blocks: QuoteBlock[] = [];
    const saveable: { materialId: string; materialLabel: string }[] = [];
    let size: { widthMm: number; heightMm: number; warnings: string[] } | null = null;
    for (const m of materials.values()) {
      const r = await quoteForUser(actor, { logoId, materialId: m.id, widthMm, heightMm, complexity, quantities: quantities.length > 0 ? quantities : undefined }, { suggest: false, cut: "run" }); // "run": giá báo trong tin phải khớp báo giá được lưu sau đó (lưu cũng tính đủ)
      if ("error" in r) return { final: `Em chưa tính được giá: ${r.error}` };
      size ??= { widthMm: r.logo.widthMm, heightMm: r.logo.heightMm, warnings: r.logo.warnings };
      blocks.push({ materialLabel: r.materialLabel, view: r.view as SaleQuoteView });
      if (r.view.ok) saveable.push({ materialId: m.id, materialLabel: r.materialLabel });
    }
    if (!size) return { error: "Thiếu chất liệu." };

    // nhớ lại đúng các tham số đã tính để lệnh luu_bao_gia lưu y như vậy (chiều cao là số đã quy ra từ tỉ lệ logo)
    ctx.thread.state.quote =
      saveable.length > 0
        ? { at: new Date().toISOString(), brand: logo.brand.name, items: saveable.map((x) => ({ logoId: logoId!, materialId: x.materialId, materialLabel: x.materialLabel, widthMm: size!.widthMm, heightMm: size!.heightMm, complexity, quantities: quantities.length > 0 ? quantities : null })) }
        : null;

    const input = { brand: logo.brand.name, widthMm: size.widthMm, heightMm: size.heightMm, complexity, complexityAssumed: args.muc === undefined, quantityAssumed, blocks, logoWarnings: size.warnings, fromDesign };
    return { final: guarded(ctx) ? groupQuoteText(input) : staffQuoteText(input, { canSave: saveable.length > 0 }) };
  },
};

const luuBaoGia: ToolDef<{ ghi_chu?: string }> = {
  name: "luu_bao_gia",
  usage: "ghi_chu",
  description: "Lưu bảng giá VỪA TÍNH (lệnh tinh_gia gần nhất) thành báo giá nháp; muốn đổi số thì tinh_gia lại trước.",
  schema: z.object({ ghi_chu: text(1000).optional() }),
  async run(ctx, args) {
    const q = ctx.thread.state.quote;
    if (!quoteAlive(q)) return { error: "Chưa có bảng giá nào vừa tính trong mạch này để lưu (hoặc đã lưu rồi, hoặc tính đã quá 2 giờ). Ra lệnh tinh_gia trước." };
    const where = ctx.isGroup ? `nhóm ${ctx.groupName ?? "Zalo"}` : "chat riêng";
    const note = [`Lập qua Zalo (${where}).`, clean(args.ghi_chu, 1000)].filter(Boolean).join(" ");
    const appUrl = getEnv().APP_URL.replace(/\/+$/, "");
    const saved: SavedQuote[] = [];
    const failed: FailedSave[] = [];
    for (const it of q.items) {
      // saveQuote tự kiểm tra quyền trên khách (sale chỉ lưu cho khách mình phụ trách) và tính lại từ đầu trên máy chủ
      const r = await saveQuote(ctx.user, { logoId: it.logoId, materialId: it.materialId, widthMm: it.widthMm, heightMm: it.heightMm, complexity: it.complexity, quantities: it.quantities ?? undefined, note });
      if ("error" in r) failed.push({ materialLabel: it.materialLabel, error: /không có quyền/i.test(r.error) ? `${ctx.user.name} không phụ trách khách này nên chưa lưu báo giá được (nhờ người phụ trách hoặc quản trị viên).` : r.error });
      // nhóm Zalo (kể cả nhóm nội bộ) không đưa link web (D158)
      else saved.push({ materialLabel: it.materialLabel, id: r.id, measureRequested: r.measureRequested, url: !ctx.isGroup && appUrl.startsWith("https://") ? `${appUrl}/quote/${r.id}` : null });
    }
    if (saved.length > 0) ctx.thread.state.quote = null; // đã lưu: nhắn "lưu" lần nữa không tạo báo giá trùng
    return { final: savedQuoteText(saved, failed, guarded(ctx)) };
  },
};

/* ---------- Thư mục Yêu thích của khách (D190) ---------- */

/**
 * Lượt ảnh gần nhất bot ĐÃ GỬI vào cuộc chat: ảnh của việc giao xong gần nhất (tạo mới hoặc gửi lại). Lượt "mẫu mới" (D172) làm
 * nhiều thương hiệu trong một lần nên gom mọi việc cùng lượt đó. Số người ra lệnh nói ("thích mẫu 3") là số in trên các ảnh này.
 * Việc còn đang chạy không tính: ảnh của nó chưa tới cuộc chat nên người ra lệnh chưa thể nói về nó.
 */
export async function lastSentBatch(chatId: string): Promise<LoadedFavImage[]> {
  const latest = await db.zaloBotTask.findFirst({ where: { status: "DONE", ...tasksOf(chatId) }, orderBy: [{ finishedAt: "desc" }, { createdAt: "desc" }], select: { sessionId: true, feedId: true } });
  if (!latest) return [];
  const sessionIds = latest.feedId
    ? (await db.zaloBotTask.findMany({ where: { feedId: latest.feedId, status: "DONE", ...tasksOf(chatId) }, orderBy: { createdAt: "asc" }, take: 40, select: { sessionId: true } })).map((t) => t.sessionId)
    : [latest.sessionId];
  const images = await loadFavImages(sessionIds);
  // một lượt ảnh thuộc về một khách: thư mục Yêu thích là của khách đó
  const owner = images.find((i) => i.sessionId === latest.sessionId)?.customerId;
  return owner ? images.filter((i) => i.customerId === owner) : images;
}

/** Số việc tạo ảnh của cuộc chat còn đang chạy hay đang gửi (D220): AI phải biết lượt trước đã xong thì "tiếp tục đi" mới là xin làm tiếp. */
export function runningTaskCount(chatId: string): Promise<number> {
  return db.zaloBotTask.count({ where: { status: { in: ["RUNNING", "DELIVERING"] }, ...tasksOf(chatId) } });
}

/** Gửi xong một lượt ảnh không bao giờ lâu tới mức này: việc xong muộn hơn thế là việc khác. */
const REPLIED_WITHIN_MS = 15 * 60_000;

/**
 * Lượt ảnh mà người ra lệnh đang TRẢ LỜI (reply) vào (D218). Tin của một việc được gửi trước lúc việc đó xong, và các việc của một cuộc
 * chat được giao lần lượt, nên đó là việc xong SỚM NHẤT kể từ giờ gửi của tin (trừ hao vài giây đồng hồ lệch nhau).
 */
async function repliedBatch(chatId: string, sentAt: Date): Promise<LoadedFavImage[]> {
  const task = await db.zaloBotTask.findFirst({
    where: { status: "DONE", createdAt: { lte: sentAt }, finishedAt: { gte: new Date(sentAt.getTime() - 2_000), lte: new Date(sentAt.getTime() + REPLIED_WITHIN_MS) }, ...tasksOf(chatId) },
    orderBy: { finishedAt: "asc" },
    select: { sessionId: true },
  });
  return task ? loadFavImages([task.sessionId]) : [];
}

/** Lượt ảnh mà các số trong lệnh đang nói tới: lượt họ đang trả lời, không thì lượt em gửi gần nhất. */
export async function sentBatchOf(chatId: string, quotedAt: Date | null | undefined): Promise<LoadedFavImage[]> {
  const replied = quotedAt ? await repliedBatch(chatId, quotedAt) : [];
  return replied.length > 0 ? replied : lastSentBatch(chatId);
}

/** Các số trong tham số "mau": AI có lúc đưa một chuỗi "3, 5" hoặc "mẫu 3" thay cho mảng số. */
const numbersArg = z.preprocess(
  (v) => (v == null || v === "" ? [] : (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === "string" ? (x.match(/\d+/g) ?? []).map(Number) : [x]))),
  z.array(z.number().int().min(1).max(9999)).max(30),
);

type FavoriteArgs = { mau: number[]; chat_lieu: string[]; thuong_hieu?: string; phien?: string; khach?: string; bo?: boolean };

const luuYeuThich: ToolDef<FavoriteArgs> = {
  name: "luu_yeu_thich",
  usage: "mau[số in trên ảnh], chat_lieu[mã], thuong_hieu, phien: mã P, khach, bo",
  description:
    'Lưu mẫu khách ƯNG vào thư mục Yêu thích của khách, theo SỐ IN TRÊN ẢNH của lượt ảnh em gửi gần nhất (ảnh cách điệu: lưu mẫu cách điệu; catalog: lưu chất liệu; ảnh thiết kế: lưu cả ảnh). "mau" để trống khi họ nói "mẫu này" mà không nêu số. "chat_lieu": lưu thẳng chất liệu theo mã, không qua số. "thuong_hieu": chỉ khi họ nói kèm tên thương hiệu. "phien": ảnh của một phiên cũ thay cho lượt gần nhất. "bo": true = BỎ khỏi Yêu thích. Lệnh tự báo kết quả. Muốn XEM thư mục Yêu thích thì xem_lich_su.',
  schema: z.object({ mau: numbersArg, chat_lieu: list(text(60), 12), thuong_hieu: opt(NAME_ARG_MAX), phien: opt(20), khach: opt(NAME_ARG_MAX), bo: flag }),
  async run(ctx, args) {
    const f = folderOf(ctx);
    const items: FavoriteItem[] = [];
    let customerId: string | null = f?.customerId ?? null;

    // 1. các món chọn theo số in trên ảnh (hoặc "mẫu này" khi lượt ảnh chỉ có một món)
    const byNumber = args.mau.length > 0 || args.chat_lieu.length === 0;
    if (byNumber) {
      let batch: LoadedFavImage[];
      if (args.phien) {
        const p = resolveRef(ctx.thread.state, args.phien, "P");
        if ("error" in p) return p;
        batch = await loadFavImages([p.id]);
        if (batch.length === 0) return { error: "Phiên này chưa có ảnh nào tạo xong." };
        if (f && batch.some((i) => i.customerId !== f.customerId)) return { error: outsideFolder(f) };
      } else {
        batch = await sentBatchOf(ctx.chat.chatId, ctx.quotedAt);
        // nhóm có thư mục khách: chỉ nhận ảnh của đúng khách đó (D171)
        if (f) batch = batch.filter((i) => i.customerId === f.customerId);
        if (batch.length === 0) {
          return { final: "Dạ, em chưa gửi lượt ảnh nào vào đây nên chưa biết anh/chị nói mẫu nào ạ. Anh/chị nhờ em làm ảnh trước rồi nhắn số mẫu khách ưng, hoặc thả tim mẫu đó ở trang phiên ảnh trên web." };
        }
      }
      const picked = pickFavorites(batch, args.mau, args.thuong_hieu);
      if (!picked.ok) return { final: picked.error };
      items.push(...picked.items);
      customerId ??= batch[0].customerId;
    }

    // 2. chất liệu nêu thẳng theo mã ("lưu chất liệu ZY-12 vào yêu thích")
    if (args.chat_lieu.length > 0) {
      if (!customerId) {
        if (args.khach) {
          const who = await resolveCustomer(ctx, { khach: args.khach });
          if ("error" in who) return who;
          customerId = who.customerId;
        } else {
          customerId = (await lastSentBatch(ctx.chat.chatId))[0]?.customerId ?? null;
          if (!customerId) return { error: 'Chưa biết lưu vào thư mục Yêu thích của khách nào: cần "khach" (mã K hoặc tên). Hỏi người ra lệnh tên khách.' };
        }
      }
      const all = await db.material.findMany({ where: args.bo ? {} : { isActive: true }, select: { id: true, code: true, name: true } });
      for (const raw of args.chat_lieu) {
        const m = await materialSaid(ctx, all, raw, args.thuong_hieu);
        if ("error" in m) return m;
        items.push({ kind: "MATERIAL", material: m, number: null });
      }
    }
    if (!customerId || items.length === 0) return { error: 'Cần "mau" (số in trên ảnh) hoặc "chat_lieu" (mã chất liệu) để biết lưu gì.' };

    const customer = await db.customer.findUnique({ where: { id: customerId }, select: { name: true } });
    if (!customer) return { error: "Khách này không còn trong hệ thống." };

    if (args.bo) {
      const had = new Set(await favoriteKeys(customerId));
      const removed = items.filter((i) => had.has(itemKeyOf(i)));
      if (removed.length > 0) await removeFavorites({ customerId, itemKeys: removed.map(itemKeyOf) });
      return { final: favoriteRemovedText({ customerName: customer.name, removed, missing: items.filter((i) => !had.has(itemKeyOf(i))) }) };
    }

    // cùng hàm với nút thả tim ở trang phiên ảnh trên web
    const saved = await addFavorites({ customerId, items, userId: ctx.user.id, source: "ZALO" });
    const counts = (await favoriteCounts([customerId])).get(customerId) ?? {};
    const appUrl = getEnv().APP_URL.replace(/\/+$/, "");
    // nhóm Zalo không đưa link web (D158); ở chat riêng thì chỉ đường tới thư mục
    const where = ctx.isGroup ? "" : appUrl.startsWith("https://") ? `\nXem trên web: ${appUrl}/customers?favorites=${encodeURIComponent(customerId)}` : `\nXem trên web: Khách hàng > ${customer.name} > Yêu thích.`;
    return { final: `${favoriteSavedText({ customerName: customer.name, added: saved.added, existed: saved.existed, counts })}${where}` };
  },
};

/* ---------- Phát triển tiếp từ mẫu cách điệu đã gửi (D218) ---------- */

type DevelopArgs = { mau: number[]; tranh: number[]; sua?: boolean; so_kieu?: number; chat_lieu: string[]; thuong_hieu?: string; phien?: string; cach?: string; anh_mau?: boolean; ghi_chu?: string };

/** Lượt ảnh của phiên này được gửi xong lúc nào: ảnh họ gửi SAU đó mới là ảnh gửi để nói về nó. */
async function sentTimeOf(chatId: string, image: LoadedFavImage): Promise<Date> {
  const task = await db.zaloBotTask.findFirst({ where: { status: "DONE", sessionId: image.sessionId, ...tasksOf(chatId) }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } });
  return task?.finishedAt ?? image.createdAt;
}

/** Các mẫu của lượt ảnh này đã được lưu Yêu thích (họ vừa khen), mới nhất trước khi quá nhiều; trả theo thứ tự số. */
async function favouredIn(images: LoadedFavImage[]): Promise<FavoriteItem[]> {
  const rows = await db.customerFavorite.findMany({
    where: { kind: "STYLIZE", imageId: { in: images.map((i) => i.id) }, panel: { not: null } },
    orderBy: { createdAt: "desc" },
    take: MAX_SAMPLES,
    select: { imageId: true, panel: true },
  });
  const items = rows.flatMap((r) => {
    const image = images.find((i) => i.id === r.imageId);
    const item = image ? itemOfImage(image, r.panel) : null;
    return item ? [item] : [];
  });
  return items.sort((a, b) => (("number" in a ? a.number : 0) ?? 0) - (("number" in b ? b.number : 0) ?? 0));
}

type DevelopFrom = {
  /** số mẫu gốc; rỗng = họ không chỉ mẫu nào */
  numbers: number[];
  /** ảnh mẫu của nơi khác họ vừa gửi; undefined = chưa tìm, để stylizeWay tự tìm */
  refs?: { id: string; mediaPath: string }[];
};

/**
 * "Tiếp tục đi" là nói mẫu nào, theo ảnh nào (D220). Số họ nói ra thắng hết. Không nói số thì: các mẫu nằm trên đúng ảnh họ đang trả lời;
 * không trả lời ảnh nào thì xem ảnh họ vừa gửi SAU lượt ảnh đó (ảnh của em thì đọc số được khoanh, ảnh nơi khác thì là ảnh mẫu để theo).
 * AI trợ lý chỉ đọc chữ nên hay lấy số chất liệu của lệnh cũ điền vào `mau`: có ảnh mới mà số đó không nằm trong lời họ thì theo ảnh.
 */
async function developFrom(ctx: ToolCtx, args: DevelopArgs, styled: LoadedFavImage[]): Promise<DevelopFrom | { final: string }> {
  const words = userWords(ctx)?.[0];
  const known = styled.flatMap((i) => (i.snapshot.design?.stylize?.ideas ?? []).map((_, k) => (i.snapshot.design?.stylize?.first || 1) + k));
  const said = args.mau.length > 0 && (words === undefined || args.mau.some((n) => mentionsNumber(words, n)));
  const onPhoto = (ctx.quotedNumbers ?? []).filter((n) => known.includes(n));
  // "bỏ mẫu 5, còn lại làm tiếp" khi trả lời ảnh có mẫu 5 đến 8: các mẫu còn lại trên ảnh đó. Có số nằm ngoài ảnh thì họ đang nói về cả album.
  if (args.tranh.length > 0 && onPhoto.length > 0 && !said) return { numbers: args.tranh.every((n) => onPhoto.includes(n)) ? onPhoto.filter((n) => !args.tranh.includes(n)) : [], refs: [] };
  const guess = !said && onPhoto.length > 0 && !(args.mau.length > 0 && args.mau.every((n) => onPhoto.includes(n))) ? onPhoto : args.mau;
  // đang trả lời vào ảnh của em thì "mẫu này" là mẫu trên ảnh đó; chỉ tìm ảnh khác khi họ nói rõ là có ảnh mẫu
  if (styled.length === 0 || (ctx.quotedAt && args.anh_mau !== true)) return { numbers: guess, refs: [] };

  const sentAt = await sentTimeOf(ctx.chat.chatId, styled[0]);
  const { images, lostAt } = await pointedImages(ctx);
  const photos = images.filter((m) => m.id === ctx.pinnedImage?.id || m.createdAt > sentAt).slice(0, MAX_STYLE_REFS);
  if (photos.length === 0) {
    if (ctx.quotedAt) return { numbers: guess, refs: [] };
    if (!said && lostAt && lostAt > sentAt) return { final: lostImageText(lostAt) };
    return args.anh_mau === true ? { numbers: guess } : { numbers: guess, refs: [] };
  }
  const pointed = args.anh_mau === true || pointsAtStyleImage(words);
  if (said && !pointed) return { numbers: args.mau, refs: [] };

  const read = await Promise.all(
    photos.map(async (p): Promise<SentBack | "skip" | null> => {
      // chế độ trò chuyện và bước phân tích đã nhìn ảnh rồi thì theo điều đã thấy
      const kind = ctx.seenKinds?.[p.id];
      if (kind === "SAN_PHAM" || (kind === "LOGO" && !pointed)) return "skip";
      if (kind === "MAU_THAM_CHIEU") return { kind: "outside" };
      if (kind === "ANH_TRO_LY_GUI" && args.mau.length > 0) return { kind: "ours", marked: true, numbers: args.mau };
      return readSentBack({ mediaPath: p.mediaPath, numbers: known, model: ctx.settings.chatModel });
    }),
  );
  const refs = photos.filter((_, i) => {
    const r = read[i];
    return r === null ? pointed : r !== "skip" && r.kind === "outside";
  });
  if (said || onPhoto.length > 0) return { numbers: guess, refs };
  const ours = read.flatMap((r) => (r && r !== "skip" && r.kind === "ours" ? [r] : []));
  const marked = ours.filter((r) => r.marked);
  const seen = [...new Set((marked.length > 0 ? marked : ours).flatMap((r) => r.numbers))];
  const real = seen.filter((n) => known.includes(n));
  // số lạ hoàn toàn thì để nguyên cho pickFavorites nói thẳng là lượt này không có số đó
  if (seen.length > 0) return { numbers: real.length === 0 ? seen : marked.length > 0 || real.length <= MAX_SAMPLES ? real : [], refs };
  if (refs.length > 0) return { numbers: [], refs };
  if (read.some((r) => r === null) && args.mau.length === 0) return { final: 'Em chưa nhìn ra số mẫu trên ảnh anh/chị gửi ạ. Anh/chị nhắn giúp em số mẫu ưng, ví dụ "3 và 7, tiếp tục đi".' };
  return { numbers: args.mau, refs };
}

/** Mọi mẫu của các ảnh này, đúng số in trên ảnh. */
const samplesOf = (images: LoadedFavImage[]): FavoriteItem[] =>
  images.flatMap((i) => (i.snapshot.design?.stylize?.ideas ?? []).flatMap((_, panel) => itemOfImage(i, panel) ?? []));

const ASK_WHICH_TO_FIX = `Anh/chị muốn em sửa mẫu số mấy ạ? Nhắn giúp em số mẫu (tối đa ${MAX_SAMPLES}), hoặc trả lời (reply) vào ảnh có mẫu đó.`;

const phatTrienMau: ToolDef<DevelopArgs> = {
  name: "phat_trien_mau",
  usage: `mau[số in trên ảnh cách điệu, bỏ trống khi họ không nói số], tranh[số các mẫu họ bảo bỏ], sua=true (chỉ khi họ góp ý để chỉnh mẫu đã có), so_kieu (chỉ khi họ nói số lượng, tối đa ${MAX_STYLES}), chat_lieu[mã, chỉ khi họ đổi chất liệu], thuong_hieu, phien: mã P, cach, anh_mau, ghi_chu`,
  description:
    'Làm TIẾP ảnh cách điệu em ĐÃ GỬI: thêm ý tưởng mới, phát triển từ các mẫu họ chọn theo số ("thêm 20 ý tưởng từ mẫu 1 và 8", "ưng mẫu 3, làm thêm vài kiểu giống vậy", "3 và 7, tiếp tục đi"), hoặc họ chỉ nói "tiếp tục đi", "làm tiếp đi". Chương trình tự lấy logo, chất liệu và cho AI xem đúng ảnh các mẫu đó. mau = các số họ nói; họ không nói số thì BỎ TRỐNG, chương trình tự biết từ ảnh họ trả lời, ảnh họ vừa gửi, hoặc mẫu họ đã khen. so_kieu = tổng số ý tưởng mới họ xin ("vài" = 4), gọi MỘT lần; họ không nói thì BỎ TRỐNG, chương trình làm bằng lượt trước. chat_lieu chỉ điền khi họ bảo làm trên chất liệu khác. cach ("ben_trong", "tam_nen", "tu_do") chỉ điền khi họ muốn đổi kiểu so với mẫu gốc ("thôi đừng đặt vào khuôn nữa" = "tu_do"); anh_mau = true khi họ gửi thêm ảnh mẫu để theo. Lệnh tự trả lời.',
  schema: z.object({ mau: numbersArg, tranh: numbersArg, sua: flag, so_kieu: stylesArg, chat_lieu: list(text(60), 10), thuong_hieu: opt(NAME_ARG_MAX), phien: opt(20), cach: opt(40), anh_mau: flag, ghi_chu: text(1000).optional() }),
  async run(ctx, given) {
    let args = given;
    const f = folderOf(ctx);
    let batch: LoadedFavImage[];
    if (args.phien) {
      const p = resolveRef(ctx.thread.state, args.phien, "P");
      if ("error" in p) return p;
      batch = await loadFavImages([p.id]);
      if (f && batch.some((i) => i.customerId !== f.customerId)) return { error: outsideFolder(f) };
    } else {
      batch = await sentBatchOf(ctx.chat.chatId, ctx.quotedAt);
      if (f) batch = batch.filter((i) => i.customerId === f.customerId);
    }
    if (batch.length === 0) return { final: "Dạ, em chưa gửi lượt ảnh cách điệu nào vào đây nên chưa biết mẫu số mấy ạ. Anh/chị nhờ em cách điệu logo trước, rồi nhắn số mẫu ưng để em phát triển tiếp." };
    const styled = batch.filter(isStylizeImage);
    if (styled.length === 0 && args.mau.length === 0) return { error: "Lượt ảnh gần nhất không phải ảnh cách điệu nên không có mẫu nào để làm tiếp. Hỏi lại họ muốn làm tiếp việc gì." };
    const words = userWords(ctx)?.[0];
    // "bỏ mẫu 2 với 5, còn lại ok" (D221): AI liệt kê 18 mẫu còn lại thì hiểu là loại 2 mẫu, không phải chọn 18 mẫu
    const known = [...new Set(samplesOf(styled).flatMap((i) => ("number" in i && i.number != null ? [i.number] : [])))];
    const rejected = rejectedInstead(args.mau, known, words, MAX_SAMPLES);
    if (rejected) args = { ...args, mau: [], tranh: [...new Set([...args.tranh, ...rejected])] };
    args = { ...args, mau: args.mau.filter((n) => !args.tranh.includes(n)) };
    let avoid: { number: number; name: string; desc: string }[] = [];
    if (args.tranh.length > 0) {
      const out = pickFavorites(styled, args.tranh, args.thuong_hieu);
      if (!out.ok) return { final: out.error };
      avoid = out.items.flatMap((i) => (i.kind === "STYLIZE" && i.number != null ? [{ number: i.number, name: i.title, desc: i.detail ?? "" }] : []));
    }
    const from = await developFrom(ctx, args, styled);
    if ("final" in from) return from;

    let items: FavoriteItem[] = [];
    if (from.numbers.length > 0) {
      const picked = pickFavorites(batch, from.numbers, args.thuong_hieu);
      if (!picked.ok) return { final: picked.error };
      items = picked.items;
    } else if (!from.refs?.length) {
      items = (await favouredIn(styled)).filter((i) => !("number" in i && i.number != null && args.tranh.includes(i.number)));
      // lượt vừa rồi là ảnh SỬA vài mẫu, hoặc họ góp ý cho một lượt chỉ có vài mẫu: đang nói về chính các mẫu đó (D221)
      const few = samplesOf(styled).filter((i) => !("number" in i && i.number != null && args.tranh.includes(i.number)));
      if (items.length === 0 && few.length <= MAX_SAMPLES && (args.sua || styled.every((i) => i.snapshot.design?.stylize?.fix))) items = few;
    }
    if (args.sua && items.length === 0 && !from.refs?.length) return { final: ASK_WHICH_TO_FIX };
    if (items.some((i) => i.kind === "MATERIAL")) return { error: "Các số đó là CHẤT LIỆU trên catalog, chưa phải mẫu cách điệu: dùng tao_thiet_ke_tu_catalog với đúng các số ấy." };
    const chosen = items.flatMap((i) => (i.kind === "STYLIZE" && i.panel != null && i.number != null ? [{ ...i, panel: i.panel, number: i.number }] : []));
    if (chosen.length < items.length) return { final: "Lượt ảnh đó không phải ảnh cách điệu nên em chưa phát triển tiếp được ạ. Anh/chị nhờ em cách điệu logo trước, rồi chọn số mẫu ưng giúp em." };
    if (chosen.length > MAX_SAMPLES) return { final: `Một lần em phát triển từ tối đa ${MAX_SAMPLES} mẫu thôi ạ. Anh/chị chọn giúp em các mẫu ưng nhất.` };
    // không chọn mẫu nào: làm thêm ý mới cho đúng logo và chất liệu của cả lượt (D220)
    const wanted = args.thuong_hieu ? squash(args.thuong_hieu) : "";
    const base = chosen.length > 0 ? styled.filter((i) => chosen.some((c) => c.imageId === i.id)) : styled.filter((i) => !wanted || squash(i.brandName).includes(wanted));
    const logoId = base[0]?.logoId;
    if (!logoId || base.some((i) => i.logoId !== logoId)) {
      return { final: chosen.length > 0 ? "Các mẫu này thuộc nhiều logo khác nhau, mỗi lần em phát triển từ mẫu của một logo thôi ạ. Anh/chị chọn mẫu của một logo giúp em." : "Lượt ảnh vừa rồi có nhiều logo, anh/chị muốn em làm tiếp logo nào ạ?" };
    }

    const all = await db.material.findMany({ where: USABLE_MATERIAL, select: { id: true, code: true, name: true } });
    let materials: { id: string; code: string; name: string }[] = [];
    if (args.chat_lieu.length > 0) {
      for (const raw of args.chat_lieu) {
        const m = await materialSaid(ctx, all, raw, base[0].brandName);
        if ("error" in m) return m;
        materials.push(m);
      }
      materials = [...new Map(materials.map((m) => [m.id, m])).values()];
    } else {
      const own = [...new Map(base.flatMap((i) => (i.snapshot.cells?.[0] ? [[i.snapshot.cells[0].materialId, i.snapshot.cells[0].code] as const] : []))).entries()];
      if (chosen.length > 0 && own.length > 1) return { final: `Các mẫu này làm trên ${own.length} chất liệu khác nhau (${own.map(([, code]) => code).join(", ")}). Anh/chị muốn em phát triển trên chất liệu nào ạ?` };
      materials = all.filter((m) => own.some(([id]) => id === m.id));
      if (materials.length === 0) return { final: `Chất liệu ${own[0]?.[1] ?? "của mẫu này"} đang tắt nên em chưa làm tiếp được ạ. Anh/chị cho em mã chất liệu khác nhé.` };
    }
    // mẫu mới cùng kiểu với mẫu gốc, trừ khi họ nói khác (D219). Mẫu gốc lẫn nhiều kiểu, hay là mẫu trong khuôn của trước D222 thì làm tự do.
    // Chỉ có ảnh mẫu của nơi khác mà không có mẫu gốc thì ảnh mẫu quyết định kiểu; nhìn không ra mới theo lượt trước.
    const ways = new Set(base.map((i) => wayOfFlags(i.snapshot.design?.stylize)));
    const origin: StylizeWay = ways.size === 1 ? [...ways][0] : "free";
    const samples = chosen.map((i) => ({ imageId: i.imageId, panel: i.panel, number: i.number }));
    const codes = materials.map((m) => m.code).join(", ");
    const asked = askedStyles(args.so_kieu, words, samples.map((s) => s.number));
    // SỬA mẫu đã có (D221): mỗi mẫu ra đúng một mẫu mới, giữ mọi thứ họ không nhắc tới. Họ xin nhiều mẫu hơn thì là phát triển thêm.
    const extra = asked !== undefined && asked !== samples.length && (words === undefined || mentionsNumber(words, asked));
    if (args.sua && samples.length > 0 && !from.refs?.length && !extra) {
      const moved = args.chat_lieu.length > 0;
      const note = clean(args.ghi_chu, 1000) ?? (moved ? "Giữ nguyên thiết kế, chỉ chuyển sang chất liệu này." : (clean(words, 1000) ?? ""));
      const what = `${sampleNumbers(samples.map((s) => s.number))}${moved ? " trên" : ","} chất liệu ${codes}`;
      return planOrRun(
        ctx,
        {
          exec: { kind: "design_direct", logoId, materialIds: materials.map((m) => m.id), pinIds: [], productType: "", variants: 1, note, stylize: samples.length, fix: true, samples, ...wayFlags(origin), labels: [`${moved ? "Làm lại" : "Sửa lại"} ${what}`] },
          tasks: fixSizes(samples.length).length * materials.length,
          summary: `Em sẽ ${moved ? "làm lại" : "sửa lại"} ${what}.`,
        },
        { inferred: false },
      );
    }
    const fromRefsOnly = chosen.length === 0 && !!from.refs?.length;
    const way = await stylizeWay(ctx, args, fromRefsOnly ? null : origin, { given: from.refs, unsure: origin });
    if ("final" in way) return way;
    const shape = stylizeShape(asked ?? lastStyleCount(styled.filter((i) => i.logoId === logoId), materials.map((m) => m.id)), materials.length);
    const more = samples.length === 0 && way.refs.length === 0;
    const note = clean(args.ghi_chu, 1000) ?? (more ? clean(base[0].snapshot.design?.note, 1000) : null) ?? "";
    return planOrRun(
      ctx,
      {
        exec: {
          kind: "design_direct",
          logoId,
          materialIds: materials.map((m) => m.id),
          pinIds: [],
          productType: "",
          variants: 1,
          note,
          stylize: shape.count,
          ...wayExec(way),
          labels: samples.length > 0 || more ? materials.map((m) => m.code) : [`Chất liệu ${codes}`],
          ...(samples.length > 0 ? { samples } : {}),
          ...(more ? { like: base[0].id } : {}),
          ...(avoid.length > 0 ? { avoid } : {}),
        },
        tasks: shape.images,
        summary: `Em sẽ ${samples.length > 0 ? `phát triển từ ${sampleNumbers(samples.map((x) => x.number))}` : "làm thêm ý mới"}${avoid.length > 0 ? `, tránh kiểu ${sampleNumbers(avoid.map((x) => x.number))}` : ""} trên chất liệu ${codes}: ${shape.text}${wayText(way.way, way.refs.length)}.`,
      },
      { inferred: false, notice: shape.notice },
    );
  },
};

/* ---------- Kịch bản chăm sóc nhóm (D138); phần làm việc nằm ở care-tools.ts ---------- */

// `opt` và `flag` (tham số không bắt buộc, cờ đúng/sai) khai báo ở mục "Tiện ích chung" đầu file: các lệnh thiết kế phía trên cũng dùng.

const xemKichBan: ToolDef<{ nhom?: string; bai?: string }> = {
  name: "xem_kich_ban",
  usage: "nhom: tên nhóm, bai: mã B",
  description:
    'Xem kịch bản chăm sóc: bỏ trống cả hai = danh sách các nhóm; có nhom = các bài từ hôm nay của nhóm đó, kèm mã B; có bai = một bài đủ chữ kèm ảnh ("xem B2", "cho xem ảnh bài B3"). Lệnh tự gửi.',
  schema: z.object({ nhom: opt(150), bai: opt(20) }),
  run: (ctx, args) => showCare(ctx, args),
};

const lenKichBan: ToolDef<{ nhom?: string; so_ngay?: number; tu_hom_nay?: boolean; yeu_cau?: string; anh_da_tao?: boolean }> = {
  name: "len_kich_ban",
  usage: "nhom*: tên nhóm, so_ngay (tối đa 3), tu_hom_nay, yeu_cau, anh_da_tao",
  description:
    'Nhờ AI soạn kịch bản bài đăng cho một nhóm rồi tự gửi danh sách bài. yeu_cau = chủ đề, giọng văn, điều cần nhấn, chép nguyên ý họ ("chủ đề Giáng sinh, giọng vui"). tu_hom_nay = true khi họ muốn có bài ngay hôm nay. Ảnh cho bài tự lấy từ kho mẫu Pinterest; anh_da_tao = true CHỈ khi họ nói rõ muốn dùng ảnh xưởng đã tạo ("dùng ảnh đã tạo", "lấy ảnh thiết kế đã làm cho khách"), không nói thì bỏ trống.',
  schema: z.object({ nhom: opt(150), so_ngay: z.preprocess(numberish, z.number().int().min(1).max(31).optional()), tu_hom_nay: flag, yeu_cau: opt(1000), anh_da_tao: flag }),
  run: (ctx, args) => planCare(ctx, args),
};

const suaBai: ToolDef<{ bai: string; noi_dung?: string; viet_lai?: string; ngay?: string; gio?: string }> = {
  name: "sua_bai",
  usage: "bai*: mã B, noi_dung, viet_lai, ngay, gio",
  description: 'Sửa một bài chưa đăng. noi_dung = nguyên văn mới họ đọc; viet_lai = yêu cầu sửa bằng lời ("ngắn hơn", "thêm lời mời nhắn xưởng") để AI viết lại; ngay ("mai", "thứ 6", DD/MM) và gio (HH:MM) = dời lịch.',
  schema: z.object({ bai: text(20).min(1), noi_dung: opt(4000), viet_lai: opt(1000), ngay: opt(40), gio: opt(40) }),
  run: (ctx, args) => editCarePost(ctx, args),
};

const themBai: ToolDef<{ nhom?: string; noi_dung?: string; y_tuong?: string; ngay?: string; gio?: string }> = {
  name: "them_bai",
  usage: "nhom*: tên nhóm, noi_dung hoặc y_tuong*, ngay, gio",
  description: "Thêm một bài vào lịch đăng của nhóm. noi_dung = nguyên văn họ đọc, hoặc y_tuong = ý để AI viết thành bài. Không nêu giờ = 1 tiếng nữa.",
  schema: z.object({ nhom: opt(150), noi_dung: opt(4000), y_tuong: opt(1000), ngay: opt(40), gio: opt(40) }),
  run: (ctx, args) => addCarePost(ctx, args),
};

const boBai: ToolDef<{ bai: string[] }> = {
  name: "bo_bai",
  usage: "bai*[mã B]",
  description: "Bỏ (không đăng nữa) các bài chưa đăng.",
  schema: z.object({ bai: list(text(20).min(1), 30) }),
  run: (ctx, args) => skipCarePosts(ctx, args),
};

const dangBai: ToolDef<{ bai: string }> = {
  name: "dang_bai",
  usage: "bai*: mã B",
  description: "Đăng NGAY một bài vào nhóm khách, không chờ tới giờ. Lệnh tự hỏi xác nhận trước khi đăng.",
  schema: z.object({ bai: text(20).min(1) }),
  async run(ctx, args) {
    const p = await preparePublish(ctx, args);
    if (!("postId" in p)) return p;
    // Đăng vào nhóm khách không rút lại được: luôn chờ người ra lệnh đồng ý, kể cả khi họ đã nói "đăng ngay"
    ctx.thread.pending = { exec: { kind: "care_publish", postId: p.postId, groupName: p.groupName }, summary: p.summary, tasks: 0, createdAt: new Date().toISOString() };
    return { final: `${p.summary}\nAnh/chị nhắn "ok" để em đăng, hoặc "thôi" để bỏ.` };
  },
};

/* ---------- Logo theo ảnh mẫu tham chiếu, gắn logo lên sản phẩm (D147); phần tạo ảnh là hàm của trang web (D146) ---------- */

/** AI hay viết "theo logo", "màu logo", "theo mẫu"...: quy về hai giá trị của lệnh. */
const colorArg = z.preprocess((v) => {
  if (v == null || v === "") return undefined;
  const t = fold(String(v));
  return /logo|khach/.test(t) ? "theo_logo" : /mau/.test(t) ? "theo_mau" : v;
}, z.enum(["theo_mau", "theo_logo"]).optional());

type RefLogoArgs = { logo?: string; khach?: string; thuong_hieu?: string; chat_lieu: string[]; mau_sac?: "theo_mau" | "theo_logo"; so_phuong_an?: number; ghi_chu?: string; mau_gui_sau?: boolean; mo_ta_mau?: string; giu_nguyen_logo?: boolean; logo_moi?: boolean };

/** Lời tả tấm mẫu dài tối đa ngần này ký tự; phần ghi chú của người ra lệnh nhường chỗ để cả hai còn dưới 1.000 ký tự của một phiên. */
const SAMPLE_DESCRIBE_MAX = 500;

const taoLogoTheoMau: ToolDef<RefLogoArgs> = {
  name: "tao_logo_theo_mau",
  usage: "logo: mã L hoặc tên thương hiệu, khach: tên, thuong_hieu: tên, chat_lieu[mã], mau_sac, so_phuong_an=1, ghi_chu, mau_gui_sau, giu_nguyen_logo, logo_moi",
  // Lời mô tả có ví dụ đúng cách nói của sale để AI không lẫn với tao_catalog hay tao_theo_lich_su. Lệnh ít ảnh chạy luôn
  // không hỏi trước (D163), nên lời nhận việc nói rõ bot lấy ảnh nào làm logo, ảnh nào làm mẫu.
  description:
    'Làm logo theo ẢNH MẪU tham chiếu gửi trong cuộc chat ("làm logo Gió giống mẫu này", "làm logo này theo mẫu", "chuyển ảnh này sang ý tưởng Gió"): vẽ logo thành tấm logo thành phẩm đúng kiểu của mẫu. Logo đã có (logo = ...) thì ảnh gửi GẦN NHẤT là mẫu. Thương hiệu đã có LOGO GỐC thì họ chỉ nêu tên thương hiệu là đủ: điền logo = tên đó, chương trình tự lấy logo gốc, KHÔNG hỏi họ chọn biến thể; chỉ khi họ chỉ đích danh một biến thể mới điền biến thể đó. Logo MỚI (kèm khach, thuong_hieu) cần hai ảnh: ảnh MẪU gửi trước, ảnh LOGO gửi sau cùng; chỉ khi họ nói rõ ngược lại (logo gửi trước, ảnh vừa gửi mới là mẫu) thì mau_gui_sau = true; logo_moi = true khi ảnh logo họ gửi chính là logo cần dùng, không lấy logo đã lưu. Họ vừa gửi HAI ảnh (một logo, một mẫu) mà KHÔNG nêu tên logo nào thì bỏ trống logo: không lấy logo trong hồ sơ thư mục hay logo của việc trước điền vào. chat_lieu (mã chất liệu của xưởng) bỏ trống = chất liệu theo mẫu; mau_sac: "theo_mau" (mặc định) | "theo_logo". Mặc định logo được SẮP XẾP LẠI theo bố cục và KIỂU CHỮ của mẫu (giữ nguyên nội dung chữ và biểu tượng, vẫn nhận ra thương hiệu); họ dặn giữ nguyên logo, không đổi bố cục hay phông chữ thì giu_nguyen_logo = true.',
  schema: z.object({
    logo: opt(150),
    khach: opt(150),
    thuong_hieu: opt(150),
    chat_lieu: list(text(60).min(1), 10),
    mau_sac: colorArg,
    so_phuong_an: variantsArg,
    ghi_chu: opt(1000),
    mau_gui_sau: flag,
    mo_ta_mau: opt(SAMPLE_DESCRIBE_MAX),
    giu_nguyen_logo: flag,
    logo_moi: flag,
  }),
  async run(ctx, args) {
    // người ra lệnh đã đưa ảnh theo từng bước (D164) thì dùng đúng ảnh và đúng vai đó, không dò lại trong cuộc chat
    const stepped = await steppedImages(ctx);
    const { images, lostAt } = stepped ? { images: stepped, lostAt: null } : await recentImageMessages(ctx.chat, 2, ctx.staff, ctx.pinnedImage);
    // ảnh mẫu tải hỏng; hoặc không nêu logo đã có mà ảnh logo (gửi trước ảnh mẫu) tải hỏng: không lấy ảnh hay logo khác thế vào
    if (lostAt && (images.length === 0 || (!args.logo && images.length < 2))) return { final: lostImageText(lostAt) };
    /** Còn thiếu ảnh hoặc tên: giữ lại phần đã có, người ra lệnh chỉ cần gửi nốt phần thiếu. */
    const waitFor = (imageIds: string[], say: string): ToolOutcome => {
      ctx.thread.pending = null; // "ok" sau đó là trả lời cho việc này, không phải việc đang chờ cũ
      ctx.thread.state.flow = newFlow({ images: imageIds, khach: clean(args.khach), thuongHieu: clean(args.thuong_hieu), guiNhom: ctx.target?.name });
      return { final: say };
    };
    if (images.length === 0) return waitFor([], startText(ctx.isGroup, "Em chưa thấy ảnh mẫu nào."));
    // images xếp mới nhất trước
    const [newest, older = null] = images;
    // chất liệu của xưởng (không bắt buộc): theo mã hoặc tên, phải đang bật và có ảnh tham chiếu
    const materials: QuoteMaterial[] = [];
    if (args.chat_lieu.length > 0) {
      const all = await db.material.findMany({ where: USABLE_MATERIAL, select: { id: true, code: true, name: true } });
      for (const raw of args.chat_lieu) {
        const hit = await materialSaid(ctx, all, raw);
        if ("error" in hit) return hit;
        if (!materials.some((m) => m.id === hit.id)) materials.push(hit);
      }
    }
    const variants = args.so_phuong_an ?? 1;
    const invalid = validateRefLogoRequest({ logoCount: 1, materialCount: materials.length, variants });
    if (invalid) return { error: invalid };
    const tasks = refLogoImagesPerLogo(materials.length, variants);
    const colorFrom = args.mau_sac === "theo_logo" ? ("logo" as const) : ("sample" as const);
    // Lời tả TẤM MẪU của bước phân tích (D203), chỉ nhận khi nó đã nhìn ảnh ở lượt này: ảnh mẫu khách chụp thường nhỏ và mờ, AI tạo
    // ảnh nhìn nhầm chất liệu (thử thật: nhãn nhựa vân carbon bị làm thành nhãn dệt, kèm lời tả thì ra đúng). Đi chung ô ghi chú.
    const seenSample = ctx.seenImages?.length ? clean(args.mo_ta_mau, SAMPLE_DESCRIBE_MAX) : null;
    // không ghi "ảnh mấy": kiểu biến tấu gửi ảnh mẫu trước logo (D211), kiểu giữ nguyên gửi logo trước
    const sampleNote = seenSample ? `Tấm mẫu (theo người đã xem ảnh gốc): ${seenSample}` : "";
    const note = [clean(args.ghi_chu, 1000 - (sampleNote ? sampleNote.length + 1 : 0)), sampleNote].filter(Boolean).join("\n");
    // D204: "làm theo thiết kế của mẫu" là sắp xếp lại logo theo bố cục của mẫu, miễn vẫn nhận ra thương hiệu. Họ dặn giữ nguyên logo
    // thì thôi; có chọn chất liệu của xưởng thì cũng giữ nguyên (lời dặn nhánh đó đã sát giới hạn độ dài của model ảnh).
    const restyle = args.giu_nguyen_logo !== true && materials.length === 0;
    const how = `${tasks} ảnh, ${materials.length ? `bằng chất liệu ${materials.map((m) => m.code).join(", ")}` : `chất liệu theo mẫu, màu theo ${colorFrom === "logo" ? "logo" : "mẫu"}`}${variants > 1 ? `, ${variants} phương án` : ""}, ${restyle ? "logo sắp xếp lại theo bố cục và kiểu chữ của mẫu" : "giữ nguyên logo"}`;
    const at = (m: { createdAt: Date }) => `ảnh gửi lúc ${clock(m.createdAt)}`;

    /** Chốt xong ảnh mẫu và logo: kiểm tra trùng việc rồi chạy (hoặc hỏi, theo needsConfirm). */
    const make = async (sample: typeof newest, logo: { id: string; label: string; why?: string } | { image: typeof newest; customerName: string; brandName: string; customerId?: string; brandGuess?: boolean }): Promise<ToolOutcome> => {
      if (await db.zaloBotTask.findFirst({ where: { ...tasksOf(ctx.chat.chatId), kind: "DESIGN", status: "RUNNING", imageMessageId: sample.id }, select: { id: true } })) {
        ctx.thread.state.flow = null;
        return { final: "Em đang làm việc với ảnh này rồi ạ, xong em gửi ngay." };
      }
      const isNew = "image" in logo;
      // hai ảnh gửi chung một album có cùng giờ gửi, "ảnh gửi lúc 16:14" không nói được ảnh nào: gọi ảnh logo theo tên logo (D203)
      const sameClock = isNew && clock(logo.image.createdAt) === clock(sample.createdAt);
      const logoAt = isNew ? (sameClock ? `ảnh có logo "${logo.brandName}"` : at(logo.image)) : "";
      const sampleAt = sameClock ? "ảnh còn lại" : at(sample);
      // đưa từng bước thì người ra lệnh đã biết ảnh nào là gì, khỏi nhắc lại
      const picked = stepped ? "" : isNew ? `Em lấy ${logoAt} làm logo, ${sampleAt} làm mẫu.` : `Em lấy ${sampleAt} làm mẫu.`;
      const guess = isNew && logo.brandGuess ? brandGuessNotice(logo.brandName) : "";
      const summary = isNew
        ? `${guess ? `${guess} ` : ""}Em sẽ lưu ${logoAt} làm logo của "${logo.brandName}" (khách ${logo.customerName}), rồi làm logo đó theo mẫu là ${sampleAt}: ${how}.`
        : `Em sẽ làm ${logo.label}${logo.why ?? ""} theo mẫu là ${sampleAt}: ${how}.`;
      const base = { kind: "ref_logo" as const, sampleMessageId: sample.id, materialIds: materials.map((m) => m.id), colorFrom, variants, note, restyle, picked };
      const exec = isNew ? { ...base, logoId: null, newLogo: { imageMessageId: logo.image.id, customerName: logo.customerName, brandName: logo.brandName, ...(logo.customerId ? { customerId: logo.customerId } : {}) } } : { ...base, logoId: logo.id, newLogo: null };
      const oldImage = !stepped && (isStaleImage(sample.createdAt) || (isNew && isStaleImage(logo.image.createdAt)));
      ctx.thread.state.flow = null;
      return planOrRun(ctx, { exec, tasks, summary }, { inferred: true, oldImage, notice: guess || undefined });
    };
    const existing = async (logoId: string, sample: typeof newest, why?: string) => make(sample, { id: logoId, label: `logo ${await brandOf(logoId)}`, why });

    // D203. Hai ảnh vừa gửi cho chính lệnh này là MỘT CẶP (logo mới + mẫu): không lấy logo đã có thế vào chỗ ảnh logo họ vừa gửi.
    const kindOf = (m: { id: string } | null) => (m ? ctx.seenKinds?.[m.id] : undefined);
    // vai hai ảnh: người ra lệnh nói (mau_gui_sau), không thì theo điều bước phân tích đã nhìn thấy ở từng ảnh
    const swap = stepped ? args.mau_gui_sau : (args.mau_gui_sau ?? swapFromKinds(kindOf(newest), kindOf(older)));
    let pair = false;
    if (older && !stepped) {
      const used = new Set((await db.zaloBotTask.findMany({ where: { ...tasksOf(ctx.chat.chatId), imageMessageId: { in: [newest.id, older.id] } }, select: { imageMessageId: true } })).map((t) => t.imageMessageId));
      const seen = (m: typeof newest) => ({ fresh: m.id === ctx.pinnedImage?.id || m.id === ctx.messageId || !isStaleImage(m.createdAt), used: used.has(m.id), kind: kindOf(m) });
      pair = isCommandPair(seen(newest), seen(older), swap !== undefined);
    }
    /** tên AI điền vào "logo" mà không có logo nào như vậy: nhiều phần là tên nó đọc trên ảnh logo mới */
    let brandHint: string | null = null;

    // D211. Người ra lệnh đưa ảnh logo một cách CHỦ Ý (nói "logo này / logo mới", gửi chung một lượt với mẫu, hay bước phân tích thấy
    // ảnh gửi sau cùng là logo): khi đó làm đúng ảnh đó, không lấy logo đã lưu thế vào, kể cả logo gốc.
    const words = userWords(ctx);
    const sentIsLogo = pair && (args.logo_moi === true || (!!words && saysSentImageIsLogo(words[0])));
    const newestIsLogo = swapFromKinds(kindOf(newest), kindOf(older)) === false;
    const deliberate = sentIsLogo || newestIsLogo || (pair && !!older && sentTogether(older.createdAt, newest.createdAt));
    /** ảnh mẫu khi làm cho một logo ĐÃ CÓ: ảnh gần nhất, trừ khi ảnh gần nhất chính là ảnh logo */
    const sampleForSaved = older && newestIsLogo ? older : newest;
    if (sentIsLogo && args.logo && !looksLikeCode(args.logo)) brandHint = clean(args.logo);

    // 1. người ra lệnh nêu logo đã có: ảnh gần nhất là mẫu
    if (args.logo && !sentIsLogo) {
      const l = await resolveLogo(ctx, args.logo, { forSample: true });
      // Là một cặp mà lời người ra lệnh không hề có tên logo này: AI tự điền (theo hồ sơ thư mục, theo việc hôm trước). Bỏ qua tên đó,
      // làm như một logo mới từ hai ảnh; ở dưới vẫn còn bước 2 nhận ra ảnh đã từng làm catalog.
      const said = "error" in l ? [args.logo] : [args.logo, ...l.names];
      if (pair && !namedInWords(ctx.commandText, said) && ("error" in l || !(await spokeVariant(ctx, l.id)))) {
        if ("error" in l && l.notFound) brandHint = clean(args.logo);
      } else {
        if ("error" in l) return older ? { error: `${l.error} Nếu logo là ảnh MỚI vừa gửi trong cuộc chat thì bỏ trống "logo", đưa "khach" và "thuong_hieu".` } : l;
        // bước phân tích thấy ảnh mới nhất chính là ảnh LOGO và ảnh trước nó mới là mẫu: lấy đúng ảnh mẫu, không lấy ảnh logo làm mẫu
        return make(sampleForSaved, { id: l.id, label: l.label });
      }
    }
    // 2. một trong hai ảnh bot đã từng làm catalog: chính nó là logo, ảnh kia là mẫu
    if (older && !stepped) {
      const olderLogo = await scopedLogoMadeFrom(ctx, older.id);
      if (olderLogo) return existing(olderLogo, newest);
      const newestLogo = await scopedLogoMadeFrom(ctx, newest.id);
      if (newestLogo) return existing(newestLogo, older);
    }
    // 3. logo mới từ hai ảnh: mẫu gửi trước, logo gửi sau cùng (D163), trừ khi họ nói ngược lại
    const named = clean(args.khach) ?? clean(args.thuong_hieu);
    /** `unsure` = chưa ai nói hay nhìn ra ảnh nào là logo, mà trợ lý lại đang làm dở một logo khác: đưa lại ảnh định lấy làm logo để họ kiểm */
    const newLogo = async (unsure = false): Promise<ToolOutcome> => {
      const folder = folderOf(ctx);
      const asked = clean(args.khach);
      // nhóm có thư mục khách (D171): khách là thư mục này; thương hiệu do người ra lệnh nói, hoặc bot tự đọc từ ảnh logo và tin nhắn nhóm
      if (folder && asked && squash(asked) !== squash(folder.name)) return { error: `${outsideFolder(folder)} Nếu "${asked}" là tên thương hiệu thì đưa vào "thuong_hieu" và bỏ trống "khach".` };
      const customerName = folder ? folder.name : (asked ?? groupCustomer(ctx) ?? clean(args.thuong_hieu));
      let brandName = clean(args.thuong_hieu) ?? brandHint ?? (folder ? null : customerName);
      if (!older || !customerName || (!brandName && !folder)) return { error: "Logo mới này của khách hàng và thương hiệu nào? Hỏi người ra lệnh tên khách và tên thương hiệu rồi gọi lại tao_logo_theo_mau kèm khach, thuong_hieu." };
      const owner = folder ? null : await db.customer.findFirst({ where: { name: customerName }, include: { owner: { select: { name: true } } } });
      if (owner && !canEditCustomer(ctx.user, owner)) return { error: `Khách "${owner.name}" do ${owner.owner.name} phụ trách nên ${ctx.user.name} không thêm logo vào được. Báo người ra lệnh nhờ ${owner.owner.name} hoặc quản trị viên làm.` };
      const [logoImage, sample] = swap === true ? [older, newest] : [newest, older];
      // hai ảnh chọn gửi một lượt mà chưa ai biết ảnh nào là logo: thứ tự tới nơi không đáng tin, đưa lại ảnh định lấy làm logo để họ kiểm (D164)
      if (!stepped && swap === undefined && (unsure || sentTogether(older.createdAt, newest.createdAt))) {
        waitFor([sample.id, logoImage.id], "");
        const flow = ctx.thread.state.flow!;
        // nhóm đã cho biết khách (thư mục khách, tên nhóm): nhắn "ok" là đủ để làm, không hỏi lại tên (D203)
        if (!flow.khach && !flow.thuongHieu) flow.khach = customerName;
        flow.checking = true;
        await showLogoCheck(ctx, logoImage.id, true);
        return { final: "" };
      }
      let brandGuess = false;
      if (!brandName) {
        brandName = await guessBrand(ctx, logoImage.mediaPath);
        // không đọc được: giữ hai ảnh, người ra lệnh chỉ cần nhắn tên thương hiệu
        if (!brandName) return waitFor([older.id, newest.id], ASK_BRAND_REF);
        brandGuess = true;
      }
      return make(sample, { image: logoImage, customerName, brandName, ...(folder ? { customerId: folder.customerId } : {}), brandGuess });
    };
    // D211. Lời họ nhắc một thương hiệu đã có logo gốc mà AI không điền tham số nào: làm logo gốc theo mẫu, không hỏi lại
    if (!stepped && !named && !deliberate && words && folderOf(ctx)) {
      const logos = await folderLogos(ctx);
      const spoken = originalSpokenOf(words[0], logos);
      if (spoken) return existing(spoken.id, sampleForSaved);
    }
    if (older && named) {
      // Thương hiệu nêu ra đã có logo gốc (D211): làm logo gốc theo mẫu, không lưu ảnh kia thành logo mới. Trừ khi họ kê cả khách lẫn
      // thương hiệu (thêm logo mới), hoặc đưa ảnh logo một cách chủ ý.
      const adding = !!clean(args.khach) && !!clean(args.thuong_hieu) && squash(args.khach!) !== squash(folderOf(ctx)?.name ?? "");
      const original = stepped || deliberate || adding ? null : await originalOfNamed(ctx, clean(args.thuong_hieu) ?? named);
      return original ? make(sampleForSaved, { id: original.id, label: original.label }) : newLogo();
    }
    // nêu tên mà mới có MỘT ảnh: đúng tên một thương hiệu đã có thì làm cho logo đó, không thì còn thiếu ảnh logo. Không lấy
    // logo khác thế vào, vì việc ít ảnh chạy luôn không ai kịp ngăn
    if (named) {
      const brand = clean(args.thuong_hieu) ?? named;
      const known = await resolveLogo(ctx, brand, { forSample: true });
      // tên khách của thư mục mà khách có logo gốc: đó là logo của khách
      const ofFolder = !("error" in known) && known.original && squash(brand) === squash(folderOf(ctx)?.name ?? "");
      if (!("error" in known) && (ofFolder || known.names.some((n) => squash(n) === squash(brand)))) return make(newest, { id: known.id, label: known.label });
      return waitFor([newest.id], `Dạ, em lấy ảnh vừa gửi làm mẫu. Còn thiếu ảnh logo của "${brand}", anh/chị gửi giúp em ạ.`);
    }
    if (stepped && older) return waitFor([older.id, newest.id], ASK_NAMES);
    // 4. không nêu gì: logo bot đang làm trong cuộc chat này (việc gần nhất trong 24 giờ), ảnh gần nhất là mẫu. Hai ảnh vừa gửi là một
    // cặp logo + mẫu thì KHÔNG đi lối này (D203): ca thật, trợ lý đem logo làm hôm trước ra làm theo và bỏ hẳn ảnh logo vừa gửi.
    const latest = stepped ? null : await latestTask(ctx.chat.chatId);
    const ongoing = !!latest?.logoId && Date.now() - latest.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS && (await inFolder(ctx, latest.logoId));
    if (ongoing && !pair) {
      // làm theo mẫu thì logo gốc cùng thương hiệu đi trước logo đang làm dở (D211)
      const kept = await logoById(ctx, latest!.logoId!, { forSample: true });
      if ("error" in kept) return kept;
      return existing(kept.id, newest, kept.id === latest!.logoId ? " (logo đang làm trong cuộc chat này)" : "");
    }
    // cả thư mục là một thương hiệu đã có logo gốc mà họ chỉ đưa mẫu: làm logo gốc, không hỏi lại (D211)
    if (!stepped && !pair && folderOf(ctx)) {
      const sole = soleOriginal(await folderLogos(ctx));
      if (sole) return existing(sole.id, newest);
    }
    // 5. có hai ảnh và đang ở nhóm đã đặt tên hoặc có thư mục khách: coi là logo mới của khách nhóm này. Đang làm dở một logo khác mà
    // chưa ai nhìn ảnh thì hai cách hiểu đều có lý: đưa lại ảnh định lấy làm logo để người ra lệnh kiểm, không tự chạy.
    if (older && (groupCustomer(ctx) || folderOf(ctx))) return newLogo(ongoing);
    if (older) return waitFor([older.id, newest.id], ASK_NAMES);
    return waitFor([newest.id], SAMPLE_TAKEN);
  },
};

type OnProductArgs = { anh: number[]; mau_so: number[]; mau: string[]; phien?: string; logo?: string; hinh_gui?: boolean; san_pham?: string; vi_tri?: string; tu_tao?: boolean; ghi_chu?: string };

/** Phiên "logo theo mẫu" mà lệnh gắn lên sản phẩm nói tới: theo mã P, hoặc lượt gần nhất bot làm trong cuộc chat. */
async function refLogoSessionFor(ctx: ToolCtx, phien: string | undefined): Promise<{ id: string; logoId: string; createdAt: Date } | { error: string }> {
  const pick = { id: true, type: true, parentId: true, aiAnalysis: true, logoId: true, createdAt: true } as const;
  type Row = { id: string; type: string; parentId: string | null; aiAnalysis: unknown; logoId: string; createdAt: Date };
  /** phiên logo theo mẫu thì lấy chính nó; lượt gắn lên sản phẩm thì lấy phiên logo theo mẫu gốc của nó */
  const rootOf = async (s: Row | null): Promise<Row | null> => {
    const mode = s ? readSessionMode(s.aiAnalysis)?.kind : undefined;
    if (s && mode === "refLogo") return s;
    if (s && mode === "onProduct" && s.parentId) return db.consultSession.findUnique({ where: { id: s.parentId }, select: pick });
    return null;
  };
  if (phien) {
    const p = resolveRef(ctx.thread.state, phien, "P");
    if ("error" in p) return p;
    const root = await rootOf(await db.consultSession.findUnique({ where: { id: p.id }, select: pick }));
    return root ?? { error: "Phiên này không phải phiên làm logo theo mẫu nên không gắn lên sản phẩm được. Làm logo theo mẫu trước bằng tao_logo_theo_mau." };
  }
  const recent = await db.zaloBotTask.findMany({ where: { ...tasksOf(ctx.chat.chatId), kind: "DESIGN" }, orderBy: { createdAt: "desc" }, take: 15, select: { session: { select: pick } } });
  for (const t of recent) {
    const root = await rootOf(t.session);
    if (root) return root;
  }
  return { error: "Cuộc chat này chưa có lượt làm logo theo mẫu nào do bot làm. Làm logo theo mẫu trước (tao_logo_theo_mau), hoặc đưa mã P của phiên logo theo mẫu (xem_lich_su)." };
}

/**
 * Ảnh sản phẩm gửi rời (không kèm lời nhắn, không reply) chỉ được lấy khi gửi trong khoảng này trước lệnh: chủ dự án yêu cầu bot
 * KHÔNG tự lấy ảnh cũ bất kỳ trong nhóm làm sản phẩm (ảnh mẫu, catalog, ảnh khách gửi), chỉ ảnh được chỉ định hoặc tự tạo.
 */
const PRODUCT_IMAGE_WINDOW_MS = 10 * 60_000;

const ganLogoLenSanPham: ToolDef<OnProductArgs> = {
  name: "gan_logo_len_san_pham",
  usage: "anh[số ảnh logo theo mẫu], mau_so[số MẪU in trên ảnh cách điệu/thiết kế em vừa gửi], mau[mã M], phien: mã P, logo: mã L hoặc tên thương hiệu (gắn LOGO GỐC), hinh_gui, san_pham, vi_tri, tu_tao, ghi_chu",
  description:
    'Gắn logo lên sản phẩm ("gắn logo lên áo này", "ghép ảnh 2 vào sản phẩm này", "gắn mẫu 3 lên áo này", "gắn logo gốc Gió lên túi này", "tự tạo ảnh áo thun trắng rồi gắn logo Gió lên ngực trái", gửi ảnh logo kèm "xem hình logo này gắn trên tay áo khoác gió"). HÌNH GẮN, chọn một trong bốn: (a) MẪU cách điệu / thiết kế theo SỐ IN TRÊN ẢNH của lượt ảnh em gửi gần nhất: mau_so ("mẫu 3", "mẫu số 2 và 5" → [3] / [2,5]); (b) ảnh logo ĐÃ TẠO bằng tao_logo_theo_mau: anh = số ảnh ("ảnh 2" → [2]; bỏ trống = mọi ảnh của lượt đó; phien = mã P, bỏ trống = lượt gần nhất); (c) họ nói "logo gốc" / nêu tên thương hiệu, hoặc chưa có lượt nào: logo (mã L hoặc tên thương hiệu); (d) ẢNH HỌ VỪA GỬI (kèm lời nhắn, ngay trước lời nhắn, hoặc ảnh họ reply) chính là hình cần gắn khi họ gọi nó là "hình này", "logo này", "logo trên", "mẫu này": hinh_gui = true, bỏ trống logo, san_pham = sản phẩm họ nói ("hình logo này gắn trên tay áo khoác gió"). Họ vừa gửi HAI ảnh (ảnh logo và ảnh sản phẩm) rồi bảo gắn logo đó lên sản phẩm "như ảnh", "trong ảnh" ("xem logo trên gắn lên tay áo phao giống như ảnh"): cũng hinh_gui = true, KHÔNG tu_tao; chương trình tự nhìn ảnh để biết ảnh nào là hình, ảnh nào là sản phẩm. Ảnh họ gọi là "áo này", "sản phẩm này" là SẢN PHẨM: không hinh_gui. SẢN PHẨM: ảnh gửi KÈM lời nhắn này (khi họ gọi nó là "áo này", "sản phẩm này"), ảnh họ trả lời (reply) vào, hoặc ảnh vừa gửi ngay trước lệnh (ảnh cũ trong cuộc chat không tự lấy), và/hoặc mẫu Pinterest (mau); không có ảnh sản phẩm thì em TỰ VẼ sản phẩm theo san_pham ngay trong ảnh gắn (không tốn thêm lượt). tu_tao = true CHỈ khi họ nói rõ tự tạo / tự vẽ sản phẩm ("tự tạo ảnh áo thun trắng rồi gắn"), hoặc họ không gửi ảnh sản phẩm nào mà tả sản phẩm bằng lời; san_pham khi đó là mô tả ("áo thun trắng cổ tròn"). san_pham = tên hoặc mô tả sản phẩm; vi_tri = chỗ gắn đúng lời họ ("ngực trái", "tay dưới", "góc trên bên phải, nhỏ"); ghi_chu = dặn thêm. Chương trình tự hỏi xác nhận khi cần, đừng tự hỏi trước.',
  schema: z.object({
    anh: list(z.coerce.number().int().min(1).max(99), 24),
    mau_so: numbersArg,
    mau: list(text(20).min(1), ON_PRODUCT_MAX_PRODUCTS),
    phien: opt(20),
    logo: opt(NAME_ARG_MAX),
    hinh_gui: flag,
    san_pham: opt(PRODUCT_DESCRIPTION_MAX),
    vi_tri: opt(200),
    tu_tao: flag,
    ghi_chu: opt(1000),
  }),
  async run(ctx, args) {
    // 1. HÌNH GẮN chỉ bằng số / tên: mẫu theo số in trên ảnh, logo nêu tên, hoặc các ảnh logo đã tạo của lượt "logo theo mẫu"
    let parent: { id: string; logoId: string; createdAt: Date } | null = null;
    let logoId: string;
    let useLogo = false;
    let pieces: { id: string; number: number }[] = [];
    // (a) mẫu cách điệu / ảnh thiết kế chọn theo số in trên ảnh của lượt bot vừa gửi (như luu_yeu_thich): mỗi mẫu cách điệu là một ô
    const extraSources: OnProductSource[] = [];
    let batchLogoId: string | null = null;
    if (args.mau_so.length > 0) {
      const f = folderOf(ctx);
      let batch = await sentBatchOf(ctx.chat.chatId, ctx.quotedAt);
      if (f) batch = batch.filter((i) => i.customerId === f.customerId);
      if (batch.length === 0) return { final: 'Dạ, em chưa gửi lượt ảnh nào vào đây nên chưa biết mẫu số mấy ạ. Anh/chị nhờ em làm ảnh cách điệu hoặc thiết kế trước, rồi gửi ảnh sản phẩm và nhắn "gắn mẫu 3 lên áo này".' };
      const picked = pickFavorites(batch, args.mau_so);
      if (!picked.ok) return { final: picked.error };
      for (const it of picked.items) {
        if (it.kind === "MATERIAL") return { final: "Số đó là một chất liệu trong catalog, chưa phải mẫu logo để gắn ạ. Anh/chị chọn số mẫu trên ảnh cách điệu hoặc ảnh thiết kế, hoặc nhờ em cách điệu logo trên chất liệu đó trước." };
        extraSources.push(it.kind === "STYLIZE" && it.panel != null ? { kind: "panel", imageId: it.imageId, panel: it.panel } : { kind: "image", imageId: it.imageId });
        batchLogoId ??= it.logoId;
      }
      if (!batchLogoId) return { final: "Lượt ảnh đó không còn logo trong hệ thống nên em không gắn được ạ." };
    }
    // logo nêu tên: tra trước (sai tên thì dừng sớm, chưa tốn lượt đọc ảnh nào)
    let namedLogoId: string | null = null;
    if (args.logo) {
      const l = await resolveLogo(ctx, args.logo);
      if ("error" in l) return l;
      namedLogoId = l.id;
    }
    // (d) model chat bảo ảnh gửi kèm lệnh là hình cần gắn. Chương trình còn tự nhìn ảnh ở bước 2 (D195), nên cờ này chỉ là gợi ý.
    const sentIsSource = !!args.hinh_gui;
    // lượt "logo theo mẫu" mà lệnh có thể đang nói tới (mã P, hoặc lượt gần nhất của cuộc chat): hình gắn mặc định khi không có gì khác
    const refSession = namedLogoId || batchLogoId ? null : await refLogoSessionFor(ctx, args.phien);
    parent = refSession && !("error" in refSession) ? refSession : null;

    // 2. ẢNH TRONG CUỘC CHAT: tối đa HAI ảnh gần nhất. Ảnh phải được CHỈ ĐỊNH: trả lời (reply) vào ảnh, gửi kèm chính lời nhắn này,
    //    hoặc vừa gửi trong ít phút trước lệnh (và sau khi phiên logo được tạo, vì ảnh cũ hơn là ảnh mẫu hoặc logo của chính lượt
    //    đó). Ảnh cũ hơn trong cuộc chat (mẫu, catalog, ảnh khách gửi từ trước) không tự lấy: muốn dùng thì reply vào ảnh đó.
    const { images: recent, lostAt } = await recentImageMessages(ctx.chat, ROLE_IMAGES_MAX, ctx.staff, ctx.pinnedImage);
    const since = parent?.createdAt.getTime() ?? 0;
    const isFresh = (at: Date) => Date.now() - at.getTime() <= PRODUCT_IMAGE_WINDOW_MS;
    const pinnedLost = !!ctx.pinnedImage && !ctx.pinnedImage.mediaPath;
    if (lostAt && (isFresh(lostAt) || pinnedLost) && (sentIsSource || (args.mau.length === 0 && !args.tu_tao)) && (pinnedLost || lostAt.getTime() > since)) return { final: lostImageText(lostAt) };
    type ChatImage = (typeof recent)[number];
    const usable = (m: ChatImage | undefined): m is ChatImage => !!m && (m.id === ctx.pinnedImage?.id || ((m.id === ctx.messageId || isFresh(m.createdAt)) && m.createdAt.getTime() > since));
    const chosen = usable(recent[0]) ? recent[0] : null;
    const other = chosen && usable(recent[1]) ? recent[1] : null;

    //    VAI của ảnh (D195): ảnh nào là HÌNH CẦN GẮN, ảnh nào là SẢN PHẨM. Model chat không thấy ảnh, cờ hinh_gui / tu_tao của nó
    //    chỉ đoán theo chữ (đã sai cả hai chiều khi thử thật), và người ra lệnh hay gửi MỘT CẶP ảnh (logo và sản phẩm mẫu, "xem
    //    logo trên gắn lên áo phao như ảnh") mà thứ tự tới nơi không nói được ảnh nào là gì. Vì vậy nhờ AI NHÌN ảnh phân vai;
    //    AI không nhìn ra thì theo cờ như trước. Có ảnh sản phẩm vừa gửi thì gắn lên đúng sản phẩm đó, không vẽ cái khác.
    const said = ctx.commandText;
    const before = said !== undefined && said.length <= 60 ? lastSaid(ctx.thread.state.messages) : null;
    const hints = {
      hintSource: sentIsSource,
      hintSelfMade: !!args.tu_tao,
      selfMade: !!args.tu_tao && (said === undefined || asksSelfMade(said, before)),
      sourceFixed: extraSources.length > 0 || args.anh.length > 0 || !!args.phien || (!!namedLogoId && !sentIsSource),
    };
    const asked = [chosen, other].filter((m): m is ChatImage => !!m);
    // bước phân tích (D200) đã nhìn đúng các ảnh này và ghi vai từng ảnh: lúc cần phân vai thì dùng luôn, khỏi nhờ AI nhìn lại lần nữa
    const seen = asked.map((m) => ctx.seenRoles?.[m.id]);
    const seenRoles = asked.length > 0 && seen.every((r): r is ImageRole => !!r) ? seen : null;
    const roles = shouldAskRoles(asked.length, hints) ? (seenRoles ?? (await readImageRoles({ mediaPaths: asked.flatMap((m) => (m.mediaPath ? [m.mediaPath] : [])), command: said ?? "", model: ctx.settings.chatModel }))) : null;
    const assigned = assignImages(asked.length, roles, hints);
    const sourceMsg = assigned.source === null ? null : asked[assigned.source];
    let productMsg = assigned.product === null ? null : asked[assigned.product];
    if (sentIsSource && asked.length === 0) {
      return { final: `Em chưa thấy hình nào gửi kèm lệnh này để gắn ạ. Anh/chị gửi ảnh logo kèm lời nhắn (ví dụ "gắn hình này lên áo khoác gió, tay dưới")${ctx.isGroup ? " và nhớ tag em" : ""}, hoặc trả lời vào ảnh logo đã gửi giúp em.` };
    }

    // 3. THƯƠNG HIỆU và hình nguồn. Ảnh vừa gửi là hình cần gắn (lưu vào kho rồi gắn như ảnh bất kỳ: tấm logo thành phẩm hay tệp
    //    logo đều được) thì logo chỉ để biết thương hiệu / thư mục chứa ảnh: không gắn logo gốc, không lấy ảnh của lượt logo theo mẫu nào.
    if (namedLogoId) {
      logoId = namedLogoId;
      useLogo = !sourceMsg;
    } else if (batchLogoId) {
      logoId = batchLogoId;
    } else if (sourceMsg) {
      parent = null;
      // ảnh này bot từng lưu thành logo của khách (làm catalog): đúng thương hiệu đó; không thì thư mục của nhóm, rồi việc gần nhất
      const made = await scopedLogoMadeFrom(ctx, sourceMsg.id);
      const fb = made || !folderOf(ctx) ? null : await folderDefaultLogo(ctx);
      const last = made || (fb && !("error" in fb)) ? null : await latestTask(ctx.chat.chatId);
      if (made) logoId = made;
      else if (fb && !("error" in fb)) logoId = fb.id;
      else if (last?.logoId && Date.now() - last.createdAt.getTime() <= DESIGN_CONTEXT_MAX_AGE_MS && (await inFolder(ctx, last.logoId))) logoId = last.logoId;
      else return { final: "Hình này của khách / thương hiệu nào ạ? Anh/chị nói tên thương hiệu (ví dụ: gắn hình này của Gió lên áo khoác gió) để em xếp ảnh vào đúng chỗ." };
    } else if (parent) {
      logoId = parent.logoId;
    } else {
      // chưa có lượt logo theo mẫu: trong nhóm có thư mục khách thì gắn thẳng logo của thư mục, còn lại hỏi logo
      const fb = folderOf(ctx) ? await folderDefaultLogo(ctx) : null;
      const why = refSession && "error" in refSession ? `${refSession.error} ` : "";
      if (!fb || "error" in fb) return { error: `${why}Hoặc gắn thẳng LOGO GỐC của khách: điền logo (mã L hoặc tên thương hiệu).` };
      logoId = fb.id;
      useLogo = true;
    }
    if (parent) {
      // ảnh logo đã xong của lượt đó, đánh số như số "Ảnh N" in ở đầu mỗi ảnh
      const rows = await db.generatedImage.findMany({
        where: { sessionId: parent.id, status: "SUCCESS", originalPath: { not: null }, retries: { none: {} } },
        select: { id: true, materialId: true, variantIndex: true, createdAt: true, layoutSnapshot: true, sheet: { select: { sortOrder: true } } },
      });
      rows.sort(compareSessionImages);
      pieces = rows.map((r, i) => ({ id: r.id, number: (r.layoutSnapshot as unknown as LayoutSnapshot).imageNumber ?? i + 1 }));
      if (pieces.length === 0) {
        const open = await db.generatedImage.count({ where: { sessionId: parent.id, status: { in: ["PENDING", "PROCESSING"] } } });
        return {
          final: open > 0 ? "Ảnh logo theo mẫu còn đang tạo, xong em gửi rồi anh/chị bảo em gắn lên sản phẩm nhé." : 'Lượt làm logo theo mẫu gần nhất chưa có ảnh nào tạo xong để gắn lên sản phẩm ạ. Muốn gắn thẳng logo gốc thì nhắn "gắn logo gốc <tên thương hiệu> lên sản phẩm này".',
        };
      }
      const wanted = [...new Set(args.anh)];
      const missing = wanted.filter((n) => !pieces.some((p) => p.number === n));
      if (missing.length > 0) return { final: `Lượt làm logo theo mẫu đó chỉ có ảnh ${pieces.map((p) => p.number).join(", ")}, không có ảnh ${missing.join(", ")}. Anh/chị nói lại số ảnh logo muốn gắn giúp em ạ.` };
      if (wanted.length > 0) pieces = pieces.filter((p) => wanted.includes(p.number));
    }
    // gắn logo gốc: ảnh vừa gửi có thể chính là ảnh logo đã được lưu thành logo của khách (không phải sản phẩm)
    if (productMsg && useLogo && !parent && (await logoMadeFrom(productMsg.id))) productMsg = null;
    const sourceCount = pieces.length + extraSources.length + (useLogo ? 1 : 0) + (sourceMsg ? 1 : 0);
    const pinIds: string[] = [];
    for (const m of args.mau) {
      const r = resolveRef(ctx.thread.state, m, "M");
      if ("error" in r) return r;
      if (!pinIds.includes(r.id)) pinIds.push(r.id);
    }
    // 4. SẢN PHẨM: ảnh đã chỉ định, mẫu Pinterest, hoặc AI TỰ VẼ theo mô tả ngay trong ảnh gắn (không tốn thêm lượt): khi họ bảo
    //    tự tạo, hoặc khi ảnh gửi kèm là hình cần gắn và họ nói sản phẩm bằng lời
    const productName = clean(args.san_pham, PRODUCT_DESCRIPTION_MAX) ?? "";
    const generate = !productMsg && (args.tu_tao || (sourceMsg && pinIds.length === 0)) ? productName : "";
    if (args.tu_tao && !productMsg && !productName) return { final: "Anh/chị mô tả sản phẩm muốn em tự tạo giúp em ạ (ví dụ: áo thun trắng cổ tròn, túi vải bố, mũ lưỡi trai đen)." };
    if (sourceMsg && !productMsg && pinIds.length === 0 && !productName) return { final: "Hình này gắn lên sản phẩm gì ạ? Anh/chị mô tả sản phẩm (ví dụ: áo khoác gió xanh đậm, túi vải bố) để em tự vẽ rồi gắn, hoặc gửi ảnh sản phẩm kèm lời nhắn giúp em." };
    if (!productMsg && pinIds.length === 0 && !generate) {
      return {
        final: `Em chưa thấy ảnh sản phẩm nào gửi kèm lệnh này${parent ? " (sau khi có ảnh logo)" : ""}; ảnh cũ trong cuộc chat em không tự lấy. Anh/chị gửi ảnh sản phẩm kèm lời nhắn "gắn logo lên sản phẩm này"${ctx.isGroup ? " (nhớ tag em)" : ""}, hoặc trả lời vào ảnh sản phẩm đã gửi, hoặc bảo em tự tạo ảnh sản phẩm (ví dụ "tự tạo ảnh áo thun trắng rồi gắn") giúp em ạ.`,
      };
    }
    const products: Pick<OnProductProduct, "kind">[] = [...(productMsg ? [{ kind: "upload" as const }] : []), ...pinIds.map(() => ({ kind: "pin" as const })), ...(generate ? [{ kind: "generate" as const }] : [])];
    const invalid = validateOnProductRequest({ sourceCount, productCount: products.length });
    if (invalid) return { final: `${invalid} Anh/chị nói rõ số ảnh logo muốn gắn (ví dụ "gắn ảnh 1 và 2") giúp em ạ.` };
    const chatImage = productMsg ?? sourceMsg;
    if (chatImage && (await db.zaloBotTask.findFirst({ where: { ...tasksOf(ctx.chat.chatId), kind: "DESIGN", status: "RUNNING", imageMessageId: chatImage.id }, select: { id: true } }))) {
      return { final: "Em đang gắn logo lên sản phẩm này rồi ạ, xong em gửi ngay." };
    }

    // 5. VỊ TRÍ: vùng / cỡ đọc được từ lời nói đi vào vị trí; nguyên văn lời nói vẫn vào ghi chú cho AI đọc ("ngực trái" là bộ phận sản phẩm)
    const where = clean(args.vi_tri, 200) ?? "";
    const placement = where ? placementFromText(where) : undefined;
    const note = [where ? `Vị trí gắn: ${where}` : "", clean(args.ghi_chu, 1000) ?? ""].filter(Boolean).join(". ").slice(0, 1000);

    const tasks = countOnProductImages(sourceCount, products);
    const what =
      [
        sourceMsg ? `hình gửi lúc ${clock(sourceMsg.createdAt)}` : "",
        pieces.length ? `${pieces.length} ảnh logo (ảnh ${pieces.map((p) => p.number).join(", ")})` : "",
        extraSources.length ? `${extraSources.length} mẫu (số ${[...new Set(args.mau_so)].join(", ")})` : "",
        useLogo ? "logo gốc" : "",
      ]
        .filter(Boolean)
        .join(" và ") || "logo gốc";
    const onWhat = [productMsg ? `ảnh sản phẩm gửi lúc ${clock(productMsg.createdAt)}` : "", pinIds.length ? `${pinIds.length} mẫu Pinterest` : "", generate ? `sản phẩm em tự vẽ (${generate})` : ""].filter(Boolean).join(" và ");
    const extra = [productName && !generate ? `sản phẩm: ${productName}` : "", where ? `vị trí: ${where}${placement ? ` (${placementLabel(placement)})` : ""}` : "", args.ghi_chu ? `ghi chú: ${preview(args.ghi_chu, 120)}` : ""].filter(Boolean).join("; ");
    return planOrRun(
      ctx,
      {
        exec: {
          kind: "on_product",
          parentSessionId: parent?.id ?? null,
          logoId,
          sourceImageIds: pieces.map((p) => p.id),
          useLogo,
          ...(extraSources.length ? { extraSources } : {}),
          sourceMessageId: sourceMsg?.id ?? null,
          productMessageId: productMsg?.id ?? null,
          pinIds,
          generate: generate || null,
          ...(placement ? { placement } : {}),
          productName: generate ? "" : productName,
          note,
        },
        tasks,
        summary: `Em sẽ gắn ${what} của ${await brandOf(logoId)} lên ${onWhat}: ${tasks} ảnh${extra ? ` (${extra})` : ""}.`,
      },
      { inferred: true, oldImage: [productMsg, sourceMsg].some((m) => !!m && isStaleImage(m.createdAt)) },
    );
  },
};

/* ---------- Trí nhớ dài hạn của nhóm (D214) ---------- */

const ghiNho: ToolDef<{ noi_dung: string; ve_ai?: string; loai?: MemoryKind }> = {
  name: "ghi_nho",
  usage: "noi_dung* (một câu đủ ý, kèm ngày hay tên nếu có), ve_ai (tên người trong nhóm; bỏ trống = cả nhóm), loai: GU | CHOT | VIEC | TIN",
  description:
    'Ghi nhớ lâu dài một điều về nhóm này khi họ NHỜ NHỚ ("nhớ giúp là khách chỉ thích màu vàng đồng", "từ nay logo bên này luôn để viền", "ghi lại là thứ Sáu giao mẫu"). GU = sở thích, CHOT = điều đã chốt, VIEC = việc còn dở, TIN = thông tin khác. Chép đúng ý họ, không thêm bớt. Lệnh tự trả lời. Không dùng để xóa hay sửa điều đã nhớ. Họ nhờ NHẮN NHẮC vào một lúc nào đó ("thứ Sáu nhắc chị nhé"): đừng gọi lệnh này, nói thật là em chưa tự nhắn nhắc theo giờ hẹn được, và hỏi họ có muốn em ghi nhớ việc đó không.',
  schema: z.object({
    noi_dung: text(1500).min(1),
    ve_ai: opt(100),
    loai: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.enum(MEMORY_KINDS).optional()).catch(undefined),
  }),
  async run(ctx, args) {
    const note = await rememberNote({ contactId: ctx.chat.id, kind: isMemoryKind(args.loai) ? args.loai : "TIN", person: memoryPerson(args.ve_ai), text: args.noi_dung, byName: ctx.asker?.name ?? ctx.staff.displayName });
    if (note === "empty") return { error: "Chưa có nội dung cần nhớ. Hỏi lại họ muốn nhớ điều gì." };
    if (note === "full") return { final: "Dạ, sổ ghi nhớ của nhóm này đầy rồi nên em chưa ghi thêm được. Anh/chị nhờ nhân viên của xưởng vào web, mục Zalo > Trí nhớ nhóm, xóa bớt điều cũ giúp em ạ." };
    return { final: note.existed ? `Dạ điều này em đang nhớ rồi ạ: ${note.text}` : `Dạ em nhớ rồi ạ: ${note.text}` };
  },
};

const timTinCu: ToolDef<{ tu_khoa?: string; nguoi?: string; tu_ngay?: string; den_ngay?: string }> = {
  name: "tim_tin_cu",
  usage: "tu_khoa (vài từ chính), nguoi (tên người nói), tu_ngay, den_ngay (YYYY-MM-DD)",
  description:
    'Tìm lại các tin nhắn CŨ của chính nhóm này và điều đã ghi nhớ ("hôm trước chốt mẫu nào", "anh Hùng dặn gì về logo", "tuần trước mình bàn gì"). Điền tu_khoa là vài từ có khả năng nằm trong tin (tên logo, mã chất liệu, "chốt"), không chép cả câu hỏi; hỏi theo khoảng thời gian thì điền ngày. Trả về các tin tìm thấy, bạn đọc rồi trả lời ngắn gọn kèm ngày và tên người nói. Không thấy thì thử từ khác một lần, vẫn không có thì nói thật.',
  schema: z.object({ tu_khoa: opt(300), nguoi: opt(100), tu_ngay: opt(20), den_ngay: opt(20) }),
  async run(ctx, args) {
    const today = dayKey(new Date(), getEnv().APP_TIMEZONE);
    const terms = searchTerms(args.tu_khoa ?? "");
    const from = readDay(args.tu_ngay, today);
    const to = readDay(args.den_ngay, today);
    if (terms.length === 0 && !args.nguoi && !from && !to) return { error: "Cần ít nhất một từ khóa, tên người, hoặc ngày để tìm." };
    return { data: await searchGroupTalk({ contactId: ctx.chat.id, terms, person: args.nguoi ?? null, from, to, excludeId: ctx.messageId ?? null }) };
  },
};

/** Lệnh chỉ có ở nhóm dùng trí nhớ dài hạn. */
const MEMORY_TOOLS: ReadonlySet<string> = new Set(["ghi_nho", "tim_tin_cu"]);

/* ---------- Danh sách công cụ ---------- */

const duyetBai: ToolDef<{ bai?: string[]; nhom?: string; bo_duyet?: boolean }> = {
  name: "duyet_bai",
  usage: "bai[mã B] hoặc nhom (mọi bài đang chờ của nhóm), bo_duyet",
  description:
    'Duyệt bài chờ đăng để bài được tự đăng đúng giờ ("duyệt B1 B3", "duyệt hết bài nhóm Gió"). bo_duyet = true khi họ bảo bỏ duyệt. CHỈ dùng khi tin của họ nói rõ chữ "duyệt"; "ok", "được" thì chưa phải lời duyệt. Lệnh tự trả lời.',
  schema: z.object({ bai: list(text(20).min(1), 30), nhom: opt(150), bo_duyet: flag }),
  run: (ctx, args) => approveCare(ctx, args),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mỗi công cụ có kiểu tham số riêng; kiểu được kiểm bằng schema lúc chạy
const TOOLS: ToolDef<any>[] = [timKhach, xemLichSu, timLogoGiong, taoTheoLichSu, taoThietKe, taoCatalog, taoCatalogTuAnhChup, luuLogo, datLogoGoc, taoThietKeTuCatalog, phatTrienMau, taoLogoTheoMau, ganLogoLenSanPham, suaThuongHieu, xacNhan, huy, tinhGia, luuBaoGia, luuYeuThich, xemKichBan, lenKichBan, suaBai, themBai, boBai, duyetBai, dangBai, guiLaiAnh, guiMauPinterest, tienDo, hanMuc, xemChatLieu, hoiKienThuc, timTinCu, ghiNho];

/** Các lệnh chỉ model NHÌN ĐƯỢC ẢNH (bước phân tích, D200) mới điền nổi tham số (D202): không đưa vào lời dặn của model chỉ đọc chữ. */
export const SIGHT_TOOLS: ReadonlySet<string> = new Set(["tao_catalog_tu_anh_chup"]);

export const TOOL_SPECS: ToolSpec[] = TOOLS.map(({ name, usage, description }) => ({ name, usage, description }));
export const TOOL_NAMES: ReadonlySet<string> = new Set(TOOLS.map((t) => t.name));

/**
 * Lược đồ JSON của tham số một lệnh, đọc thẳng từ lược đồ zod mà máy chủ dùng để kiểm (chế độ trò chuyện, D215). Bắt buộc = các tham số
 * có dấu * trong `usage` ("a hoặc b*" = một trong hai, không ép cái nào): danh sách bỏ trống được mà zod vẫn coi là bắt buộc vì nó có giá trị mặc định.
 */
export function toolInputSchema(name: string): { type: "object"; properties: Record<string, unknown>; required: string[] } | null {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  const s = z.toJSONSchema(tool.schema, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, unknown> };
  const properties = s.properties ?? {};
  return { type: "object", properties, required: Object.keys(properties).filter((k) => new RegExp(`(^|, )${k}\\*`).test(tool.usage)) };
}

type Who = Pick<ToolCtx, "botRole" | "access" | "isGroup" | "guarded" | "memory">;

/**
 * Các lệnh có kết quả là ẢNH gửi vào cuộc chat. Ở chat riêng chúng nhận thêm tham số chung "gui_nhom" (D151): tên nhóm Zalo
 * nhận kết quả thay cho chat riêng. Tham số này do runTool xử lý chung, không nằm trong schema của từng lệnh.
 */
export const DELIVERY_TOOLS: ReadonlySet<string> = new Set(["tao_theo_lich_su", "tao_thiet_ke", "tao_catalog", "tao_catalog_tu_anh_chup", "tao_thiet_ke_tu_catalog", "phat_trien_mau", "tao_logo_theo_mau", "gan_logo_len_san_pham", "gui_lai_anh"]);
const TARGET_USAGE = "gui_nhom: tên nhóm Zalo nhận kết quả (chỉ khi họ bảo gửi vào nhóm)";

/**
 * Tìm nhóm nhận kết quả theo tên người ra lệnh nói. Chỉ các nhóm đang bật của ĐÚNG bot đang nhận lệnh: bot gửi vào nhóm của
 * chính nó. Trả `target: null` khi không cần đổi nơi nhận; trả câu nói thẳng với người ra lệnh khi chưa gửi được.
 */
async function resolveTarget(ctx: ToolCtx, name: string): Promise<{ target: DeliveryTarget | null } | { final: string }> {
  if (ctx.isGroup) {
    // đang ở trong nhóm: kết quả vốn đã vào nhóm này. Nhờ gửi sang nhóm khác thì phải nhắn riêng (nhóm có thể có khách đọc tên nhóm kia)
    if (ctx.groupName && matchGroups([{ name: ctx.groupName }], name).length === 1) return { target: null };
    return { final: "Ở trong nhóm thì em gửi kết quả vào chính nhóm này ạ. Muốn em gửi sang nhóm khác, anh/chị nhắn riêng cho em rồi nói tên nhóm cần gửi." };
  }
  if (!(await groupSendEnabled())) return { final: "Chức năng gửi ảnh vào nhóm đang tắt nên em chưa gửi vào nhóm được (quản lý bật ở Kết nối > Zalo > Cài đặt chung). Anh/chị nhắn lại không kèm tên nhóm thì em gửi kết quả về đây." };
  // tài khoản Zalo cá nhân (D165): các nhóm mà tài khoản đã nhận tin (hội thoại kiểu nhóm của đúng tài khoản này); bot: các nhóm đang bật của bot
  const groups = ctx.chat.accountId
    ? (await db.zaloContact.findMany({ where: { accountId: ctx.chat.accountId, chatType: "GROUP" }, orderBy: { displayName: "asc" }, take: 300, select: { chatId: true, displayName: true } })).map((g) => ({ chatId: g.chatId, name: g.displayName }))
    : await db.zaloGroup.findMany({ where: { isActive: true, botId: ctx.chat.botId ?? null, contactId: null }, orderBy: { name: "asc" }, select: { chatId: true, name: true } });
  const names = groups.slice(0, 30).map((g) => `"${g.name}"`).join(", ") + (groups.length > 30 ? ", ..." : "");
  if (groups.length === 0) return { final: "Em chưa ở nhóm Zalo nào đang bật nên chưa gửi vào nhóm được. Anh/chị thêm em vào nhóm, tag em một lần trong nhóm đó rồi nhắn lại giúp em." };
  const hits = matchGroups(groups, name);
  if (hits.length === 1) return { target: { chatId: hits[0].chatId, name: hits[0].name } };
  if (hits.length === 0) return { final: `Em không ở nhóm nào tên "${name}". Các nhóm em đang ở: ${names}. Anh/chị nói lại tên nhóm giúp em ạ.` };
  return { final: `Tên "${name}" khớp ${hits.length} nhóm: ${hits.map((g) => `"${g.name}"`).join(", ")}. Anh/chị nói rõ tên nhóm giúp em ạ.` };
}

/**
 * Các lệnh đưa vào lời dặn của lượt này (D138): đúng vai trò của bot, đúng quyền của người ra lệnh, đúng nơi nhắn. Lệnh không
 * có mặt ở đây mà AI vẫn gọi thì runTool từ chối bằng một câu rõ lý do.
 */
export function toolSpecsFor(who: Who): ToolSpec[] {
  const role = who.botRole ?? "FULL";
  const access = who.access ?? "FULL";
  // có việc nào phải chờ xác nhận không: tạo ảnh, hoặc đăng bài chăm sóc (chỉ ở chỗ không có khách đọc)
  const canPend = access === "FULL" && (roleHas(role, "IMAGES") || (roleHas(role, "CARE") && !guarded(who)));
  return TOOLS.filter((t) => {
    if (t.name === "xac_nhan" || t.name === "huy") return canPend;
    if (!roleAllows(role, t.name) || !toolAllowed(access, t.name)) return false;
    if (MEMORY_TOOLS.has(t.name) && !who.memory) return false;
    return !(guarded(who) && TOOL_CAPABILITY[t.name] === "CARE"); // kịch bản chăm sóc: chat riêng hoặc nhóm nội bộ (D180)
  }).map(({ name, usage, description }) => ({
    name,
    // ở chat riêng, lệnh ra ảnh nhận thêm tên nhóm nhận kết quả (D151)
    usage: !who.isGroup && DELIVERY_TOOLS.has(name) ? [usage, TARGET_USAGE].filter(Boolean).join(", ") : usage,
    description,
  }));
}

/** Dòng bối cảnh thêm cho lời dặn, tùy vai trò của bot và nơi nhắn. */
export function promptNotesFor(who: Who): string[] {
  const careHere = roleHas(who.botRole ?? "FULL", "CARE") && (who.access ?? "FULL") !== "NONE";
  return guarded(who) && careHere ? ["Kịch bản chăm sóc nhóm chỉ làm ở chat riêng với bot hoặc trong nhóm nội bộ của xưởng: họ nhắc tới thì bảo họ nhắn ở đó."] : [];
}

/** Chạy một công cụ theo tên với tham số AI đưa. Tham số sai kiểu hay công cụ ném lỗi đều thành `error` cho AI, không làm sập lượt. */
export async function runTool(ctx: ToolCtx, name: string, rawArgs: Record<string, unknown>): Promise<ToolOutcome> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { error: `Không có lệnh "${name}".` };
  // Vai trò của bot (D138): bot chỉ chạy lệnh thuộc nhóm việc của nó. Máy chủ tự từ chối và tự trả lời.
  const role = ctx.botRole ?? "FULL";
  const pendingCap = name === "xac_nhan" && ctx.thread.pending ? execCapability(ctx.thread.pending.exec) : null;
  if (!roleAllows(role, name, pendingCap)) return { final: roleRefusal(ctx.botName ?? null, role, name) };
  // Quyền "Chỉ tra cứu" (D133): máy chủ tự từ chối và tự trả lời, không để AI quyết định hay nói sai lý do
  if (!toolAllowed(ctx.access ?? "FULL", name)) {
    const what = CARE_WRITE_TOOLS.has(name) ? "sửa hay đăng kịch bản chăm sóc" : name === "luu_logo" ? "lưu logo mới" : name === "dat_logo_goc" ? "đặt logo gốc" : "tạo ảnh";
    if (ctx.asker?.guest) return { final: `Việc ${what} trong nhóm này em chỉ nhận từ nhân viên của xưởng đã ghép nối với em. Anh/chị nhờ nhân viên phụ trách tag em giúp ạ.` };
    return { final: `Tài khoản của ${ctx.user.name} đang ở quyền "${BOT_ACCESS_LABELS.LOOKUP}" nên em chưa ${what} qua Zalo được. Nhờ quản trị viên đổi ở Kết nối > Zalo > Nhân viên và quyền.` };
  }
  if (MEMORY_TOOLS.has(name) && !ctx.memory) return { error: "Cuộc chat này không dùng trí nhớ dài hạn nên không ghi nhớ hay tìm tin cũ được. Nói thật với họ như vậy." };
  // Nơi nhận kết quả (D151): mặc định là cuộc chat này; đồng ý một việc đang chờ thì theo nơi nhận đã chốt lúc hỏi; lệnh ra ảnh
  // có "gui_nhom" thì tìm nhóm đó. Đặt lại ở MỖI lệnh để nơi nhận của lệnh trước trong cùng lượt không dính sang lệnh sau.
  ctx.target = name === "xac_nhan" ? (ctx.thread.pending?.target ?? null) : null;
  if (DELIVERY_TOOLS.has(name) && typeof rawArgs.gui_nhom === "string" && rawArgs.gui_nhom.trim()) {
    const t = await resolveTarget(ctx, rawArgs.gui_nhom.trim().slice(0, 150));
    if ("final" in t) return t;
    ctx.target = t.target;
  }
  const parsed = tool.schema.safeParse(rawArgs);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = `${issue.path.join(".") || "args"}: ${issue.message}`;
    return { error: `Tham số của ${name} chưa đúng (${where}). Xem lại mô tả tham số của lệnh.`, fault: "args", detail: `${where} | args: ${clip(JSON.stringify(rawArgs), 600)}` };
  }
  try {
    return await tool.run(ctx, parsed.data);
  } catch (e) {
    console.error(`Zalo agent: công cụ ${name} lỗi:`, e);
    return {
      error: "Hệ thống đang gặp trục trặc khi chạy lệnh này. Hãy xin lỗi người ra lệnh và nhờ họ thử lại sau ít phút; nếu vẫn chưa được thì báo quản trị viên.",
      fault: "crash",
      detail: `${e instanceof Error ? e.message : String(e)} | args: ${clip(JSON.stringify(rawArgs), 600)}`,
    };
  }
}
