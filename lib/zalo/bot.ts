import "server-only";
import { randomInt } from "node:crypto";
import sharp from "sharp";
import { Prisma, type ZaloContact } from "@/generated/prisma/client";
import { chatErrorNotice, getChatProvider } from "@/lib/ai/chat";
import { withTechnicalDetail } from "@/lib/ai/notice";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { buildPdf, buildZip } from "@/lib/export/build";
import { logActivity } from "@/lib/activity";
import { COUNTED_USAGE, todayKey } from "@/lib/jobs/limits";
import { compareSessionImages } from "@/lib/jobs/order";
import { extractUnknown } from "@/lib/knowledge/rules";
import { prepareKnowledgePrompt, recordKnowledgeUse } from "@/lib/knowledge";
import { getKieCredits } from "@/lib/providers";
import { roleLabel } from "@/lib/roles";
import { getStorage } from "@/lib/storage";
import { randomId } from "@/lib/storage/keys";
import { zonedStartOfDay } from "@/lib/time";
import { canUseBot } from "./access";
import { handleAgentMessage } from "./agent";
import { tagNames } from "./agent/parse";
import { resetThreads } from "./agent/thread";
import { buildChatMessages } from "./bot-prompt";
import type { ChatClient } from "./chat-client";
import { ZaloError, type ZaloClient } from "./client";
import { parseCommand, PUBLIC_COMMANDS, type CommandName } from "./commands";
import { helpText } from "./help";
import { fetchInboundImage } from "./inbound-image";
import { botRoleOfChat, envBotClient, getBotClient, NO_BOT_MESSAGE } from "./index";
import type { OutgoingImage } from "./outgoing-image";
import { PAIR_CODE_LENGTH, PAIR_MAX_FAILS, readPairCode } from "./pairing";
import { sendPersonalAttachments, sendPersonalText, type PersonalAttachment } from "./personal/send";
import { getZaloSettings, type ZaloSettings } from "./settings";
import { pairWithCode } from "./staff";
import { preview, splitMessage, stripMarkdown } from "./text";
import { toJpeg } from "@/lib/imaging/webp";

/**
 * Bộ não của bot Zalo: nhận tin từ webhook, xử lý ghép nối và lệnh gõ nhanh của nhân viên, chuyển lệnh tag bot cho trợ lý (agent),
 * ghi tin khách vào Hộp thư. Bot KHÔNG tự nói chuyện với khách: nhân viên nói với khách, bot chỉ làm việc khi nhân viên đã ghép nối gọi.
 * Mỗi chức năng có công tắc riêng trong cấu hình Zalo (Quản trị > Zalo).
 */

/* ---------- Kiểu dữ liệu webhook ---------- */

export type ZaloMessagePayload = {
  message_id?: string;
  date?: number;
  message_type?: string;
  from?: { id?: string; display_name?: string; is_bot?: boolean };
  chat?: { id?: string; chat_type?: string };
  text?: string;
  photo_url?: string;
  /** tên trường cũ của link ảnh, phòng Zalo còn gửi */
  photo?: string;
  caption?: string;
  sticker?: string;
  voice_url?: string;
  file_url?: string;
  file_name?: string;
};
export type ZaloEvent = { event_name?: string; message?: ZaloMessagePayload };

type Kind = "TEXT" | "IMAGE" | "FILE" | "VOICE" | "STICKER" | "OTHER";

const GAP_BETWEEN_CHUNKS_MS = 350;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/* ---------- Khóa theo từng cuộc chat: tin của cùng một người xử lý lần lượt ---------- */

const g = globalThis as unknown as { __zaloLocks?: Map<string, Promise<unknown>> };

function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const locks = (g.__zaloLocks ??= new Map());
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  void next.then(
    () => locks.get(key) === next && locks.delete(key),
    () => locks.get(key) === next && locks.delete(key),
  );
  return next;
}

/* ---------- Nhận tin ---------- */

function classify(ev: ZaloEvent): { kind: Kind; text: string } {
  const m = ev.message ?? {};
  switch (ev.event_name) {
    case "message.text.received":
      return { kind: "TEXT", text: (m.text ?? "").trim() };
    case "message.image.received":
      return { kind: "IMAGE", text: (m.caption ?? "").trim() };
    case "message.sticker.received":
      return { kind: "STICKER", text: "[Sticker]" };
    case "message.voice.received":
      return { kind: "VOICE", text: "[Tin thoại]" };
    case "message.file.received":
      return { kind: "FILE", text: `[File${m.file_name ? `: ${m.file_name}` : ""}]` };
    default:
      return { kind: "OTHER", text: "[Tin nhắn Zalo chưa hỗ trợ]" };
  }
}

/**
 * Điểm vào duy nhất cho webhook. Không bao giờ ném lỗi ra ngoài (Zalo chỉ cần nhận 200).
 * `botId` = bot vừa nhận tin (null = bot đặt trong .env): nhóm và hội thoại được ghi lại là của bot đó, tin trả lời đi qua đúng bot đó.
 */
export async function processWebhook(ev: ZaloEvent, botId: string | null = null): Promise<void> {
  try {
    const msg = ev.message;
    const chatId = msg?.chat?.id;
    if (!msg || typeof chatId !== "string" || chatId.length === 0 || chatId.length > 100) return;
    if (msg.from?.is_bot) return;

    const client = botId ? await getBotClient(botId) : envBotClient();
    const s = await getZaloSettings();
    if (!client || !s.enabled) return;

    const isGroup = msg.chat?.chat_type === "GROUP";
    if (isGroup) {
      // nhận ra nhóm để admin đặt tên và gửi tin thử (bot gửi ảnh vào nhóm khi nhân viên tag bot ra lệnh)
      const now = new Date();
      await db.zaloGroup.upsert({
        where: { chatId },
        create: { chatId, name: `Nhóm mới (${chatId.slice(0, 6)})`, lastSeenAt: now, botId },
        update: { lastSeenAt: now, botId },
      });
    }

    if (!s.inbox && !s.commands && !s.pairing && !s.agent) return;

    await serial(chatId, () => handleIncoming(client, s, ev, isGroup, botId));
  } catch (e) {
    console.error("Zalo webhook: lỗi xử lý tin:", errText(e));
  }
}

async function handleIncoming(client: ZaloClient, s: ZaloSettings, ev: ZaloEvent, isGroup: boolean, botId: string | null) {
  const msg = ev.message!;
  const chatId = msg.chat!.id!;
  const { kind, text } = classify(ev);
  // Lưu nội dung hội thoại khi Hộp thư bật (để nhân viên xem) hoặc trợ lý nhận lệnh bật (cần nhớ ảnh logo vừa gửi)
  const recording = s.inbox || s.agent;

  const name = (msg.from?.display_name ?? "").trim().slice(0, 150) || (isGroup ? "Nhóm Zalo" : "Khách Zalo");
  const contact = await db.zaloContact.upsert({
    where: { chatId },
    create: { chatId, chatType: isGroup ? "GROUP" : "PRIVATE", displayName: name, botId },
    update: isGroup ? { botId } : { displayName: name, botId }, // bot nhận tin gần nhất là bot của cuộc chat này
  });

  // Lệnh gõ nhanh / ghép nối (chỉ chat riêng)
  const cmd = kind === "TEXT" && !isGroup ? parseCommand(text) : null;
  const cmdEnabled = cmd && commandEnabled(s, cmd.name);

  /** tin có ảnh mà tải hỏng: lý do, để trợ lý nói thẳng thay vì làm tiếp bằng ảnh cũ */
  let imageError: string | null = null;
  let messageId: string | undefined;
  if (recording && contact.role !== "BLOCKED") {
    const saved = await recordIncoming(contact.id, msg, kind, text, isGroup);
    if (saved === null) return; // Zalo gửi lại tin đã xử lý: bỏ qua
    imageError = saved.imageError;
    messageId = saved.id;
  }

  if (contact.role === "BLOCKED") return;

  if (cmd && cmdEnabled) {
    await runCommand(client, s, contact, cmd.name, cmd.args, recording);
    return;
  }

  // Trợ lý nhận lệnh: nhân viên đã ghép nối tag bot trong nhóm hoặc nhắn riêng. Người khác (khách) chỉ được ghi nhận, bot không trả lời.
  if (s.agent && (await handleAgentMessage({ s, chat: contact, isGroup, senderId: msg.from?.id, kind, text, imageError, messageId }))) return;

  // Nhân viên đã ghép nối nhắn chữ thường: gợi ý lệnh (người đã bị khóa hoặc bị tắt quyền dùng bot thì bot im)
  if (contact.role === "STAFF" && !isGroup) {
    if (s.commands && kind === "TEXT" && (await staffAllowed(contact))) await replySystem(client, contact, "Gõ /help để xem hướng dẫn và câu mẫu.", recording);
    return;
  }

  // Khách nhắn bot: chỉ ghi nhận để nhân viên thấy ở Hộp thư. Bot KHÔNG tự trả lời khách; nhân viên là người nói với khách.
  await db.zaloContact.update({
    where: { id: contact.id },
    data: { lastMessageAt: new Date(), lastMessageText: preview(text || kindLabel(kind), 200) },
  });
}

/**
 * Hội thoại này có đang là nhân viên dùng được bot không (D133). Nhân viên gắn với tài khoản web đã khóa hoặc đang ở quyền
 * "Không dùng bot" coi như chưa ghép nối. Ghép nối kiểu cũ chưa gắn tài khoản web vẫn dùng được lệnh gõ nhanh như trước.
 */
async function staffAllowed(contact: Pick<ZaloContact, "role" | "userId">): Promise<boolean> {
  if (contact.role !== "STAFF") return false;
  if (!contact.userId) return true;
  return canUseBot(await db.user.findUnique({ where: { id: contact.userId }, select: { isActive: true, zaloBotAccess: true } }));
}

function isCommandOn(s: ZaloSettings, name: CommandName): boolean {
  return (s.enabledCommands as string[]).includes(name);
}

/** Lệnh gõ nhanh này đang bật không: ghép nối theo công tắc "ghép nối", các lệnh còn lại theo công tắc lệnh và danh sách lệnh đã bật. */
export function commandEnabled(s: ZaloSettings, name: CommandName): boolean {
  return name === "pair" ? s.pairing : s.commands && isCommandOn(s, name);
}

function kindLabel(kind: Kind): string {
  return kind === "IMAGE" ? "[Ảnh]" : kind === "FILE" ? "[File]" : kind === "VOICE" ? "[Tin thoại]" : kind === "STICKER" ? "[Sticker]" : "[Tin nhắn]";
}

/**
 * Lưu tin đến. Trả về id kèm lý do nếu ảnh của tin không tải được, hoặc null nếu tin này đã được xử lý trước đó. Tin trong nhóm ghi kèm người gửi (để đo phản hồi của
 * khách sau bài chăm sóc mà không tính tin của nhân viên).
 */
async function recordIncoming(contactId: string, msg: ZaloMessagePayload, kind: Kind, text: string, isGroup = false): Promise<{ id: string; imageError: string | null } | null> {
  let mediaPath: string | null = null;
  let imageError: string | null = null;
  if (kind === "IMAGE") {
    const url = msg.photo_url ?? msg.photo;
    const got = url ? await downloadPhoto(contactId, msg.message_id ?? String(Date.now()), url) : { error: "Zalo không gửi kèm link ảnh" };
    if ("key" in got) mediaPath = got.key;
    else {
      imageError = url ? `${got.error} (link: ${linkShape(url)})` : got.error;
      console.warn(`Zalo: không tải được ảnh của tin ${msg.message_id ?? "?"}: ${imageError}`);
    }
  }
  try {
    const row = await db.zaloMessage.create({
      data: {
        contactId,
        direction: "IN",
        author: "CONTACT",
        kind,
        text: text || null,
        mediaPath,
        error: imageError ? `Không tải được ảnh: ${imageError}`.slice(0, 500) : null,
        zaloMessageId: msg.message_id ?? null,
        senderId: isGroup ? (msg.from?.id?.slice(0, 100) ?? null) : null,
        senderName: isGroup ? (msg.from?.display_name?.trim().slice(0, 150) || null) : null,
        createdAt: msg.date ? new Date(msg.date) : new Date(),
      },
    });
    return { id: row.id, imageError };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  }
}

/** Tải ảnh người ta gửi về kho lưu trữ (link của Zalo có thể hết hạn). Hỏng thì trả lý do, vẫn lưu tin. */
async function downloadPhoto(contactId: string, messageId: string, url: string): Promise<{ key: string } | { error: string }> {
  const got = await fetchInboundImage(url);
  if (!got.ok) return { error: got.reason };
  const key = `zalo/${contactId}/${messageId.replace(/[^\w.-]/g, "_")}.${got.ext}`;
  try {
    await getStorage().put(key, got.data);
  } catch (e) {
    return { error: `không lưu được ảnh vào kho: ${errText(e)}` };
  }
  return { key };
}

/** Phần máy chủ và đường dẫn của một link (bỏ tham số), để nhật ký đủ thông tin tìm lỗi mà không chép cả link. */
function linkShape(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`.slice(0, 200);
  } catch {
    return "(link lạ)";
  }
}

/* ---------- Gửi tin ---------- */

type SendMeta = { author: "BOT" | "SYSTEM" | "HUMAN"; userId?: string; promptTokens?: number; completionTokens?: number };

/** Gửi lần lượt các đoạn chữ cho một cuộc chat và (nếu `record`) lưu từng đoạn vào hội thoại. Trả về lỗi đầu tiên nếu có. */
async function sendChunks(client: ChatClient, contactId: string, chatId: string, chunks: string[], meta: SendMeta, record: boolean): Promise<string | null> {
  let firstError: string | null = null;
  for (const [i, chunk] of chunks.entries()) {
    let error: string | null = null;
    let zaloId: string | undefined;
    try {
      zaloId = (await client.sendMessage(chatId, chunk))?.message_id;
    } catch (e) {
      error = e instanceof ZaloError ? e.message : errText(e);
      firstError ??= error;
    }
    if (record) {
      const data = {
        contactId,
        direction: "OUT" as const,
        author: meta.author,
        kind: "TEXT" as const,
        text: chunk,
        authorUserId: meta.userId ?? null,
        zaloMessageId: zaloId ?? null,
        failed: !!error,
        error,
        promptTokens: i === 0 ? (meta.promptTokens ?? null) : null,
        completionTokens: i === 0 ? (meta.completionTokens ?? null) : null,
      };
      try {
        await db.zaloMessage.create({ data });
      } catch (e) {
        // Zalo cá nhân dội lại tin vừa gửi (selfListen) và bộ nghe có thể lưu nó trước: chỉ bổ sung người gửi và số token
        if (zaloId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          await db.zaloMessage.updateMany({ where: { zaloMessageId: zaloId }, data: { author: data.author, authorUserId: data.authorUserId, promptTokens: data.promptTokens, completionTokens: data.completionTokens } });
        } else throw e;
      }
    }
    if (error) break; // các đoạn sau chắc chắn lỗi y hệt
    if (i < chunks.length - 1) await sleep(GAP_BETWEEN_CHUNKS_MS);
  }
  if (firstError) console.error("Zalo: gửi tin lỗi:", firstError);
  return firstError;
}

async function touch(contactId: string, lastText: string) {
  await db.zaloContact.update({ where: { id: contactId }, data: { lastMessageAt: new Date(), lastMessageText: preview(lastText, 200) } });
}

async function replySystem(client: ChatClient, contact: { id: string; chatId: string }, text: string, record: boolean) {
  await sendChunks(client, contact.id, contact.chatId, splitMessage(text), { author: "SYSTEM" }, record);
}

async function dayStart(): Promise<Date> {
  return zonedStartOfDay(todayKey(), getEnv().APP_TIMEZONE) ?? new Date(Date.now() - 24 * 3600_000);
}

/* ---------- Lệnh gõ nhanh và ghép nối ---------- */

/** Chạy một lệnh gõ nhanh. Dùng cả cho chat riêng với bot lẫn chat riêng với tài khoản Zalo cá nhân có bật trợ lý (D165). */
export async function runCommand(client: ChatClient, s: ZaloSettings, contact: ZaloContact, name: CommandName, args: string, record: boolean) {
  const say = (t: string) => replySystem(client, contact, t, record);

  if (name === "pair") return runPair(s, contact, args, say);

  // Người chưa ghép nối chỉ dùng được /ghepnoi; các lệnh khác bot im lặng (bot không tự nói chuyện với khách)
  if (!PUBLIC_COMMANDS.has(name) && !(await staffAllowed(contact))) return;

  switch (name) {
    case "help":
      return say(await helpFor(s, contact, args));
    case "reset":
      await db.zaloContact.update({ where: { id: contact.id }, data: { contextResetAt: new Date() } });
      await resetThreads(contact.chatId, contact.id); // quên luôn các mạch trò chuyện với trợ lý của người này (ở đây và trong các nhóm)
      return say("Đã xóa ngữ cảnh, mình bắt đầu lại nhé.");
    case "status":
      return say(await statusText());
    case "today":
      return say(await todayText());
  }
}

/**
 * /help và "/help <mục>": hướng dẫn kèm câu mẫu, chỉ nói những việc người này làm được với đúng bot này (vai trò của bot,
 * quyền dùng bot của tài khoản web, các công tắc). Ghép nối kiểu cũ chưa gắn tài khoản web thì trợ lý chưa nhận việc của họ.
 */
async function helpFor(s: ZaloSettings, contact: ZaloContact, args: string): Promise<string> {
  const [bot, user] = await Promise.all([
    botRoleOfChat(contact.chatId, s.envBotRole),
    contact.userId ? db.user.findUnique({ where: { id: contact.userId }, select: { zaloBotAccess: true } }) : null,
  ]);
  return helpText(
    {
      agent: s.agent,
      care: s.care,
      role: bot.role,
      botName: bot.name,
      access: user?.zaloBotAccess ?? null,
      commands: s.commands ? s.enabledCommands : [],
      // tên dùng trong câu mẫu "@Tên bot ...": tên trên Zalo của chính bot này, chưa nhập thì tên dùng chung ở Cài đặt chung,
      // rồi mới tới tên gợi nhớ
      tagName: tagNames(bot.tagName ?? "")[0] ?? tagNames(s.agentTagName)[0] ?? bot.name ?? "",
    },
    args,
  );
}

/**
 * /ghepnoi. Kèm mã 6 số của tài khoản web (D133): Zalo này gắn ngay với tài khoản đó, không cần ai duyệt. Không kèm mã: cách
 * cũ, bot cấp mã 4 số để quản trị viên đối chiếu rồi bấm Cho phép. Nhập sai nhiều lần thì bot im với người đó một giờ.
 */
async function runPair(s: ZaloSettings, contact: ZaloContact, args: string, say: (t: string) => Promise<void>) {
  const input = readPairCode(args);
  if (input.kind === "none") {
    if (contact.role === "STAFF") return say("Tài khoản Zalo này đã được ghép nối rồi.");
    const code = contact.pairCode ?? String(randomInt(1000, 10000));
    await db.zaloContact.update({ where: { id: contact.id }, data: { pairCode: code, pairRequestedAt: new Date() } });
    return say(
      `Mã ghép nối của bạn là ${code}. Nhờ quản trị viên mở Kết nối > Zalo > Nhân viên và quyền, đối chiếu đúng mã này rồi bấm "Cho phép". Sau đó gõ /help.\nĐã có tài khoản trên web thì nhanh hơn: nhắn /ghepnoi kèm mã ${PAIR_CODE_LENGTH} số ở trang Tài khoản của tôi, không cần chờ duyệt.`,
    );
  }

  const r = await pairWithCode(contact, input.kind === "code" ? input.code : null);
  switch (r.kind) {
    case "locked":
      // đang bị tạm chặn thì im hẳn: không xét mã, không tốn tin trả lời
      return r.first ? say(`Bạn đã nhập sai ${PAIR_MAX_FAILS} lần. Thử lại sau 1 giờ, hoặc nhờ quản trị viên xem lại mã ghép nối của bạn.`) : undefined;
    case "wrong":
      return say(
        input.kind === "bad"
          ? `Mã ghép nối gồm ${PAIR_CODE_LENGTH} số, ví dụ: /ghepnoi 482913. Xem mã của bạn ở web, trang Tài khoản của tôi (còn ${r.left} lần thử).`
          : `Mã ghép nối chưa đúng (còn ${r.left} lần thử). Xem mã của bạn ở web, trang Tài khoản của tôi, hoặc hỏi quản trị viên.`,
      );
    case "denied":
      return say(`Tài khoản ${r.user.name} chưa được cấp quyền dùng bot Zalo. Nhờ quản trị viên bật ở Kết nối > Zalo > Nhân viên và quyền.`);
    case "paired": {
      if (r.already) return say(`Zalo này đã ghép nối với tài khoản ${r.user.name} rồi.`);
      await logActivity({ actor: r.user, action: "ZALO_PAIR", target: contact.displayName, detail: "Tự ghép nối bằng mã cá nhân" });
      const next = [s.agent ? "Anh/chị nhắn việc cần làm bằng lời thường; trong nhóm thì tag em." : null, s.commands ? "Gõ /help để xem hướng dẫn và câu mẫu." : null].filter(Boolean).join(" ");
      return say(`Đã ghép nối Zalo này với tài khoản ${r.user.name} (${roleLabel(r.user.role)}).${next ? ` ${next}` : ""}`);
    }
  }
}

async function statusText(): Promise<string> {
  const env = getEnv();
  const [credits, running, pending, failedToday] = await Promise.all([
    getKieCredits().catch(() => null),
    db.generatedImage.count({ where: { status: "PROCESSING" } }),
    db.generatedImage.count({ where: { status: "PENDING" } }),
    db.generatedImage.count({ where: { status: "FAILED", createdAt: { gte: await dayStart() } } }),
  ]);
  return [
    `Chế độ AI: ${env.IMAGE_PROVIDER === "kie" ? "kie.ai (thật)" : "ảnh giả (mock)"}`,
    `Token kie.ai còn lại: ${credits === null ? "không xem được" : credits.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}`,
    `Ảnh đang tạo: ${running} · đang chờ: ${pending} · lỗi hôm nay: ${failedToday}`,
  ].join("\n");
}

async function todayText(): Promise<string> {
  const rows = await db.usageLog.groupBy({ by: ["userId"], where: { day: todayKey(), ...COUNTED_USAGE }, _count: { _all: true } }); // không tính ảnh lỗi, giống hạn mức
  if (rows.length === 0) return "Hôm nay chưa có lượt tạo ảnh nào.";
  const users = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true } });
  const name = new Map(users.map((u) => [u.id, u.name]));
  const total = rows.reduce((n, r) => n + r._count._all, 0);
  const lines = rows.sort((a, b) => b._count._all - a._count._all).map((r) => `• ${name.get(r.userId) ?? "?"}: ${r._count._all}`);
  return [`Hôm nay: ${total} lượt tạo ảnh`, ...lines].join("\n");
}

/* ---------- Gửi từ web (nhân viên) ---------- */

export type SendResult = { ok: true } | { ok: false; error: string };

/** Nhân viên trả lời khách từ web. */
export async function sendHumanReply(user: { id: string }, contactId: string, rawText: string): Promise<SendResult> {
  const s = await getZaloSettings();
  if (!s.enabled) return { ok: false, error: "Zalo đang tắt." };
  const contact = await db.zaloContact.findUnique({ where: { id: contactId } });
  if (!contact) return { ok: false, error: "Không tìm thấy hội thoại." };
  // hội thoại của tài khoản Zalo cá nhân: gửi qua đúng tài khoản đó (không liên quan bot)
  if (contact.accountId) {
    const error = await sendPersonalText(contact, user.id, rawText);
    return error ? { ok: false, error } : { ok: true };
  }
  const client = await getBotClient(contact.botId);
  if (!client) return { ok: false, error: NO_BOT_MESSAGE };
  const chunks = splitMessage(stripMarkdown(rawText));
  if (chunks.length === 0) return { ok: false, error: "Vui lòng nhập nội dung." };

  const err = await serial(contact.chatId, () => sendChunks(client, contact.id, contact.chatId, chunks, { author: "HUMAN", userId: user.id }, true));
  await db.zaloContact.update({
    where: { id: contactId },
    data: { unreadCount: 0, needsHuman: false },
  });
  return err ? { ok: false, error: err } : { ok: true };
}

export type SessionSendMode = "images" | "pdf" | "zip";

/** Gửi ảnh của một phiên cho khách: từng ảnh, hoặc một file PDF / ZIP. */
export async function sendSessionToContact(user: { id: string }, contactId: string, sessionId: string, mode: SessionSendMode): Promise<SendResult & { sent?: number }> {
  const s = await getZaloSettings();
  if (!s.enabled) return { ok: false, error: "Zalo đang tắt." };
  const contact = await db.zaloContact.findUnique({ where: { id: contactId } });
  if (!contact) return { ok: false, error: "Không tìm thấy hội thoại." };
  const client = contact.accountId ? null : await getBotClient(contact.botId);
  if (!client && !contact.accountId) return { ok: false, error: NO_BOT_MESSAGE };
  const session = await db.consultSession.findUnique({
    where: { id: sessionId },
    include: { logo: { include: { brand: { include: { customer: true } } } } },
  });
  if (!session) return { ok: false, error: "Không tìm thấy phiên." };

  const images = await db.generatedImage.findMany({
    where: { sessionId, status: "SUCCESS", retries: { none: {} }, finalPath: { not: null } },
    select: { id: true, finalPath: true, materialId: true, variantIndex: true, createdAt: true, sheet: { select: { sortOrder: true } }, layoutSnapshot: true },
  });
  images.sort(compareSessionImages);
  if (images.length === 0) return { ok: false, error: "Phiên này chưa có ảnh nào tạo xong." };
  if (mode === "images" && images.length > 20) return { ok: false, error: "Phiên có hơn 20 ảnh, hãy gửi dạng PDF hoặc ZIP." };

  const brand = session.logo.brand.name;
  const storage = getStorage();

  // hội thoại của tài khoản Zalo cá nhân: gửi ảnh/file qua đúng tài khoản đó
  if (contact.accountId) {
    const bufs = await Promise.all(images.map(async (i) => toJpeg(await storage.get(i.finalPath!)))); // ảnh lưu là WebP; gửi/ZIP/PDF bằng JPEG
    const safe = brand.replace(/[\\/:*?"<>|]+/g, " ").trim() || "mau";
    let items: PersonalAttachment[];
    if (mode === "images") {
      items = await Promise.all(
        bufs.map(async (data, i) => {
          const m = await sharp(data).metadata();
          const snap = images[i].layoutSnapshot as { imageNumber?: number } | null;
          return {
            data,
            filename: `anh-${i + 1}.jpg` as const,
            width: m.width,
            height: m.height,
            caption: `${brand}${snap?.imageNumber ? ` · Ảnh ${snap.imageNumber}` : ""}`,
            mediaPath: images[i].finalPath,
            kind: "IMAGE" as const,
          };
        }),
      );
    } else {
      const data = mode === "pdf" ? await buildPdf(bufs, brand) : buildZip(bufs.map((b, i) => ({ name: `anh-${i + 1}.jpg`, data: b })));
      items = [{ data, filename: mode === "pdf" ? (`${safe} - anh mau.pdf` as const) : (`${safe} - anh mau.zip` as const), kind: "FILE" }];
    }
    const r = await sendPersonalAttachments(contact, user.id, items);
    if (r.sent === 0) return { ok: false, error: r.error ?? "Gửi không thành công." };
    return { ok: true, sent: r.sent };
  }
  if (!client) return { ok: false, error: NO_BOT_MESSAGE };

  const sent = await serial(contact.chatId, async (): Promise<SendResult & { sent?: number }> => {
    try {
      if (mode === "images") {
        let n = 0;
        for (const img of images) {
          const buf = await toJpeg(await storage.get(img.finalPath!));
          const snap = img.layoutSnapshot as { title?: string; imageNumber?: number } | null;
          const caption = `${brand}${snap?.imageNumber ? ` · Ảnh ${snap.imageNumber}` : ""}`;
          await client.sendPhoto({ chatId: contact.chatId, image: buf, fileName: `${img.id}.jpg`, caption });
          await db.zaloMessage.create({
            data: { contactId, direction: "OUT", author: "HUMAN", authorUserId: user.id, kind: "IMAGE", text: caption, mediaPath: img.finalPath },
          });
          n++;
          await sleep(600);
        }
        await touch(contactId, `[Đã gửi ${n} ảnh]`);
        return { ok: true, sent: n };
      }
      const bufs = await Promise.all(images.map(async (i) => toJpeg(await storage.get(i.finalPath!)))); // ảnh lưu là WebP; gửi/ZIP/PDF bằng JPEG
      const safe = brand.replace(/[\\/:*?"<>|]+/g, " ").trim() || "mau";
      const fileName = mode === "pdf" ? `${safe} - anh mau.pdf` : `${safe} - anh mau.zip`;
      const data = mode === "pdf" ? await buildPdf(bufs, brand) : buildZip(bufs.map((b, i) => ({ name: `anh-${i + 1}.jpg`, data: b })));
      await client.sendFile({ chatId: contact.chatId, data, fileName, caption: `Ảnh mẫu ${brand}` });
      await db.zaloMessage.create({
        data: { contactId, direction: "OUT", author: "HUMAN", authorUserId: user.id, kind: "FILE", text: `[Đã gửi file ${fileName}]` },
      });
      await touch(contactId, `[Đã gửi file ${fileName}]`);
      return { ok: true, sent: 1 };
    } catch (e) {
      const message = e instanceof ZaloError ? e.message : errText(e);
      await db.zaloMessage.create({
        data: { contactId, direction: "OUT", author: "SYSTEM", kind: "OTHER", text: "Gửi ảnh mẫu không thành công.", failed: true, error: message },
      });
      return { ok: false, error: message };
    }
  });
  if (sent.ok) {
    await db.zaloContact.update({ where: { id: contactId }, data: { unreadCount: 0, needsHuman: false } });
  }
  return sent;
}

/**
 * Nhân viên gửi một ảnh lẻ từ khung chat (ảnh chất liệu, mẫu Pinterest, ảnh từ máy), qua tài khoản hoặc bot của hội thoại.
 * Lưu đúng tấm đã gửi vào kho riêng của hội thoại để khung chat hiện lại, kể cả khi ảnh nguồn sau này bị thay hoặc gỡ.
 */
export async function sendImageToContact(user: { id: string }, contactId: string, image: OutgoingImage & { caption?: string }): Promise<SendResult> {
  const s = await getZaloSettings();
  if (!s.enabled) return { ok: false, error: "Zalo đang tắt." };
  const contact = await db.zaloContact.findUnique({ where: { id: contactId } });
  if (!contact) return { ok: false, error: "Không tìm thấy hội thoại." };
  const client = contact.accountId ? null : await getBotClient(contact.botId);
  if (!client && !contact.accountId) return { ok: false, error: NO_BOT_MESSAGE };

  const name = randomId(10);
  const mediaPath = `zalo/${contact.id}/out-${name}.jpg`;
  await getStorage().put(mediaPath, image.data, { contentType: "image/jpeg" });
  /** gửi không được thì bỏ file vừa lưu (tên ngẫu nhiên, chưa tin nào trỏ tới) */
  const discard = () => getStorage().delete(mediaPath).catch(() => {});

  if (contact.accountId) {
    const r = await sendPersonalAttachments(contact, user.id, [
      { data: image.data, filename: `anh-${name}.jpg`, width: image.width, height: image.height, caption: image.caption, mediaPath, kind: "IMAGE" },
    ]);
    if (r.sent > 0) return { ok: true };
    await discard();
    return { ok: false, error: r.error ?? "Gửi không thành công." };
  }
  if (!client) return { ok: false, error: NO_BOT_MESSAGE };

  const result = await serial(contact.chatId, async (): Promise<SendResult> => {
    try {
      await client.sendPhoto({ chatId: contact.chatId, image: image.data, fileName: `${name}.jpg`, caption: image.caption });
    } catch (e) {
      const message = e instanceof ZaloError ? e.message : errText(e);
      await discard();
      await db.zaloMessage.create({
        data: { contactId, direction: "OUT", author: "SYSTEM", kind: "OTHER", text: "Gửi ảnh không thành công.", failed: true, error: message },
      });
      return { ok: false, error: message };
    }
    await db.zaloMessage.create({
      data: { contactId, direction: "OUT", author: "HUMAN", authorUserId: user.id, kind: "IMAGE", text: image.caption ?? null, mediaPath },
    });
    await touch(contactId, image.caption ?? "[Ảnh]");
    return { ok: true };
  });
  if (result.ok) await db.zaloContact.update({ where: { id: contactId }, data: { unreadCount: 0, needsHuman: false } });
  return result;
}

/**
 * AI soạn sẵn một câu trả lời cho nhân viên duyệt rồi mới gửi (không tự gửi).
 * Vai DRAFT_REPLY chỉ được đọc kiến thức CÔNG KHAI (chữ này đi tới khách); thiếu thông tin thì soạn câu "để em kiểm tra" và ghi vào danh sách chưa trả lời được.
 */
export async function draftReply(contactId: string, userId?: string): Promise<{ ok: true; text: string; unknown: boolean } | { ok: false; error: string }> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.aiDraft) return { ok: false, error: "Chức năng AI soạn đang tắt." };
  const contact = await db.zaloContact.findUnique({ where: { id: contactId } });
  if (!contact) return { ok: false, error: "Không tìm thấy hội thoại." };

  const rows = await db.zaloMessage.findMany({
    where: { contactId, failed: false, createdAt: { gt: contact.contextResetAt ?? new Date(0) } },
    orderBy: { createdAt: "desc" },
    take: s.contextMessages,
  });
  if (rows.length === 0) return { ok: false, error: "Chưa có tin nào để soạn trả lời." };
  const history = rows.reverse();
  const lastCustomer = [...history].reverse().find((m) => m.author === "CONTACT" && m.text)?.text ?? "";

  try {
    const p = await prepareKnowledgePrompt({
      role: "DRAFT_REPLY",
      question: lastCustomer,
      contactName: contact.displayName,
      isGroup: contact.chatType === "GROUP",
    });
    const r = await getChatProvider().complete({
      model: s.chatModel,
      messages: buildChatMessages(p.system, history.map((m) => ({ author: m.author, text: m.text ?? "" }))),
    });
    const { text, unknown } = extractUnknown(r.text);
    await recordKnowledgeUse({ role: "DRAFT_REPLY", question: lastCustomer, usedIds: p.usedIds, droppedIds: p.droppedIds, unknown, userId });
    return { ok: true, text: stripMarkdown(text), unknown };
  } catch (e) {
    console.error("AI soạn nháp lỗi:", errText(e));
    return { ok: false, error: chatErrorNotice(e) };
  }
}

/** Kiểm tra nhanh model chat: gửi một câu ngắn (tốn rất ít token). Dùng cho nút "Thử AI" của admin. */
export async function testChat(model: string): Promise<{ ok: true; text: string; tokens: number } | { ok: false; error: string }> {
  try {
    const r = await getChatProvider().complete({
      model,
      messages: [{ role: "user", content: [{ type: "text", text: "Trả lời đúng một từ: OK" }] }],
      direct: true, // thử đúng model này, không được lặng lẽ đổi sang model dự phòng rồi báo "chạy được" (D167)
    });
    return { ok: true, text: r.text.slice(0, 80), tokens: r.promptTokens + r.completionTokens };
  } catch (e) {
    // nút của quản trị viên: kèm câu lỗi gốc để biết sai tên model, sai khóa hay hết token
    return { ok: false, error: withTechnicalDetail(chatErrorNotice(e), errText(e)) };
  }
}
