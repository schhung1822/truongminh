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

/** Số ảnh tối đa tự vẽ lại trong 24 giờ cho mọi nhóm cộng lại (mỗi nhóm, mỗi pin một ảnh, D192): chặn lưu hàng loạt pin làm tốn tiền AI. */
export const GROUP_FEED_DAILY_MIN = 1;
export const GROUP_FEED_DAILY_MAX = 500;
export const DEFAULT_GROUP_FEED_DAILY = 30;

/** Mỗi nhóm, mỗi pin: vẽ lại tối đa ngần này logo (các logo mới nhất của cả thư mục khách, D176), từ hai logo thì vẽ chung một ảnh (D192). */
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

export type FolderBrand = { id: string; name: string; logos: { id: string; createdAt: Date }[] };
export type FeedLogo = { brandId: string; brandName: string; logoId: string };

/**
 * Các logo trong thư mục khách sẽ được vẽ lại theo pin mới (D176): tối đa `max` logo MỚI NHẤT của cả thư mục, tính chung mọi thương hiệu
 * (một thương hiệu có thể chiếm cả 3 chỗ). Có ít thì lấy ít, thư mục chưa có logo nào thì trả rỗng và nhóm đó không phải làm gì.
 */
export function pickFeedLogos(brands: FolderBrand[], max: number = FEED_MAX_LOGOS_PER_GROUP): FeedLogo[] {
  return brands
    .flatMap((b) => b.logos.map((l) => ({ b, l })))
    .sort((x, y) => y.l.createdAt.getTime() - x.l.createdAt.getTime() || x.b.id.localeCompare(y.b.id) || y.l.id.localeCompare(x.l.id))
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
