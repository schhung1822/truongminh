import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { adviseOnResult, type ResultAdvice } from "@/lib/advice/run";
import type { AdviceWhat } from "@/lib/advice/result-advice";
import { aiNotice } from "@/lib/ai/notice";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { compareSessionImages } from "@/lib/jobs/order";
import { readAiState } from "@/lib/jobs/ai-state";
import { refinishSession } from "@/lib/jobs/refinish";
import { hintForError } from "@/lib/jobs/error-hint";
import { readSessionMode } from "@/lib/jobs/session-mode";
import type { FavSnapshot } from "@/lib/favorites/pick";
import { sizeSkippedText, sizeText } from "@/lib/design/logo-size";
import { sizedOf, type LayoutSnapshot } from "@/lib/jobs/snapshot";
import { stylizeDoneText } from "@/lib/design/stylize";
import { syncSession } from "@/lib/jobs/process";
import { shared } from "@/lib/jobs/throttle";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import { getStorage } from "@/lib/storage";
import { publicSessionUrl } from "../caption";
import { ZaloError } from "../client";
import { parsePersonalChatId } from "../personal/classify";
import { withReplyTo } from "../personal/client-core";
import { photoQuoteOf, takeTaskPhotoQuote } from "../personal/photo-quote";
import { noteSentPhotos, numberedKind, resultCaption } from "../personal/sent-photos";
import { getChatClient } from "../index";
import { deliverImage } from "../send";
import { getZaloSettings, groupSendEnabled } from "../settings";
import { splitMessage, stripMarkdown } from "../text";
import { numberCount } from "@/lib/imaging/cell-labels";
import { toJpeg } from "@/lib/imaging/webp";
import { deliverPhotos } from "./photo-delivery";
import { sendDueAlbums, type AlbumRun } from "./feed-album";
import { deliverFeed, type FeedDeliveryDeps } from "./feed-delivery";
import { logIssue } from "./issues";
import { CATALOG_BATCH_MS } from "./photo-logos";

const NL = "\n";

/**
 * Giao kết quả của việc nhân viên giao cho bot: theo dõi phiên ảnh đã tạo, khi xong thì gửi ảnh lại đúng cuộc chat đã ra lệnh.
 * Việc ra lệnh ở chat riêng nhưng nhờ gửi vào một nhóm (D151, cột notifyChatId): ảnh vào nhóm đó, còn lời báo "đã gửi", "gửi
 * thiếu", "chưa tạo được" thì về chat riêng đã ra lệnh, vì nhóm có thể có khách đọc.
 * Việc theo dõi chạy trong tiến trình máy chủ; máy chủ khởi động lại thì `resumeBotTasks` (instrumentation.ts) nhặt lại các việc còn dang dở.
 */

const WATCH_INTERVAL_MS = 6_000;
const WATCH_MAX_MS = 25 * 60_000;
const RESUME_MAX_AGE_MS = 40 * 60_000;
const RETRY_DELAYS_MS = [3_000, 8_000];
const STOP_CODES = new Set([401, 410, 422, 429]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const g = globalThis as unknown as { __zaloTaskWatching?: Set<string>; __zaloDeliverTurns?: Map<string, Promise<void>> };

/** Chờ lượt giao trước của cùng cuộc chat tối đa ngần này; quá thì giao luôn, để một lượt gửi treo không chặn mọi việc sau nó. */
const DELIVER_TURN_MAX_MS = 5 * 60_000;

/**
 * Mỗi cuộc chat giao TỪNG việc một (D202): tin "Xong rồi ạ. Catalog của <logo>..." rồi album của đúng logo đó, xong mới tới việc kế.
 * Một lệnh "catalog từ ảnh chụp" lên nhiều catalog gần như cùng lúc; để chúng giao song song thì tin báo và album của các logo xen
 * vào nhau, người trong nhóm không biết album nào của logo nào.
 */
function inChatTurn(chatId: string, run: () => Promise<void>): Promise<void> {
  const turns = (g.__zaloDeliverTurns ??= new Map());
  const before = turns.get(chatId) ?? Promise.resolve();
  const mine = Promise.race([before, sleep(DELIVER_TURN_MAX_MS)]).then(run);
  const settled = mine.catch(() => {});
  turns.set(chatId, settled);
  void settled.then(() => {
    if (turns.get(chatId) === settled) turns.delete(chatId);
  });
  return mine;
}

/** Đồ thật cho bộ giao ảnh của việc "mẫu mới" (D172, feed-delivery.ts). */
const FEED_DEPS: FeedDeliveryDeps = {
  say: (chatId, text) => sayToChat(chatId, text),
  getClient: (chatId) => getChatClient(chatId),
  settings: getZaloSettings,
  loadJpeg: async (path) => toJpeg(await getStorage().get(path)), // ảnh lưu là WebP; gửi Zalo bằng JPEG
  loadPin: fetchPinJpeg, // nhóm chưa có logo nhận nguyên ảnh pin (D230); ảnh quá nặng thì bộ gửi Zalo tự thu nhỏ
  gate: (fn) => shared().zaloSend(fn),
  sleep,
  retryDelaysMs: RETRY_DELAYS_MS,
  stopCodes: STOP_CODES,
};

/** Gửi các album "mẫu mới" đã tới giờ (D197, feed-album.ts) bằng đồ thật. `now` để kiểm thử. */
export function runFeedAlbums(now?: number): Promise<AlbumRun> {
  return sendDueAlbums(FEED_DEPS, { timeZone: getEnv().APP_TIMEZONE, now });
}

/**
 * Gửi tin chữ vào một cuộc chat và lưu vào hội thoại (nếu cuộc chat đã có trong Hộp thư). Không bao giờ ném lỗi.
 * `usage`: số token AI đã dùng để ra được tin này, ghi vào đoạn đầu để trang thống kê Zalo cộng được.
 */
export async function sayToChat(
  chatId: string,
  text: string,
  usage?: { promptTokens: number; completionTokens: number },
  /** `mention` = gắn @ thẳng một người theo mã Zalo (người ra lệnh trong nhóm, D199); `mentionUserId` = tìm nhân viên đã ghép nối của tài khoản web đó */
  opts?: { mentionUserId?: string; mention?: { uid: string; name: string } | null },
): Promise<boolean> {
  const client = await getChatClient(chatId);
  const contact = await db.zaloContact.findUnique({ where: { chatId }, select: { id: true, chatType: true, displayName: true } }).catch(() => null);
  // tin không tới được người ra lệnh: ghi vào nhật ký sự cố (D130), vì ngoài nhật ký máy chủ không còn dấu vết nào khác
  const lost = (why: string, unsent: string) =>
    logIssue({ kind: "SEND_FAILED", chatId, isGroup: contact?.chatType === "GROUP", staffName: contact?.chatType === "GROUP" ? null : contact?.displayName, detail: `${why} | Tin chưa gửi được: ${unsent.slice(0, 400)}` });
  if (!client) {
    await lost("Chưa kết nối bot Zalo hoặc bot của cuộc chat này đang tắt.", text);
    return false;
  }
  const chunks = splitMessage(stripMarkdown(text));
  // tin báo việc xong trong nhóm của tài khoản cá nhân (D166): gắn @tên người giao việc để cả nhóm biết tin này nói với ai
  const mention =
    contact?.chatType !== "GROUP" ? undefined : opts?.mention && parsePersonalChatId(chatId) ? opts.mention : opts?.mentionUserId ? await mentionOf(chatId, opts.mentionUserId) : undefined;
  for (const [i, chunk] of chunks.entries()) {
    let error: string | null = null;
    let zaloId: string | undefined;
    try {
      zaloId = (await client.sendMessage(chatId, chunk, i === 0 && mention ? { mention } : undefined))?.message_id;
    } catch (e) {
      error = e instanceof ZaloError ? e.message : errText(e);
      console.error("Zalo agent: gửi tin lỗi:", error);
      await lost(error, chunk);
    }
    if (contact) {
      const tokens = i === 0 && usage && usage.promptTokens + usage.completionTokens > 0 ? { promptTokens: usage.promptTokens, completionTokens: usage.completionTokens } : {};
      await db.zaloMessage
        .create({
          data: { contactId: contact.id, direction: "OUT", author: "BOT", kind: "TEXT", text: chunk, zaloMessageId: zaloId ?? null, failed: !!error, error, ...tokens },
        })
        .catch(async (e) => {
          // Zalo cá nhân dội lại tin bot vừa gửi (selfListen) và bộ nghe có thể lưu nó trước, ghi là tin của người: sửa lại thành tin của bot
          if (zaloId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") await db.zaloMessage.updateMany({ where: { zaloMessageId: zaloId }, data: { author: "BOT", ...tokens } }).catch(() => {});
        });
    }
    if (error) return false;
    await sleep(300);
  }
  return true;
}

/**
 * Ghi nhãn "ảnh catalog chất liệu của logo X" lên các ảnh vừa gửi qua tài khoản Zalo cá nhân (D208, sent-photos.ts), để khi ai đó
 * reply vào một ảnh trong album thì trợ lý biết ảnh đó thuộc kết quả của logo nào. Dòng tin của ảnh do bộ nghe tạo khi Zalo dội lại:
 * dòng đã có thì sửa ngay, dòng tạo sau thì bộ nghe tự lấy nhãn đã ghi nhớ. Không bao giờ ném lỗi.
 */
async function labelSentPhotos(ids: string[], caption: string): Promise<void> {
  if (ids.length === 0) return;
  noteSentPhotos(ids, caption);
  const fix = () => db.zaloMessage.updateMany({ where: { zaloMessageId: { in: ids }, direction: "OUT", kind: "IMAGE" }, data: { author: "BOT", text: caption } }).catch(() => ({ count: 0 }));
  await fix();
  // dòng tin dội lại có thể được tạo đúng lúc này: sửa thêm một lần sau ít giây
  setTimeout(() => void fix(), 5_000).unref?.();
}

/**
 * Báo kết quả của việc "lưu logo" (D209) vào cuộc chat: MỘT tin chữ (trả lời đúng tấm ảnh gốc khi mọi logo lấy từ cùng một ảnh và
 * trợ lý còn nhớ ảnh đó), rồi ảnh các logo vừa vẽ lại để người ra lệnh kiểm. Mỗi ảnh mang nhãn "ảnh logo đã lưu của logo X", để ai
 * trả lời vào ảnh đó thì trợ lý biết là logo nào (D208). Chờ tới lượt giao của cuộc chat, để tin và ảnh không xen vào album của việc
 * khác. Không bao giờ ném lỗi.
 */
export function reportSavedLogos(input: {
  chatId: string;
  isGroup: boolean;
  staffName: string;
  text: string;
  tag: { mentionUserId?: string; mention?: { uid: string; name: string } | null };
  /** mã dòng tin (ZaloMessage.id) của tấm ảnh gốc cần trích dẫn; null = gửi như tin thường */
  quoteMessageId: string | null;
  /** ảnh PNG của các logo vừa vẽ lại, đúng thứ tự đã nêu trong tin chữ */
  photos: { id: string; brandName: string; image: Buffer }[];
}): Promise<void> {
  return inChatTurn(input.chatId, async () => {
    const source = input.quoteMessageId ? photoQuoteOf(input.quoteMessageId) : null;
    const say = () => sayToChat(input.chatId, input.text, undefined, input.tag);
    await (source ? withReplyTo(source, say) : say());
    if (input.photos.length === 0) return;
    const client = await getChatClient(input.chatId);
    if (!client) return; // tin chữ ở trên đã ghi sự cố "chưa kết nối"
    const settings = await getZaloSettings();
    const r = await deliverPhotos(
      input.photos.map((p) => ({ id: p.id, load: () => toJpeg(p.image) })),
      { client, chatId: input.chatId, gate: shared().zaloSend, sleep, gapMs: settings.sendGapMs, retryDelaysMs: RETRY_DELAYS_MS, stopCodes: STOP_CODES },
    );
    // gửi đủ thì mã tin xếp đúng thứ tự ảnh: ghi nhãn tên logo cho từng ảnh. Gửi thiếu thì không biết mã nào của ảnh nào, không ghi.
    if (r.sent === input.photos.length && r.messageIds.length === input.photos.length) {
      for (const [i, p] of input.photos.entries()) await labelSentPhotos([r.messageIds[i]], resultCaption("logo đã lưu", p.brandName));
    }
    if (r.sent < input.photos.length) {
      await sayToChat(input.chatId, `Em gửi được ${r.sent}/${input.photos.length} ảnh logo vừa vẽ lại${r.lastError ? ` (${r.lastError.slice(0, 200)})` : ""}. Các logo vẫn đã được lưu, anh/chị xem ở trang khách hàng giúp em.`, undefined, input.tag);
      await logIssue({ kind: "TASK_FAILED", chatId: input.chatId, isGroup: input.isGroup, staffName: input.staffName, detail: `Lưu logo: chỉ gửi được ${r.sent}/${input.photos.length} ảnh logo vừa vẽ lại vào cuộc chat: ${r.lastError ?? "không rõ lý do"}` });
    }
  }).catch((e) => console.error("Zalo agent: báo kết quả lưu logo lỗi:", errText(e)));
}

/** Người giao việc trong nhóm của tài khoản Zalo cá nhân: mã Zalo thật và tên của họ. Nhóm của bot, hoặc không tìm ra: không gắn tag. */
async function mentionOf(chatId: string, userId: string): Promise<{ uid: string; name: string } | undefined> {
  const personal = parsePersonalChatId(chatId);
  if (!personal) return undefined;
  const staff = await db.zaloContact.findFirst({
    where: { accountId: personal.accountId, userId, role: "STAFF", chatType: "PRIVATE", threadId: { not: null } },
    select: { threadId: true, displayName: true },
  });
  return staff?.threadId ? { uid: staff.threadId, name: staff.displayName } : undefined;
}

/**
 * Ai được gắn @ trong tin báo của một việc: người ra lệnh thật trong nhóm nếu việc có ghi (D199, kể cả người chưa ghép nối), không
 * thì nhân viên đã ghép nối của tài khoản web chịu trách nhiệm (như trước).
 */
const tagOf = (task: { userId: string; askerUid: string | null; askerName: string | null }) => ({
  mentionUserId: task.userId,
  mention: task.askerUid && task.askerName ? { uid: task.askerUid, name: task.askerName } : null,
});

/** Tên nhóm để nói với người ra lệnh: nhóm của bot có tên do quản trị viên đặt; nhóm của Zalo cá nhân (D165) lấy tên trong hội thoại. */
async function groupTitle(chatId: string): Promise<string> {
  const group = await db.zaloGroup.findUnique({ where: { chatId }, select: { name: true } });
  if (group) return group.name;
  return (await db.zaloContact.findUnique({ where: { chatId }, select: { displayName: true } }))?.displayName ?? "Zalo";
}

/** Bắt đầu theo dõi một việc (chạy nền, không chờ). Một việc chỉ có một bộ theo dõi dù gọi nhiều lần. */
export function startTaskWatch(taskId: string): void {
  const set = (g.__zaloTaskWatching ??= new Set());
  if (set.has(taskId)) return;
  set.add(taskId);
  void watch(taskId)
    .catch((e) => console.error(`Zalo agent: theo dõi việc ${taskId} lỗi:`, errText(e)))
    .finally(() => set.delete(taskId));
}

async function watch(taskId: string): Promise<void> {
  const task = await db.zaloBotTask.findUnique({ where: { id: taskId } });
  if (!task || task.status !== "RUNNING") return;
  const deadline = task.createdAt.getTime() + WATCH_MAX_MS;

  let open = 0;
  for (;;) {
    try {
      await syncSession(task.sessionId); // gửi các ảnh đang chờ và hỏi kết quả các ảnh đang xử lý
    } catch (e) {
      console.error(`Zalo agent: syncSession ${task.sessionId} lỗi:`, errText(e));
    }
    open = await db.generatedImage.count({ where: { sessionId: task.sessionId, retries: { none: {} }, status: { in: ["PENDING", "PROCESSING"] } } });
    // Phiên do AI chọn chất liệu (D115, D125) chưa có ảnh nào trong lúc AI còn đọc logo: vẫn phải chờ, chưa phải "xong mà không có ảnh"
    const analysing = open === 0 && readAiState((await db.consultSession.findUnique({ where: { id: task.sessionId }, select: { aiAnalysis: true } }))?.aiAnalysis).kind === "analyzing";
    if ((open === 0 && !analysing) || Date.now() > deadline) break;
    await sleep(WATCH_INTERVAL_MS);
  }

  // tên thương hiệu bị sửa giữa chừng (D174, lệnh sua_thuong_hieu): ảnh đã qua bước hoàn thiện trước lúc sửa còn mang tên cũ,
  // vẽ lại cả phiên từ ảnh gốc (không gọi AI) trước khi giao. Lỗi ở đây không được chặn việc giao ảnh.
  try {
    const owner = await db.consultSession.findUnique({ where: { id: task.sessionId }, select: { logo: { select: { brand: { select: { updatedAt: true } } } } } });
    if (owner && owner.logo.brand.updatedAt > task.createdAt) await refinishSession(task.sessionId);
  } catch (e) {
    console.error(`Zalo agent: vẽ lại ảnh ${task.sessionId} sau khi đổi tên thương hiệu lỗi:`, errText(e));
  }

  // chiếm quyền giao kết quả (tránh hai bộ theo dõi cùng gửi)
  const claimed = await db.zaloBotTask.updateMany({ where: { id: taskId, status: "RUNNING" }, data: { status: "DELIVERING" } });
  if (claimed.count === 0) return;
  await inChatTurn(task.chatId, () => deliver(taskId, open));
}

/**
 * Nhóm nội bộ của xưởng (D151), không có khách đọc. Nhóm của tài khoản Zalo cá nhân ghi điều này ở chế độ trợ lý của hội thoại; nhóm
 * của bot ghi ở bảng nhóm. Cùng cách xét với lúc nhận lệnh (index.ts). Lỗi thì coi là nhóm có khách, cho an toàn.
 */
async function isInternalGroup(chatId: string): Promise<boolean> {
  try {
    const contact = await db.zaloContact.findUnique({ where: { chatId }, select: { accountId: true, agentMode: true } });
    if (contact?.accountId) return contact.agentMode === "INTERNAL";
    return !!(await db.zaloGroup.findUnique({ where: { chatId }, select: { isInternal: true } }))?.isInternal;
  } catch {
    return false;
  }
}

/** Dòng ghi vào việc khi trợ lý đã gửi một lời nhắc kỹ thuật (D229), để lần giao sau trong cùng cuộc chat không nhắc lại y nguyên. */
const ADVICE_NOTE = "Đã nhắc: ";
const ADVICE_MEMORY_MS = 24 * 3_600_000;
/** Album đã gửi xong mà AI còn chưa trả lời thì chờ thêm tối đa ngần này rồi thôi, để việc kế của cuộc chat không bị chặn. */
const ADVICE_WAIT_MS = 60_000;

/**
 * Lời nhắc kỹ thuật kèm ảnh kết quả (D229, lib/advice/): AI xem logo và ảnh vừa giao, đối chiếu chất liệu trong ảnh với các bài "Lưu ý
 * kỹ thuật khi tư vấn mẫu" của kho kiến thức. `guarded` = nơi nhận lời nhắc có thể có khách đọc. Catalog của một logo vừa được nhắc
 * trong cuộc chat này thì không hỏi lại (cùng logo, cùng các chất liệu). Không bao giờ ném lỗi.
 */
async function resultAdvice(
  task: { id: string; kind: string; chatId: string; notifyChatId: string | null; logoId: string | null; session: { logoId: string; logo: { id: string; normalizedPath: string; kieUrl: string | null; kieExpiresAt: Date | null } } },
  rows: readonly { finalPath: string | null; layoutSnapshot: unknown }[],
  what: AdviceWhat,
  opts: { guarded: boolean; model: string; sizeText: string | null },
): Promise<ResultAdvice | null> {
  try {
    const logoId = task.logoId ?? task.session.logoId;
    const earlier = await db.zaloBotTask.findMany({
      where: { chatId: task.chatId, notifyChatId: task.notifyChatId, id: { not: task.id }, finishedAt: { gte: new Date(Date.now() - ADVICE_MEMORY_MS) }, summary: { contains: ADVICE_NOTE } },
      orderBy: { finishedAt: "desc" },
      take: 3,
      select: { kind: true, summary: true, logoId: true, session: { select: { logoId: true } } },
    });
    const said = earlier.map((t) => ({ kind: t.kind, sameLogo: (t.logoId ?? t.session.logoId) === logoId, text: (t.summary ?? "").split(ADVICE_NOTE)[1]?.trim() ?? "" })).filter((s) => s.text);
    if (what === "catalog" && said.some((s) => s.sameLogo && s.kind === "CATALOG")) return null;
    return await adviseOnResult({ what, logo: task.session.logo, images: rows, guarded: opts.guarded, model: opts.model, sizeText: opts.sizeText, said });
  } catch (e) {
    console.error(`Zalo agent: lời nhắc kỹ thuật của việc ${task.id} lỗi:`, errText(e));
    return null;
  }
}

type ImgRow = {
  id: string;
  finalPath: string | null;
  layoutSnapshot: unknown;
  materialId: string | null;
  variantIndex: number;
  createdAt: Date;
  sheet: { sortOrder: number } | null;
};

async function deliver(taskId: string, stillOpen: number): Promise<void> {
  const task = await db.zaloBotTask.findUniqueOrThrow({
    where: { id: taskId },
    include: {
      user: { select: { name: true } },
      session: { include: { logo: { include: { brand: { include: { customer: true } } } } } },
    },
  });
  const finish = (status: "DONE" | "FAILED", summary: string | null, error: string | null) =>
    db.zaloBotTask.update({ where: { id: taskId }, data: { status, summary, error, finishedAt: new Date() } });

  const rows = (
    (await db.generatedImage.findMany({
      where: { sessionId: task.sessionId, status: "SUCCESS", retries: { none: {} }, finalPath: { not: null } },
      select: { id: true, finalPath: true, layoutSnapshot: true, materialId: true, variantIndex: true, createdAt: true, sheet: { select: { sortOrder: true } } },
    })) as ImgRow[]
  )
    // ảnh sản phẩm trơn do AI tự tạo (D194) chỉ là bước trung gian: không gửi vào cuộc chat, chỉ gửi ảnh đã gắn logo
    .filter((r) => !(r.layoutSnapshot as { design?: { productGen?: unknown } } | null)?.design?.productGen);
  rows.sort(compareSessionImages);
  const failedRows = await db.generatedImage.findMany({
    where: { sessionId: task.sessionId, status: "FAILED", retries: { none: {} } },
    select: { errorMessage: true },
  });

  // việc do "mẫu mới" sinh ra (D172): không ai ra lệnh, kết quả đi thẳng vào nhóm với câu mở đầu riêng, không tag ai, không báo lỗi vào nhóm
  if (task.feedId) return deliverFeed({ id: task.id, chatId: task.chatId, feedId: task.feedId, brandName: task.session.logo.brand.name, missing: failedRows.length + stillOpen }, rows, finish, FEED_DEPS);

  const brand = task.session.logo.brand;
  const url = publicSessionUrl(getEnv().APP_URL, task.sessionId);
  /** link chỉ đưa vào chat riêng: nhóm Zalo không hiện link web (D158) */
  const urlFor = (inGroup: boolean) => (inGroup ? undefined : url);
  // hai kiểu phiên của D146 cũng là việc "DESIGN" nhưng có tên gọi riêng để người ra lệnh biết đang nhận ảnh gì
  const mode = readSessionMode(task.session.aiAnalysis)?.kind ?? null;
  const what = task.kind === "CATALOG" ? "catalog chất liệu" : mode === "refLogo" ? "ảnh logo theo mẫu" : mode === "onProduct" ? "ảnh gắn logo lên sản phẩm" : mode === "stylize" ? "ảnh cách điệu logo" : "ảnh thiết kế";
  /** việc không ra ảnh, hoặc ảnh không tới được cuộc chat: ghi vào nhật ký sự cố của trợ lý (D130) */
  const failed = (detail: string) =>
    logIssue({ kind: "TASK_FAILED", chatId: task.chatId, isGroup: task.chatType === "GROUP", staffName: task.user.name, detail: `${detail}${url ? ` | Phiên: ${url}` : ""}` });
  // nơi nói chuyện với NGƯỜI RA LỆNH: chat riêng đã ra lệnh nếu kết quả được nhờ gửi sang nhóm (D151), còn lại là chính cuộc chat nhận ảnh
  const backChat = task.notifyChatId ?? task.chatId;
  const toGroup = task.notifyChatId ? await groupTitle(task.chatId) : null;
  // việc làm từ một tấm ảnh chụp trong chính nhóm này (D202): tin báo đầu tiên trả lời (trích dẫn) đúng ảnh đó. Không còn nhớ ảnh
  // (máy chủ vừa khởi động lại) hoặc Zalo từ chối trích dẫn thì tin vẫn được gửi như tin thường.
  const source = task.notifyChatId ? null : takeTaskPhotoQuote(task.id);
  const announce = (text: string) => (source ? withReplyTo(source, () => sayToChat(backChat, text, undefined, tagOf(task))) : sayToChat(backChat, text, undefined, tagOf(task)));

  if (rows.length === 0) {
    // phiên AI chọn chất liệu hỏng ngay từ bước phân tích thì không có ảnh nào: lấy lý do AI đã ghi vào phiên
    const ai = readAiState(task.session.aiAnalysis);
    const raw = failedRows.find((f) => f.errorMessage)?.errorMessage ?? null;
    // `why` là lý do gốc (ghi vào việc và nhật ký sự cố cho quản trị viên); `reason` là câu lịch sự gửi vào cuộc chat
    const why = raw ?? (ai.kind === "failed" ? ai.error : stillOpen > 0 ? "ảnh tạo quá lâu" : "không rõ lý do");
    const reason = raw ? hintForError(raw, "zalo").message : ai.kind === "failed" ? ai.error : aiNotice(stillOpen > 0 ? "busy" : "system", "zalo");
    // backChat là chat riêng khi lệnh ra từ chat riêng; còn lại là chính cuộc chat nhận ảnh, có thể là nhóm
    const link = urlFor(!task.notifyChatId && task.chatType === "GROUP");
    await announce(`Dạ rất tiếc, ${what} của ${brand.name} chưa tạo được ạ${toGroup ? ` nên em chưa gửi gì vào nhóm "${toGroup}"` : ""}. ${reason}
${task.user.name} có thể mở web để xem và bấm "Tạo lại"${link ? `: ${link}` : "."}`);
    await finish("FAILED", null, why.slice(0, 500));
    await failed(`${what[0].toUpperCase()}${what.slice(1)} của ${brand.name} không ra ảnh nào: ${why}`);
    return;
  }

  // phiên "ý tưởng sản phẩm" (D153): mỗi ảnh một sản phẩm khác nhau, nói rõ ảnh nào là món nào (số ảnh in ngay trên ảnh)
  const products = rows.map((r) => {
    const snap = r.layoutSnapshot as { imageNumber?: number; design?: { productType?: string } } | null;
    return { n: snap?.imageNumber ?? 0, product: snap?.design?.productType?.trim() ?? "" };
  });
  const ideaLines = new Set(products.map((x) => x.product)).size > 1 && products.every((x) => x.product && x.n > 0) ? `\n${products.map((x) => `Ảnh ${x.n}: ${x.product}`).join("; ")}.` : "";

  // catalog đánh số mẫu liên tục qua mọi ảnh (D155): ảnh chỉ in số, nên dặn luôn cách chọn mẫu
  let catalogNote = "";
  // cỡ logo họ nói lúc ra lệnh (D225, D227): làm đúng cỡ thì nhắc lại cỡ, không ghép được thì nói lý do; không nói cỡ thì không có gì
  let sizeNote = "";
  /** cỡ thật của logo, đưa cho bước lời nhắc kỹ thuật (D229) */
  let realSize: string | null = null;
  if (task.kind === "CATALOG") {
    const snaps = rows.map((r) => r.layoutSnapshot as LayoutSnapshot | null);
    const size = sizedOf(snaps[0]);
    if (size) realSize = sizeText(size);
    const skipped = snaps[0]?.sizeSkipped;
    if (size) sizeNote = ` Logo khoảng ${sizeText(size)}, họa tiết trên ảnh giữ đúng cỡ thật.`;
    else if (skipped) sizeNote = ` ${sizeSkippedText(skipped)}`;
    if (snaps.length > 0 && snaps.every((x) => !!x?.firstNumber)) {
      const from = Math.min(...snaps.map((x) => x!.firstNumber!));
      // mỗi chất liệu một số mẫu: chất liệu vẽ nhiều biến thể (14a-14d) chiếm nhiều ô nhưng chỉ một số (D170)
      const to = Math.max(...snaps.map((x) => x!.firstNumber! + (x!.cells ? numberCount(x!.cells as { variant?: string }[]) : 1) - 1));
      const pick = Math.min(to, from + 2);
      // cùng đợt còn catalog của logo khác (D202): mỗi catalog đánh số riêng, nên dặn nhắn kèm tên logo để khỏi phải hỏi lại
      const others = await db.zaloBotTask
        .count({
          where: {
            kind: "CATALOG",
            chatId: task.chatId,
            id: { not: task.id },
            logoId: { not: task.logoId ?? task.session.logoId },
            createdAt: { gte: new Date(task.createdAt.getTime() - CATALOG_BATCH_MS), lte: new Date(task.createdAt.getTime() + CATALOG_BATCH_MS) },
          },
        })
        .catch(() => 0);
      catalogNote =
        others > 0
          ? `${NL}Các mẫu của logo này đánh số từ ${from} đến ${to} (mỗi logo một catalog, đánh số riêng). Ưng mẫu nào anh/chị nhắn tên logo kèm số, ví dụ "${brand.name} số ${pick}" để em cách điệu.`
          : `${NL}Các mẫu đánh số từ ${from} đến ${to}. Ưng mẫu nào anh/chị chỉ cần nhắn số, ví dụ "số ${pick}" để em cách điệu, hoặc "tính giá số ${pick}, logo rộng ${size ? String(size.w).replace(".", ",") : 5} cm".`;
    }
  }

  const doneLink = urlFor(task.chatType === "GROUP");
  const notes: string[] = [];
  if (failedRows.length > 0) notes.push(`${failedRows.length} ảnh bị lỗi`);
  if (stillOpen > 0) notes.push(`${stillOpen} ảnh chưa xong`);
  // phiên cách điệu (D154): tin báo gọn, chỉ tên logo và mã chất liệu; tên các kiểu không kể ra (D212)
  const fullText = `Xong rồi ạ. ${what[0].toUpperCase()}${what.slice(1)} của ${brand.name} (${brand.customer.name}): ${rows.length} ảnh${notes.length ? `, ${notes.join(", ")} (xem và tạo lại trên web)` : ""}.${sizeNote}${ideaLines}${catalogNote}${doneLink ? `\nXem trên web: ${doneLink}` : ""}`;
  const doneText =
    mode === "stylize"
      ? stylizeDoneText({ brand: brand.name, codes: rows.map((r) => (r.layoutSnapshot as { cells?: { code?: string }[] } | null)?.cells?.[0]?.code), notes, link: doneLink })
      : fullText;
  const sayDone = () => sayToChat(task.chatId, doneText, undefined, tagOf(task));
  await (source ? withReplyTo(source, sayDone) : sayDone());

  const settings = await getZaloSettings();
  // chỉ nhóm của bot: nhóm Zalo cá nhân (contactId) nhận ảnh thành album qua chính tài khoản đó, không đi đường gửi nhóm của bot
  const group = task.chatType === "GROUP" ? await db.zaloGroup.findFirst({ where: { chatId: task.chatId, contactId: null }, select: { id: true, chatId: true, botId: true } }) : null;
  const viaGroup = !!group && (await groupSendEnabled());
  const client = await getChatClient(task.chatId);

  // lời nhắc kỹ thuật (D229): AI xem logo và ảnh kết quả trong lúc album đang gửi, lời nhắc (nếu có) nói sau khi ảnh đã tới. Lời nhắc
  // đi tới nơi nói chuyện với người ra lệnh (backChat); nơi đó là nhóm có khách thì chỉ dùng các bài lưu ý công khai.
  const adviceWhat: AdviceWhat = task.kind === "CATALOG" ? "catalog" : mode === "stylize" ? "stylize" : mode === "refLogo" ? "refLogo" : mode === "onProduct" ? "onProduct" : "design";
  const advising: Promise<ResultAdvice | null> = settings.resultAdvice
    ? (async () => {
        const inGroup = !task.notifyChatId && task.chatType === "GROUP";
        return resultAdvice(task, rows, adviceWhat, { guarded: inGroup && !(await isInternalGroup(task.chatId)), model: settings.chatModel, sizeText: realSize });
      })()
    : Promise.resolve(null);

  let sent = 0;
  let lastError: string | null = null;
  if (viaGroup && group) {
    for (const img of rows) {
      // đi qua đường gửi nhóm chung: có ghi nhận, ảnh đã gửi vào nhóm này rồi thì bỏ qua, không gửi trùng
      const r = await deliverImage(img.id, group, { force: task.resend, bare: true }); // "gửi lại ảnh": gửi cả ảnh đã từng vào nhóm này
      if (r.outcome === "failed") {
        lastError = r.error;
        if (r.stop) break;
      } else sent++;
    }
  } else if (!client) {
    lastError = "Chưa kết nối bot Zalo hoặc bot của cuộc chat này đang tắt.";
  } else {
    // tài khoản Zalo cá nhân gửi cả loạt ảnh thành album (D169); bot Zalo gửi từng ảnh một
    const r = await deliverPhotos(
      rows.map((img) => ({ id: img.id, load: async () => toJpeg(await getStorage().get(img.finalPath!)) })), // ảnh lưu là WebP; gửi Zalo bằng JPEG
      { client, chatId: task.chatId, gate: shared().zaloSend, sleep, gapMs: settings.sendGapMs, retryDelaysMs: RETRY_DELAYS_MS, stopCodes: STOP_CODES },
    );
    sent = r.sent;
    lastError = r.lastError;
    // gửi đủ thì mã tin xếp đúng thứ tự ảnh: ảnh cách điệu ghi thêm các số mẫu nằm trên từng ảnh (D220)
    if (mode === "stylize" && r.sent === rows.length && r.messageIds.length === rows.length) {
      for (const [i, img] of rows.entries()) {
        const st = (img.layoutSnapshot as { design?: FavSnapshot["design"] } | null)?.design?.stylize;
        const numbers = (st?.ideas ?? []).map((_, k) => (st?.first && st.first > 0 ? st.first : 1) + k);
        await labelSentPhotos([r.messageIds[i]], resultCaption(numberedKind(what, numbers), brand.name));
      }
    } else await labelSentPhotos(r.messageIds, resultCaption(what, brand.name));
  }

  if (sent < rows.length) await sayToChat(backChat, `Em gửi được ${sent}/${rows.length} ảnh${toGroup ? ` vào nhóm "${toGroup}"` : ""}${lastError ? ` (${lastError.slice(0, 200)})` : ""}.${url ? ` Xem đủ ảnh tại ${url}` : ""}`, undefined, tagOf(task));
  else if (toGroup) await sayToChat(backChat, `Em đã gửi ${what} của ${brand.name} vào nhóm "${toGroup}" rồi ạ: ${sent} ảnh.${url ? ` Xem trên web: ${url}` : ""}`, undefined, tagOf(task));
  // lời nhắc kỹ thuật chỉ có nghĩa khi họ đã nhận được ảnh; không gắn tag vì tin "Xong rồi ạ" ngay trên đã gọi đúng người
  const tip = sent > 0 ? await Promise.race([advising, sleep(ADVICE_WAIT_MS).then(() => null)]) : null;
  const tipSent = !!tip && (await sayToChat(backChat, tip.text, { promptTokens: tip.promptTokens, completionTokens: tip.completionTokens }));
  await finish(sent > 0 ? "DONE" : "FAILED", `Gửi ${sent}/${rows.length} ảnh${tip && tipSent ? `\n${ADVICE_NOTE}${tip.text}` : ""}`, sent < rows.length ? lastError : null);
  if (sent < rows.length) await failed(`Chỉ gửi được ${sent}/${rows.length} ảnh của ${brand.name} vào cuộc chat: ${lastError ?? "không rõ lý do"}`);
}

/** Khi máy chủ khởi động: theo dõi tiếp các việc còn dang dở, việc quá cũ thì đóng lại. Không chờ, không ném lỗi. */
export async function resumeBotTasks(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - RESUME_MAX_AGE_MS);
    await db.zaloBotTask.updateMany({
      where: { status: { in: ["RUNNING", "DELIVERING"] }, createdAt: { lt: cutoff } },
      data: { status: "FAILED", error: "Máy chủ khởi động lại khi việc đang chạy.", finishedAt: new Date() },
    });
    // đang gửi dở lúc máy chủ tắt: không biết đã gửi tới đâu, đóng lại để khỏi gửi trùng
    await db.zaloBotTask.updateMany({
      where: { status: "DELIVERING" },
      data: { status: "FAILED", error: "Máy chủ khởi động lại lúc đang gửi ảnh.", finishedAt: new Date() },
    });
    const running = await db.zaloBotTask.findMany({ where: { status: "RUNNING" }, select: { id: true } });
    for (const t of running) startTaskWatch(t.id);
  } catch (e) {
    console.error("Zalo agent: không nhặt lại được các việc dang dở:", errText(e));
  }
}
