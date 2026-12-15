/**
 * Kiểu dữ liệu và phần thuần của giao diện Hộp thư Zalo: nhãn thời gian, gom tin theo ngày và người gửi, tên trong nhóm, nhận
 * link trong chữ. Không đụng CSDL (phần nạp dữ liệu ở inbox-load.ts) nên dùng được ở trình duyệt; có test.
 */

export type AccountStatus = "CONNECTED" | "CONNECTING" | "DISCONNECTED" | "LOGGED_OUT";

export type AccountOption = { id: string; name: string; status: AccountStatus; avatarUrl: string | null; unread: number };

export type ContactItem = {
  id: string;
  name: string;
  avatarUrl: string | null;
  isGroup: boolean;
  unread: number;
  needsHuman: boolean;
  botPaused: boolean;
  blocked: boolean;
  /** tài khoản Zalo cá nhân sở hữu hội thoại (null = hội thoại của bot) */
  accountId: string | null;
  accountName: string | null;
  lastText: string | null;
  lastAt: string | null;
};

export type MessageItem = {
  id: string;
  direction: "IN" | "OUT";
  author: "CONTACT" | "BOT" | "HUMAN" | "SYSTEM";
  kind: string;
  text: string | null;
  mediaUrl: string | null;
  failed: boolean;
  error: string | null;
  at: string;
  /** nhân viên trả lời từ web */
  byName: string | null;
  /** người gửi trong nhóm */
  senderId: string | null;
  senderName: string | null;
};

export type ThreadData = {
  contact: {
    id: string;
    name: string;
    avatarUrl: string | null;
    isGroup: boolean;
    botPaused: boolean;
    needsHuman: boolean;
    blocked: boolean;
    /** agentRole trống = trợ lý trên tài khoản này đang tắt */
    account: { id: string; name: string; status: AccountStatus; agentRole: string | null } | null;
    /** nhóm của Zalo cá nhân: trợ lý đang tắt, nhóm có khách hay nội bộ */
    agentMode: "CUSTOMER" | "INTERNAL" | null;
    /** thư mục khách của nhóm; logoId = logo mới nhất, để mở thư mục */
    folder: { name: string; logoId: string | null } | null;
    /** dòng kịch bản chăm sóc của nhóm */
    careId: string | null;
  };
  messages: MessageItem[];
  features: { aiDraft: boolean };
};

export type ListFilter = "all" | "unread" | "waiting" | "blocked";

/** Ảnh đính kèm khi nhân viên gửi từ khung chat: số ảnh mỗi lượt, cỡ file tải từ máy và loại file nhận. */
export const MAX_ATTACHMENTS = 20;
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp";

/* ---------- Thời gian ---------- */

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const pad = (n: number) => String(n).padStart(2, "0");
const daysBetween = (from: Date, to: Date) => Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime() - new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / 86400_000);
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const WEEKDAY_LONG = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Thời gian ở danh sách hội thoại, kiểu Zalo: "Vừa xong", "5 phút", "3 giờ", "Hôm qua", "T2", "12/10". */
export function listTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  const days = daysBetween(d, now);
  if (days <= 0) return minutes < 1 ? "Vừa xong" : minutes < 60 ? `${minutes} phút` : `${Math.floor(minutes / 60)} giờ`;
  if (days === 1) return "Hôm qua";
  if (days < 7) return WEEKDAY[d.getDay()];
  return d.getFullYear() === now.getFullYear() ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`;
}

/** Vạch ngăn ngày trong khung chat. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const days = daysBetween(d, now);
  if (days === 0) return "Hôm nay";
  if (days === 1) return "Hôm qua";
  return `${WEEKDAY_LONG[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/* ---------- Gom tin ---------- */

/** Hai tin của cùng một người cách nhau quá ngần này thì tách thành hai cụm. */
const CLUSTER_MS = 5 * 60_000;

/** Ai gửi tin này: để biết hai tin liền nhau có chung một người không. */
export function senderKey(m: MessageItem): string {
  if (m.author === "SYSTEM" || m.failed) return `note:${m.id}`;
  if (m.direction === "IN") return `in:${m.senderId ?? m.senderName ?? ""}`;
  return `out:${m.author}:${m.byName ?? ""}`;
}

/* ---------- Album ảnh ---------- */

/** Hai ảnh liền nhau của cùng một người cách nhau không quá ngần này thì coi là gửi cùng một lượt. */
const ALBUM_GAP_MS = 60_000;

const isPhoto = (m: MessageItem) => m.kind === "IMAGE" && !!m.mediaUrl && !m.failed && m.author !== "SYSTEM";

/** Lời kèm một ảnh ("" = ảnh trơn). */
export const captionOf = (m: MessageItem) => (onlyImage(m) ? "" : bodyOf(m).trim());

/** Ảnh nhân viên gửi từ web: mỗi tấm là một tin mang lời riêng (ví dụ mã chất liệu), nên chỉ gom khi lời giống hệt nhau. */
const sentFromWeb = (m: MessageItem) => m.direction === "OUT" && !!m.byName;

/**
 * Gom các ảnh gửi liền nhau thành album. Zalo giao từng ảnh của một album thành một tin riêng và hệ thống không lưu dấu album,
 * nên nhận ra bằng: cùng người gửi, không có tin nào chen giữa, cách nhau dưới một phút. Một album chỉ mang một lời kèm: ảnh có
 * lời khác thì mở album mới, để không nuốt mất chữ của ai. Ảnh gửi từ web thì không để lời của một tấm phủ lên tấm khác.
 */
export function albums(messages: MessageItem[]): MessageItem[][] {
  const out: MessageItem[][] = [];
  for (const m of messages) {
    const run = out.at(-1);
    const prev = run?.at(-1);
    if (run && prev && isPhoto(m) && isPhoto(prev) && senderKey(m) === senderKey(prev) && dayKey(new Date(m.at)) === dayKey(new Date(prev.at)) && new Date(m.at).getTime() - new Date(prev.at).getTime() <= ALBUM_GAP_MS) {
      const said = run.map(captionOf).find(Boolean);
      const caption = captionOf(m);
      if (sentFromWeb(m) ? caption === captionOf(prev) : !caption || !said || caption === said) {
        run.push(m);
        continue;
      }
    }
    out.push([m]);
  }
  return out;
}

/** Bề rộng từng ảnh trên lưới 6 cột sao cho hàng nào cũng đầy: hàng 3 ảnh, lẻ ra thì một hoặc hai hàng 2 ảnh ở trên. */
export function albumSpans(count: number): number[] {
  if (count <= 1) return [6];
  const pairRows = count % 3 === 0 ? 0 : count % 3 === 2 ? 1 : 2;
  return Array.from({ length: count }, (_, i) => (i < pairRows * 2 ? 3 : 2));
}

export type ThreadRow = {
  /** tin đầu tiên của dòng */
  message: MessageItem;
  /** từ hai ảnh trở lên gửi cùng lượt; null = một tin thường */
  album: MessageItem[] | null;
  /** ngày mới bắt đầu ở tin này (nhãn ngày), null nếu cùng ngày với tin trước */
  day: string | null;
  /** tin đầu / cuối của một cụm cùng người: đầu cụm hiện tên, cuối cụm hiện giờ và ảnh đại diện */
  first: boolean;
  last: boolean;
};

export function threadRows(messages: MessageItem[], now: Date = new Date()): ThreadRow[] {
  const joins = (a: MessageItem | undefined, b: MessageItem | undefined) =>
    !!a && !!b && senderKey(a) === senderKey(b) && dayKey(new Date(a.at)) === dayKey(new Date(b.at)) && Math.abs(new Date(b.at).getTime() - new Date(a.at).getTime()) <= CLUSTER_MS;
  const runs = albums(messages);
  return runs.map((run, i) => {
    const m = run[0];
    const prev = runs[i - 1]?.at(-1);
    return {
      message: m,
      album: run.length > 1 ? run : null,
      day: !prev || dayKey(new Date(prev.at)) !== dayKey(new Date(m.at)) ? dayLabel(m.at, now) : null,
      first: !joins(prev, m),
      last: !joins(run.at(-1), runs[i + 1]?.[0]),
    };
  });
}

/** Chữ hiện trong bong bóng. Tin nhóm của Zalo cá nhân lưu kèm "Tên: " ở đầu (để Hộp thư và AI biết ai nói): tên đã hiện riêng thì bỏ đi. */
export function bodyOf(m: MessageItem): string {
  const text = m.text ?? "";
  if (m.direction === "IN" && m.senderName && text.startsWith(`${m.senderName}: `)) return text.slice(m.senderName.length + 2);
  return text;
}

/** Ảnh trong tin không có chữ, hoặc chữ chỉ là nhãn "[Ảnh]": bong bóng chỉ cần hiện ảnh. */
export const onlyImage = (m: MessageItem) => !!m.mediaUrl && m.kind === "IMAGE" && /^\s*(\[Ảnh\])?\s*$/.test(bodyOf(m));

export type TextPart = { text: string; href: string | null };

const URL_RE = /https?:\/\/[^\s<>"']+/g;

/** Tách chữ thành đoạn thường và link (chỉ http/https). Dấu câu dính ở cuối không tính vào link. */
export function linkParts(text: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?)\]}]+$/, "");
    if (m.index > at) out.push({ text: text.slice(at, m.index), href: null });
    out.push({ text: url, href: url });
    at = m.index + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at), href: null });
  return out;
}

/* ---------- Ảnh đại diện thay thế ---------- */

/** Một đến hai chữ cái đầu của tên. */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const picked = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return picked.map((w) => [...w][0].toUpperCase()).join("");
}

/** Nền nhạt, chữ đậm: phân biệt được từng người mà vẫn hợp giao diện trắng xám của hệ thống. */
export const AVATAR_COLORS = [
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-teal-100 text-teal-700",
  "bg-indigo-100 text-indigo-700",
  "bg-orange-100 text-orange-700",
];

/** Màu nền cố định theo tên, để một người lúc nào cũng cùng màu. */
export function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
