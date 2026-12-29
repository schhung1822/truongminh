import type { ZaloBotAccess } from "@/generated/prisma/enums";
import { cleanQuoted } from "./quote-ref";

/**
 * AI trong nhóm cũng ra lệnh được cho trợ lý chạy trên tài khoản Zalo cá nhân (D199). Phần thuần, có test.
 *
 * Trước đây (D166) chỉ nhân viên đã /ghepnoi mới ra lệnh được. Nay trong nhóm ĐÃ BẬT trợ lý, ai @tag tài khoản cũng là người ra lệnh:
 * - nhân viên đã ghép nối (và gắn tài khoản web): lệnh chạy dưới tài khoản và hạn mức của chính họ, như cũ;
 * - người chưa ghép nối (khách, quản lý, đồng nghiệp): lệnh chạy dưới tài khoản của NGƯỜI PHỤ TRÁCH nhóm, ở mức quyền quản trị viên
 *   chọn (Đầy đủ / Chỉ tra cứu / Không nhận), và có hạn mức tạo ảnh riêng theo ngày cho mỗi nhóm.
 *
 * Để nhiều người cùng ra lệnh mà trợ lý không loạn, cả nhóm dùng CHUNG MỘT MẠCH VIỆC (khóa GROUP_THREAD_KEY): người sau nói tiếp
 * được việc của người trước, và mỗi lời trong mạch ghi tên người nói.
 */

/** Khóa `staffId` của mạch việc chung trong bảng zalo_assistant_threads (thay cho mã hội thoại của từng nhân viên). */
export const GROUP_THREAD_KEY = "group";

/** Hạn mức mặc định: số lượt tạo ảnh mỗi ngày, mỗi nhóm, cho người chưa ghép nối. */
export const DEFAULT_GUEST_DAILY_IMAGES = 30;
export const GUEST_DAILY_IMAGES_MAX = 2000;

/** Cùng một việc tạo ảnh do người KHÁC vừa ra lệnh trong khoảng này thì trợ lý hỏi lại thay vì làm trùng. */
export const DUPLICATE_WINDOW_MS = 10 * 60_000;
/** Người đã ra lệnh trong khoảng này được coi là đang cùng làm việc trong mạch (ảnh họ gửi dùng được cho lệnh của người khác). */
export const PEOPLE_ACTIVE_MS = 2 * 60 * 60_000;
const PEOPLE_MAX = 8;

const NAME_MAX = 40;
export const UNKNOWN_SPEAKER = "Một người trong nhóm";

/**
 * Tên người nói để ghi vào mạch việc và lời dặn. Tên Zalo do người dùng tự đặt nên được làm sạch như mọi dữ liệu từ nhóm: một
 * dòng, bỏ ngoặc và dấu hai chấm (không giả được dòng "Tên: lệnh" hay khối JSON), cắt ngắn.
 */
export function speakerName(raw: string | null | undefined): string {
  const clean = cleanQuoted(raw ?? "", NAME_MAX * 2)
    .replace(/[:[\]"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  return clean || UNKNOWN_SPEAKER;
}

export type CommanderDecision =
  /** không phải lệnh: im lặng */
  | { kind: "ignore"; why: string }
  /** nhân viên đã ghép nối: đi đường cũ (kể cả khi tài khoản web bị khóa, lúc đó đường cũ tự nói lý do) */
  | { kind: "staff" }
  /** người chưa ghép nối: chạy dưới tài khoản người phụ trách nhóm */
  | { kind: "guest" };

/**
 * Người vừa @tag tài khoản trong một nhóm đã bật là ai. `sender` = hội thoại riêng của họ với chính tài khoản này (có khi họ từng
 * /ghepnoi); phần lớn người trong nhóm không có dòng nào.
 */
export function decideCommander(input: {
  sender: { blocked: boolean; staff: boolean; hasUser: boolean } | null;
  /** người gửi là một tài khoản Zalo khác của chính xưởng (cũng chạy trợ lý): không bao giờ nghe lệnh của nhau */
  ownAccount: boolean;
  guestAccess: ZaloBotAccess;
  /** đã tìm được tài khoản web chịu trách nhiệm cho lệnh của người chưa ghép nối */
  hasResponsible: boolean;
}): CommanderDecision {
  if (input.ownAccount) return { kind: "ignore", why: "tài khoản Zalo khác của xưởng" };
  if (input.sender?.blocked) return { kind: "ignore", why: "người bị chặn" };
  if (input.sender?.staff && input.sender.hasUser) return { kind: "staff" };
  if (input.guestAccess === "NONE") {
    // đã ghép nối nhưng chưa gắn tài khoản web: đường cũ nhắc họ cách gắn
    return input.sender?.staff ? { kind: "staff" } : { kind: "ignore", why: "chỉ nhận lệnh của nhân viên đã ghép nối" };
  }
  if (!input.hasResponsible) return { kind: "ignore", why: "nhóm chưa có người phụ trách còn hoạt động" };
  return { kind: "guest" };
}

/* ---------- Những người đang cùng ra lệnh trong mạch ---------- */

/** u = mã Zalo, n = tên đã làm sạch, at = lần ra lệnh gần nhất. */
export type ThreadPerson = { u: string; n: string; at: number };

export function readPeople(raw: unknown): ThreadPerson[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is ThreadPerson => !!p && typeof p === "object" && typeof (p as ThreadPerson).u === "string" && typeof (p as ThreadPerson).n === "string" && Number.isFinite((p as ThreadPerson).at))
    .slice(-PEOPLE_MAX);
}

/** Ghi nhận một người vừa ra lệnh; người lâu không ra lệnh bị bỏ khỏi danh sách. */
export function notePerson(people: readonly ThreadPerson[], who: { uid: string; name: string }, now: number): ThreadPerson[] {
  const kept = people.filter((p) => p.u !== who.uid && now - p.at <= PEOPLE_ACTIVE_MS);
  return [...kept, { u: who.uid, n: who.name, at: now }].slice(-PEOPLE_MAX);
}

/** Mã Zalo của những người KHÁC đang cùng ra lệnh trong mạch (không gồm `askerUid`). */
export function coCommanders(people: readonly ThreadPerson[], askerUid: string, now: number): string[] {
  return people.filter((p) => p.u !== askerUid && now - p.at <= PEOPLE_ACTIVE_MS).map((p) => p.u);
}

/* ---------- Chống làm trùng một việc ---------- */

export type LastRun = { fp: string; at: number; u: string; n: string };

export function readLastRun(raw: unknown): LastRun | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<LastRun>;
  return typeof o.fp === "string" && typeof o.u === "string" && typeof o.n === "string" && Number.isFinite(o.at) ? { fp: o.fp, at: o.at as number, u: o.u, n: o.n } : null;
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Dấu vân tay của một việc đã chốt đủ tham số: hai việc y hệt nhau (không kể thứ tự khóa) thì cùng dấu. */
export function planFingerprint(exec: unknown): string {
  const s = stable(exec);
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = ((h1 << 5) + h1 + c) | 0;
    h2 = ((h2 << 5) + h2 + (c ^ 0x5f)) | 0;
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}:${s.length}`;
}

/**
 * Việc vừa lập có trùng việc người KHÁC vừa ra lệnh không. Cùng một người nhắc lại thì không tính (họ chủ động xin thêm một lượt,
 * và D174 đã quyết nhận việc là làm luôn).
 */
export function duplicateOf(last: LastRun | null | undefined, fp: string, askerUid: string, now: number): LastRun | null {
  if (!last || last.fp !== fp || last.u === askerUid) return null;
  return now - last.at >= 0 && now - last.at <= DUPLICATE_WINDOW_MS ? last : null;
}

/** Câu hỏi lại khi việc trùng với việc người khác vừa giao. */
export function duplicateQuestion(summary: string, last: LastRun, now: number): string {
  const mins = Math.max(1, Math.round((now - last.at) / 60_000));
  return `${summary}\nViệc này em vừa nhận của ${last.n} cách đây ${mins} phút rồi ạ, ảnh em gửi vào nhóm ngay khi xong. Anh/chị nhắn "ok" nếu vẫn muốn em làm thêm một lượt nữa.`;
}

/* ---------- Hạn mức tạo ảnh của người chưa ghép nối ---------- */

/** Lỗi tiếng Việt nếu nhóm không còn đủ lượt cho người chưa ghép nối; null = còn đủ. */
export function guestQuotaError(limit: number, used: number, needed: number): string | null {
  if (limit <= 0) return "Nhóm này chưa mở việc tạo ảnh cho người chưa ghép nối với em. Anh/chị nhờ nhân viên của xưởng tag em giúp ạ.";
  // việc không tốn lượt (ảnh ghép đúng cỡ từ ảnh decal, D225) thì hết lượt vẫn làm được
  if (needed <= 0 || used + needed <= limit) return null;
  const left = Math.max(0, limit - used);
  return `Hôm nay nhóm này đã dùng ${used}/${limit} lượt tạo ảnh dành cho người chưa ghép nối với em, việc này cần ${needed} lượt${left > 0 ? ` (còn ${left})` : ""}. Nhân viên đã ghép nối vẫn ra lệnh được, hoặc anh/chị chờ sang ngày mai ạ.`;
}
