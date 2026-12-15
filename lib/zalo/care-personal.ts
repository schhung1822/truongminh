/**
 * Phần thuần của kịch bản chăm sóc dùng cho tài khoản Zalo cá nhân (docs/DECISIONS.md D180): đăng theo tuần, lệch giờ giữa
 * các nhóm, duyệt bài trước khi đăng, bài mang logo khách, và ai là nhân viên khi đo phản hồi. Không đụng CSDL hay mạng; có test.
 *
 * Tài khoản cá nhân chạy bằng thư viện không chính thức, đăng dồn dập hay đăng y hệt nhau cùng lúc dễ bị Zalo khóa, nên các
 * mức ở đây cố ý dè dặt.
 */
import { parseFixedTimes, planSchedule, scheduleModeOf, weekdayOf, type MeasuredPost, type SchedulePlan } from "./care-learn";

/** Nhóm Zalo cá nhân mới đưa vào chăm sóc: số bài mỗi tuần mặc định. */
export const PERSONAL_POSTS_PER_WEEK = 2;
export const MAX_POSTS_PER_WEEK = 6;
/** Bài (cần duyệt, của Zalo cá nhân, hoặc mang logo) trễ quá mức này thì bỏ, không đăng bù bài đã cũ. */
export const LATE_LIMIT_MS = 6 * 3600_000;
/** Mỗi lượt chạy (10 phút một lần), một tài khoản cá nhân đăng tối đa ngần này bài. */
export const PERSONAL_SENDS_PER_RUN = 2;
/** Mỗi nhóm tối đa một bài mang logo trong khoảng này (hai bài cách nhau ít nhất 6 ngày). */
export const LOGO_GAP_MS = 6 * 86400_000;
/** Ảnh logo dựng quá lâu chưa xong thì coi như hỏng. */
export const LOGO_WAIT_MAX_MS = 60 * 60_000;

const WEEKDAY_NAME = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

/** Băm chuỗi ổn định (FNV-1a): cùng một nhóm thì lần nào cũng ra cùng ngày, cùng độ lệch giờ. */
function hashOf(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Số bài mỗi tuần hợp lệ (1-6), hoặc null = đăng theo ngày. */
export function perWeekOf(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v) || v < 1) return null;
  return Math.min(MAX_POSTS_PER_WEEK, Math.floor(v));
}

/** Các bộ ngày trong tuần (0 = Chủ nhật) cho từng mức bài mỗi tuần; mỗi nhóm nhận một bộ để không dồn cùng một ngày. */
const PATTERNS: Record<number, number[][]> = {
  1: [[2], [3], [4], [5]],
  2: [[2, 5], [1, 4], [3, 6]],
  3: [[1, 3, 5], [2, 4, 6]],
  4: [[1, 2, 4, 5], [1, 3, 4, 6]],
  5: [[1, 2, 3, 4, 5], [1, 2, 3, 5, 6]],
  6: [[1, 2, 3, 4, 5, 6]],
};

/** Các thứ trong tuần một nhóm đăng bài, theo số bài mỗi tuần. */
export function weeklyWeekdays(perWeek: number, key: string): number[] {
  const options = PATTERNS[perWeekOf(perWeek) ?? 1];
  return options[hashOf(key) % options.length];
}

/** Độ lệch giờ của một nhóm (0-35 phút, bội của 5): hai nhóm không đăng cùng một lúc. */
export function slotOffsetMinutes(key: string): number {
  return (hashOf(`gio:${key}`) % 8) * 5;
}

/** "08:40" + 25 phút = "09:05"; không trôi sang ngày hôm sau. */
export function shiftClock(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Phần của một nhóm cần để xếp lịch. `personal` = nhóm của tài khoản Zalo cá nhân. */
export type ScheduleGroup = { id: string; personal: boolean; postsPerDay: number; postsPerWeek: number | null; scheduleMode: string; fixedTimes: string | null };

const nextDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86400_000).toISOString().slice(0, 10);

/**
 * Các ngày lên kịch bản kể từ `start`. Theo ngày: `horizon` ngày liền nhau. Theo tuần: những ngày được chọn trong 7 ngày tới
 * (không theo `horizon`, vì 1-3 ngày thường không trúng ngày đăng nào).
 */
export function planDayKeys(group: Pick<ScheduleGroup, "id" | "postsPerWeek">, start: string, horizon: number): string[] {
  const perWeek = perWeekOf(group.postsPerWeek);
  if (perWeek === null) return Array.from({ length: Math.max(1, horizon) }, (_, i) => nextDay(start, i));
  const chosen = weeklyWeekdays(perWeek, group.id);
  return Array.from({ length: 7 }, (_, i) => nextDay(start, i)).filter((d) => chosen.includes(weekdayOf(d)));
}

export function frequencyLabel(group: { postsPerWeek: number | null; postsPerDay: number }): string {
  const perWeek = perWeekOf(group.postsPerWeek);
  return perWeek === null ? `tối đa ${group.postsPerDay} bài/ngày` : `${perWeek} bài/tuần`;
}

/**
 * Lịch một nhóm sẽ dùng cho các ngày cho trước: cùng một hàm cho lúc lên kịch bản thật và lúc hiện cho người dùng xem. Theo tuần
 * thì mỗi ngày đăng đúng một bài; nhóm Zalo cá nhân ở chế độ tự chỉnh được lệch giờ riêng (giờ cố định người dùng đặt thì giữ nguyên).
 */
export function groupSchedule(group: ScheduleGroup, measured: MeasuredPost[], days: string[]): SchedulePlan {
  const perWeek = perWeekOf(group.postsPerWeek);
  const chosen = perWeek === null ? null : weeklyWeekdays(perWeek, group.id);
  const plan = planSchedule({
    mode: scheduleModeOf(group.scheduleMode),
    // theo tuần chỉ lấy giờ đầu tiên người dùng đặt: mỗi ngày đăng một bài
    fixedTimes: chosen ? (parseFixedTimes(group.fixedTimes)[0] ?? null) : group.fixedTimes,
    max: chosen ? 1 : Math.min(3, Math.max(1, group.postsPerDay)),
    posts: measured,
    days: chosen ? days.filter((d) => chosen.includes(weekdayOf(d))) : days,
    fixedCount: chosen ? { count: 1, why: `${perWeek} bài mỗi tuần, vào ${chosen.map((d) => WEEKDAY_NAME[d]).join(", ")}.` } : undefined,
  });
  if (!group.personal || plan.mode !== "AUTO") return plan;
  const by = slotOffsetMinutes(group.id);
  if (by === 0) return plan;
  return {
    ...plan,
    days: plan.days.map((d) => ({ date: d.date, times: d.times.map((t) => shiftClock(t, by)), trial: d.trial ? shiftClock(d.trial, by) : null })),
    why: [...plan.why, `Nhóm Zalo cá nhân: giờ đăng lùi ${by} phút so với khung giờ để các nhóm không đăng cùng một lúc.`],
  };
}

export type DueInput = {
  scheduledAt: Date;
  approvedAt: Date | null;
  /** bài mang logo khách: phiên ảnh đang dựng và ảnh đã gắn */
  sessionId: string | null;
  imageId: string | null;
  requireApproval: boolean;
  personal: boolean;
};

export type DueAction = { act: "send" } | { act: "wait"; why: "approval" | "image" } | { act: "expire"; reason: string };

/** Bài đã tới giờ thì làm gì: đăng, chờ (chưa duyệt, ảnh chưa xong) hay bỏ vì quá trễ. */
export function dueAction(post: DueInput, now: number = Date.now()): DueAction {
  const unapproved = post.requireApproval && !post.approvedAt;
  const late = now - post.scheduledAt.getTime() > LATE_LIMIT_MS;
  // nhóm của bot không bật duyệt: giữ cách cũ, bài trễ mấy cũng đăng
  if (late && (post.personal || post.requireApproval || !!post.sessionId)) {
    return {
      act: "expire",
      reason: `Quá giờ đăng hơn 6 tiếng${unapproved ? " mà chưa được duyệt" : ""} nên bỏ qua, tránh đăng bài đã cũ. Muốn đăng thì khôi phục bài rồi đổi giờ.`,
    };
  }
  if (unapproved) return { act: "wait", why: "approval" };
  if (post.sessionId && !post.imageId) return { act: "wait", why: "image" };
  return { act: "send" };
}

type Content = { text: string; assetId: string | null; imageId: string | null; pinId: string | null };

/** Sửa bài có làm mất lời duyệt không: đổi chữ hoặc đổi tư liệu thì có (người duyệt chưa thấy bản mới), chỉ dời giờ thì không. */
export function editNeedsReapproval(before: Content, after: Content): boolean {
  return before.text.trim() !== after.text.trim() || before.assetId !== after.assetId || before.imageId !== after.imageId || before.pinId !== after.pinId;
}

export type ApprovalState = "NOT_NEEDED" | "WAITING" | "APPROVED";

/** Tình trạng duyệt của một bài chưa đăng, để hiện trên web và trong Zalo. */
export function approvalState(post: { status: string; approvedAt: Date | null }, requireApproval: boolean): ApprovalState {
  // bài đăng lỗi không duyệt lại được (bấm đăng hoặc sửa bài), nên chỉ bài đang chờ đăng mới có tình trạng duyệt
  if (!requireApproval || post.status !== "PLANNED") return "NOT_NEEDED";
  return post.approvedAt ? "APPROVED" : "WAITING";
}

/**
 * Trong các bài vừa lên, bài nào chuyển thành bài mang logo khách: ưu tiên bài dịp lễ, rồi mẫu mới, rồi bài có ảnh, rồi bài
 * đầu tiên. -1 = không có bài nào.
 */
export function pickLogoPostIndex(posts: { kind: string; topic: string | null }[]): number {
  if (posts.length === 0) return -1;
  for (const match of [(p: (typeof posts)[number]) => p.topic === "DIP_LE", (p: (typeof posts)[number]) => p.topic === "MAU_MOI", (p: (typeof posts)[number]) => p.kind === "IMAGE"]) {
    const i = posts.findIndex(match);
    if (i >= 0) return i;
  }
  return 0;
}

/**
 * Mã người gửi của nhân viên đã ghép nối, để không tính tin của họ là khách phản hồi. Với bot, chatId của hội thoại riêng chính
 * là mã người gửi; với tài khoản Zalo cá nhân, chatId là "p:<tài khoản>:<người>" còn tin trong nhóm mang mã người (threadId).
 */
export function staffIdsOf(rows: { chatId: string; threadId: string | null; accountId: string | null }[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    out.add(r.chatId);
    if (r.accountId && r.threadId) out.add(r.threadId);
  }
  return out;
}
