import "server-only";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { MeasuredPost } from "./care-learn";
import { staffIdsOf } from "./care-personal";
import { measurePosts, REPLY_WINDOW_MS, summarize, type PostResult, type SentPost, type Summary } from "./care-stats";

/** Đọc và ghi CSDL cho phần đo hiệu quả bài chăm sóc (cách tính ở care-stats.ts, phần tự học ở care-learn.ts). */

export type GroupStats = {
  groupId: string;
  summary: Summary;
  /** kết quả từng bài đã đăng trong khoảng xem, theo id bài */
  results: Map<string, PostResult>;
  /** bài được phản hồi nhiều nhất, nhiều trước */
  best: { id: string; text: string; replies: number; sentAt: Date; topic: string | null }[];
  /** các bài đã đăng kèm giờ và thứ lúc đăng, CŨ TRƯỚC: dữ liệu để tính lịch tự chỉnh (D152) */
  measured: MeasuredPost[];
  /** nội dung vài bài không ai phản hồi, mới trước (cho việc rút bài học) */
  silent: string[];
  /** tin chữ khách đã phản hồi các bài, mới trước (cho việc rút bài học); rỗng nếu tin đã bị dọn */
  replyTexts: string[];
};

function localParts(tz: string): (d: Date) => { hour: number; weekday: number } {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false, weekday: "short" });
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (d) => {
    const parts = f.formatToParts(d);
    return { hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24, weekday: Math.max(0, days.indexOf(parts.find((p) => p.type === "weekday")?.value ?? "Sun")) };
  };
}

/** Mã người gửi của nhân viên đã ghép nối, cả với bot lẫn với tài khoản Zalo cá nhân (cùng cách trợ lý nhận ra người ra lệnh). */
async function staffSenderIds(): Promise<Set<string>> {
  return staffIdsOf(await db.zaloContact.findMany({ where: { role: "STAFF", chatType: "PRIVATE" }, select: { chatId: true, threadId: true, accountId: true } }));
}

const POST_SELECT = { id: true, sentAt: true, kind: true, topic: true, text: true, replies: true, repliers: true, firstReplyMin: true, measuredAt: true } as const;
type PostRow = { id: string; sentAt: Date | null; kind: SentPost["kind"]; topic: string | null; text: string; replies: number | null; repliers: number | null; firstReplyMin: number | null; measuredAt: Date | null };

const toSent = (p: PostRow): SentPost => ({
  id: p.id,
  sentAt: p.sentAt!,
  kind: p.kind,
  topic: p.topic,
  text: p.text,
  stored: p.measuredAt ? { replies: p.replies ?? 0, people: p.repliers ?? 0, firstReplyMin: p.firstReplyMin } : null,
});

/**
 * Hiệu quả các bài đã đăng trong `days` ngày gần nhất của các nhóm cho trước (bỏ trống = mọi nhóm). Nhóm chưa có bài đã
 * đăng nào vẫn có mặt trong kết quả với số 0. Bài đã được đo xong (đủ 24 giờ) lấy số đã lưu; bài mới hơn tính từ tin nhắn.
 */
export async function loadCareStats(opts: { groupIds?: string[]; days?: number } = {}): Promise<Map<string, GroupStats>> {
  const since = new Date(Date.now() - (opts.days ?? 30) * 86400_000);
  const groups = await db.zaloGroup.findMany({
    where: opts.groupIds ? { id: { in: opts.groupIds } } : {},
    select: { id: true, chatId: true, posts: { where: { status: "SENT", sentAt: { gte: since } }, select: POST_SELECT } },
  });
  const contacts = await db.zaloContact.findMany({ where: { chatId: { in: groups.map((g) => g.chatId) } }, select: { id: true, chatId: true } });
  const contactOf = new Map(contacts.map((c) => [c.chatId, c.id]));
  const staffIds = await staffSenderIds();
  const parts = localParts(getEnv().APP_TIMEZONE);

  const out = new Map<string, GroupStats>();
  for (const g of groups) {
    const posts: SentPost[] = (g.posts as PostRow[]).filter((p) => p.sentAt).map(toSent);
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
            orderBy: { createdAt: "desc" },
            select: { createdAt: true, senderId: true, kind: true, text: true },
          })
        : [];
    const results = measurePosts(posts, messages, staffIds);
    const fromCustomers = messages.filter((m) => m.senderId && !staffIds.has(m.senderId) && posts.some((p) => m.createdAt >= p.sentAt && m.createdAt.getTime() < p.sentAt.getTime() + REPLY_WINDOW_MS));
    // số người khác nhau đã phản hồi: đếm từ tin còn lưu; tin đã bị dọn thì ít nhất cũng bằng số người của bài đông nhất
    const people = Math.max(new Set(fromCustomers.map((m) => m.senderId)).size, ...[...results.values()].map((r) => r.people), 0);
    const byTime = [...posts].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
    const best = posts
      .map((p) => ({ id: p.id, text: p.text, replies: results.get(p.id)?.replies ?? 0, sentAt: p.sentAt, topic: p.topic }))
      .sort((a, b) => b.replies - a.replies || b.sentAt.getTime() - a.sentAt.getTime());
    out.set(g.id, {
      groupId: g.id,
      summary: summarize(posts, results, (d) => parts(d).hour, people),
      results,
      best,
      measured: byTime.map((p) => ({ ...parts(p.sentAt), replied: (results.get(p.id)?.replies ?? 0) > 0 })),
      silent: byTime.filter((p) => (results.get(p.id)?.replies ?? 0) === 0).map((p) => p.text).reverse().slice(0, 5),
      replyTexts: fromCustomers.filter((m) => m.kind === "TEXT" && m.text?.trim()).map((m) => m.text!.trim()).slice(0, 15),
    });
  }
  return out;
}

/**
 * Ghi kết quả đo vào các bài đã đăng đủ 24 giờ mà chưa đo (D152). Từ lúc này số liệu của bài không còn phụ thuộc vào tin nhắn
 * còn lưu hay không (mục "Dọn dữ liệu" xóa tin cũ). Chạy lại bao nhiêu lần cũng được; trả về số bài vừa ghi.
 * Gọi trước mỗi lần lên kịch bản, trong vòng chạy tự động và khi mở trang Kịch bản chăm sóc.
 */
export async function measureDuePosts(groupIds?: string[]): Promise<number> {
  const closed = new Date(Date.now() - REPLY_WINDOW_MS);
  const due = await db.zaloPost.findMany({
    where: { status: "SENT", measuredAt: null, sentAt: { lt: closed }, ...(groupIds ? { groupId: { in: groupIds } } : {}) },
    orderBy: { sentAt: "asc" },
    take: 300,
    select: { id: true, groupId: true, sentAt: true },
  });
  if (due.length === 0) return 0;
  const staffIds = await staffSenderIds();
  let written = 0;
  for (const groupId of new Set(due.map((d) => d.groupId))) {
    const mine = due.filter((d) => d.groupId === groupId && d.sentAt);
    const from = new Date(Math.min(...mine.map((d) => d.sentAt!.getTime())));
    const to = new Date(Math.max(...mine.map((d) => d.sentAt!.getTime())) + REPLY_WINDOW_MS);
    const group = await db.zaloGroup.findUnique({ where: { id: groupId }, select: { chatId: true } });
    if (!group) continue;
    // mọi bài đã đăng của nhóm trong khoảng đó (cả bài đã đo): cửa sổ của một bài dừng lại khi bài kế tiếp được đăng
    const rows = (await db.zaloPost.findMany({ where: { groupId, status: "SENT", sentAt: { gte: from, lt: to } }, select: POST_SELECT })) as PostRow[];
    const contact = await db.zaloContact.findUnique({ where: { chatId: group.chatId }, select: { id: true } });
    const messages = contact
      ? await db.zaloMessage.findMany({ where: { contactId: contact.id, direction: "IN", senderId: { not: null }, createdAt: { gte: from, lt: to } }, select: { createdAt: true, senderId: true } })
      : [];
    const results = measurePosts(rows.filter((r) => r.sentAt).map((r) => ({ ...toSent(r), stored: null })), messages, staffIds);
    const now = new Date();
    for (const d of mine) {
      const r = results.get(d.id);
      if (!r) continue;
      // chỉ ghi bài còn chưa đo: hai lượt chạy cùng lúc không ghi đè nhau
      const done = await db.zaloPost.updateMany({ where: { id: d.id, measuredAt: null }, data: { replies: r.replies, repliers: r.people, firstReplyMin: r.firstReplyMin, measuredAt: now } });
      written += done.count;
    }
  }
  return written;
}
