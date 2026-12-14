import "server-only";
import { db } from "@/lib/db";
import type { ChatClient } from "../chat-client";
import { parsePersonalChatId } from "./classify";
import { PersonalChatClient } from "./client-core";
import { getAccountApi } from "./manager";

/** Loại cuộc chat nhớ trong ít phút: một lượt trợ lý gửi nhiều tin vào cùng một cuộc chat, không cần hỏi CSDL từng tin. */
const TYPE_TTL_MS = 10 * 60_000;
const types = new Map<string, { kind: "GROUP" | "PRIVATE"; at: number }>();

async function chatTypeOf(chatId: string): Promise<"GROUP" | "PRIVATE" | null> {
  const hit = types.get(chatId);
  if (hit && Date.now() - hit.at < TYPE_TTL_MS) return hit.kind;
  const row = await db.zaloContact.findUnique({ where: { chatId }, select: { chatType: true } });
  if (!row) return null;
  const kind = row.chatType === "GROUP" ? "GROUP" : "PRIVATE";
  if (types.size > 500) types.clear();
  types.set(chatId, { kind, at: Date.now() });
  return kind;
}

/**
 * Bộ gửi tin của trợ lý cho một hội thoại Zalo cá nhân (mã dạng "p:<tài khoản>:<cuộc chat>"). Trả null nếu không phải mã
 * của Zalo cá nhân. Chưa kết nối thì vẫn trả bộ gửi: lúc gửi mới báo lỗi rõ ràng (để nhật ký sự cố ghi được lý do).
 */
export function personalChatClient(chatId: string): ChatClient | null {
  const parsed = parsePersonalChatId(chatId);
  if (!parsed) return null;
  return new PersonalChatClient(parsed.accountId, { getApi: getAccountApi, chatTypeOf });
}
