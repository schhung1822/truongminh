import { classifyFailure, type FailureCauseKey } from "@/lib/stats/failure-causes";
import type { ZaloSettings } from "../settings";

/**
 * Cảnh báo cho quản lý qua Zalo (docs/DECISIONS.md D187): phần LUẬT, thuần túy (không đụng CSDL, mạng hay đồng hồ), để thử được
 * từng quyết định. Phần chạy thật nằm ở probes.ts (đo), engine.ts (gom các lần đo thành tin), deliver.ts (gửi), watcher.ts (vòng lặp).
 *
 * Mỗi điều đáng báo là một "phép kiểm" (AlertCheck) với khóa riêng, đang có vấn đề (active) hay đã ổn. Mỗi khóa có một "ngăn" trạng
 * thái (AlertSlot) ghi nó có vấn đề từ lúc nào, đã báo chưa, nhắc lần cuối khi nào. Quy tắc:
 * - có vấn đề liên tục quá `graceMs` thì báo MỘT lần (chờ một chút để khỏi báo vì trục trặc thoáng qua);
 * - vẫn chưa hết thì nhắc lại mỗi `repeatMs`;
 * - hết vấn đề (mà trước đó đã báo) thì báo "đã ổn" một lần;
 * - gửi không được (không ai nhận, Zalo đứt) thì chưa tính là đã báo, thử lại sau ALERT_RETRY_MS.
 */

export const ALERT_DEFAULTS = {
  repeatHours: 6,
  creditsBelow: 300,
  accountGraceMin: 3,
  kieErrors: 5,
  kieWindowMin: 30,
  kieRatePct: 50,
} as const;

/** Sau lần gửi không được, chờ chừng này mới thử lại (khỏi dồn nhật ký sự cố mỗi phút). */
export const ALERT_RETRY_MS = 5 * 60_000;

/**
 * Ổ đĩa: báo khi còn trống dưới 2 GB, hoặc dưới 10% mà cũng dưới 10 GB. Chỉ tính phần trăm thì ổ lớn còn hàng chục GB vẫn bị báo oan
 * (ổ 476 GB còn 27 GB là 5,8%); ổ 60 GB của máy chủ thì báo từ lúc còn 6 GB.
 */
export const DISK_MIN_FREE_GB = 2;
export const DISK_MIN_FREE_PCT = 10;
export const DISK_PCT_ONLY_BELOW_GB = 10;
/** RAM còn dùng được dưới mức này thì báo (máy chủ 4 GB dùng chung cho web, MySQL và Zalo; 250 MB xấp xỉ 6%). */
export const MEM_MIN_AVAIL_MB = 250;
/** Web khởi động lại từ chừng này lần trong cửa sổ này thì coi là chạy lại liên tục. */
export const BOOT_LOOP_COUNT = 3;
export const BOOT_LOOP_WINDOW_MS = 10 * 60_000;
/** Lần cuối web còn sống cách lần chạy lại quá chừng này thì báo "máy chủ vừa ngừng một lúc". */
export const RESTART_GAP_MS = 5 * 60_000;
/** Tin "vừa chạy lại" chỉ còn ý nghĩa trong chừng này sau khi web chạy lại. */
export const RESTART_NOTICE_WINDOW_MS = 15 * 60_000;

export type AlertGroup = "credits" | "accounts" | "kie" | "system";

export const ALERT_GROUP_LABEL: Record<AlertGroup, string> = {
  credits: "Hạn mức AI",
  accounts: "Zalo cá nhân",
  kie: "Lỗi kie.ai",
  system: "Máy chủ",
};

export type AlertConfig = Pick<
  ZaloSettings,
  | "alertEnabled"
  | "alertUserIds"
  | "alertRepeatHours"
  | "alertCredits"
  | "alertCreditsBelow"
  | "alertAccounts"
  | "alertAccountGraceMin"
  | "alertKie"
  | "alertKieErrors"
  | "alertKieWindowMin"
  | "alertKieRatePct"
  | "alertSystem"
>;

export type AlertPolicy = {
  /** có vấn đề liên tục quá chừng này mới báo */
  graceMs: number;
  /** nhắc lại sau chừng này khi vẫn chưa hết; null = không nhắc */
  repeatMs: number | null;
  /** báo "đã ổn" khi hết vấn đề */
  recover: boolean;
};

export type AlertCheck = {
  key: string;
  group: AlertGroup;
  active: boolean;
  /** tiêu đề ngắn, ví dụ "Token kie.ai sắp hết" */
  title: string;
  /** tình hình hiện tại, có số liệu (máy chủ tự viết, không để AI viết) */
  detail: string;
  /** nên làm gì */
  advice: string;
  /** câu báo khi đã ổn */
  okText: string;
  policy: AlertPolicy;
};

export type AlertSlot = {
  group: AlertGroup;
  title: string;
  detail: string;
  /** lần đầu thấy vấn đề (liên tục từ đó tới giờ) */
  since: number;
  /** lúc báo lần đầu thành công; null = chưa báo được */
  alertedAt: number | null;
  /** lần gửi thành công gần nhất (báo hoặc nhắc) */
  sentAt: number | null;
  /** lần gửi hỏng gần nhất; xóa khi gửi được */
  failedAt: number | null;
  repeats: number;
};

export type AlertSlots = Record<string, AlertSlot>;
export type AlertAction = "alert" | "repeat" | "recovered";

const HOUR = 3600_000;
const MIN = 60_000;

const repeatMsOf = (cfg: Pick<AlertConfig, "alertRepeatHours">) => cfg.alertRepeatHours * HOUR;

/* ---------- Định dạng ---------- */

export function fmtNum(n: number): string {
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

export function fmtDuration(ms: number): string {
  const min = Math.max(0, Math.round(ms / MIN));
  if (min < 1) return "dưới 1 phút";
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h} giờ ${m} phút` : `${h} giờ`;
  const d = Math.floor(h / 24);
  const hh = h % 24;
  return hh ? `${d} ngày ${hh} giờ` : `${d} ngày`;
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const gb = (bytes: number) => fmtNum(Math.round((bytes / GB) * 10) / 10);
const mb = (bytes: number) => fmtNum(Math.round(bytes / MB));

/* ---------- Từng phép kiểm ---------- */

/** Token (credits) kie.ai. `balance` là số dư đọc được ngay lúc này. */
export function evaluateCredits(balance: number, cfg: AlertConfig): AlertCheck {
  const below = cfg.alertCreditsBelow;
  return {
    key: "credits",
    group: "credits",
    active: balance < below,
    title: balance <= 0 ? "Token kie.ai đã hết" : "Token kie.ai sắp hết",
    detail: `Số dư kie.ai còn ${fmtNum(balance)} token, thấp hơn mức cảnh báo ${fmtNum(below)} token.`,
    advice: "Nạp thêm token ở kie.ai. Hết hẳn thì mọi ảnh tạo ra đều báo lỗi hết token, và phải bấm Tạo lại sau khi nạp.",
    okText: `Số dư kie.ai đã lên ${fmtNum(balance)} token, trên mức cảnh báo ${fmtNum(below)} token.`,
    policy: { graceMs: 0, repeatMs: repeatMsOf(cfg), recover: true },
  };
}

/**
 * Tài khoản Claude (Anthropic) vừa báo hết tiền, chạm trần chi tiêu hoặc sai khóa và từ đó chưa gọi được lần nào (D207,
 * lib/ai/vendor.ts). Nằm chung nhóm với token kie.ai: cùng là chuyện "hết hạn mức ở nhà cung cấp AI", một công tắc.
 */
export function evaluateClaude(trouble: { code: number; error: string } | null, cfg: AlertConfig): AlertCheck {
  return {
    key: "claude",
    group: "credits",
    active: trouble !== null,
    title: trouble?.code === 401 ? "Khóa Claude (Anthropic) không dùng được" : "Claude (Anthropic) hết hạn mức",
    detail: trouble ? `Anthropic từ chối lượt gọi: ${trouble.error}` : "",
    advice:
      "Bot đang dùng bộ não dự phòng nếu đã đặt ở kie.ai, và bỏ qua bước Claude nhìn ảnh. Nạp tiền hoặc nâng trần chi tiêu ở trang của Anthropic (khóa sai thì đổi khóa), rồi bấm Kiểm tra hạn mức ở Kết nối > Claude (Anthropic). Chưa có dự phòng thì vào Trợ lý AI đổi bộ não chính sang kie.ai.",
    okText: "Claude (Anthropic) đã trả lời được trở lại.",
    policy: { graceMs: 0, repeatMs: repeatMsOf(cfg), recover: true },
  };
}

export type AccountRow = { id: string; name: string; status: string; lastError: string | null };

const ACCOUNT_STATUS_LABEL: Record<string, string> = {
  CONNECTED: "đang kết nối tốt",
  CONNECTING: "đang kết nối mãi không xong",
  DISCONNECTED: "đã bị ngắt kết nối",
  LOGGED_OUT: "đã bị đăng xuất hoặc phiên đăng nhập hết hạn",
};

/** Mỗi tài khoản Zalo cá nhân đang bật "tự kết nối" là một phép kiểm; tài khoản đã ngắt chủ động (tắt tự kết nối) không đưa vào. */
export function evaluateAccounts(rows: AccountRow[], cfg: AlertConfig): AlertCheck[] {
  return rows.map((a) => {
    const lost = a.status !== "CONNECTED";
    const cause = (a.lastError ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
    return {
      key: `account:${a.id}`,
      group: "accounts" as const,
      active: lost,
      title: `Zalo cá nhân "${a.name}" mất kết nối`,
      detail: `Tài khoản này ${ACCOUNT_STATUS_LABEL[a.status] ?? "không kết nối"}, nên tin khách nhắn vào số này và trợ lý trên số này đang không chạy.${cause ? ` Lý do: ${cause}` : ""}`,
      advice:
        a.status === "LOGGED_OUT"
          ? "Phải quét lại mã QR ở Kết nối > Zalo > Zalo cá nhân."
          : "Vào Kết nối > Zalo > Zalo cá nhân bấm Kết nối lại. Nếu tài khoản đang mở ở Zalo Web hoặc thiết bị khác thì đóng chỗ đó đi; vẫn không được thì quét lại QR.",
      okText: `Zalo cá nhân "${a.name}" đã kết nối lại.`,
      policy: { graceMs: cfg.alertAccountGraceMin * MIN, repeatMs: repeatMsOf(cfg), recover: true },
    };
  });
}

/**
 * Lỗi do phía kie.ai (hoặc khóa/token của ta ở kie.ai), khác với lỗi do dữ liệu của người dùng (logo bị từ chối vì nội dung, thiếu
 * ảnh chất liệu, prompt quá dài...) vốn không nói gì về sức khỏe của kie.ai. Lỗi tải ảnh kết quả (`result`) có thể do kho ảnh của ta nên không tính.
 */
const KIE_SIDE_CAUSES: ReadonlySet<FailureCauseKey> = new Set<FailureCauseKey>(["credits", "api_key", "queue", "timeout", "network", "rejected", "provider"]);

export type KieSample = {
  /** số ảnh ra kết quả tốt trong khoảng theo dõi */
  ok: number;
  /** câu lỗi của từng ảnh lỗi trong khoảng theo dõi */
  failedMessages: (string | null)[];
};

export function evaluateKieErrors(sample: KieSample, cfg: AlertConfig): AlertCheck {
  const causes = new Map<string, number>();
  let kieFailed = 0;
  for (const m of sample.failedMessages) {
    const c = classifyFailure(m);
    if (!KIE_SIDE_CAUSES.has(c.key)) continue;
    kieFailed++;
    causes.set(c.label, (causes.get(c.label) ?? 0) + 1);
  }
  const total = sample.ok + sample.failedMessages.length;
  const rate = total === 0 ? 0 : Math.round((kieFailed / total) * 100);
  const active = kieFailed >= cfg.alertKieErrors && rate >= cfg.alertKieRatePct;
  const top = [...causes.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([label, n]) => `${label}: ${n} ảnh`)
    .join("; ");
  return {
    key: "kie_errors",
    group: "kie",
    active,
    title: "kie.ai đang báo lỗi nhiều",
    detail: `Trong ${cfg.alertKieWindowMin} phút qua có ${kieFailed} trên ${total} ảnh lỗi do kie.ai (${rate}%, mức cảnh báo là từ ${cfg.alertKieErrors} ảnh và từ ${cfg.alertKieRatePct}%).${top ? ` Nguyên nhân hay gặp: ${top}.` : ""}`,
    advice: "Xem Hệ thống > Thống kê, mục ảnh lỗi theo nguyên nhân. Nếu kie.ai đang gặp sự cố thì chờ họ khắc phục rồi bấm Tạo lại cho các ảnh lỗi.",
    okText: `kie.ai đã ổn lại: trong ${cfg.alertKieWindowMin} phút qua chỉ còn ${kieFailed} trên ${total} ảnh lỗi do kie.ai (${rate}%).`,
    policy: { graceMs: 0, repeatMs: repeatMsOf(cfg), recover: true },
  };
}

export type SystemSample = {
  /** undefined = lần này không đo mục đó (giữ nguyên trạng thái cũ) */
  db?: { ok: boolean; error?: string };
  disk?: { freeBytes: number; totalBytes: number } | null;
  mem?: { availBytes: number; totalBytes: number; rssBytes: number } | null;
  storage?: { ok: boolean; error?: string };
  /** thời điểm các lần web khởi động gần đây (gồm lần này) */
  boots?: number[];
  /** web vừa chạy lại sau khi ngừng một lúc: lần cuối còn sống và lần chạy lại */
  restart?: { downAt: number; upAt: number } | null;
};

export function countRecentBoots(boots: number[], now: number): number {
  return boots.filter((t) => now - t <= BOOT_LOOP_WINDOW_MS).length;
}

const short = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 160);

export function evaluateSystem(s: SystemSample, now: number, fmt: (ms: number) => string): AlertCheck[] {
  const out: AlertCheck[] = [];
  const policy = (graceMin: number, repeatMs: number | null = 6 * HOUR): AlertPolicy => ({ graceMs: graceMin * MIN, repeatMs, recover: true });

  if (s.db) {
    out.push({
      key: "sys:db",
      group: "system",
      active: !s.db.ok,
      title: "Web không nối được cơ sở dữ liệu",
      detail: `Truy vấn kiểm tra cơ sở dữ liệu (MySQL) bị lỗi${s.db.error ? `: ${short(s.db.error)}` : ""}. Khi chưa nối được, mọi trang đều báo lỗi.`,
      advice: "Kiểm tra dịch vụ MySQL trên máy chủ còn chạy không (đầy ổ đĩa hay hết RAM là nguyên nhân hay gặp), rồi pm2 restart truongminh nếu cần.",
      okText: "Web đã nối lại được cơ sở dữ liệu.",
      policy: policy(2),
    });
  }

  if (s.storage) {
    out.push({
      key: "sys:storage",
      group: "system",
      active: !s.storage.ok,
      title: "Kho ảnh không phản hồi",
      detail: `Không truy cập được kho ảnh${s.storage.error ? `: ${short(s.storage.error)}` : ""}. Ảnh mới không lưu được và ảnh cũ có thể không hiện.`,
      advice: "Kiểm tra mạng của máy chủ và trạng thái Cloudflare R2; nếu dùng kho trên máy thì xem thư mục STORAGE_DIR còn ghi được không.",
      okText: "Kho ảnh đã phản hồi lại bình thường.",
      policy: policy(5),
    });
  }

  if (s.disk && s.disk.totalBytes > 0) {
    const freePct = (s.disk.freeBytes / s.disk.totalBytes) * 100;
    const freeGb = s.disk.freeBytes / GB;
    out.push({
      key: "sys:disk",
      group: "system",
      active: freeGb < DISK_MIN_FREE_GB || (freePct < DISK_MIN_FREE_PCT && freeGb < DISK_PCT_ONLY_BELOW_GB),
      title: "Ổ đĩa máy chủ sắp đầy",
      detail: `Ổ đĩa còn trống ${gb(s.disk.freeBytes)} GB trên tổng ${gb(s.disk.totalBytes)} GB (${fmtNum(Math.round(freePct * 10) / 10)}%); báo khi dưới ${DISK_MIN_FREE_GB} GB, hoặc dưới ${DISK_MIN_FREE_PCT}% mà cũng dưới ${DISK_PCT_ONLY_BELOW_GB} GB.`,
      advice: "Dọn nhật ký (pm2 flush), file tạm và các bản build cũ. Đầy ổ đĩa làm MySQL và web ngừng ghi được.",
      okText: `Ổ đĩa đã rộng lại: còn trống ${gb(s.disk.freeBytes)} GB (${fmtNum(Math.round(freePct * 10) / 10)}%).`,
      policy: policy(10),
    });
  }

  if (s.mem && s.mem.totalBytes > 0) {
    const availPct = (s.mem.availBytes / s.mem.totalBytes) * 100;
    const availMb = s.mem.availBytes / MB;
    out.push({
      key: "sys:mem",
      group: "system",
      active: availMb < MEM_MIN_AVAIL_MB,
      title: "Máy chủ sắp hết RAM",
      detail: `RAM còn dùng được ${mb(s.mem.availBytes)} MB trên tổng ${mb(s.mem.totalBytes)} MB (${fmtNum(Math.round(availPct * 10) / 10)}%); tiến trình web đang dùng ${mb(s.mem.rssBytes)} MB.`,
      advice: "Máy chủ dùng chung RAM cho web, MySQL và Zalo. Xem pm2 monit; nếu RAM của web phình to thì pm2 restart truongminh.",
      okText: `RAM đã rộng lại: còn dùng được ${mb(s.mem.availBytes)} MB.`,
      policy: policy(5),
    });
  }

  if (s.boots) {
    const n = countRecentBoots(s.boots, now);
    out.push({
      key: "sys:boots",
      group: "system",
      active: n >= BOOT_LOOP_COUNT,
      title: "Web đang khởi động lại liên tục",
      detail: `Web đã khởi động ${n} lần trong ${BOOT_LOOP_WINDOW_MS / MIN} phút qua (báo từ ${BOOT_LOOP_COUNT} lần). Thường do web gặp lỗi rồi tự chạy lại.`,
      advice: "Xem nhật ký lỗi: pm2 logs truongminh --lines 100.",
      okText: `Web đã chạy ổn định, không khởi động lại thêm trong ${BOOT_LOOP_WINDOW_MS / MIN} phút.`,
      policy: policy(0),
    });
  }

  if (s.restart !== undefined) {
    const r = s.restart;
    const active = !!r && now - r.upAt <= RESTART_NOTICE_WINDOW_MS;
    out.push({
      key: "sys:restart",
      group: "system",
      active,
      title: r ? `Máy chủ vừa chạy lại sau khi ngừng khoảng ${fmtDuration(r.upAt - r.downAt)}` : "Máy chủ vừa chạy lại",
      detail: r ? `Lần cuối web còn hoạt động là lúc ${fmt(r.downAt)}, web chạy lại lúc ${fmt(r.upAt)}. Trong lúc ngừng, khách nhắn vào Zalo và việc nền không được xử lý.` : "",
      advice: "Nếu bạn không chủ động khởi động lại, hãy xem máy chủ có bị tắt hoặc treo không: pm2 logs truongminh --lines 100.",
      okText: "",
      policy: { graceMs: 0, repeatMs: null, recover: false },
    });
  }

  return out;
}

/* ---------- Trạng thái và quyết định ---------- */

/**
 * Một bước cho một phép kiểm: trả về ngăn trạng thái mới và việc cần làm (báo, nhắc, báo ổn).
 * Với "recovered", `slot` trả về là ngăn CŨ (để lấy thời gian kéo dài); nơi gọi tự xóa ngăn sau khi gửi.
 */
export function stepSlot(slot: AlertSlot | undefined, check: AlertCheck, now: number): { slot: AlertSlot | null; action: AlertAction | null } {
  if (!check.active) {
    if (slot && slot.alertedAt !== null && check.policy.recover) return { slot, action: "recovered" };
    return { slot: null, action: null };
  }
  const base: AlertSlot = slot
    ? { ...slot, title: check.title, detail: check.detail }
    : { group: check.group, title: check.title, detail: check.detail, since: now, alertedAt: null, sentAt: null, failedAt: null, repeats: 0 };
  const retryOk = base.failedAt === null || now - base.failedAt >= ALERT_RETRY_MS;
  if (base.alertedAt === null) {
    return { slot: base, action: now - base.since >= check.policy.graceMs && retryOk ? "alert" : null };
  }
  const last = base.sentAt ?? base.alertedAt;
  const due = check.policy.repeatMs !== null && now - last >= check.policy.repeatMs && retryOk;
  return { slot: base, action: due ? "repeat" : null };
}

/** Ghi kết quả gửi vào ngăn: gửi được thì tính là đã báo/nhắc; gửi không được thì đánh dấu để thử lại sau ALERT_RETRY_MS. */
export function settleSlot(slot: AlertSlot, action: "alert" | "repeat", delivered: boolean, now: number): AlertSlot {
  if (!delivered) return { ...slot, failedAt: now };
  return { ...slot, failedAt: null, alertedAt: slot.alertedAt ?? now, sentAt: now, repeats: action === "repeat" ? slot.repeats + 1 : slot.repeats };
}

/* ---------- Câu chữ ---------- */

export type MessageCtx = { now: number; host: string; fmt: (ms: number) => string };

export function alertText(action: AlertAction, slot: AlertSlot, check: AlertCheck, ctx: MessageCtx): string {
  if (action === "recovered") {
    return [`[ĐÃ ỔN] ${slot.title}`, check.okText, `Sự cố kéo dài ${fmtDuration(ctx.now - slot.since)}.`].filter(Boolean).join("\n");
  }
  if (action === "repeat") {
    return [`[NHẮC LẠI] ${check.title}`, `Đã kéo dài ${fmtDuration(ctx.now - slot.since)} mà chưa hết.`, check.detail, check.advice].filter(Boolean).join("\n");
  }
  return [`[CẢNH BÁO] ${check.title}`, check.detail, check.advice, `Phát hiện lúc ${ctx.fmt(slot.since)} · máy chủ ${ctx.host}`].filter(Boolean).join("\n");
}

export function testAlertText(host: string): string {
  return `[THỬ] Đây là tin cảnh báo thử từ máy chủ ${host}.\nNếu bạn đọc được tin này thì các cảnh báo thật (token kie.ai, Zalo cá nhân mất kết nối, kie.ai lỗi nhiều, máy chủ có vấn đề) sẽ tới được bạn qua đúng đường này.`;
}

/* ---------- Đường gửi tới người nhận ---------- */

export type ContactRow = {
  chatId: string;
  accountId: string | null;
  accountName: string | null;
  accountStatus: string | null;
  /** bot của hội thoại: null = bot trong .env / bot mặc định */
  botId: string | null;
  botName: string | null;
  /** null khi botId có giá trị mà bot đã bị gỡ */
  botActive: boolean | null;
};

export type Channel = { chatId: string; via: string; usable: boolean; why: string | null };

/**
 * Các đường tới một người, theo thứ tự thử: bot trước (bot luôn nối sẵn, không phụ thuộc Zalo cá nhân nào), rồi Zalo cá nhân đang nối.
 * Đường không dùng được (bot tắt/đã gỡ, Zalo cá nhân đang mất kết nối) vẫn được trả về để báo lý do, nhưng nằm cuối và không được thử gửi.
 * Nhờ vậy Zalo cá nhân vừa mất kết nối không làm mất luôn tin báo chính nó mất kết nối: tin đi đường bot của cùng người đó.
 */
export function channelsOf(contacts: ContactRow[]): Channel[] {
  const bots: Channel[] = [];
  const accounts: Channel[] = [];
  for (const c of contacts) {
    if (c.accountId) {
      const usable = c.accountStatus === "CONNECTED";
      accounts.push({ chatId: c.chatId, via: `Zalo cá nhân ${c.accountName ?? ""}`.trim(), usable, why: usable ? null : "Zalo cá nhân này đang mất kết nối" });
    } else {
      const usable = c.botId === null ? true : c.botActive === true;
      bots.push({ chatId: c.chatId, via: `Bot ${c.botName ?? "trong .env"}`, usable, why: usable ? null : "bot này đã tắt hoặc đã bị gỡ" });
    }
  }
  const all = [...bots, ...accounts];
  return [...all.filter((x) => x.usable), ...all.filter((x) => !x.usable)];
}
