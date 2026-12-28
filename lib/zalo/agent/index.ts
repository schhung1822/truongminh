import "server-only";
import type { ZaloContact } from "@/generated/prisma/client";
import type { ZaloBotAccess } from "@/generated/prisma/enums";
import type { SessionUser } from "@/lib/auth/dal";
import { isAnthropicModel } from "@/lib/ai/anthropic-chat";
import { anthropicOnHold, anthropicReady, getChatProvider, type ChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { batchSummary } from "@/lib/favorites/pick";
import { roleLabel } from "@/lib/roles";
import { getSettings } from "@/lib/settings";
import { canUseBot } from "../access";
import { BOT_ROLE_CAPS, roleHas, roleRefusal } from "../bot-roles";
import { botRoleOfChat, getChatClient } from "../index";
import type { ZaloSettings } from "../settings";
import { fold } from "../text";
import { agentHelp } from "./group-help";
import { logIssue } from "./issues";
import { runAssistantTurn } from "./loop";
import { isContinuous, sampleRanges, startsWithTag, stripTag, tagNames } from "./parse";
import { sayToChat } from "./tasks";
import { loadThread, saveThread } from "./thread";
import { catalogBatch } from "./photo-logos";
import { catalogImagesOf, freshImageCount, lastCatalogTask, latestImageMessage, recentCatalogs, runningTaskCount, sentBatchOf, type AskerContact, type ToolCtx } from "./tools";
import { coCommanders, GROUP_THREAD_KEY, notePerson } from "../personal/commander";
import type { Commander } from "../personal/commander-load";
import { IMAGE_FRESH_MS, LOST_IMAGE_NOW } from "./image-note";
import { retryLostImage } from "../personal/image-retry";
import { loneImage } from "./ref-flow-run";
import type { QuotedContext } from "../personal/quote-ref";
import { loadGroupContext } from "./group-context-load";
import { folderLines } from "./folder-text";
import { loadGroupFolder } from "./folder-load";
import { chatRoomLeft } from "./converse/usage";
import { asksToWipe, WIPE_ON_WEB } from "./memory";
import { loadPromptMemory, usesMemory } from "./memory-store";

/**
 * Trợ lý Zalo của xưởng (docs/DECISIONS.md D129): nhân viên đã ghép nối (và gắn tài khoản web) tag bot trong nhóm Zalo, hoặc
 * nhắn riêng cho bot, bằng lời tự nhiên. AI đọc tin, tự chọn công cụ để tra khách, xem lịch sử, tạo ảnh, hỏi lại khi thiếu
 * thông tin (loop.ts, tools.ts); ảnh tạo xong được gửi lại đúng cuộc chat (tasks.ts).
 * Với BOT Zalo, khách trong nhóm KHÔNG ra lệnh được: chỉ người đã ghép nối mới qua được cửa này. Với tài khoản Zalo cá nhân (D199), ai
 * trong nhóm đã bật cũng ra lệnh được: nơi gọi xác định người ra lệnh (AgentInput.commander) và cả nhóm dùng chung một mạch việc.
 */

export type AgentInput = {
  s: ZaloSettings;
  /** cuộc chat đang nhắn (nhóm hoặc chat riêng với bot) */
  chat: ZaloContact;
  isGroup: boolean;
  /** mã Zalo của người gửi (from.id) */
  senderId: string | undefined;
  kind: "TEXT" | "IMAGE" | "FILE" | "VOICE" | "STICKER" | "OTHER";
  text: string;
  /** tin có ảnh mà tải hỏng: lý do (D158) */
  imageError?: string | null;
  /** mã tin này trong bảng tin nhắn */
  messageId?: string;
  /** tin người ra lệnh đang trả lời (reply), chỉ có ở nhóm của tài khoản Zalo cá nhân (D168) */
  quoted?: QuotedContext | null;
  /**
   * Người ra lệnh đã được xác định ở nơi gọi: nhóm của tài khoản Zalo cá nhân (D199), nơi AI trong nhóm cũng ra lệnh được. Bỏ trống =
   * bot Zalo: người ra lệnh phải là nhân viên đã ghép nối, tìm theo mã người gửi như trước.
   */
  commander?: Commander | null;
};

/**
 * Thử xử lý tin này như một lệnh. Trả về true nếu đã xử lý (kể cả khi từ chối hoặc im lặng), false nếu người gửi không phải
 * nhân viên đã ghép nối hoặc trợ lý đang tắt: khi đó luồng cũ (ghi nhận tin của khách...) chạy như trước.
 */
export async function handleAgentMessage(input: AgentInput): Promise<boolean> {
  const { s, chat, isGroup, senderId } = input;
  if (!s.agent || !senderId) return false;

  // Nhóm của tài khoản Zalo cá nhân (D199): nơi gọi đã xác định người ra lệnh (nhân viên đã ghép nối, hoặc người chưa ghép nối chạy
  // dưới tài khoản người phụ trách nhóm). Còn lại (bot, hoặc tài khoản cá nhân gọi kiểu cũ): nhân viên đã ghép nối, tìm theo mã người gửi;
  // trên tài khoản cá nhân (D165) đó là hội thoại riêng của họ TRONG CÙNG tài khoản, tìm theo mã cuộc chat thật.
  const commander = input.commander ?? null;
  const found = commander
    ? null
    : await db.zaloContact.findFirst({
        where: chat.accountId ? { accountId: chat.accountId, threadId: senderId, role: "STAFF", chatType: "PRIVATE" } : { chatId: senderId, role: "STAFF", chatType: "PRIVATE" },
        include: { user: true },
      });
  if (!commander && !found) return false;
  const staff: AskerContact = commander ? commander.staff : found!;
  const user = commander ? commander.user : found!.user;
  const access: ZaloBotAccess = commander ? commander.access : (user?.zaloBotAccess ?? "NONE");
  // người chưa ghép nối: tài khoản phụ trách chỉ cần còn hoạt động, mức quyền là mức quản trị viên chọn cho người chưa ghép nối
  const usable = commander?.guest ? !!user && user.isActive && access !== "NONE" : canUseBot(user);
  const asker = commander ? { uid: commander.uid, name: commander.name, guest: commander.guest } : null;

  if (input.kind !== "TEXT" && input.kind !== "IMAGE") return true; // sticker, tin thoại...: bỏ qua
  // Tên để nhận ra @tag: tên trên Zalo của chính bot đang nhận tin (chủ bot nhập ở trang của bot, D150), các tên dùng chung
  // điền ở Cài đặt chung, cộng tên gợi nhớ của bot này (chỉ nhận khi đứng ngay sau dấu @, D149)
  const botInfo = await botRoleOfChat(chat.chatId, s.envBotRole);
  const botLabel = botInfo.name;
  const ownNames = [...tagNames(botInfo.tagName ?? ""), ...tagNames(s.agentTagName)];
  // Tài khoản cá nhân: nơi gọi (lib/zalo/personal/agent.ts) đã kiểm tra tin có gọi đúng tài khoản không (theo mention của Zalo)
  // và bỏ chữ tag, nên ở đây không so tên nữa
  const stripped = chat.accountId ? { mentioned: true, text: input.text.trim() } : stripTag(input.text, ownNames, botLabel ? [botLabel] : []);
  // trong nhóm chỉ tin có tag bot mới là lệnh; nhắn riêng cho bot thì không cần tag
  const tag = isGroup ? stripped : { mentioned: true, text: stripped.text };
  if (!tag.mentioned) {
    // Nhân viên có tag ("@...") mà bot không nhận ra tên mình: trước đây bot im lặng và không để lại dấu vết nào
    if (found && startsWithTag(input.text) && usable) await noteUnknownTag(input, found, [...ownNames, ...(botLabel ? [botLabel] : [])]);
    return true;
  }
  const say = (t: string, usage?: { promptTokens: number; completionTokens: number }) => sayToChat(chat.chatId, t, usage);

  // Ảnh gửi kèm mà tải hỏng: nói ngay và dừng. Tuyệt đối không làm tiếp bằng một tấm ảnh cũ trong cuộc chat (D158).
  if (input.kind === "IMAGE" && input.imageError) {
    await logIssue({ kind: "IMAGE_LOST", chatId: chat.chatId, isGroup, staffName: staff.displayName, command: tag.text || null, detail: input.imageError });
    await say(LOST_IMAGE_NOW);
    return true;
  }

  // "@bot /help" trong nhóm: hướng dẫn ngắn, khỏi hỏi AI (lệnh gõ nhanh chỉ chạy ở chat riêng nên /help không tự tới đó được)
  if (isGroup && /^\/?(help|tro giup|huong dan)$/.test(fold(tag.text))) {
    await say(agentHelp(!!chat.accountId, chat.agentMode === "INTERNAL", !!commander && s.groupGuestAccess !== "NONE", chat.chatOn));
    return true;
  }

  // "@trợ lý /reset" trong nhóm dùng chung mạch việc (D199): bỏ việc đang làm dở để cả nhóm ra lệnh lại từ đầu. Điều đã ghi nhớ lâu dài vẫn còn (D214).
  if (isGroup && asker && /^\/?(reset|lam lai tu dau|bat dau lai)$/.test(fold(tag.text))) {
    await db.zaloAssistantThread.deleteMany({ where: { chatId: chat.chatId, staffId: GROUP_THREAD_KEY } });
    await say(`Dạ, em đã bỏ mạch việc đang làm dở trong nhóm này${usesMemory(chat) ? " (điều đã ghi nhớ về nhóm thì vẫn còn)" : ""}. Anh/chị ra lệnh lại từ đầu giúp em ạ.`);
    return true;
  }

  // Đòi quên, xóa trí nhớ (D214): chỉ làm được trên web sau khi đăng nhập. Máy chủ tự trả lời, để AI không lỡ hứa là đã quên.
  if (isGroup && asker && asksToWipe(tag.text)) {
    await say(WIPE_ON_WEB);
    return true;
  }

  // ảnh không kèm lời dặn: người tạo được ảnh thì đi tiếp (có thể là ảnh của việc logo theo mẫu đang chờ, D164)
  const imageOnly = input.kind === "IMAGE" && !tag.text;
  if (imageOnly && !(roleHas(botInfo.role, "IMAGES") && usable && access === "FULL")) {
    await say("Em đã nhận ảnh này. Anh/chị nhắn tiếp việc cần làm giúp em ạ.");
    return true;
  }
  if (!tag.text && !imageOnly) {
    await say(agentHelp(!!chat.accountId, chat.agentMode === "INTERNAL", !!commander && s.groupGuestAccess !== "NONE", chat.chatOn));
    return true;
  }

  if (!user) {
    await say(
      `Tài khoản Zalo của ${staff.displayName} chưa được gắn với tài khoản trên web nên em chưa nhận lệnh được. Anh/chị nhắn riêng cho em /ghepnoi kèm mã ở trang Tài khoản của tôi trên web, hoặc nhờ quản trị viên gắn ở Kết nối > Zalo > Nhân viên và quyền.`,
    );
    return true;
  }
  // tài khoản web đã khóa, hoặc quản trị viên đặt quyền "Không dùng bot" (D133)
  if (!usable) {
    await say(`Tài khoản ${user.name} đang bị khóa hoặc chưa được cấp quyền dùng bot Zalo nên em chưa nhận lệnh được. Nhờ quản trị viên xem ở Kết nối > Zalo > Nhân viên và quyền.`);
    return true;
  }
  const sessionUser: SessionUser = { id: user.id, email: user.email, name: user.name, role: user.role, mustChangePassword: false };

  try {
    // nhóm trò chuyện (D215): người ta dán cả đoạn dài vào hỏi, cắt ở 1500 là mất phần cuối
    await runForStaff({ ...input, text: tag.text.slice(0, chat.chatOn ? 4000 : 1500) }, staff, sessionUser, say, undefined, access, asker);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    console.error("Zalo agent: lỗi xử lý lệnh:", detail);
    await logIssue({ kind: "CRASH", chatId: chat.chatId, isGroup, staffName: asker?.guest ? `${asker.name} (chưa ghép nối)` : user.name, command: tag.text, detail, model: s.chatModel });
    // chi tiết lỗi chỉ hiện ở nơi không có khách đọc: chat riêng, hoặc nhóm nội bộ của xưởng (D151)
    const internal = isGroup && !!(await db.zaloGroup.findUnique({ where: { chatId: chat.chatId }, select: { isInternal: true } }).catch(() => null))?.isInternal;
    // người chưa ghép nối không bao giờ thấy chi tiết lỗi, dù tài khoản phụ trách nhóm là quản trị viên
    await say(`Em gặp lỗi khi xử lý lệnh này, anh/chị thử lại sau ít phút nhé.${agentErrorDetail(detail, { isAdmin: user.role === "ADMIN" && !asker?.guest, isGroup: isGroup && !internal })}`);
  }
  return true;
}

/** Mỗi nhóm chỉ nhắn riêng báo "không nhận ra tên" một lần trong ngần này thời gian (mỗi tin tính vào hạn mức tháng của bot). */
const UNKNOWN_TAG_NOTICE_GAP_MS = 12 * 3600_000;

/**
 * Nhân viên đã ghép nối gửi vào nhóm một tin mở đầu bằng @tag, Zalo đưa tin đó cho bot, nhưng tên trong tin không khớp tên
 * nào bot biết (D149). Hai khả năng: họ gọi bot mà ô "Tên bot trên Zalo" đang sai (hay gặp sau khi đổi bot), hoặc họ trả lời
 * tin của bot và tag một người khác. Bot không trả lời vào nhóm (có thể có khách đọc), nhưng ghi sự cố để quản trị viên thấy
 * ở Kết nối > Zalo > Hoạt động, và nhắn RIÊNG cho nhân viên đó một lần cách sửa.
 */
async function noteUnknownTag(input: AgentInput, staff: ZaloContact, names: string[]): Promise<void> {
  const { chat } = input;
  const known = [...new Set(names)];
  const recent = await db.zaloAssistantIssue
    .findFirst({ where: { kind: "TAG_UNKNOWN", chatId: chat.chatId, createdAt: { gte: new Date(Date.now() - UNKNOWN_TAG_NOTICE_GAP_MS) } }, select: { id: true } })
    .catch(() => null);
  await logIssue({
    kind: "TAG_UNKNOWN",
    chatId: chat.chatId,
    isGroup: true,
    staffName: staff.displayName,
    command: input.text,
    detail: `Tên bot đang nhận: ${known.length ? known.map((n) => `"${n}"`).join(", ") : "(chưa có)"}. Tin không nhắc tên nào trong số này nên bot bỏ qua.`,
  });
  if (recent) return;
  const group = await db.zaloGroup.findUnique({ where: { chatId: chat.chatId }, select: { name: true } }).catch(() => null);
  await sayToChat(
    staff.chatId,
    `Em vừa nhận một tin anh/chị gửi trong nhóm ${group?.name ? `"${group.name}"` : "Zalo"} có tag, nhưng tên được tag không khớp tên em đang biết (${known.length ? known.join(", ") : "chưa có tên nào"}) nên em chưa dám coi đó là lệnh.\nNếu anh/chị đang gọi em: chủ bot (hoặc quản lý) mở web, vào Kết nối > Zalo, bấm vào bot này rồi điền đúng tên em hiện trên Zalo vào ô "Tên bot trên Zalo".\nNếu không phải gọi em thì anh/chị bỏ qua tin này ạ.`,
  );
}

/**
 * Phần "Chi tiết (admin)" nối vào câu báo lỗi chung, để quản trị viên biết nguyên nhân mà không phải mở nhật ký máy chủ.
 * Chỉ hiện ở chat riêng của quản trị viên với bot: trong nhóm có khách, và nhân viên thường không cần thấy lỗi gốc.
 */
export function agentErrorDetail(detail: string, who: { isAdmin: boolean; isGroup: boolean }): string {
  if (!who.isAdmin || who.isGroup) return "";
  const short = detail.replace(/\s+/g, " ").trim().slice(0, 400);
  if (!short) return "";
  // bảng/cột chưa có = mã mới chạy trên CSDL chưa cập nhật cấu trúc (lỗi hay gặp nhất sau khi cập nhật thiếu bước)
  const stale = /does(?:n't| not) exist|unknown column/i.test(short);
  return `\nChi tiết (admin): ${short}${stale ? "\nCSDL trên máy chủ chưa được cập nhật cấu trúc: chạy lại bash deploy/update-pm2.sh (hoặc npx prisma migrate deploy)." : ""}`;
}

/**
 * Chạy một lượt trợ lý cho một tin của nhân viên: gom bối cảnh của cuộc chat, nạp trí nhớ của mạch, cho AI làm, rồi lưu lại
 * trí nhớ. `chatProvider` để kiểm thử thay AI thật bằng kịch bản soạn sẵn. `access` = quyền dùng bot của tài khoản web (D133):
 * "Chỉ tra cứu" thì các lệnh tạo ảnh bị từ chối ngay ở runTool.
 */
export async function runForStaff(
  input: AgentInput,
  staffRow: AskerContact,
  user: SessionUser,
  say: ToolCtx["say"],
  chatProvider: ChatProvider = getChatProvider(),
  access: ZaloBotAccess = "FULL",
  /** người ra lệnh trong nhóm của tài khoản Zalo cá nhân (D199): có thì cả nhóm dùng chung một mạch việc */
  asker: ToolCtx["asker"] = null,
): Promise<void> {
  const { s, chat, isGroup } = input;
  // Vai trò của bot đang ở cuộc chat này (D138). Bot "Chỉ gửi tin" không nhận lệnh nào: trả lời ngay, khỏi hỏi AI.
  const bot = await botRoleOfChat(chat.chatId, s.envBotRole);
  if (BOT_ROLE_CAPS[bot.role].length === 0) {
    await say(roleRefusal(bot.name, bot.role, ""));
    return;
  }
  // ảnh người ra lệnh trả lời (reply) vào: thắng mọi ảnh khác. Tin này tự mang ảnh thì ảnh đó mới là ảnh chính, không ghim ảnh nào.
  const pinnedImage = input.kind === "IMAGE" ? null : (input.quoted?.image ?? null);
  // Mạch việc: nhóm của tài khoản Zalo cá nhân dùng CHUNG một mạch cho cả nhóm (D199), người sau nói tiếp được việc của người trước;
  // còn lại mỗi nhân viên một mạch trong mỗi cuộc chat. Nạp trước các ảnh, vì ảnh của người đang cùng ra lệnh trong mạch cũng dùng được.
  const shared = isGroup && !!chat.accountId && !!asker;
  // nhóm có trí nhớ dài hạn (D214) thì mạch chung được giữ nhiều ngày; việc đang làm dở vẫn hết hạn sau 2 giờ
  const remembers = shared && usesMemory(chat);
  const thread = await loadThread(chat.chatId, shared ? GROUP_THREAD_KEY : staffRow.id, { long: remembers });
  let staff = staffRow;
  if (shared && asker) {
    const now = Date.now();
    thread.state.people = notePerson(thread.state.people ?? [], asker, now);
    staff = { ...staffRow, coUids: coCommanders(thread.state.people, asker.uid, now) };
  }
  const [sheets, lastCatalog, newestImage, group, settings, groupContext, memory, sentBatch, runningTasks, freshImages] = await Promise.all([
    db.sheet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { name: true } }),
    lastCatalogTask(chat.chatId),
    pinnedImage ? Promise.resolve(pinnedImage) : latestImageMessage(chat, staff),
    // nhóm của Zalo cá nhân (D165) không có dòng ở bảng nhóm của bot: tên lấy từ hội thoại, nhóm nội bộ hay có khách do quản trị viên chọn khi bật (D166)
    isGroup ? (chat.accountId ? { name: chat.displayName, isInternal: chat.agentMode === "INTERNAL" } : db.zaloGroup.findUnique({ where: { chatId: chat.chatId }, select: { name: true, isInternal: true } })) : null,
    getSettings(),
    isGroup ? loadGroupContext(chat, input.messageId) : Promise.resolve(null),
    remembers ? loadPromptMemory(chat, { messageId: input.messageId, asker: asker?.name ?? null }) : Promise.resolve(null),
    // lượt ảnh bot gửi gần nhất (D190): để AI biết "thích mẫu 3" đang nói về ảnh cách điệu, catalog hay ảnh thiết kế. Lỗi thì coi như chưa có.
    sentBatchOf(chat.chatId, input.quoted?.resultAt).catch(() => []),
    runningTaskCount(chat.chatId).catch(() => undefined),
    // số ảnh người ra lệnh vừa gửi (D195): model chat chỉ đọc chữ, phải được báo là họ vừa gửi một hay hai ảnh
    freshImageCount(chat, staff, IMAGE_FRESH_MS).catch(() => 0),
  ]);
  // ảnh mới nhất tải hỏng lúc nhận: thử tải lại một lần trước khi kết luận là không có ảnh để dùng (D208)
  if (newestImage && !newestImage.mediaPath) newestImage.mediaPath = await retryLostImage(newestImage.id).catch(() => null);
  const catalogImages = lastCatalog ? await catalogImagesOf(lastCatalog.sessionId) : [];
  // vừa có catalog của nhiều logo cùng đợt (D202): bước phân tích phải biết để "số 3" không rơi nhầm vào catalog làm sau cùng. Lỗi thì coi như chỉ có một.
  const recentCatalogBrands = lastCatalog
    ? catalogBatch(await recentCatalogs(chat.chatId).catch(() => []))
        .map((c) => c.brandName)
        .filter(Boolean)
    : [];
  // tên nhóm do quản trị viên đặt (nhóm mới nhận ra có tên tạm "Nhóm mới (...)" thì coi như chưa đặt)
  const groupName = group && !/^Nhóm mới/.test(group.name) ? group.name.replace(/\s+/g, " ").trim().slice(0, 150) || null : null;

  // nhóm nội bộ của xưởng (D151): không có khách đọc nên trợ lý trả lời đầy đủ như ở chat riêng
  const internal = isGroup && !!group?.isInternal;
  // Tấm mới nhất mà tải hỏng thì coi như không có ảnh để dùng (không lùi về tấm cũ hơn), và nhớ giờ gửi để nói cho đúng
  const logoMsg = newestImage?.mediaPath ? newestImage : null;
  const lostImageAt = newestImage && !newestImage.mediaPath ? newestImage.createdAt : null;
  // thư mục khách của nhóm (D171): nhóm có khách của tài khoản Zalo cá nhân. Lệnh trong nhóm chỉ làm trong thư mục này.
  const folder = isGroup && chat.accountId && !internal && chat.agentMode === "CUSTOMER" ? await loadGroupFolder({ chat, actor: user, thread }) : null;
  const ctx: ToolCtx = { user, access, botRole: bot.role, botName: bot.name, staff, asker: shared ? asker : null, chat, isGroup, guarded: isGroup && !internal, settings: s, thread, groupName, logoMsg, lostImageAt, pinnedImage, folder: folder ? { customerId: folder.customerId, name: folder.name } : null, groupContext, lastCatalog, say, messageId: input.messageId, quotedBrand: input.quoted?.resultBrand ?? null, quotedAt: input.quoted?.resultAt ?? null, quotedNumbers: input.quoted?.resultNumbers ?? null, memory: remembers };
  const client = isGroup ? null : await getChatClient(chat.chatId); // "đang soạn tin" chỉ có ở chat riêng
  const image = input.kind === "IMAGE";
  try {
    // ảnh không kèm chữ: nhận vào việc đang chờ; ảnh này làm cho đủ đồ thì chạy tiếp như một tin chữ
    const text = image && !input.text ? await loneImage(ctx) : input.text;
    if (text === null) return;
    ctx.commandText = text;
    // Claude dùng được ngay lúc này không: có khóa, tài khoản không đang bị ngưng vì hết tiền hay sai khóa
    const claude = shared && isAnthropicModel(s.analysisModel) && !anthropicOnHold() && (await anthropicReady());
    await runAssistantTurn({
      chat: chatProvider,
      model: s.chatModel,
      // Phân tích yêu cầu tạo ảnh trước khi làm (D200): chỉ trong nhóm của tài khoản Zalo cá nhân, nơi trợ lý thấy mọi tin và mọi
      // ảnh của nhóm nên dễ hiểu nhầm nhất. Cần công tắc bật và hệ thống đã có khóa Anthropic (nhập ở Kết nối > Claude, D201); thiếu thì chạy như trước.
      analysis: claude && s.requestAnalysis ? { model: s.analysisModel } : null,
      // Trò chuyện tự nhiên (D215): chỉ nhóm được quản trị viên bật; Claude không dùng được, hoặc nhóm đã đủ số tin trong ngày (D216), thì tự về kiểu trả lời theo lệnh
      converse: claude && chat.chatOn && (await chatRoomLeft(chat.id, s.chatDailyMax)) ? { model: s.analysisModel } : null,
      ctx,
      text,
      image: image && !!input.text,
      facts: {
        workshopName: settings.workshopName,
        // mạch chung: tên phải khớp với tên đứng trước lời của họ trong mạch (tên trên Zalo), không phải tên tài khoản web
        staffName: shared && asker ? asker.name : user.name,
        staffRole: asker?.guest ? "người trong nhóm, chưa ghép nối với xưởng" : roleLabel(user.role),
        sharedThread: shared,
        groupName: isGroup ? (groupName ?? "(chưa đặt tên)") : null,
        groupInternal: internal,
        hasRecentImage: !!logoMsg,
        freshImages,
        seesWholeGroup: isGroup && !!chat.accountId,
        replyTo: input.quoted?.text ?? null,
        groupContext,
        memory,
        folder: folder ? { name: folder.name, lines: folderLines(folder.info, (d) => new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, day: "2-digit", month: "2-digit" }).format(d)) } : null,
        lastCatalogImages: catalogImages.length,
        recentCatalogBrands,
        lastCatalogSamples: isContinuous(catalogImages) ? { ranges: sampleRanges(catalogImages), count: catalogImages.reduce((n, i) => n + i.cells.length, 0) } : null,
        lastBatch: batchSummary(sentBatch),
        runningTasks,
        sheetNames: sheets.map((sh) => sh.name),
        now: new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date()),
      },
      typing: client ? () => client.sendTyping(chat.chatId) : undefined,
    });
  } finally {
    // lưu cả khi lượt hỏng giữa chừng: việc đang chờ xác nhận và các mã tham chiếu đã cấp không được mất
    await saveThread(thread).catch((e) => console.error("Zalo agent: không lưu được trí nhớ của mạch:", e instanceof Error ? e.message : e));
  }
}
