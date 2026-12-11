import "server-only";
import type { ZaloContact } from "@/generated/prisma/client";
import type { ZaloBotAccess } from "@/generated/prisma/enums";
import type { SessionUser } from "@/lib/auth/dal";
import { getChatProvider, type ChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { roleLabel } from "@/lib/roles";
import { getSettings } from "@/lib/settings";
import { canUseBot } from "../access";
import { BOT_ROLE_CAPS, roleHas, roleRefusal } from "../bot-roles";
import { botRoleOfChat, getChatClient } from "../index";
import type { ZaloSettings } from "../settings";
import { fold } from "../text";
import { logIssue } from "./issues";
import { runAssistantTurn } from "./loop";
import { isContinuous, sampleRanges, startsWithTag, stripTag, tagNames } from "./parse";
import { sayToChat } from "./tasks";
import { loadThread, saveThread } from "./thread";
import { catalogImagesOf, lastCatalogTask, latestImageMessage, type ToolCtx } from "./tools";
import { LOST_IMAGE_NOW } from "./image-note";
import { loneImage } from "./ref-flow-run";

/**
 * Trợ lý Zalo của xưởng (docs/DECISIONS.md D129): nhân viên đã ghép nối (và gắn tài khoản web) tag bot trong nhóm Zalo, hoặc
 * nhắn riêng cho bot, bằng lời tự nhiên. AI đọc tin, tự chọn công cụ để tra khách, xem lịch sử, tạo ảnh, hỏi lại khi thiếu
 * thông tin (loop.ts, tools.ts); ảnh tạo xong được gửi lại đúng cuộc chat (tasks.ts).
 * Khách trong nhóm KHÔNG ra lệnh được: chỉ người đã ghép nối mới qua được cửa này.
 */

const AGENT_HELP = [
  "Em là trợ lý của xưởng, anh/chị tag em rồi nói việc cần làm bằng lời thường, ví dụ:",
  '• Chưa biết gõ sao: nhắn "mẫu lệnh", em gửi sẵn tin để chép rồi sửa tên.',
  '• Gõ tắt: gửi ảnh logo kèm "toàn bộ chất liệu, anh Hùng, adidas" (khách, thương hiệu). Thay chữ đầu bằng "catalog" để AI chọn chất liệu.',
  '• "Tạo ảnh cho khách Minh theo mẫu khách từng ưng": em xem lịch sử rồi làm (việc nhiều ảnh em hỏi trước).',
  '• "Số 3 và 14": cách điệu logo trên các mẫu đó (số in trên catalog vừa gửi, đánh liên tục qua mọi ảnh), mỗi mẫu một ảnh 4 kiểu khắc / cắt. Thêm "làm 12 mẫu" nếu muốn nhiều hơn, nói ngành hàng nếu không phải thời trang, hoặc "làm móc khóa" nếu muốn xem logo trên sản phẩm.',
  '• Làm logo theo ảnh mẫu: nhắn "theo mẫu", rồi gửi lần lượt ảnh mẫu, ảnh logo, tên khách và thương hiệu. Sau đó gửi ảnh sản phẩm kèm "gắn logo lên sản phẩm này".',
  '• "Báo giá số 14, logo rộng 5 cm, 1000 cái", "tính giá mẫu vừa thiết kế, cao 3 cm" hoặc "tính giá logo Gió bằng ZY-12, rộng 4,5 cm"; xong nhắn "lưu báo giá" để lưu.',
  '• "Khách Lascote từng làm gì?", "gửi lại mẫu lần trước", "xong chưa?", "còn bao nhiêu lượt?".',
  '• Hỏi kỹ thuật: "mẫu dày 0.3 mm khắc được không?".',
  '• Kịch bản chăm sóc (nhắn riêng cho em): "lên kịch bản nhóm Gió 2 ngày, chủ đề Giáng sinh", rồi "sửa B2 ngắn hơn", "bỏ B5", "đăng B1 ngay".',
  "• Ảnh, logo gửi trong nhóm phải kèm tag em thì em mới thấy. Ngại tag thì nhắn riêng cho em, thêm \"xong gửi vào nhóm <tên nhóm>\" là em giao kết quả vào nhóm.",
  "Nhắn riêng cho em /help để xem hướng dẫn đầy đủ kèm câu mẫu.",
].join("\n");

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
};

/**
 * Thử xử lý tin này như một lệnh. Trả về true nếu đã xử lý (kể cả khi từ chối hoặc im lặng), false nếu người gửi không phải
 * nhân viên đã ghép nối hoặc trợ lý đang tắt: khi đó luồng cũ (ghi nhận tin của khách...) chạy như trước.
 */
export async function handleAgentMessage(input: AgentInput): Promise<boolean> {
  const { s, chat, isGroup, senderId } = input;
  if (!s.agent || !senderId) return false;

  const staff = await db.zaloContact.findFirst({ where: { chatId: senderId, role: "STAFF", chatType: "PRIVATE" }, include: { user: true } });
  if (!staff) return false;

  if (input.kind !== "TEXT" && input.kind !== "IMAGE") return true; // sticker, tin thoại...: bỏ qua
  // Tên để nhận ra @tag: tên trên Zalo của chính bot đang nhận tin (chủ bot nhập ở trang của bot, D150), các tên dùng chung
  // điền ở Cài đặt chung, cộng tên gợi nhớ của bot này (chỉ nhận khi đứng ngay sau dấu @, D149)
  const botInfo = await botRoleOfChat(chat.chatId, s.envBotRole);
  const botLabel = botInfo.name;
  const ownNames = [...tagNames(botInfo.tagName ?? ""), ...tagNames(s.agentTagName)];
  const stripped = stripTag(input.text, ownNames, botLabel ? [botLabel] : []);
  // trong nhóm chỉ tin có tag bot mới là lệnh; nhắn riêng cho bot thì không cần tag
  const tag = isGroup ? stripped : { mentioned: true, text: stripped.text };
  if (!tag.mentioned) {
    // Nhân viên có tag ("@...") mà bot không nhận ra tên mình: trước đây bot im lặng và không để lại dấu vết nào
    if (startsWithTag(input.text) && canUseBot(staff.user)) await noteUnknownTag(input, staff, [...ownNames, ...(botLabel ? [botLabel] : [])]);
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
    await say(AGENT_HELP);
    return true;
  }

  // ảnh không kèm lời dặn: người tạo được ảnh thì đi tiếp (có thể là ảnh của việc logo theo mẫu đang chờ, D164)
  const imageOnly = input.kind === "IMAGE" && !tag.text;
  if (imageOnly && !(roleHas(botInfo.role, "IMAGES") && canUseBot(staff.user) && staff.user?.zaloBotAccess === "FULL")) {
    await say("Em đã nhận ảnh này. Anh/chị nhắn tiếp việc cần làm giúp em ạ.");
    return true;
  }
  if (!tag.text && !imageOnly) {
    await say(AGENT_HELP);
    return true;
  }

  const user = staff.user;
  if (!user) {
    await say(
      `Tài khoản Zalo của ${staff.displayName} chưa được gắn với tài khoản trên web nên em chưa nhận lệnh được. Anh/chị nhắn riêng cho em /ghepnoi kèm mã ở trang Tài khoản của tôi trên web, hoặc nhờ quản trị viên gắn ở Kết nối > Zalo > Nhân viên và quyền.`,
    );
    return true;
  }
  // tài khoản web đã khóa, hoặc quản trị viên đặt quyền "Không dùng bot" (D133)
  if (!canUseBot(user)) {
    await say(`Tài khoản ${user.name} đang bị khóa hoặc chưa được cấp quyền dùng bot Zalo nên em chưa nhận lệnh được. Nhờ quản trị viên xem ở Kết nối > Zalo > Nhân viên và quyền.`);
    return true;
  }
  const sessionUser: SessionUser = { id: user.id, email: user.email, name: user.name, role: user.role, mustChangePassword: false };

  try {
    await runForStaff({ ...input, text: tag.text.slice(0, 1500) }, staff, sessionUser, say, undefined, user.zaloBotAccess);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    console.error("Zalo agent: lỗi xử lý lệnh:", detail);
    await logIssue({ kind: "CRASH", chatId: chat.chatId, isGroup, staffName: user.name, command: tag.text, detail, model: s.chatModel });
    // chi tiết lỗi chỉ hiện ở nơi không có khách đọc: chat riêng, hoặc nhóm nội bộ của xưởng (D151)
    const internal = isGroup && !!(await db.zaloGroup.findUnique({ where: { chatId: chat.chatId }, select: { isInternal: true } }).catch(() => null))?.isInternal;
    await say(`Em gặp lỗi khi xử lý lệnh này, anh/chị thử lại sau ít phút nhé.${agentErrorDetail(detail, { isAdmin: user.role === "ADMIN", isGroup: isGroup && !internal })}`);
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
  staff: ZaloContact,
  user: SessionUser,
  say: ToolCtx["say"],
  chatProvider: ChatProvider = getChatProvider(),
  access: ZaloBotAccess = "FULL",
): Promise<void> {
  const { s, chat, isGroup } = input;
  // Vai trò của bot đang ở cuộc chat này (D138). Bot "Chỉ gửi tin" không nhận lệnh nào: trả lời ngay, khỏi hỏi AI.
  const bot = await botRoleOfChat(chat.chatId, s.envBotRole);
  if (BOT_ROLE_CAPS[bot.role].length === 0) {
    await say(roleRefusal(bot.name, bot.role, ""));
    return;
  }
  const [sheets, lastCatalog, newestImage, group, settings, thread] = await Promise.all([
    db.sheet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { name: true } }),
    lastCatalogTask(chat.chatId),
    latestImageMessage(chat.id),
    isGroup ? db.zaloGroup.findUnique({ where: { chatId: chat.chatId }, select: { name: true, isInternal: true } }) : null,
    getSettings(),
    loadThread(chat.chatId, staff.id),
  ]);
  const catalogImages = lastCatalog ? await catalogImagesOf(lastCatalog.sessionId) : [];
  // tên nhóm do quản trị viên đặt (nhóm mới nhận ra có tên tạm "Nhóm mới (...)" thì coi như chưa đặt)
  const groupName = group && !/^Nhóm mới/.test(group.name) ? group.name.replace(/\s+/g, " ").trim().slice(0, 150) || null : null;

  // nhóm nội bộ của xưởng (D151): không có khách đọc nên trợ lý trả lời đầy đủ như ở chat riêng
  const internal = isGroup && !!group?.isInternal;
  // Tấm mới nhất mà tải hỏng thì coi như không có ảnh để dùng (không lùi về tấm cũ hơn), và nhớ giờ gửi để nói cho đúng
  const logoMsg = newestImage?.mediaPath ? newestImage : null;
  const lostImageAt = newestImage && !newestImage.mediaPath ? newestImage.createdAt : null;
  const ctx: ToolCtx = { user, access, botRole: bot.role, botName: bot.name, staff, chat, isGroup, guarded: isGroup && !internal, settings: s, thread, groupName, logoMsg, lostImageAt, lastCatalog, say, messageId: input.messageId };
  const client = isGroup ? null : await getChatClient(chat.chatId); // "đang soạn tin" chỉ có ở chat riêng
  const image = input.kind === "IMAGE";
  try {
    // ảnh không kèm chữ: nhận vào việc đang chờ; ảnh này làm cho đủ đồ thì chạy tiếp như một tin chữ
    const text = image && !input.text ? await loneImage(ctx) : input.text;
    if (text === null) return;
    await runAssistantTurn({
      chat: chatProvider,
      model: s.chatModel,
      ctx,
      text,
      image: image && !!input.text,
      facts: {
        workshopName: settings.workshopName,
        staffName: user.name,
        staffRole: roleLabel(user.role),
        groupName: isGroup ? (groupName ?? "(chưa đặt tên)") : null,
        groupInternal: internal,
        hasRecentImage: !!logoMsg,
        lastCatalogImages: catalogImages.length,
        lastCatalogSamples: isContinuous(catalogImages) ? { ranges: sampleRanges(catalogImages), count: catalogImages.reduce((n, i) => n + i.cells.length, 0) } : null,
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
