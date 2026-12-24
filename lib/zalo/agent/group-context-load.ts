import "server-only";
import type { ZaloContact } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { GROUP_CONTEXT_MAX_AGE_MS, groupContextText } from "./group-context";

/**
 * Vài tin gần nhất của nhóm (trước lệnh đang xử lý) để AI hiểu ngữ cảnh (D168). Chỉ nhóm của tài khoản Zalo cá nhân mới có: bot
 * chỉ thấy tin có tag. Lỗi thì coi như không có bối cảnh, lệnh vẫn chạy.
 */
export async function loadGroupContext(chat: Pick<ZaloContact, "id" | "accountId" | "chatType">, messageId: string | undefined): Promise<string | null> {
  if (!chat.accountId || chat.chatType !== "GROUP") return null;
  try {
    const current = messageId ? await db.zaloMessage.findUnique({ where: { id: messageId }, select: { createdAt: true } }) : null;
    const before = current?.createdAt ?? new Date();
    const rows = await db.zaloMessage.findMany({
      where: { contactId: chat.id, kind: { in: ["TEXT", "IMAGE"] }, createdAt: { gte: new Date(before.getTime() - GROUP_CONTEXT_MAX_AGE_MS), lt: before } },
      orderBy: { createdAt: "desc" },
      // một album ảnh là nhiều dòng tin nhưng chỉ thành một dòng bối cảnh (D208): lấy rộng để hai album liền nhau không che hết lời người nói
      take: 60,
      select: { createdAt: true, direction: true, author: true, kind: true, text: true, senderName: true },
    });
    const fmt = new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, hour: "2-digit", minute: "2-digit", hour12: false });
    return groupContextText(rows, before.getTime(), (d) => fmt.format(d));
  } catch (e) {
    console.error("Zalo agent: không đọc được bối cảnh nhóm:", e instanceof Error ? e.message : e);
    return null;
  }
}
