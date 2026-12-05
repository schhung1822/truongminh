import "server-only";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { measurePosts, REPLY_WINDOW_MS, summarize, type PostResult, type SentPost, type Summary } from "./care-stats";

/** Đọc CSDL cho phần đo hiệu quả bài chăm sóc (cách tính ở care-stats.ts). */

export type GroupStats = {
  groupId: string;
  summary: Summary;
  /** kết quả từng bài đã đăng trong khoảng xem, theo id bài */
  results: Map<string, PostResult>;
  /** bài được phản hồi nhiều nhất, nhiều trước */
  best: { id: string; text: string; replies: number; sentAt: Date; topic: string | null }[];
};

function hourIn(tz: string): (d: Date) => number {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false });
  return (d) => Number(f.format(d)) % 24;
}

/**
 * Hiệu quả các bài đã đăng trong `days` ngày gần nhất của các nhóm cho trước (bỏ trống = mọi nhóm). Nhóm chưa có bài đã
 * đăng nào vẫn có mặt trong kết quả với số 0.
 */
export async function loadCareStats(opts: { groupIds?: string[]; days?: number } = {}): Promise<Map<string, GroupStats>> {
  const since = new Date(Date.now() - (opts.days ?? 30) * 86400_000);
  const groups = await db.zaloGroup.findMany({
    where: opts.groupIds ? { id: { in: opts.groupIds } } : {},
    select: {
      id: true,
      chatId: true,
      posts: { where: { status: "SENT", sentAt: { gte: since } }, select: { id: true, sentAt: true, kind: true, topic: true, text: true } },
    },
  });
  const contacts = await db.zaloContact.findMany({ where: { chatId: { in: groups.map((g) => g.chatId) } }, select: { id: true, chatId: true } });
  const contactOf = new Map(contacts.map((c) => [c.chatId, c.id]));
  // nhân viên đã ghép nối: hội thoại riêng của họ có chatId là id Zalo của họ (cùng cách trợ lý nhận ra người ra lệnh)
  const staffIds = new Set((await db.zaloContact.findMany({ where: { role: "STAFF", chatType: "PRIVATE" }, select: { chatId: true } })).map((c) => c.chatId));
  const hourOf = hourIn(getEnv().APP_TIMEZONE);

  const out = new Map<string, GroupStats>();
  for (const g of groups) {
    const posts: SentPost[] = g.posts.filter((p) => p.sentAt).map((p) => ({ id: p.id, sentAt: p.sentAt!, kind: p.kind, topic: p.topic, text: p.text }));
    const contactId = contactOf.get(g.chatId);
    const messages =
      contactId && posts.length
        ? await db.zaloMessage.findMany({
            where: {
              contactId,
              direction: "IN",
              senderId: { not: null },
              createdAt: { gte: new Date(Math.min(...posts.map((p) => p.sentAt.getTime()))), lt: new Date(Math.max(...posts.map((p) => p.sentAt.getTime())) + REPLY_WINDOW_MS) },
            },
            select: { createdAt: true, senderId: true },
          })
        : [];
    const results = measurePosts(posts, messages, staffIds);
    const people = new Set(
      messages
        .filter((m) => m.senderId && !staffIds.has(m.senderId) && posts.some((p) => m.createdAt >= p.sentAt && m.createdAt.getTime() < p.sentAt.getTime() + REPLY_WINDOW_MS))
        .map((m) => m.senderId),
    ).size;
    const best = posts
      .map((p) => ({ id: p.id, text: p.text, replies: results.get(p.id)?.replies ?? 0, sentAt: p.sentAt, topic: p.topic }))
      .sort((a, b) => b.replies - a.replies || b.sentAt.getTime() - a.sentAt.getTime());
    out.set(g.id, { groupId: g.id, summary: summarize(posts, results, hourOf, people), results, best });
  }
  return out;
}
