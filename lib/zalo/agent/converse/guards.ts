/**
 * Chốt chặn câu trả lời của chế độ TRÒ CHUYỆN (docs/DECISIONS.md D215), phần thuần, có test. AI được nói tự do, nên trước khi gửi máy
 * chủ soát ba điều mà nói sai là gây hại thật:
 *  - nêu một số tiền không có trong dữ liệu nào nó được đọc (giá tự nghĩ, hoặc tự nhân ra);
 *  - bảo "em đang làm", "em nhớ rồi" trong khi chưa gọi công cụ nào, hoặc hứa suông "để em kiểm tra";
 *  - viết lệnh bằng chữ thay vì gọi công cụ.
 * Sai thì nhắc AI viết lại; nơi gọi quyết định làm gì khi nhắc rồi mà vẫn sai.
 */
import { fold } from "../../text";
import { skipsTools } from "../protocol";

/* ---------- Số tiền ---------- */

const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d+)?`;
const UNIT = String.raw`đồng|vnđ|vnd|đ|nghìn|ngàn|k|triệu|tr|tỷ|tỉ`;
/** một số đứng trước đơn vị tiền, hoặc trước "/cái" */
const MONEY = new RegExp(String.raw`(?<![\p{L}\d.,-])(${NUM})\s*(?:(${UNIT})(?![\p{L}])(\d)?|(?=\/\s*(?:cái|chiếc|con|tem|mẫu)(?!\p{L})))`, "giu");
const ANY_NUMBER = new RegExp(String.raw`(?<![\p{L}\d.,])(${NUM})(?:\s*(${UNIT})(?!\p{L})(\d)?)?`, "giu");

/** Các cách đọc một chữ số: "4.082" là bốn nghìn lẻ (dấu chấm ngăn nghìn), "4,1" là số lẻ; "4.082" trong dữ liệu JSON cũng có thể là số lẻ. */
function readings(raw: string): number[] {
  const grouped = /^\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?$/.test(raw);
  const out = new Set<number>();
  if (grouped) {
    const tail = /[.,](\d{1,2})$/.exec(raw);
    const head = tail ? raw.slice(0, tail.index) : raw;
    out.add(Number(head.replace(/[.,]/g, "")) + (tail ? Number(`0.${tail[1]}`) : 0));
    if (/^\d{1,3}[.,]\d{3}$/.test(raw)) out.add(Number(raw.replace(",", ".")));
  } else out.add(Number(raw.replace(",", ".")));
  return [...out].filter((n) => Number.isFinite(n));
}

function scale(unit: string | undefined): number {
  const u = (unit ?? "").toLowerCase();
  if (u === "k" || u === "nghìn" || u === "ngàn") return 1e3;
  if (u === "tr" || u === "triệu") return 1e6;
  if (u === "tỷ" || u === "tỉ") return 1e9;
  return 1;
}

/** "4tr5" = bốn triệu rưỡi: chữ số ngay sau đơn vị là phần mười của đơn vị đó. */
const amounts = (raw: string, unit: string | undefined, tenth: string | undefined): number[] => readings(raw).map((n) => (n + (tenth ? Number(tenth) / 10 : 0)) * scale(unit));

/** Mọi con số có trong dữ liệu AI được đọc. */
function knownNumbers(sources: readonly string[]): number[] {
  const out = new Set<number>();
  for (const s of sources) {
    for (const m of s.matchAll(ANY_NUMBER)) for (const n of amounts(m[1], m[2], m[3])) if (n > 0) out.add(n);
  }
  return [...out];
}

/** Làm tròn khi nói thì vẫn là đúng số đó: "4.100 đ" cho 4.082 đ; nói gọn theo nghìn, triệu ("tầm 2 triệu" cho 2.041.000 đ) được lệch hơn một chút. */
const rounding = (value: number, unit: string | undefined) => (value >= 1000 && scale(unit) > 1 ? 0.04 : 0.02);

/**
 * Các số tiền trong câu trả lời KHÔNG khớp con số nào trong `sources` (bản tóm tắt hội thoại và kết quả công cụ của lượt này), chép
 * đúng như AI viết. Rỗng = mọi số tiền đều có nguồn.
 */
export function unsourcedMoney(answer: string, sources: readonly string[]): string[] {
  const found = [...answer.matchAll(MONEY)];
  if (found.length === 0) return [];
  const known = knownNumbers(sources);
  const bad = found.filter((m) => {
    const said = amounts(m[1], m[2], m[3]).filter((n) => n > 0);
    // "0 đ", hoặc số không đọc được: không phải một mức giá
    return said.length > 0 && !said.some((v) => known.some((k) => Math.abs(k - v) <= v * rounding(v, m[2])));
  });
  return [...new Set(bad.map((m) => m[0].trim()))];
}

/* ---------- Nói đã làm mà chưa làm ---------- */

const DOING = /\bem (dang|bat dau|tien hanh|vua) (lam|tao|ve|gui|luu|tinh|thiet ke|gan|xep|len)\b/;
const RIGHT_AWAY = /\bem (se |xin )?(lam|tao|ve|gui|luu|tinh|bao gia|thiet ke|gan|len)\b.{0,60}\b(ngay|lien|luon)\b/;
const NOTED = /\bem (da |xin )?(ghi nho|nho|luu|ghi lai|ghi)( lai)? (roi|xong|nhe|a)\b|\bem da (ghi nho|luu|ghi lai)\b/;
/** câu có điều kiện hoặc nói về việc cũ thì không phải lời hứa của lượt này */
const NOT_NOW = /\b(neu|khi nao|khi anh|khi chi|sau khi|gui em|gui giup|cho em xin|hom qua|hom truoc|hom kia|tuan truoc|lan truoc|luc nay|luc \d|ngay \d)\b/;

/** AI nói là đang làm hoặc đã làm một việc trong khi lượt này chưa có công cụ nào chạy. */
export function claimsWork(answer: string): boolean {
  if (skipsTools(answer)) return true;
  return answer.split(/[\n.!?…]+/).some((s) => {
    const t = fold(s).replace(/\s+/g, " ").trim();
    return !!t && !NOT_NOW.test(t) && (DOING.test(t) || RIGHT_AWAY.test(t) || NOTED.test(t));
  });
}

/** AI viết lệnh bằng chữ (kiểu quy ước cũ) thay vì gọi công cụ. */
export const looksLikeCommand = (answer: string): boolean => /^\s*(```\w*\s*)?\{[\s\S]*"(lenh|args|say|tool|name)"\s*:/.test(answer);

/* ---------- Lời nhắc ---------- */

export type ConverseFault = "price" | "claim" | "format";

/** Soát một câu trả lời. `usedTool` = lượt này đã có công cụ nào chạy chưa. null = gửi được. */
export function converseFault(answer: string, sources: readonly string[], usedTool: boolean): { kind: ConverseFault; detail: string } | null {
  if (looksLikeCommand(answer)) return { kind: "format", detail: answer.slice(0, 300) };
  const money = unsourcedMoney(answer, sources);
  if (money.length > 0) return { kind: "price", detail: money.join(", ") };
  if (!usedTool && claimsWork(answer)) return { kind: "claim", detail: answer.slice(0, 300) };
  return null;
}

/** Tin của hệ thống nhắc AI viết lại. Câu vừa rồi CHƯA được gửi cho ai. */
export function nudgeText(f: { kind: ConverseFault; detail: string }): string {
  const head = "[HỆ THỐNG] Câu vừa rồi chưa được gửi đi.";
  if (f.kind === "price")
    return `${head} Nó có số tiền không lấy từ dữ liệu nào trong lượt này: ${f.detail}. Giá của xưởng thì gọi tinh_gia (đủ kích thước là gọi được), hoặc hỏi họ thứ còn thiếu; không tự nhân, tự ước lượng. Nếu đó không phải giá của xưởng thì viết lại và nói rõ là em ước chừng.`;
  if (f.kind === "claim")
    return `${head} Nó nói là em đang làm hoặc đã làm một việc, nhưng lượt này chưa có công cụ nào chạy. Cần làm thì gọi công cụ ngay bây giờ. Không có công cụ nào làm được thì nói thật. Nếu câu đó chỉ kể lại việc cũ thì viết lại y như vậy.`;
  return `${head} Đừng viết lệnh bằng chữ: gọi công cụ, hoặc viết lời muốn nói với họ.`;
}

/** Câu gửi thay khi AI vẫn nêu giá không có nguồn trong nhóm có khách. */
export const PRICE_FALLBACK = "Dạ để báo giá đúng, anh/chị cho em xin kích thước logo (ngang hoặc cao mấy cm), mã chất liệu và số lượng cần làm giúp em nhé.";
