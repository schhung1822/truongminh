import { cleanQuoted } from "../personal/quote-ref";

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

function lineOf(r: ContextRow, clock: (d: Date) => string): string | null {
  if (r.kind !== "TEXT" && r.kind !== "IMAGE") return null;
  const who = r.direction === "OUT" ? (r.author === "BOT" ? "Em (trợ lý)" : "Chủ tài khoản") : cleanQuoted(r.senderName ?? "", 40) || "Một người";
  let what: string;
  if (r.kind === "IMAGE") {
    what = "[gửi một ảnh]";
  } else {
    let raw = (r.text ?? "").trim();
    const name = r.senderName?.trim();
    if (name && raw.startsWith(`${name}: `)) raw = raw.slice(name.length + 2);
    what = cleanQuoted(raw, LINE_MAX);
    if (!what) return null;
  }
  return `${clock(r.createdAt)} ${who}: ${what}`;
}

/**
 * Các tin trong 30 phút trước thời điểm `now`, tối đa 10 tin mới nhất, xếp cũ tới mới, tổng không quá ~1800 ký tự (bớt từ tin
 * cũ nhất). Không có gì thì null. `clock` định dạng giờ (nơi gọi chọn múi giờ).
 */
export function groupContextText(rows: ContextRow[], now: number, clock: (d: Date) => string): string | null {
  const lines = rows
    .filter((r) => now - r.createdAt.getTime() <= GROUP_CONTEXT_MAX_AGE_MS && r.createdAt.getTime() <= now)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((r) => lineOf(r, clock))
    .filter((l): l is string => l !== null)
    .slice(-GROUP_CONTEXT_MAX_MESSAGES);
  let size = lines.reduce((n, l) => n + l.length + 1, 0);
  while (lines.length > 1 && size > TOTAL_MAX) size -= lines.shift()!.length + 1;
  return lines.length > 0 ? lines.join("\n") : null;
}
