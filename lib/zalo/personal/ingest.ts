import "server-only";
import type { API, Message } from "zca-js";
import { ThreadType } from "zca-js";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { fetchInboundImage } from "../inbound-image";
import { preview } from "../text";
import { quoteFromMessage } from "./client-core";
import { classifyPersonalContent, personalChatId, personalMessageId, type ClassifiedContent, type PersonalKind } from "./classify";
import { refreshGroupNameIfStale } from "./folder";
import { isPairRequest, keepGate, keepsMessages, unstoredNeedsAgent, type GateEntry } from "./keep";
import { rememberPhotoQuote } from "./photo-quote";
import { rememberLostImage } from "./image-retry";
import { takeSentCaption } from "./sent-photos";

/**
 * Nhận một tin từ kết nối Zalo cá nhân. Chỉ cuộc chat ĐƯỢC LƯU (keep.ts, D196: nhóm đã bật trợ lý) mới có tin ghi vào CSDL và ảnh
 * tải về kho lưu trữ (kể cả tin chính chủ gõ trong nhóm đó). Nhóm chưa bật chỉ được ghi một dòng vào danh sách nhóm ở lần đầu
 * thấy tin, rồi mọi tin sau bị bỏ qua; chat riêng không bao giờ được lưu. Tin của cùng một cuộc chat được xử lý lần lượt để không tạo trùng
 * hội thoại.
 */

const g = globalThis as unknown as { __zaloPersonalLocks?: Map<string, Promise<unknown>> };

function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const locks = (g.__zaloPersonalLocks ??= new Map());
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  void next.then(
    () => locks.get(key) === next && locks.delete(key),
    () => locks.get(key) === next && locks.delete(key),
  );
  return next;
}

/** Chạy tác vụ theo hàng đợi riêng của một cuộc chat (dùng cả khi nhân viên gửi tin từ web). */
export function serialChat<T>(accountId: string, threadId: string, fn: () => Promise<T>): Promise<T> {
  return serial(personalChatId(accountId, threadId), fn);
}

/**
 * Hàng đợi riêng của TRỢ LÝ cho một cuộc chat (D165): lệnh của một cuộc chat chạy lần lượt, không chen nhau. Tách khỏi hàng đợi
 * ở trên: trợ lý gửi tin và chờ AI rất lâu, không được giữ chân việc lưu tin đang đến.
 */
export function serialAgent<T>(chatId: string, fn: () => Promise<T>): Promise<T> {
  return serial(`agent:${chatId}`, fn);
}

/** Tải ảnh về kho lưu trữ. Hỏng thì trả LÝ DO (cùng bộ tải với bot: nhận ra loại ảnh từ byte, lấy bản JPEG của ảnh HD, thu nhỏ ảnh nặng). */
async function downloadImage(contactId: string, msgId: string, url: string): Promise<{ key: string } | { error: string }> {
  const got = await fetchInboundImage(url);
  if (!got.ok) return { error: got.reason };
  try {
    const key = `zalo/${contactId}/${msgId.replace(/[^\w.-]/g, "_")}.${got.ext}`;
    await getStorage().put(key, got.data);
    return { key };
  } catch (e) {
    return { error: `không lưu được ảnh vào kho: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}` };
  }
}

/** Một tin vừa nhận, đủ để trợ lý quyết định có xử lý không. Tin trùng, và tin không lưu mà trợ lý cũng không cần, thì không có. */
export type IngestedMessage = {
  contactId: string;
  /** id dòng tin trong bảng tin nhắn; null = tin chat riêng (không bao giờ lưu) của nhân viên hoặc lệnh ghép nối */
  messageId: string | null;
  kind: PersonalKind;
  /** chữ gốc của tin, chưa kèm tên người gửi */
  text: string;
  /** tin có ảnh mà tải hỏng: lý do */
  imageError: string | null;
  at: Date;
};

/** Tên hiển thị của cuộc chat: người thì lấy từ hồ sơ, nhóm thì lấy tên nhóm. Lỗi thì dùng tên tạm theo mã. */
async function lookupThreadName(api: API, threadId: string, isGroup: boolean): Promise<{ name: string; avatar: string | null }> {
  try {
    if (isGroup) {
      const info = (await api.getGroupInfo(threadId)).gridInfoMap?.[threadId];
      if (info?.name) return { name: info.name, avatar: info.avt || null };
    } else {
      const p = (await api.getUserInfo(threadId)).changed_profiles?.[threadId];
      const name = p?.displayName || p?.zaloName;
      if (name) return { name, avatar: p?.avatar || null };
    }
  } catch {
    /* không tra được: dùng tên tạm */
  }
  return { name: isGroup ? `Nhóm ${threadId.slice(-6)}` : `Zalo ${threadId.slice(-6)}`, avatar: null };
}

const whenOf = (message: Message) => (Number(message.data.ts) > 0 ? new Date(Number(message.data.ts)) : new Date());

/**
 * Tin của cuộc chat KHÔNG lưu: không ghi gì. Tin của nhóm chưa bật dừng hẳn ở đây (kể cả tin tag tài khoản); chỉ chat riêng của
 * nhân viên đã ghép nối và lệnh ghép nối còn được trả cho trợ lý.
 */
function unstored(entry: GateEntry, message: Message, isGroup: boolean, classified: ClassifiedContent): IngestedMessage | null {
  if (!entry.contactId || message.isSelf) return null;
  if (!unstoredNeedsAgent({ isGroup, kind: classified.kind, text: classified.text, staff: entry.staff })) return null;
  return { contactId: entry.contactId, messageId: null, kind: classified.kind, text: classified.text, imageError: null, at: whenOf(message) };
}

/**
 * Nhận một tin. Trả về thông tin tin đó cho trợ lý, hoặc null nếu không có gì để làm tiếp: tin đã có từ trước (Zalo gửi lại, hoặc
 * tin do web / trợ lý gửi được dội lại), hoặc tin của cuộc chat không lưu mà trợ lý cũng không cần.
 */
export async function ingestPersonalMessage(accountId: string, api: API, message: Message): Promise<IngestedMessage | null> {
  const threadId = message.threadId;
  const isGroup = message.type === ThreadType.Group;
  const data = message.data;
  const chatId = personalChatId(accountId, threadId);
  const incoming = !message.isSelf;
  const classified = classifyPersonalContent(data.msgType, data.content);
  // người lạ xin ghép nối ở chat riêng cần có dòng hội thoại, dù tin không được lưu
  const pairRequest = !isGroup && incoming && isPairRequest(classified.kind, classified.text);

  // Cuộc chat đã biết là không lưu: bỏ qua ngay, không hỏi CSDL, không xếp hàng (đây là phần lớn tin của một tài khoản cá nhân)
  const known = keepGate().get(chatId, Date.now());
  if (known && !(pairRequest && !known.contactId)) return unstored(known, message, isGroup, classified);

  return serialChat(accountId, threadId, async (): Promise<IngestedMessage | null> => {
    const sender = typeof data.dName === "string" ? data.dName.trim() : "";

    let contact = await db.zaloContact.findUnique({ where: { chatId } });
    const keep = keepsMessages({ isGroup, agentMode: contact?.agentMode });
    if (!contact && (keep || isGroup || pairRequest)) {
      // người nhắn tới: tên nằm ngay trong tin; tin của chính chủ hoặc tin nhóm thì phải tra hồ sơ
      const looked = incoming && !isGroup && sender ? { name: sender, avatar: null } : await lookupThreadName(api, threadId, isGroup);
      contact = await db.zaloContact.create({
        data: { chatId, chatType: isGroup ? "GROUP" : "PRIVATE", displayName: looked.name.slice(0, 150), accountId, threadId, avatarUrl: looked.avatar, nameCheckedAt: isGroup ? new Date() : null },
      });
    }
    if (!keep) {
      const entry: GateEntry = { contactId: contact?.id ?? null, staff: !isGroup && contact?.role === "STAFF" };
      keepGate().set(chatId, entry, Date.now());
      // tên nhóm vẫn được đối chiếu thưa thớt (tên tạm thì sớm hơn) để danh sách nhóm đọc được; đổi tên nhóm đã có sự kiện riêng
      if (isGroup && contact) void refreshGroupNameIfStale(api, contact);
      return unstored(entry, message, isGroup, classified);
    }
    if (!contact) return null; // không xảy ra: cuộc chat được lưu thì đã có hoặc vừa tạo dòng hội thoại

    const zaloMessageId = personalMessageId(accountId, String(data.msgId));
    let mediaPath: string | null = null;
    let imageError: string | null = null;
    if (classified.kind === "IMAGE") {
      const got = classified.mediaUrl ? await downloadImage(contact.id, String(data.msgId), classified.mediaUrl) : { error: "Zalo không gửi kèm link ảnh" };
      if ("key" in got) mediaPath = got.key;
      else imageError = got.error;
    }
    // trong nhóm, ghi tên người nói trước nội dung để biết ai nhắn
    // ảnh do TRỢ LÝ vừa gửi được Zalo dội lại: mang sẵn nhãn "ảnh catalog của logo X" để lúc ai đó reply vào ảnh thì biết ảnh nào (D208)
    const sentCaption = !incoming && classified.kind === "IMAGE" ? takeSentCaption(zaloMessageId) : null;
    const body = isGroup && incoming && sender && classified.kind === "TEXT" ? `${sender}: ${classified.text}` : sentCaption || classified.text;
    const when = whenOf(message);

    let messageId: string;
    try {
      const row = await db.zaloMessage.create({
        data: {
          contactId: contact.id,
          direction: incoming ? "IN" : "OUT",
          author: incoming ? "CONTACT" : sentCaption ? "BOT" : "HUMAN",
          kind: classified.kind,
          text: body || null,
          mediaPath,
          error: imageError ? `Không tải được ảnh: ${imageError}`.slice(0, 500) : null,
          zaloMessageId,
          // người nói trong nhóm: để trợ lý biết ai ra lệnh và để đo phản hồi của khách (giống tin nhóm của bot)
          senderId: isGroup && incoming && data.uidFrom ? String(data.uidFrom).slice(0, 100) : null,
          senderName: isGroup && incoming && sender ? sender.slice(0, 150) : null,
          createdAt: when,
        },
      });
      messageId = row.id;
      // ảnh người trong nhóm gửi: nhớ tạm cách trích dẫn tin này, để tin báo kết quả làm từ ảnh nào thì trả lời đúng ảnh đó (D202)
      if (isGroup && incoming && classified.kind === "IMAGE") rememberPhotoQuote(row.id, quoteFromMessage(data));
      // ảnh tải hỏng: nhớ tạm link để thử tải lại khi có lệnh cần tới ảnh này (D208)
      if (incoming && classified.kind === "IMAGE" && !mediaPath && classified.mediaUrl) rememberLostImage(row.id, { contactId: contact.id, msgId: String(data.msgId), url: classified.mediaUrl });
    } catch (e) {
      // tin đã có (tin do web gửi được Zalo dội lại, hoặc Zalo gửi lại): bỏ qua. Ảnh vừa tải về trùng tên file với lần trước nên không thừa.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        // dòng đã có mà chưa có ảnh (lần trước tải hỏng): lần này tải được thì điền vào
        if (mediaPath) await db.zaloMessage.updateMany({ where: { zaloMessageId, mediaPath: null }, data: { mediaPath, error: null } }).catch(() => {});
        return null;
      }
      throw e;
    }

    await db.zaloContact.update({
      where: { id: contact.id },
      data: {
        lastMessageAt: when,
        lastMessageText: preview(body || (mediaPath ? "[Ảnh]" : ""), 200),
        ...(incoming ? { unreadCount: { increment: 1 } } : {}),
        ...(incoming && !isGroup && sender && contact.displayName.startsWith("Zalo ") ? { displayName: sender.slice(0, 150) } : {}),
      },
    });
    // nhóm đổi tên thì tên hội thoại và thư mục khách đổi theo (D171); chạy nền, không làm chậm việc lưu tin
    if (isGroup) void refreshGroupNameIfStale(api, contact);
    return { contactId: contact.id, messageId, kind: classified.kind, text: classified.text, imageError, at: when };
  });
}
