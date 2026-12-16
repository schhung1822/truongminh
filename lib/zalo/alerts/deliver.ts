import "server-only";
import { db } from "@/lib/db";
import { sayToChat } from "../agent/tasks";
import { channelsOf, type Channel } from "./rules";

/**
 * Gửi tin cảnh báo tới các quản lý đã chọn (D187). Mỗi người là một tài khoản web; tin đi qua Zalo mà người đó đã ghép nối, thử lần
 * lượt từng đường (bot trước, rồi Zalo cá nhân đang nối) và dừng ở đường đầu tiên gửi được, để không nhắn trùng nhiều lần cho một người.
 * Tin đi qua sayToChat nên cũng được ghi vào hội thoại trên web và, nếu hỏng, vào nhật ký sự cố của trợ lý (Kết nối > Zalo > Hoạt động).
 */

export type RecipientChannels = { userId: string; name: string; channels: Channel[] };

export type RecipientReport = {
  userId: string;
  name: string;
  ok: boolean;
  /** đường đã gửi được */
  via: string | null;
  /** lý do không gửi được */
  note: string | null;
};

const g = globalThis as unknown as { __alertRecipients?: RecipientChannels[] };

/** Các đường tới từng người trong danh sách, giữ thứ tự danh sách. Người đã khóa tài khoản hoặc chưa ghép nối Zalo thì không có đường nào. */
export async function loadRecipientChannels(userIds: string[]): Promise<RecipientChannels[]> {
  if (userIds.length === 0) return [];
  const [users, contacts] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds }, isActive: true }, select: { id: true, name: true } }),
    db.zaloContact.findMany({
      where: { role: "STAFF", chatType: "PRIVATE", userId: { in: userIds } },
      orderBy: { createdAt: "asc" },
      select: {
        chatId: true,
        userId: true,
        accountId: true,
        botId: true,
        account: { select: { name: true, status: true } },
        bot: { select: { name: true, isActive: true } },
      },
    }),
  ]);
  const byUser = new Map(users.map((u) => [u.id, u.name]));
  const result: RecipientChannels[] = [];
  for (const id of userIds) {
    const name = byUser.get(id);
    if (name === undefined) continue;
    const mine = contacts.filter((c) => c.userId === id);
    result.push({
      userId: id,
      name,
      channels: channelsOf(
        mine.map((c) => ({
          chatId: c.chatId,
          accountId: c.accountId,
          accountName: c.account?.name ?? null,
          accountStatus: c.account?.status ?? null,
          botId: c.botId,
          botName: c.bot?.name ?? null,
          botActive: c.bot ? c.bot.isActive : null,
        })),
      ),
    });
  }
  g.__alertRecipients = result;
  return result;
}

/** Gửi một tin cho từng người; `delivered` = ít nhất một người nhận được. */
export async function sendAlertText(text: string, userIds: string[]): Promise<{ delivered: boolean; reports: RecipientReport[] }> {
  let people: RecipientChannels[];
  try {
    people = await loadRecipientChannels(userIds);
  } catch {
    // CSDL đang hỏng (đúng lúc cần báo nhất): dùng danh sách đường gửi đã đọc được lần trước
    const known = new Set(userIds);
    people = (g.__alertRecipients ?? []).filter((p) => known.has(p.userId));
  }
  const reports: RecipientReport[] = [];
  for (const p of people) {
    const usable = p.channels.filter((c) => c.usable);
    if (usable.length === 0) {
      const why = p.channels.find((c) => c.why)?.why;
      reports.push({ userId: p.userId, name: p.name, ok: false, via: null, note: p.channels.length === 0 ? "chưa ghép nối Zalo nào với tài khoản web này" : `không có đường nào dùng được (${why})` });
      continue;
    }
    let sent: Channel | null = null;
    for (const ch of usable) {
      if (await sayToChat(ch.chatId, text)) {
        sent = ch;
        break;
      }
    }
    reports.push(
      sent
        ? { userId: p.userId, name: p.name, ok: true, via: sent.via, note: null }
        : { userId: p.userId, name: p.name, ok: false, via: null, note: `gửi không được qua ${usable.map((c) => c.via).join(", ")}` },
    );
  }
  return { delivered: reports.some((r) => r.ok), reports };
}
