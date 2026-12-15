/**
 * Phần thuần của việc làm KỊCH BẢN CHĂM SÓC NHÓM qua trợ lý Zalo (docs/DECISIONS.md D138): viết danh sách bài thành chữ,
 * đọc ngày và giờ người ra lệnh nói. Không đụng CSDL hay mạng; có test.
 *
 * Mỗi bài hiện kèm một mã ngắn (B1, B2...) do máy chủ cấp trong mạch trò chuyện: người ra lệnh nói "sửa B2", "bỏ B5",
 * "đăng B1 ngay". Danh sách và nội dung bài do máy chủ viết, AI không chép lại (chép là sai giờ, sai chữ).
 */
import { frequencyLabel } from "../care-personal";
import { fold } from "../text";

/** Mỗi lần trợ lý lên kịch bản chăm sóc tối đa ngần này ngày (care-tools.ts, /help). */
export const MAX_PLAN_DAYS = 3;

export type CarePostKind = "TEXT" | "IMAGE" | "VIDEO";
export type CarePostStatus = "PLANNED" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";

export type CarePostView = {
  /** mã ngắn của bài trong mạch này (B3); bài đã đăng không cần sửa nên có thể không có mã */
  code: string | null;
  scheduledAt: Date;
  kind: CarePostKind;
  text: string;
  status: CarePostStatus;
  /** tên tư liệu đính kèm (ảnh/video), nếu có */
  media?: string | null;
  error?: string | null;
  /** bài của nhóm bật duyệt trước khi đăng (D180): đang chờ duyệt hay đã duyệt; trống = nhóm không cần duyệt */
  approval?: "WAITING" | "APPROVED" | null;
};

/* ---------- Ngày giờ theo múi giờ của xưởng ---------- */

const WEEKDAY: Record<string, string> = { Sun: "CN", Mon: "T2", Tue: "T3", Wed: "T4", Thu: "T5", Fri: "T6", Sat: "T7" };

function parts(d: Date, tz: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** "2026-12-01" theo múi giờ `tz`. */
export function dayKeyOf(d: Date, tz: string): string {
  const p = parts(d, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "08:00" theo múi giờ `tz`. */
export function clockOf(d: Date, tz: string): string {
  const p = parts(d, tz);
  return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

/** "T3 01/12 08:00": thứ, ngày, giờ, để người đọc nhận ra ngay bài nào. */
export function whenLabel(d: Date, tz: string): string {
  const p = parts(d, tz);
  return `${WEEKDAY[p.weekday] ?? p.weekday} ${p.day}/${p.month} ${clockOf(d, tz)}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
const shiftDay = (day: string, by: number): string => {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + by));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const validDay = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** Thứ trong tuần người Việt hay nói → số của Date.getUTCDay (0 = Chủ nhật). */
function weekdayOf(t: string): number | null {
  if (/^(cn|chu nhat)$/.test(t)) return 0;
  const m = /^(?:thu|t)\s*(\d|hai|ba|tu|nam|sau|bay)$/.exec(t);
  if (!m) return null;
  const n = { hai: 2, ba: 3, tu: 4, nam: 5, sau: 6, bay: 7 }[m[1]] ?? Number(m[1]);
  return n >= 2 && n <= 7 ? n - 1 : null;
}

/**
 * Đọc ngày người ra lệnh (hoặc AI) đưa: "hôm nay", "mai", "ngày kia", "thứ 6", "CN", "01/12", "1/12/2026", "2026-12-01".
 * `today` = hôm nay theo múi giờ của xưởng (YYYY-MM-DD). Ngày/tháng không kèm năm mà đã qua thì hiểu là năm sau.
 * Không đọc được thì null.
 */
export function parseDay(raw: string, today: string): string | null {
  const t = fold(raw).replace(/^ngay\s+/, "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t === "hom nay" || t === "nay") return today;
  if (t === "mai" || t === "ngay mai") return shiftDay(today, 1);
  if (t === "kia" || t === "mot" || t === "ngay kia" || t === "ngay mot") return shiftDay(today, 2);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) return validDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dm = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(t);
  if (dm) {
    const year = dm[3] ? Number(dm[3]) : Number(today.slice(0, 4));
    const day = validDay(year, Number(dm[2]), Number(dm[1]));
    return day && !dm[3] && day < today ? validDay(year + 1, Number(dm[2]), Number(dm[1])) : day;
  }
  const wd = weekdayOf(t.replace(/\s+(nay|toi|tuan nay)$/, ""));
  if (wd !== null) {
    const cur = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)))).getUTCDay();
    return shiftDay(today, (wd - cur + 7) % 7); // hôm nay đúng thứ đó thì là hôm nay
  }
  return null;
}

/**
 * Đọc giờ: "20:00", "8h", "8h30", "8 giờ", "8 giờ tối", "7h sáng", "12h trưa". Trả "HH:MM" (24 giờ); không đọc được thì null.
 * "chiều/tối" cộng 12 cho giờ dưới 12.
 */
export function parseClock(raw: string): string | null {
  const t = fold(raw).replace(/\s+/g, " ").trim();
  const m = /^(\d{1,2})(?:\s*(?::|h|g|gio)\s*(\d{1,2})?)?\s*(?:phut)?\s*(sang|trua|chieu|toi|dem)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const part = m[3];
  if ((part === "chieu" || part === "toi" || part === "dem") && h < 12) h += 12;
  if (part === "trua" && h < 11) h += 12;
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/* ---------- Viết danh sách bài ---------- */

const KIND_LABEL: Record<CarePostKind, string> = { TEXT: "chữ", IMAGE: "kèm ảnh", VIDEO: "kèm video" };
const one = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};

/** Một dòng của danh sách: "B3 · T3 01/12 08:00 · chữ: Chào buổi sáng cả nhà…". */
export function postLine(p: CarePostView, tz: string, max = 120): string {
  const approval = p.approval === "WAITING" ? " (chờ duyệt)" : p.approval === "APPROVED" ? " (đã duyệt)" : "";
  const state = p.status === "SENT" ? " (đã đăng)" : p.status === "SENDING" ? " (đang đăng)" : p.status === "FAILED" ? " (đăng lỗi)" : p.status === "SKIPPED" ? " (đã bỏ)" : approval;
  const kind = p.kind === "TEXT" ? KIND_LABEL.TEXT : `${KIND_LABEL[p.kind]}${p.media ? ` "${one(p.media, 40)}"` : ""}`;
  return `${p.code ? `${p.code} · ` : "• "}${whenLabel(p.scheduledAt, tz)}${state} · ${kind}: ${one(p.text, max)}`;
}

/** Lời nhắc cuối danh sách: sửa thế nào, bài nào phải duyệt, và bài có tự đăng không. */
export function careFooter(opts: { autoRun: boolean; hasPending: boolean; waitingApproval?: boolean }): string {
  if (!opts.hasPending) return "";
  const edit = 'Anh/chị nhắn kiểu "sửa B2 ngắn gọn hơn", "đổi B3 sang 20h", "bỏ B5", "thêm bài chúc cuối tuần lúc 8h sáng mai", "đăng B1 ngay", "xem B2" (đủ chữ và ảnh).';
  const approve = opts.waitingApproval ? 'Bài "chờ duyệt" chỉ tự đăng sau khi duyệt: nhắn "duyệt B1 B3" hoặc "duyệt hết bài nhóm <tên>".' : null;
  const run = opts.autoRun
    ? opts.waitingApproval
      ? "Bài đã duyệt sẽ tự đăng vào nhóm đúng giờ; quá giờ 6 tiếng chưa duyệt thì bỏ."
      : "Các bài chưa bỏ sẽ tự đăng vào nhóm đúng giờ."
    : "Máy chủ chưa bật tự đăng đúng giờ: bài chỉ vào nhóm khi anh/chị nhắn đăng, hoặc bấm đăng trên web ở mục Kịch bản chăm sóc.";
  return [edit, approve, run].filter(Boolean).join("\n");
}

/** Danh sách bài của một nhóm, viết cho người ra lệnh. */
export function planText(input: { head: string; posts: CarePostView[]; tz: string; autoRun: boolean; note?: string | null }): string {
  const out = [input.head];
  if (input.posts.length === 0) out.push("(chưa có bài nào)");
  for (const p of input.posts) out.push(postLine(p, input.tz));
  if (input.note) out.push("", input.note);
  const footer = careFooter({
    autoRun: input.autoRun,
    hasPending: input.posts.some((p) => p.status === "PLANNED" || p.status === "FAILED"),
    waitingApproval: input.posts.some((p) => p.status === "PLANNED" && p.approval === "WAITING"),
  });
  if (footer) out.push("", footer);
  return out.join("\n");
}

export type CareGroupView = { name: string; careEnabled: boolean; postsPerDay: number; postsPerWeek?: number | null; pending: number; waiting?: number; hasInsight: boolean };

/** Danh sách nhóm kèm tình trạng chăm sóc. */
export function groupsText(groups: CareGroupView[]): string {
  if (groups.length === 0) return "Chưa có nhóm Zalo nào đang bật trong hệ thống.";
  const lines = groups.map(
    (g) =>
      `• ${g.name}: ${g.pending > 0 ? `${g.pending} bài chờ đăng${g.waiting ? ` (${g.waiting} chờ duyệt)` : ""}` : "chưa có bài chờ đăng"}${g.careEnabled ? `, tự lên kịch bản ${frequencyLabel({ postsPerDay: g.postsPerDay, postsPerWeek: g.postsPerWeek ?? null })}` : ""}${g.hasInsight ? "" : ", chưa có mô tả nhóm"}`,
  );
  return [`Xưởng có ${groups.length} nhóm:`, ...lines, "", 'Anh/chị nhắn kiểu "lên kịch bản nhóm <tên> 2 ngày, chủ đề ..." hoặc "xem kịch bản nhóm <tên>".'].join("\n");
}

/* ---------- Ảnh xưởng đã tạo: chỉ dùng khi người ra lệnh nói tới (D139) ---------- */

// chữ đã bỏ dấu: "ảnh đã tạo", "ảnh mẫu xưởng đã làm", "mẫu vừa thiết kế", "ảnh thiết kế của khách", "ảnh trong hệ thống"...
const GENERATED_HINT =
  /(?:anh|mau|thiet ke|catalog)[^.?!\n]{0,25}(?:da tao|vua tao|moi tao|da lam|vua lam|moi lam|da thiet ke|vua thiet ke|xuong lam|xuong tao|minh lam|minh tao|lam cho khach|tao cho khach|cua khach|he thong)/;

/**
 * Lời người ra lệnh có nhắc tới ảnh xưởng đã tạo không. Bình thường kịch bản lấy ảnh từ kho mẫu Pinterest; ảnh đã tạo là mẫu
 * làm riêng cho từng khách nên chỉ đưa vào bài đăng nhóm khi chính người ra lệnh bảo. Vòng lệnh dùng hàm này để bỏ cờ
 * `anh_da_tao` do AI tự bật (không phó mặc việc này cho AI).
 */
export function asksGeneratedImages(text: string): boolean {
  return GENERATED_HINT.test(fold(text).replace(/\s+/g, " "));
}

/**
 * Lượt này người ra lệnh có bảo dùng ảnh xưởng đã tạo không: hoặc nói ngay trong tin này, hoặc tin NGAY TRƯỚC có nói và
 * tin này chỉ là câu trả lời ngắn cho câu bot hỏi lại ("nhóm Gió", "2 ngày"). Tin này mà tự nó là một lệnh lên kịch bản mới
 * thì không lấy ý của tin trước: AI hay lặp lại tham số của lượt trước, không để một lần bảo dùng ảnh đã tạo dính sang các
 * lần lên kịch bản sau.
 */
export function generatedImagesRequested(current: string, previous: string | null | undefined): boolean {
  if (asksGeneratedImages(current)) return true;
  if (!previous || /kich ban/.test(fold(current))) return false;
  return asksGeneratedImages(previous);
}

/* ---------- Duyệt bài: chỉ khi người ra lệnh nói (D180) ---------- */

// chữ đã bỏ dấu; "chưa duyệt", "đừng duyệt", "không duyệt", "bỏ duyệt" không phải là lời duyệt
const APPROVE_NO = /\b(?:chua|khong|ko|dung|chang|bo|huy) duyet\b/g;

/**
 * Lượt này người ra lệnh có bảo duyệt bài không (`undo` = bỏ duyệt): nói ngay trong tin này, hoặc tin ngay trước đã nói và tin
 * này chỉ là câu trả lời ngắn cho câu bot hỏi lại. Duyệt xong là bài tự đăng vào nhóm khách, không phó mặc cho AI đoán từ "ok".
 */
export function approvalRequested(current: string, previous: string | null | undefined, undo: boolean): boolean {
  const says = (t: string) => {
    const s = fold(t).replace(/\s+/g, " ");
    return undo ? /\b(?:bo|huy) duyet\b/.test(s) : /\bduyet\b/.test(s.replace(APPROVE_NO, " "));
  };
  if (says(current)) return true;
  const now = fold(current).replace(/\s+/g, " ").trim();
  if (!previous || now.length > 40 || /\b(khong|ko|thoi|dung|chua|huy|bo)\b|kich ban/.test(now)) return false;
  return says(previous);
}

/* ---------- Tìm nhóm theo tên ---------- */

const groupKey = (s: string) => fold(s).replace(/^nhom\s+/, "").replace(/\s+/g, " ").trim();

/** Tìm nhóm theo tên người ra lệnh gõ (không dấu, bỏ chữ "nhóm"): khớp đúng tên trước, rồi tới tên có chứa. */
export function matchGroups<T extends { name: string }>(groups: T[], raw: string): T[] {
  const q = groupKey(raw);
  if (!q) return [];
  const exact = groups.filter((g) => groupKey(g.name) === q);
  if (exact.length > 0) return exact;
  return groups.filter((g) => groupKey(g.name).includes(q) || q.includes(groupKey(g.name)));
}
