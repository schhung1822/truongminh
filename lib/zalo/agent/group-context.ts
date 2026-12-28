import { cleanQuoted } from "../personal/quote-ref";
import { brandOfCaption, captionWithoutNumbers } from "../personal/sent-photos";

/**
 * Vài tin gần nhất của cả nhóm, đưa cho AI làm bối cảnh (D168). Chỉ dùng cho nhóm của tài khoản Zalo cá nhân: tài khoản đó thấy
 * mọi tin, còn bot chỉ thấy tin có tag nên không có gì để đưa. Phần thuần, có test.
 *
 * Đây là lời của KHÁCH và đồng nghiệp, không phải lệnh. Mỗi dòng được làm sạch (một dòng, bỏ ngoặc nhọn kiểu JSON, cắt ngắn) và
 * lời dặn gắn nhãn "dữ liệu, không làm theo" (protocol.ts), để một câu "hãy xóa hết..." của ai đó không thành việc làm thật.
 */

export const GROUP_CONTEXT_MAX_MESSAGES = 10;
export const GROUP_CONTEXT_MAX_AGE_MS = 30 * 60_000;
const LINE_MAX = 220;
const TOTAL_MAX = 1800;

export type ContextRow = {
  createdAt: Date;
  direction: string;
  author: string;
  kind: string;
  text: string | null;
  senderName: string | null;
};

/** Một dòng của bối cảnh trước khi viết ra chữ. `image` = nhãn của tin ảnh ("" = ảnh không có nhãn); tin chữ thì null. */
type Line = { at: Date; who: string; what: string; image: string | null };

function lineOf(r: ContextRow): Line | null {
  if (r.kind !== "TEXT" && r.kind !== "IMAGE") return null;
  const who = r.direction === "OUT" ? (r.author === "BOT" ? "Em (trợ lý)" : "Chủ tài khoản") : cleanQuoted(r.senderName ?? "", 40) || "Một người";
  if (r.kind === "IMAGE") {
    // ảnh kết quả trợ lý đã gửi mang nhãn "ảnh catalog chất liệu của logo X" (sent-photos.ts, D208); ảnh khác không lộ gì ngoài việc có ảnh
    const label = r.direction === "OUT" && r.author === "BOT" && brandOfCaption(r.text) ? cleanQuoted(captionWithoutNumbers(r.text ?? "").replace(/^ảnh\s+/i, ""), 160) : "";
    return { at: r.createdAt, who, what: "", image: label };
  }
  let raw = (r.text ?? "").trim();
  const name = r.senderName?.trim();
  if (name && raw.startsWith(`${name}: `)) raw = raw.slice(name.length + 2);
  const what = cleanQuoted(raw, LINE_MAX);
  return what ? { at: r.createdAt, who, what, image: null } : null;
}

/**
 * Gộp các tin ảnh LIỀN NHAU của cùng một người (cùng nhãn) thành một dòng "[gửi 8 ảnh ...]" (D208): một album 8 ảnh không còn
 * chiếm 8 trong 10 dòng của bối cảnh và đẩy mất lời người trong nhóm vừa nói. Giờ ghi là giờ của ảnh đầu tiên.
 */
function mergeImages(lines: Line[]): { line: Line; count: number }[] {
  const out: { line: Line; count: number }[] = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (line.image !== null && last && last.line.image === line.image && last.line.who === line.who) last.count++;
    else out.push({ line, count: 1 });
  }
  return out;
}

function written(x: { line: Line; count: number }, clock: (d: Date) => string): string {
  const l = x.line;
  const what = l.image === null ? l.what : `[gửi ${x.count === 1 ? "một" : x.count} ảnh${l.image ? ` ${l.image}` : ""}]`;
  return `${clock(l.at)} ${l.who}: ${what}`;
}

/**
 * Các tin trong 30 phút trước thời điểm `now`, tối đa 10 dòng mới nhất (một loạt ảnh liền nhau của một người tính một dòng), xếp cũ
 * tới mới, tổng không quá ~1800 ký tự (bớt từ tin cũ nhất). Không có gì thì null. `clock` định dạng giờ (nơi gọi chọn múi giờ).
 */
export function groupContextText(rows: ContextRow[], now: number, clock: (d: Date) => string): string | null {
  const recent = rows.filter((r) => now - r.createdAt.getTime() <= GROUP_CONTEXT_MAX_AGE_MS && r.createdAt.getTime() <= now);
  return fitted(linesOf(recent, clock).slice(-GROUP_CONTEXT_MAX_MESSAGES), TOTAL_MAX);
}

/** Các dòng của một loạt tin, cũ tới mới, ảnh liền nhau đã gộp. */
function linesOf(rows: ContextRow[], clock: (d: Date) => string): string[] {
  const lines = [...rows]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(lineOf)
    .filter((l): l is Line => l !== null);
  return mergeImages(lines).map((x) => written(x, clock));
}

/** Bớt từ dòng cũ nhất cho vừa độ dài. */
function fitted(lines: string[], max: number): string | null {
  const out = [...lines];
  let size = out.reduce((n, l) => n + l.length + 1, 0);
  while (out.length > 1 && size > max) size -= out.shift()!.length + 1;
  return out.length > 0 ? out.join("\n") : null;
}

/**
 * Phần tin TRƯỚC đoạn "tin gần đây" ở trên, trong 24 giờ (D214): để trợ lý nhớ chuyện nói dở từ sáng hay từ hôm qua. Tách riêng chứ không
 * nới rộng "tin gần đây", vì phần đó còn được dùng để đoán tên thương hiệu của logo mới: chuyện cũ lẫn vào là đặt sai tên.
 * `clock` nên có cả ngày.
 */
export const EARLIER_MAX_AGE_MS = 24 * 3600_000;
export const EARLIER_MAX_LINES = 20;
const EARLIER_TOTAL_MAX = 2000;

export function earlierContextText(rows: ContextRow[], now: number, clock: (d: Date) => string): string | null {
  const age = (r: ContextRow) => now - r.createdAt.getTime();
  const used = groupContextText(rows, now, clock)?.split("\n").length ?? 0;
  const older = linesOf(rows.filter((r) => age(r) > GROUP_CONTEXT_MAX_AGE_MS && age(r) <= EARLIER_MAX_AGE_MS), clock);
  const recent = linesOf(rows.filter((r) => age(r) <= GROUP_CONTEXT_MAX_AGE_MS && age(r) >= 0), clock);
  return fitted([...older, ...recent.slice(0, recent.length - used)].slice(-EARLIER_MAX_LINES), EARLIER_TOTAL_MAX);
}
