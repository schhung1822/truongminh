/**
 * Phần thuần của trang quản lý nhóm trên tài khoản Zalo cá nhân: kiểu dữ liệu một nhóm, đếm tổng quan, lọc và tìm. Không đụng
 * CSDL (phần nạp dữ liệu ở overview.ts) nên dùng được cả ở trình duyệt; có test.
 */
import { fold } from "../text";

export type PersonalGroupMode = "CUSTOMER" | "INTERNAL" | null;

/** Thiết lập và số liệu kịch bản chăm sóc của một nhóm "Có khách" (D180). */
export type GroupCare = {
  /** mã dòng nhóm trong kịch bản chăm sóc */
  id: string;
  careEnabled: boolean;
  postsPerWeek: number | null;
  postsPerDay: number;
  requireApproval: boolean;
  logoPosts: boolean;
  insight: string;
  /** bài chờ đăng và bài đăng lỗi */
  pending: number;
  /** bài chờ duyệt */
  waiting: number;
  sent30d: number;
  /** giờ của bài chờ đăng gần nhất */
  nextAt: string | null;
};

export type PersonalGroup = {
  /** mã hội thoại của nhóm */
  id: string;
  name: string;
  avatarUrl: string | null;
  mode: PersonalGroupMode;
  lastMessageAt: string | null;
  lastMessageText: string | null;
  /** tin người khác gửi trong nhóm 7 ngày qua */
  messages7d: number;
  sampleFeed: boolean;
  /** trò chuyện tự nhiên (D215), và mức dùng 30 ngày qua (tiền ước tính, đô la; số lần lỗi; `today` = số tin hôm nay) */
  chatOn: boolean;
  chat30d: { turns: number; usd: number; avgSec: number; failed: number; blocked: number; today: number };
  /** thư mục khách của nhóm (D171); logoId = logo mới nhất, để mở thư mục */
  folder: { name: string; logos: number; logoId: string | null } | null;
  /** chân dung nhóm khách (D216), mỗi ý một dòng */
  portrait: string[];
  care: GroupCare | null;
};

export type GroupFilter = "all" | "on" | "customer" | "internal" | "off" | "chat" | "care" | "waiting";

export const GROUP_FILTERS: { value: GroupFilter; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "on", label: "Đang bật" },
  { value: "customer", label: "Có khách" },
  { value: "internal", label: "Nội bộ" },
  { value: "off", label: "Đang tắt" },
  { value: "chat", label: "Trò chuyện" },
  { value: "care", label: "Đang chăm sóc" },
  { value: "waiting", label: "Chờ duyệt" },
];

export function matchesFilter(g: PersonalGroup, filter: GroupFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "on":
      return g.mode !== null;
    case "customer":
      return g.mode === "CUSTOMER";
    case "internal":
      return g.mode === "INTERNAL";
    case "off":
      return g.mode === null;
    case "chat":
      return g.mode !== null && g.chatOn;
    // nhóm đã tắt hay đổi sang nội bộ thì dòng chăm sóc còn đó nhưng không chạy nữa
    case "care":
      return g.mode === "CUSTOMER" && !!g.care?.careEnabled;
    case "waiting":
      return g.mode === "CUSTOMER" && (g.care?.waiting ?? 0) > 0;
  }
}

/** Số nhóm theo từng bộ lọc; riêng `waitingPosts` là tổng số BÀI chờ duyệt. */
export type GroupSummary = Record<GroupFilter, number> & { waitingPosts: number };

export function summarizeGroups(groups: PersonalGroup[]): GroupSummary {
  const out = { all: 0, on: 0, customer: 0, internal: 0, off: 0, chat: 0, care: 0, waiting: 0, waitingPosts: 0 };
  for (const g of groups) {
    for (const f of GROUP_FILTERS) if (matchesFilter(g, f.value)) out[f.value]++;
    if (g.mode === "CUSTOMER") out.waitingPosts += g.care?.waiting ?? 0;
  }
  return out;
}

/** Lọc theo bộ lọc và chữ tìm (không phân biệt dấu; tìm cả tên thư mục khách). */
export function filterGroups(groups: PersonalGroup[], filter: GroupFilter, query: string): PersonalGroup[] {
  const q = fold(query).trim();
  return groups.filter((g) => matchesFilter(g, filter) && (!q || fold(`${g.name} ${g.folder?.name ?? ""}`).includes(q)));
}

/** Nhóm đang bật xếp trước, rồi tới nhóm có tin mới nhất. */
export function sortGroups(groups: PersonalGroup[]): PersonalGroup[] {
  return [...groups].sort((a, b) => Number(!!b.mode) - Number(!!a.mode) || (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? "") || a.name.localeCompare(b.name, "vi"));
}

/** Nạp lại sau khi đổi một thiết lập: giữ nguyên thứ tự đang hiện để dòng vừa bấm không nhảy chỗ; nhóm mới xuống cuối. */
export function keepOrder(shown: PersonalGroup[], fresh: PersonalGroup[]): PersonalGroup[] {
  const byId = new Map(fresh.map((g) => [g.id, g]));
  const out = shown.map((g) => byId.get(g.id)).filter((g): g is PersonalGroup => !!g);
  const seen = new Set(out.map((g) => g.id));
  return [...out, ...fresh.filter((g) => !seen.has(g.id))];
}

/** Từ mức này trở lên thì số liệu của nhóm nội bộ mới đủ để kết luận. */
const TRIAL_TURNS = 20;

/** Có nên bật trò chuyện cho một nhóm CÓ KHÁCH chưa, dựa trên các nhóm nội bộ đã thử (D216). Chỉ là lời khuyên, không chặn. */
export function chatAdvice(trial: { turns: number; failed: number }): { ready: boolean; text: string } {
  const { turns, failed } = trial;
  if (turns === 0) return { ready: false, text: "Chưa thử ở nhóm nội bộ nào. Nên thử ở đó vài ngày rồi mới bật cho nhóm có khách." };
  const tried = `Nhóm nội bộ đã thử ${turns.toLocaleString("vi-VN")} tin trong 30 ngày, ${failed > 0 ? `${failed.toLocaleString("vi-VN")} lần Claude lỗi` : "không lần nào lỗi"}.`;
  if (failed * 10 > turns) return { ready: false, text: `${tried} Xem lý do lỗi ở Kết nối > Zalo > Hoạt động trước khi bật ở đây.` };
  if (turns < TRIAL_TURNS) return { ready: false, text: `${tried} Còn ít, nên thử thêm.` };
  return { ready: true, text: `${tried} Bật ở đây được, nên bật từng nhóm một.` };
}
