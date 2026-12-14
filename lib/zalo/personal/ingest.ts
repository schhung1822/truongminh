import "server-only";
import type { API, Message } from "zca-js";
import { ThreadType } from "zca-js";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { fetchInboundImage } from "../inbound-image";
import { preview } from "../text";
import { classifyPersonalContent, personalChatId, personalMessageId, type PersonalKind } from "./classify";
import { refreshGroupNameIfStale } from "./folder";

/**
 * Nhận một tin từ kết nối Zalo cá nhân: tạo hoặc cập nhật hội thoại, lưu tin (kể cả tin chính chủ gõ trên điện thoại),
 * tải ảnh về kho lưu trữ. Tin của cùng một cuộc chat được xử lý lần lượt để không tạo trùng hội thoại.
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

/** Một tin MỚI vừa được lưu (tin trùng thì không có), đủ để trợ lý quyết định có xử lý không. */
export type IngestedMessage = {
  contactId: string;
  /** id dòng tin trong bảng tin nhắn */
  messageId: string;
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

/** Lưu một tin. Trả về thông tin tin vừa lưu, hoặc null nếu tin đã có từ trước (Zalo gửi lại, hoặc tin do web / trợ lý gửi được dội lại). */
export async function ingestPersonalMessage(accountId: string, api: API, message: Message): Promise<IngestedMessage | null> {
  const threadId = message.threadId;
  const isGroup = message.type === ThreadType.Group;
  return serialChat(accountId, threadId, async (): Promise<IngestedMessage | null> => {
    const data = message.data;
    const chatId = personalChatId(accountId, threadId);
    const incoming = !message.isSelf;
    const classified = classifyPersonalContent(data.msgType, data.content);
    const sender = typeof data.dName === "string" ? data.dName.trim() : "";

    let contact = await db.zaloContact.findUnique({ where: { chatId } });
    if (!contact) {
      // người nhắn tới: tên nằm ngay trong tin; tin của chính chủ hoặc tin nhóm thì phải tra hồ sơ
      const looked = incoming && !isGroup && sender ? { name: sender, avatar: null } : await lookupThreadName(api, threadId, isGroup);
      contact = await db.zaloContact.create({
        data: { chatId, chatType: isGroup ? "GROUP" : "PRIVATE", displayName: looked.name.slice(0, 150), accountId, threadId, avatarUrl: looked.avatar, nameCheckedAt: isGroup ? new Date() : null },
      });
    }

    const zaloMessageId = personalMessageId(accountId, String(data.msgId));
    let mediaPath: string | null = null;
    let imageError: string | null = null;
    if (classified.kind === "IMAGE") {
      const got = classified.mediaUrl ? await downloadImage(contact.id, String(data.msgId), classified.mediaUrl) : { error: "Zalo không gửi kèm link ảnh" };
      if ("key" in got) mediaPath = got.key;
      else imageError = got.error;
    }
    // trong nhóm, ghi tên người nói trước nội dung để biết ai nhắn
    const body = isGroup && incoming && sender && classified.kind === "TEXT" ? `${sender}: ${classified.text}` : classified.text;
    const when = Number(data.ts) > 0 ? new Date(Number(data.ts)) : new Date();

    let messageId: string;
    try {
      const row = await db.zaloMessage.create({
        data: {
          contactId: contact.id,
          direction: incoming ? "IN" : "OUT",
          author: incoming ? "CONTACT" : "HUMAN",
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
    } catch (e) {
      // tin đã có (tin do web gửi được Zalo dội lại, hoặc Zalo gửi lại): bỏ qua
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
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
