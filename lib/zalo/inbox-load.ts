import "server-only";
import { db } from "@/lib/db";
import type { AccountOption, ContactItem, ListFilter, MessageItem, ThreadData } from "./inbox-view";

/** Nạp dữ liệu cho Hộp thư Zalo: dùng chung cho lần hiện đầu (trang) và các lần tự làm mới (API). */

const fileUrl = (path: string) => `/api/files/${path.split("/").map(encodeURIComponent).join("/")}`;

export async function loadContacts(opts: { q?: string; filter?: ListFilter | null; account?: string } = {}): Promise<ContactItem[]> {
  const { q = "", filter = "all", account = "" } = opts;
  const rows = await db.zaloContact.findMany({
    where: {
      role: { in: filter === "blocked" ? ["BLOCKED"] : ["CUSTOMER"] },
      ...(q ? { displayName: { contains: q } } : {}),
      ...(filter === "unread" ? { unreadCount: { gt: 0 } } : {}),
      ...(filter === "waiting" ? { needsHuman: true } : {}),
      lastMessageAt: { not: null },
      // "bot": chỉ hội thoại của bot; mã tài khoản: chỉ hội thoại của tài khoản cá nhân đó
      ...(account === "bot" ? { accountId: null } : account ? { accountId: account } : {}),
    },
    orderBy: { lastMessageAt: "desc" },
    take: 150,
    include: { account: { select: { name: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.displayName,
    avatarUrl: c.avatarUrl,
    isGroup: c.chatType === "GROUP",
    unread: c.unreadCount,
    needsHuman: c.needsHuman,
    botPaused: c.botPaused,
    blocked: c.role === "BLOCKED",
    accountId: c.accountId,
    accountName: c.account?.name ?? null,
    lastText: c.lastMessageText,
    lastAt: c.lastMessageAt ? c.lastMessageAt.toISOString() : null,
  }));
}

/** Các tài khoản cá nhân kèm số tin chưa đọc, và số chưa đọc của bot. */
export async function loadAccounts(): Promise<{ accounts: AccountOption[]; botUnread: number }> {
  const [rows, unread] = await Promise.all([
    db.zaloAccount.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, status: true, avatarUrl: true } }),
    db.zaloContact.groupBy({ by: ["accountId"], where: { role: "CUSTOMER", unreadCount: { gt: 0 } }, _sum: { unreadCount: true } }),
  ]);
  const unreadBy = new Map(unread.map((u) => [u.accountId, u._sum.unreadCount ?? 0]));
  return { accounts: rows.map((a) => ({ id: a.id, name: a.name, status: a.status, avatarUrl: a.avatarUrl, unread: unreadBy.get(a.id) ?? 0 })), botUnread: unreadBy.get(null) ?? 0 };
}

/** Một hội thoại với 150 tin mới nhất (cũ trước, mới sau). `markRead`: người xem đang mở nó nên coi như đã đọc. */
export async function loadThread(id: string, opts: { markRead: boolean; aiDraft: boolean }): Promise<ThreadData | null> {
  const contact = await db.zaloContact.findUnique({
    where: { id },
    include: {
      account: { select: { id: true, name: true, status: true, agentRole: true } },
      customer: { select: { name: true, brands: { select: { logos: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, createdAt: true } } } } } },
      careGroup: { select: { id: true } },
    },
  });
  if (!contact) return null;
  if (opts.markRead && contact.unreadCount > 0) await db.zaloContact.update({ where: { id }, data: { unreadCount: 0 } });

  const rows = await db.zaloMessage.findMany({ where: { contactId: id }, orderBy: { createdAt: "desc" }, take: 150 });
  const userIds = [...new Set(rows.map((r) => r.authorUserId).filter((x): x is string => !!x))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  const messages: MessageItem[] = rows.reverse().map((r) => ({
    id: r.id,
    direction: r.direction,
    author: r.author,
    kind: r.kind,
    text: r.text,
    mediaUrl: r.mediaPath ? fileUrl(r.mediaPath) : null,
    failed: r.failed,
    error: r.error,
    at: r.createdAt.toISOString(),
    byName: r.authorUserId ? (names.get(r.authorUserId) ?? null) : null,
    senderId: r.senderId,
    senderName: r.senderName,
  }));

  const newestLogo = contact.customer?.brands.flatMap((b) => b.logos).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return {
    contact: {
      id: contact.id,
      name: contact.displayName,
      avatarUrl: contact.avatarUrl,
      isGroup: contact.chatType === "GROUP",
      botPaused: contact.botPaused,
      needsHuman: contact.needsHuman,
      blocked: contact.role === "BLOCKED",
      account: contact.account ? { id: contact.account.id, name: contact.account.name, status: contact.account.status, agentRole: contact.account.agentRole } : null,
      agentMode: contact.agentMode === "CUSTOMER" || contact.agentMode === "INTERNAL" ? contact.agentMode : null,
      folder: contact.customer ? { name: contact.customer.name, logoId: newestLogo?.id ?? null } : null,
      careId: contact.careGroup?.id ?? null,
    },
    messages,
    features: { aiDraft: opts.aiDraft },
  };
}
