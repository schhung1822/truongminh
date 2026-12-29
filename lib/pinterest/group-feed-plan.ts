import { originalFor } from "@/lib/logos/original-name";
import { dayKey, zonedStartOfDay } from "@/lib/time";
import { CATCH_UP_MAX_MS } from "./feed";

/**
 * Phần tính toán thuần của "mẫu mới → vẽ lại logo của khách → gửi vào nhóm Zalo" (docs/DECISIONS.md D172). Không đụng CSDL hay
 * mạng, nên trang cài đặt và test dùng chung được. Phần chạy thật ở group-feed.ts.
 */

/**
 * Câu mở đầu mặc định gửi vào nhóm trước ảnh (đổi được ở Kết nối > Zalo > Cài đặt chung). Trung tính, không gọi "anh": hệ thống
 * không có dữ liệu nào cho biết người trong nhóm là anh, chị hay em (D189).
 */
export const DEFAULT_GROUP_FEED_TEXT = "Bên em có mẫu mới bên mình tham khảo xem ạ";
/** Câu mặc định cũ (gọi "anh"). Nhiều máy đã lưu nó vào cài đặt khi bấm Lưu, nên đọc lại thì coi là chưa tùy chỉnh. */
export const LEGACY_GROUP_FEED_TEXT = "Bên em có mẫu mới anh tham khảo";
export const GROUP_FEED_TEXT_MAX = 300;

/** Giá trị đã lưu của câu mở đầu: đúng câu mặc định cũ thì đổi sang câu mặc định mới, câu do người dùng tự viết thì giữ nguyên. */
export function normalizeFeedText(stored: string): string {
  return stored.trim() === LEGACY_GROUP_FEED_TEXT ? DEFAULT_GROUP_FEED_TEXT : stored;
}

/**
 * Số ảnh tối đa tự vẽ lại trong 24 giờ cho mọi nhóm cộng lại (mỗi nhóm, mỗi pin một ảnh, D192): chặn lưu hàng loạt pin làm tốn tiền AI.
 * Ảnh pin gửi nguyên cho nhóm chưa có logo (D230) không vẽ gì nên không tính vào mức này.
 */
export const GROUP_FEED_DAILY_MIN = 1;
export const GROUP_FEED_DAILY_MAX = 500;
export const DEFAULT_GROUP_FEED_DAILY = 30;

/** Mỗi nhóm, mỗi pin: vẽ lại tối đa ngần này logo (các logo mới nhất của cả thư mục khách, D176), số ảnh tùy pin có mấy mẫu (D192, D193). */
export const FEED_MAX_LOGOS_PER_GROUP = 3;
/** Dòng đang chạy quá lâu (việc vẽ ảnh bị kẹt, máy chủ khởi động lại) thì đóng lại là lỗi. */
export const FEED_RUNNING_MAX_MS = 60 * 60_000;
/** Dòng đã nhận việc mà không sinh ra việc nào của bot (máy chủ tắt giữa chừng) thì đóng lại sau ngần này. */
export const FEED_NO_TASK_MAX_MS = 10 * 60_000;
/** Dòng chờ quá lâu chưa làm được (hết hạn mức ngày, tài khoản Zalo mất kết nối) thì bỏ: "mẫu mới" gửi trễ cả ngày không còn đúng ý. */
export const FEED_PENDING_MAX_MS = CATCH_UP_MAX_MS;

export type FeedContact = {
  chatType: string;
  accountId: string | null;
  agentMode: string | null;
  sampleFeed: boolean;
  customerId: string | null;
};

/** Lý do nhóm này không nhận mẫu mới (null = nhận được). Dùng cả lúc xếp hàng lẫn ngay trước khi vẽ: nhóm có thể vừa bị tắt. */
export function feedSkipReason(c: FeedContact | null | undefined): string | null {
  if (!c) return "Nhóm không còn trong hệ thống.";
  if (c.chatType !== "GROUP" || !c.accountId) return "Không phải nhóm của tài khoản Zalo cá nhân.";
  if (c.agentMode !== "CUSTOMER") return "Nhóm không bật trợ lý ở chế độ \"Có khách\".";
  if (!c.sampleFeed) return "Nhóm đã tắt nhận mẫu mới.";
  if (!c.customerId) return "Nhóm chưa có thư mục khách.";
  return null;
}

export type FolderBrand = { id: string; name: string; logos: { id: string; createdAt: Date; originalOfBrand?: string | null }[] };
export type FeedLogo = { brandId: string; brandName: string; logoId: string };

/**
 * Các logo trong thư mục khách sẽ được vẽ lại theo pin mới (D176): tối đa `max` logo MỚI NHẤT của cả thư mục, tính chung mọi thương hiệu
 * (một thương hiệu có thể chiếm cả 3 chỗ). Có ít thì lấy ít, thư mục chưa có logo nào thì trả rỗng và nhóm đó nhận nguyên ảnh pin (D230).
 * LOGO GỐC của thương hiệu (D211) được ưu tiên: đứng trước, và thương hiệu đã đánh dấu logo gốc thì chỉ logo đó đại diện, không lấy
 * các biến thể của nó.
 */
export function pickFeedLogos(brands: FolderBrand[], max: number = FEED_MAX_LOGOS_PER_GROUP): FeedLogo[] {
  const all = brands.flatMap((b) => b.logos.map((l) => ({ b, l, named: { id: l.id, brandName: b.name, originalOfBrand: l.originalOfBrand ?? null } })));
  const named = all.map((x) => x.named);
  const marked = (x: (typeof all)[number]) => Number(!!x.named.originalOfBrand);
  return all
    .filter((x) => (originalFor(x.named, named)?.id ?? x.l.id) === x.l.id)
    .sort((x, y) => marked(y) - marked(x) || y.l.createdAt.getTime() - x.l.createdAt.getTime() || x.b.id.localeCompare(y.b.id) || y.l.id.localeCompare(x.l.id))
    .slice(0, Math.max(0, max))
    .map(({ b, l }) => ({ brandId: b.id, brandName: b.name, logoId: l.id }));
}

/** Còn bao nhiêu ảnh được phép làm: `cap` là mức của 24 giờ, `used` là số đã làm trong 24 giờ qua. */
export function feedBudget(cap: number, used: number): number {
  return Math.max(0, Math.floor(cap) - Math.max(0, Math.floor(used)));
}

export type FeedTaskState = "RUNNING" | "DELIVERING" | "DONE" | "FAILED";

/**
 * Kết quả của một dòng nhìn từ các việc của nó: còn việc đang chạy hoặc đang gửi thì chưa xong (OPEN); xong hết mà có ít nhất một việc
 * gửi được ảnh thì SENT; còn lại (kể cả không có việc nào) là FAILED.
 */
export function feedOutcome(states: FeedTaskState[]): "OPEN" | "SENT" | "FAILED" {
  if (states.some((s) => s === "RUNNING" || s === "DELIVERING")) return "OPEN";
  return states.some((s) => s === "DONE") ? "SENT" : "FAILED";
}

/* ---------- Khung giờ gửi (D197) ---------- */

/**
 * Giờ gửi trong ngày, dạng "HH:MM" theo múi giờ của hệ thống. Ảnh vẽ xong không vào nhóm ngay mà nằm chờ; tới giờ thì mọi ảnh đang chờ
 * của một nhóm đi chung MỘT album kèm một câu mở đầu, để nhóm khách không bị nhắn lắt nhắt cả ngày. Danh sách rỗng = vẽ xong gửi ngay
 * như trước D197.
 */
export const DEFAULT_GROUP_FEED_SLOTS = ["09:00", "15:00", "20:00"];
export const GROUP_FEED_SLOTS_MAX = 8;
export const SLOT_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Tới giờ mà nhóm còn ảnh đang vẽ dở (pin lưu sát giờ) thì chờ tối đa ngần này để ảnh đó kịp vào chung album. */
export const SLOT_GRACE_MS = 20 * 60_000;
/** Quá giờ gửi ngần này mà chưa gửi được (máy chủ nghỉ, Zalo mất kết nối) thì thôi, ảnh để dành cho khung giờ kế tiếp. */
export const SLOT_OPEN_MS = 60 * 60_000;
/** Ảnh vẽ xong mà chờ quá lâu vẫn chưa gửi được thì bỏ: mẫu "mới" để hai ngày không còn mới. */
export const FEED_READY_MAX_MS = 48 * 3600_000;
/** Dòng đang gửi dở quá lâu (máy chủ tắt giữa lúc gửi) thì đóng lại, không gửi lại vì không biết đã gửi tới đâu. */
export const FEED_SENDING_MAX_MS = 15 * 60_000;

/** Bỏ giờ trùng, xếp từ sớm tới muộn. Giờ sai dạng bị loại. */
export function normalizeSlots(slots: readonly string[]): string[] {
  return [...new Set(slots.map((s) => s.trim()).filter((s) => SLOT_PATTERN.test(s)))].sort();
}

const DAY_MS = 24 * 3600_000;
const slotMinutes = (slot: string) => Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3, 5));

/** Mọi thời điểm của các khung giờ trong hôm qua, hôm nay và ngày mai (theo múi giờ `timeZone`), từ sớm tới muộn. */
function slotInstants(slots: readonly string[], now: number, timeZone: string): number[] {
  const out: number[] = [];
  for (const shift of [-DAY_MS, 0, DAY_MS]) {
    const start = zonedStartOfDay(dayKey(new Date(now + shift), timeZone), timeZone);
    if (!start) continue;
    for (const s of normalizeSlots(slots)) out.push(start.getTime() + slotMinutes(s) * 60_000);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Khung giờ gần nhất đã tới (≤ `now`); không đặt giờ nào thì null. */
export function lastSlotAt(slots: readonly string[], now: number, timeZone: string): number | null {
  const past = slotInstants(slots, now, timeZone).filter((t) => t <= now);
  return past.length > 0 ? past[past.length - 1] : null;
}

/** Khung giờ kế tiếp (> `now`); không đặt giờ nào thì null. */
export function nextSlotAt(slots: readonly string[], now: number, timeZone: string): number | null {
  return slotInstants(slots, now, timeZone).find((t) => t > now) ?? null;
}

export type SlotRow = { id: string; status: string; queuedAt: Date; finishedAt: Date | null };

/**
 * Các dòng của MỘT nhóm → những dòng gửi ngay bây giờ thành một album (rỗng = chưa tới lượt). `rows` gồm các dòng đã vẽ xong đang chờ
 * (READY), các dòng còn đang vẽ (RUNNING) và các dòng vừa gửi gần đây (SENT) của nhóm đó.
 * - Không đặt giờ nào: mọi dòng đang chờ đi ngay.
 * - Có giờ: chỉ gửi trong vòng SLOT_OPEN_MS kể từ khung giờ gần nhất, mỗi khung giờ một album cho mỗi nhóm, và chỉ lấy pin đã xếp hàng
 *   TRƯỚC khung giờ đó (pin lưu sau giờ gửi thuộc về khung kế tiếp). Còn dòng đang vẽ dở của khung này thì chờ thêm tối đa SLOT_GRACE_MS.
 */
export function albumRowsDue(rows: readonly SlotRow[], slots: readonly string[], now: number, timeZone: string): string[] {
  const ready = rows.filter((r) => r.status === "READY").sort((a, b) => a.queuedAt.getTime() - b.queuedAt.getTime() || a.id.localeCompare(b.id));
  if (ready.length === 0) return [];
  if (normalizeSlots(slots).length === 0) return ready.map((r) => r.id);
  const slot = lastSlotAt(slots, now, timeZone);
  if (slot === null || now - slot > SLOT_OPEN_MS) return [];
  if (rows.some((r) => r.status === "SENT" && r.finishedAt !== null && r.finishedAt.getTime() >= slot)) return [];
  const due = ready.filter((r) => r.queuedAt.getTime() <= slot);
  if (due.length === 0) return [];
  if (now - slot < SLOT_GRACE_MS && rows.some((r) => r.status === "RUNNING" && r.queuedAt.getTime() <= slot)) return [];
  return due.map((r) => r.id);
}

export type StaleCheck = { status: string; queuedAt: Date; startedAt: Date | null; tasks: number };

/** Dòng này có phải đóng lại vì quá hạn không; trả về lý do (đóng là FAILED), null = còn hạn. */
export function staleReason(row: StaleCheck, now: number = Date.now()): string | null {
  if (row.status === "PENDING" && now - row.queuedAt.getTime() > FEED_PENDING_MAX_MS) return "Chờ quá 24 giờ chưa làm được nên bỏ qua.";
  if (row.status === "RUNNING") {
    const started = (row.startedAt ?? row.queuedAt).getTime();
    if (row.tasks === 0 && now - started > FEED_NO_TASK_MAX_MS) return "Nhận việc nhưng chưa tạo được việc nào (máy chủ khởi động lại giữa chừng).";
    if (now - started > FEED_RUNNING_MAX_MS) return "Chạy quá 1 giờ chưa xong nên đóng lại.";
  }
  return null;
}
