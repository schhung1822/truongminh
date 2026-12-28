import "server-only";
import type { Message, TGroupMessage } from "zca-js";
import { ThreadType } from "zca-js";
import type { ZaloContact } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { handleAgentMessage } from "../agent";
import { logIssue } from "../agent/issues";
import { tagNames } from "../agent/parse";
import { sayToChat } from "../agent/tasks";
import { loadThread } from "../agent/thread";
import { commandEnabled, runCommand } from "../bot";
import { BOT_ROLE_CAPS, isBotRole } from "../bot-roles";
import { parseCommand } from "../commands";
import { getChatClient } from "../index";
import { getZaloSettings, type ZaloSettings } from "../settings";
import { activeBotNames } from "../staff";
import { quoteFromMessage, withReplyTo } from "./client-core";
import { quotedBotText, resolveQuoted } from "./quoted";
import { readQuoteRef } from "./quote-ref";
import { GROUP_THREAD_KEY } from "./commander";
import { resolveCommander } from "./commander-load";
import { serialAgent, type IngestedMessage } from "./ingest";
import { CHAT_GROUP_PER_WINDOW, CHAT_PERSON_PER_WINDOW, COMMAND_WINDOW_MS, GROUP_COMMANDS_PER_WINDOW, OncePer, PERSON_COMMANDS_PER_WINDOW, SlidingLimiter } from "./limits";
import { replyIsCommand, triage } from "./triage";

/**
 * Đưa tin của một tài khoản Zalo cá nhân cho trợ lý (D165, D166). Gọi SAU khi tin đã lưu xong (dispatch.ts), chạy nền.
 *
 * Tài khoản cá nhân CHỈ làm việc trong nhóm; nhắn riêng với trợ lý vẫn là việc của bot. Quy tắc trong nhóm (D166), để trợ lý
 * không làm loạn nhóm:
 * 1. Mặc định mọi nhóm đều TẮT. Quản trị viên bật từng nhóm (Nhóm có khách / Nhóm nội bộ) ở Kết nối > Zalo > Zalo cá nhân.
 *    Nhóm chưa bật: tin không được lưu và không tới đây (D196); có tag tài khoản thì trợ lý cũng im lặng hoàn toàn.
 * 2. AI trong nhóm @tag tài khoản cũng là lệnh (D199, thay quy tắc "chỉ nhân viên đã ghép nối" của D166): nhân viên đã ghép nối chạy
 *    dưới tài khoản của mình; người chưa ghép nối chạy dưới tài khoản người phụ trách nhóm, ở mức quyền quản trị viên chọn (Cài đặt
 *    chung > Nhóm; chọn "Không nhận" là quay về quy tắc cũ). Tin thường của ai cũng im. Cả nhóm dùng chung một mạch việc.
 *    TRẢ LỜI (reply) vào một tin của trợ lý cũng là gọi trợ lý, không cần tag (D214); trả lời chỉ để cảm ơn hay khen thì trợ lý im.
 * 3. Tin trả lời đầu tiên của một lệnh trích dẫn đúng tin của người ra lệnh; tin báo việc xong gắn @tên người giao việc.
 * 4. Chỉ dùng ảnh do người ra lệnh, hoặc người đang cùng ra lệnh trong mạch việc của nhóm, gửi (không lấy ảnh của người chưa từng ra lệnh).
 * 5. Nhóm có khách: trợ lý giấu thông tin nội bộ (không liệt kê khách khác, báo giá không kèm giá vốn).
 * 6. Chốt an toàn: mỗi nhóm tối đa 12 lệnh, mỗi người 6 lệnh trong 10 phút; vượt thì nhắc một câu rồi im.
 * 7. Mọi tin ra cách nhau tối thiểu 1,2 giây (có lệch ngẫu nhiên), mỗi cuộc chat xử lý lần lượt từng lệnh.
 * Nhắn riêng cho tài khoản: chỉ /ghepnoi (ghép nối nhân viên) được xử lý; nhân viên nhắn việc khác thì được nhắc sang bot, mỗi 12 giờ một lần.
 */

const g = globalThis as unknown as { __zaloPersonalGroupLimit?: SlidingLimiter; __zaloPersonalPersonLimit?: SlidingLimiter; __zaloPersonalHints?: OncePer };
const groupLimiter = () => (g.__zaloPersonalGroupLimit ??= new SlidingLimiter(GROUP_COMMANDS_PER_WINDOW, COMMAND_WINDOW_MS));
const personLimiter = () => (g.__zaloPersonalPersonLimit ??= new SlidingLimiter(PERSON_COMMANDS_PER_WINDOW, COMMAND_WINDOW_MS));
const hints = () => (g.__zaloPersonalHints ??= new OncePer(12 * 3600_000));

export async function routePersonalAgent(accountId: string, message: Message, rec: IngestedMessage): Promise<void> {
  const account = await db.zaloAccount.findUnique({ where: { id: accountId }, select: { uid: true, name: true, agentRole: true } });
  // chưa bật, hoặc vai trò không nhận lệnh nào: không làm gì, kể cả không trả lời
  if (!account || !isBotRole(account.agentRole) || BOT_ROLE_CAPS[account.agentRole].length === 0) return;
  const s = await getZaloSettings();
  if (!s.enabled) return; // công tắc tổng của Zalo cũng tắt luôn trợ lý trên tài khoản cá nhân

  const isGroup = message.type === ThreadType.Group;
  const t = triage({
    isSelf: message.isSelf,
    isGroup,
    kind: rec.kind,
    text: rec.text,
    ageMs: Date.now() - rec.at.getTime(),
    mentions: isGroup ? (message.data as TGroupMessage).mentions : undefined,
    ownUid: account.uid,
    names: [account.name, ...tagNames(s.agentTagName)],
    quoteOwner: isGroup ? (readQuoteRef(message.data.quote)?.ownerId ?? null) : null,
  });
  const chatId = `p:${accountId}:${message.threadId}`;
  if (t.act === "ignore") {
    // Ảnh gửi vào nhóm KHÔNG kèm lệnh mà tải hỏng (D208): ghi vào danh sách sự cố kèm lý do. Trước đây lý do chỉ nằm ở dòng tin trong
    // CSDL, quản trị viên không thấy, và người gửi chỉ biết khi ra lệnh sau đó. Ảnh kèm lệnh thì trợ lý tự ghi (agent/index.ts).
    if (isGroup && !message.isSelf && rec.kind === "IMAGE" && rec.imageError && Date.now() - rec.at.getTime() < LOST_IMAGE_LOG_MAX_AGE_MS) await noteLostGroupImage(chatId, message, rec);
    return;
  }

  await serialAgent(chatId, async () => {
    // đọc lại hội thoại: lệnh trước đó trong hàng đợi có thể vừa đổi vai trò người này (ghép nối), hoặc quản trị viên vừa bật / tắt nhóm
    const contact = await db.zaloContact.findUnique({ where: { id: rec.contactId } });
    if (!contact || contact.role === "BLOCKED") return;
    if (t.act === "reply" && !(await repliesToAssistant(s, accountId, account.uid ?? "", contact, message, t.text))) return;
    if (t.act === "direct") await handleDirect(s, contact, rec);
    else await handleGroup(s, accountId, account.uid ?? "", contact, message, rec, t.text);
  });
}

/** Ảnh cũ hơn ngần này (tin Zalo gửi bù sau khi mất kết nối) thì không ghi sự cố nữa. */
const LOST_IMAGE_LOG_MAX_AGE_MS = 10 * 60_000;

async function noteLostGroupImage(chatId: string, message: Message, rec: IngestedMessage): Promise<void> {
  try {
    const group = await db.zaloContact.findUnique({ where: { id: rec.contactId }, select: { displayName: true } });
    await logIssue({
      kind: "IMAGE_LOST",
      chatId,
      isGroup: true,
      chatName: group?.displayName ?? null,
      staffName: typeof message.data.dName === "string" ? message.data.dName : null,
      command: null,
      detail: `${rec.imageError} Ảnh gửi trong nhóm, chưa kèm lệnh. Khi có lệnh cần ảnh, trợ lý sẽ thử tải lại ảnh này một lần.`,
    });
  } catch (e) {
    console.error("Zalo cá nhân: không ghi được sự cố ảnh tải hỏng:", e instanceof Error ? e.message : e);
  }
}

/** Nhắn riêng cho tài khoản: chỉ ghép nối. Việc khác là của bot, nhân viên được chỉ sang đó (không nói gì với người lạ và khách). */
async function handleDirect(s: ZaloSettings, contact: ZaloContact, rec: IngestedMessage): Promise<void> {
  const cmd = rec.kind === "TEXT" ? parseCommand(rec.text) : null;
  if (cmd?.name === "pair" && commandEnabled(s, "pair")) {
    const client = await getChatClient(contact.chatId);
    if (client) await runCommand(client, s, contact, "pair", cmd.args, true);
    return;
  }
  if (contact.role !== "STAFF" || !hints().take(`dm:${contact.id}`, Date.now())) return;
  const bots = await activeBotNames();
  await sayToChat(
    contact.chatId,
    `Số Zalo này em chỉ làm việc trong nhóm: anh/chị tag em trong nhóm đã được bật trợ lý. Kịch bản chăm sóc thì anh/chị tag em trong nhóm nội bộ; việc nhắn riêng (tra cứu, /help) anh/chị nhắn ${bots.length > 0 ? `bot ${bots.map((b) => `"${b}"`).join(" hoặc ")}` : "bot trợ lý của xưởng"} giúp em.`,
  );
}

/** Tin không tag ai, trả lời (reply) vào một tin của tài khoản: tin gốc có đúng là của trợ lý, và lời này có cần trợ lý làm gì không (D214). */
async function repliesToAssistant(s: ZaloSettings, accountId: string, ownUid: string, group: ZaloContact, message: Message, text: string): Promise<boolean> {
  if (!s.agent || (group.agentMode !== "CUSTOMER" && group.agentMode !== "INTERNAL")) return false;
  const botText = await quotedBotText({ groupId: group.id, accountId, ownUid, quote: message.data.quote });
  if (botText === null) return false;
  const waiting = botText.includes("?") || !!(await loadThread(group.chatId, GROUP_THREAD_KEY)).pending;
  return replyIsCommand(text, waiting);
}

/** Tin @tag tài khoản trong một nhóm, hoặc trả lời (reply) vào tin của trợ lý. */
async function handleGroup(s: ZaloSettings, accountId: string, ownUid: string, group: ZaloContact, message: Message, rec: IngestedMessage, text: string): Promise<void> {
  if (!s.agent) return;
  // Nhóm chưa được bật: im lặng hoàn toàn, không trả lời trong nhóm và cũng không nhắn riêng người vừa tag (chủ dự án 22/12/2026, D196).
  // Tin của nhóm chưa bật vốn đã bị bỏ từ ingest.ts; chốt này chặn trường hợp nhóm vừa bị tắt lúc tin đang xử lý.
  if (group.agentMode !== "CUSTOMER" && group.agentMode !== "INTERNAL") return;
  const messageId = rec.messageId;
  if (!messageId) return;
  const senderUid = String(message.data.uidFrom ?? "");
  // ai trong nhóm đã bật cũng ra lệnh được (D199): nhân viên đã ghép nối, hoặc người chưa ghép nối chạy dưới tài khoản người phụ trách nhóm
  const commander = await resolveCommander({ accountId, group, senderUid, senderName: typeof message.data.dName === "string" ? message.data.dName : null, guestAccess: s.groupGuestAccess });
  if (!commander) return;

  // chốt an toàn: nhóm đang ồn (hoặc có lỗi lặp) thì không để trợ lý nói liên tục
  const now = Date.now();
  const inGroup = groupLimiter().hit(group.chatId, now, group.chatOn ? CHAT_GROUP_PER_WINDOW : undefined);
  const byPerson = inGroup.allowed ? personLimiter().hit(`${group.chatId}:${senderUid}`, now, group.chatOn ? CHAT_PERSON_PER_WINDOW : undefined) : { allowed: true, first: false };
  if (!inGroup.allowed || !byPerson.allowed) {
    if (inGroup.first || byPerson.first) await sayToChat(group.chatId, "Em đang nhận nhiều việc trong nhóm này quá, anh/chị chờ vài phút rồi tag em lại giúp em ạ.");
    return;
  }

  // người ra lệnh bấm trả lời (reply) vào một tin hay ảnh: đọc tin đó để "mẫu này", "cái này" có chỗ chỉ vào (D168)
  const quoted = await resolveQuoted({ groupId: group.id, accountId, ownUid, askerUid: senderUid, quote: message.data.quote });

  // tin trả lời đầu tiên trích dẫn đúng tin của người ra lệnh (xem withReplyTo)
  await withReplyTo(quoteFromMessage(message.data), () =>
    handleAgentMessage({ s, chat: group, isGroup: true, senderId: senderUid, kind: rec.kind, text, imageError: rec.imageError, messageId, quoted, commander }),
  );
}
