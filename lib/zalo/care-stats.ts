/**
 * Đo hiệu quả bài chăm sóc nhóm Zalo (phần thuần, không đọc CSDL; phần đọc ở care-stats-load.ts).
 *
 * Zalo chỉ cho bot nhận tin trong nhóm khi có người TRẢ LỜI tin của bot hoặc tag bot (docs/DECISIONS.md), nên "phản hồi"
 * ở đây là tin khách gửi tới bot trong nhóm sau khi bài được đăng: đúng là tín hiệu khách quan tâm tới bài. Tin của nhân
 * viên (đã ghép nối) không tính. Cửa sổ của một bài: từ lúc đăng tới 24 giờ sau, hoặc tới khi bài kế tiếp của nhóm được
 * đăng nếu sớm hơn (để một tin không bị tính cho hai bài).
 */
import { CARE_TOPIC_KEYS, topicLabel } from "./care-topics";

export const REPLY_WINDOW_MS = 24 * 3600_000;

export type PostResult = { replies: number; people: number; firstReplyMin: number | null };
/**
 * `stored` = kết quả đã ghi vào bài sau khi bài đăng đủ 24 giờ (D152). Có thì dùng luôn, không tính lại từ tin nhắn: nhờ vậy
 * số liệu không đổi và không mất khi tin nhắn cũ bị dọn.
 */
export type SentPost = { id: string; sentAt: Date; kind: "TEXT" | "IMAGE" | "VIDEO"; topic: string | null; text: string; stored?: PostResult | null };
export type GroupMessage = { createdAt: Date; senderId: string | null };

/**
 * Phản hồi của từng bài. `posts` là các bài ĐÃ ĐĂNG của MỘT nhóm; `messages` là tin đến của nhóm đó. Tin không rõ người gửi
 * (ghi trước khi có cột người gửi) bị bỏ qua vì không phân biệt được khách với nhân viên.
 */
export function measurePosts(posts: SentPost[], messages: GroupMessage[], staffIds: ReadonlySet<string>): Map<string, PostResult> {
  const sorted = [...posts].sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  const msgs = messages.filter((m) => m.senderId && !staffIds.has(m.senderId)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const out = new Map<string, PostResult>();
  sorted.forEach((p, i) => {
    const start = p.sentAt.getTime();
    const next = sorted[i + 1]?.sentAt.getTime() ?? Infinity;
    const end = Math.min(start + REPLY_WINDOW_MS, next);
    if (p.stored) {
      out.set(p.id, p.stored);
      return;
    }
    const inWindow = msgs.filter((m) => m.createdAt.getTime() >= start && m.createdAt.getTime() < end);
    out.set(p.id, {
      replies: inWindow.length,
      people: new Set(inWindow.map((m) => m.senderId)).size,
      firstReplyMin: inWindow.length ? Math.round((inWindow[0].createdAt.getTime() - start) / 60_000) : null,
    });
  });
  return out;
}

/** Buổi trong ngày theo giờ địa phương (0-23). */
export type DaySlot = "SANG" | "TRUA" | "CHIEU" | "TOI";
export const SLOT_LABEL: Record<DaySlot, string> = { SANG: "Sáng (trước 11h)", TRUA: "Trưa (11h-14h)", CHIEU: "Chiều (14h-18h)", TOI: "Tối (từ 18h)" };
export function slotOf(hour: number): DaySlot {
  return hour < 11 ? "SANG" : hour < 14 ? "TRUA" : hour < 18 ? "CHIEU" : "TOI";
}

export const KIND_LABEL: Record<SentPost["kind"], string> = { TEXT: "Chỉ chữ", IMAGE: "Kèm ảnh", VIDEO: "Kèm video" };

export type Bucket = { key: string; label: string; posts: number; withReply: number; replies: number };
export type Summary = { posts: number; withReply: number; replies: number; people: number; byTopic: Bucket[]; bySlot: Bucket[]; byKind: Bucket[] };

/**
 * Gộp kết quả: tổng, và chia theo loại bài, buổi đăng, dạng bài. `hourOf` đổi giờ đăng sang giờ địa phương.
 * `people` là số người khác nhau đã phản hồi ít nhất một bài (cần danh sách tin để đếm, nên nơi gọi truyền vào).
 */
export function summarize(posts: SentPost[], results: Map<string, PostResult>, hourOf: (d: Date) => number, people = 0): Summary {
  const add = (map: Map<string, Bucket>, key: string, label: string, r: PostResult) => {
    const b = map.get(key) ?? { key, label, posts: 0, withReply: 0, replies: 0 };
    b.posts++;
    if (r.replies > 0) b.withReply++;
    b.replies += r.replies;
    map.set(key, b);
  };
  const topic = new Map<string, Bucket>();
  const slot = new Map<string, Bucket>();
  const kind = new Map<string, Bucket>();
  let withReply = 0;
  let replies = 0;
  for (const p of posts) {
    const r = results.get(p.id);
    if (!r) continue;
    if (r.replies > 0) withReply++;
    replies += r.replies;
    const t = p.topic && (CARE_TOPIC_KEYS as string[]).includes(p.topic) ? p.topic : "KHAC";
    add(topic, t, topicLabel(t), r);
    const s = slotOf(hourOf(p.sentAt));
    add(slot, s, SLOT_LABEL[s], r);
    add(kind, p.kind, KIND_LABEL[p.kind], r);
  }
  const rank = (m: Map<string, Bucket>) => [...m.values()].sort((a, b) => rate(b) - rate(a) || b.posts - a.posts);
  return { posts: posts.filter((p) => results.has(p.id)).length, withReply, replies, people, byTopic: rank(topic), bySlot: rank(slot), byKind: rank(kind) };
}

/** Tỉ lệ bài có phản hồi, 0-1. */
export function rate(b: { posts: number; withReply: number }): number {
  return b.posts === 0 ? 0 : b.withReply / b.posts;
}

/** Số bài tối thiểu của một nhóm (loại bài, buổi) để đem ra so: ít hơn thì chưa đủ để kết luận. */
export const MIN_POSTS_TO_COMPARE = 3;

/**
 * Vài dòng gửi kèm lời nhờ AI lên kịch bản, để lần sau AI viết theo kiểu bài nhóm này hay phản hồi. Chưa có bài nào đủ dữ liệu
 * thì trả rỗng (AI viết như cũ). Chỉ nêu xu hướng, không ép: số bài còn ít thì dễ lệch.
 */
export function performanceNotes(summary: Summary, best: { text: string; replies: number }[]): string {
  if (summary.posts < MIN_POSTS_TO_COMPARE) return "";
  const pct = (b: { posts: number; withReply: number }) => `${Math.round(rate(b) * 100)}%`;
  const lines = [`HIỆU QUẢ CÁC BÀI ĐÃ ĐĂNG GẦN ĐÂY CỦA NHÓM NÀY (${summary.posts} bài, ${pct(summary)} bài có khách phản hồi):`];
  const fmt = (list: Bucket[]) =>
    list
      .filter((b) => b.posts >= MIN_POSTS_TO_COMPARE)
      .map((b) => `${b.label} ${pct(b)} (${b.posts} bài)`)
      .join("; ");
  const topics = fmt(summary.byTopic);
  const slots = fmt(summary.bySlot);
  const kinds = fmt(summary.byKind);
  if (topics) lines.push(`- Theo loại bài: ${topics}`);
  if (slots) lines.push(`- Theo buổi đăng: ${slots}`);
  if (kinds) lines.push(`- Theo dạng bài: ${kinds}`);
  const top = best.filter((b) => b.replies > 0).slice(0, 3);
  if (top.length) lines.push("- Bài được phản hồi nhiều nhất:", ...top.map((b) => `  + (${b.replies} phản hồi) ${b.text.replace(/\s+/g, " ").slice(0, 140)}`));
  lines.push("Ưu tiên loại bài, buổi đăng và cách viết đang được phản hồi tốt, nhưng vẫn giữ đa dạng chủ đề; số bài còn ít thì đừng bỏ hẳn loại nào.");
  return lines.join("\n");
}
