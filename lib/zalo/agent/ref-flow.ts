/**
 * Làm logo theo ảnh mẫu TỪNG BƯỚC (docs/DECISIONS.md D164): nhắn "theo mẫu", rồi gửi lần lượt ảnh mẫu, ảnh logo, tên khách
 * và thương hiệu; đủ ba thứ là bot làm. Điện thoại không gửi được ảnh kèm chữ trong một tin nên mỗi thứ là một tin riêng.
 * File thuần (không đụng CSDL/mạng), có test; phần chạy nằm ở ref-flow-run.ts.
 */
import { fold } from "../text";
import { isLabelled, parseQuick } from "./quick";

export type RefFlow = {
  /** lần cuối có bước nào (ISO): bỏ lửng quá lâu thì coi như thôi */
  at: string;
  /** mã tin của các ảnh đã nhận: ảnh mẫu trước, ảnh logo sau (tối đa 2) */
  images: string[];
  khach?: string;
  thuongHieu?: string;
  guiNhom?: string;
  /** hai ảnh tới cùng lúc: bot đã đưa lại ảnh nó định lấy làm logo, đang chờ "ok" hoặc "đổi" */
  checking?: boolean;
};

export const FLOW_MAX_AGE_MS = 10 * 60_000;
/** Hai ảnh cách nhau không quá chừng này coi là chọn gửi một lượt: thứ tự tới nơi không nói được ảnh nào là mẫu. */
export const SAME_SEND_MS = 4_000;

export const sentTogether = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) <= SAME_SEND_MS;

export function newFlow(input: { images?: string[]; khach?: string | null; thuongHieu?: string | null; guiNhom?: string | null } = {}, now = Date.now()): RefFlow {
  return {
    at: new Date(now).toISOString(),
    images: (input.images ?? []).slice(-2),
    ...(input.khach ? { khach: input.khach } : {}),
    ...(input.thuongHieu ? { thuongHieu: input.thuongHieu } : {}),
    ...(input.guiNhom ? { guiNhom: input.guiNhom } : {}),
  };
}

/** Đọc lại từ trí nhớ của mạch; hỏng hoặc đã cũ thì null. */
export function readFlow(raw: unknown, now = Date.now()): RefFlow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Partial<RefFlow>;
  const at = typeof o.at === "string" ? Date.parse(o.at) : NaN;
  if (!Number.isFinite(at) || now - at > FLOW_MAX_AGE_MS || !Array.isArray(o.images)) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const flow = newFlow({ images: o.images.filter((i): i is string => typeof i === "string"), khach: text(o.khach), thuongHieu: text(o.thuongHieu), guiNhom: text(o.guiNhom) }, at);
  return o.checking === true ? { ...flow, checking: true } : flow;
}

export const hasNames = (f: RefFlow) => !!(f.khach || f.thuongHieu);

/* ---------- Đọc tin ---------- */

const START = /^(\/theomau|(bat dau )?((lam|tao|ghep) )?(anh logo |anh |logo )?(theo (anh |mau )?(mau|tham chieu)|(anh |mau )?tham chieu)( nay)?)$/;

/** Tin chỉ nói muốn làm logo theo mẫu, chưa kèm tên gì: "theo mẫu", "làm ảnh logo theo mẫu", "ảnh tham chiếu". */
export function isRefStart(text: string): boolean {
  const t = fold(text.normalize("NFC"))
    .replace(/[.!,:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/( (nhe|nha|di|a|nao|em))+$/, "");
  return START.test(t);
}

const SWAP = /^(đổi|đổi lại|đổi ảnh|đổi chỗ|ngược|ngược lại|ngược rồi|đảo|đảo lại|nhầm|nhầm rồi|sai|sai rồi|doi|doi lai|doi anh|nguoc|nguoc lai|nguoc roi|dao lai)( (nhé|nha|đi|em|a|ạ))*$/;

/** "đổi", "ngược rồi": hai ảnh bị lấy ngược. So bằng chữ có dấu, vì "đợi" bỏ dấu cũng thành "doi". */
export function isSwap(text: string): boolean {
  return SWAP.test(text.normalize("NFC").toLowerCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim());
}

/** Chữ hay gặp trong câu nói thường; đoạn không ghi nhãn mà có chúng thì không coi là tên (khỏi lập khách tên "chờ chút"). */
const CHAT_WORDS = /(^|\s)(chờ|đợi|chút|tí|nhé|nhá|ơi|gửi|giùm|giúp|được|không|chưa|rồi|đây|đó|nhỉ|sao|gì|nào|đâu|thế|vậy|ảnh|hình|đúng|sai|đổi|ok|oke|okay|dạ|vâng|ừ|chào|hello|alo|xong|đi|luôn)(\s|$)/i;
const CHAT_PHRASES = /(^| )(cho chut|doi chut|doi ti|khong|chua|duoc|gui|giup|ok|oke|hello|alo|xin chao|hinh|dung roi|nham)( |$)/;

const looksLikeName = (v: string) => v.split(/\s+/).length <= 6 && !CHAT_WORDS.test(v) && !CHAT_PHRASES.test(fold(v));

export type FlowNames = {
  khach?: string;
  thuongHieu?: string;
  guiNhom?: string;
  /** chỉ một tên, không ghi nhãn: chỉ nhận nếu đúng là một thương hiệu đã có */
  single?: string;
};

/**
 * Tin đưa tên khách và thương hiệu: "Luận, DAS", "khách Luận thương hiệu DAS", hoặc cả câu cũ "theo mẫu, khách Luận, ...".
 * Không giống tên thì null để xử lý như tin thường.
 */
export function parseFlowNames(text: string): FlowNames | null {
  let t = text.normalize("NFC").trim();
  if (!t || t.length > 150 || t.includes("?")) return null;
  const full = parseQuick(t);
  if (full) {
    if (full.kind !== "theo_mau" || !(full.khach || full.thuongHieu)) return null;
    const { khach, thuongHieu, guiNhom } = full;
    return { ...(khach ? { khach } : {}), ...(thuongHieu ? { thuongHieu } : {}), ...(guiNhom ? { guiNhom } : {}) };
  }
  // quên dấu phẩy: "khách Luận thương hiệu DAS", "thương hiệu DAS khách Luận"
  t = t.replace(/(?<=\S)(?<!tên|ten)\s+(?=(?:(?:tên|ten)\s+)?(?:thương hiệu|thuong hieu|brand)(?:\s|:))/giu, ", ");
  if (/^(?:tên |ten )?(?:thương hiệu|thuong hieu|brand)/i.test(t)) t = t.replace(/(?<=\S)(?<!tên|ten)\s+(?=(?:(?:tên|ten)\s+)?(?:khách|khach)(?:\s|:))/giu, ", ");
  const parts = t.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
  const read = parseQuick(`theo mẫu, ${parts.join(", ")}`);
  if (!read) return null;
  const { khach, thuongHieu, guiNhom } = read;
  const names = [khach, thuongHieu].filter((v): v is string => !!v);
  if (names.length === 0) return null;
  const group = guiNhom ? { guiNhom } : {};
  if (!parts.some(isLabelled)) {
    if (!names.every(looksLikeName)) return null;
    if (names.length === 1) return { single: names[0], ...group };
  }
  return { ...(khach ? { khach } : {}), ...(thuongHieu ? { thuongHieu } : {}), ...group };
}

/* ---------- Lời bot ---------- */

export const ASK_NAMES = "Anh/chị nhắn tên khách, thương hiệu giúp em ạ (ví dụ: Luận, DAS).";
export const ASK_BOTH = "Anh/chị ghi giúp em cả tên khách và thương hiệu, cách nhau bằng dấu phẩy ạ (ví dụ: Luận, DAS).";
export const NEED_LOGO = "Còn thiếu ảnh logo, anh/chị gửi giúp em ạ.";
export const NEED_IMAGES = "Dạ em ghi tên rồi. Anh/chị gửi ảnh mẫu, rồi ảnh logo ạ.";
export const SAMPLE_TAKEN = "Dạ, em lấy ảnh vừa gửi làm mẫu. Anh/chị gửi tiếp ảnh logo, rồi tên khách, thương hiệu ạ.";
export const BOTH_TAKEN = 'Dạ, em lấy ảnh gửi trước làm mẫu, ảnh gửi sau làm logo (ngược thì nhắn "đổi"). Anh/chị nhắn tên khách, thương hiệu ạ.';
export const CANCELLED = "Dạ, em bỏ rồi ạ.";

export function startText(isGroup: boolean, lead?: string): string {
  return [lead, "Dạ, anh/chị gửi lần lượt:", "1. Ảnh mẫu", "2. Ảnh logo", "3. Tên khách, thương hiệu (ví dụ: Luận, DAS)", isGroup ? "(mỗi tin nhớ tag em)" : null].filter(Boolean).join("\n");
}

/** Chú thích dưới ảnh bot đưa lại khi hai ảnh tới cùng lúc. */
export function checkCaption(named: boolean): string {
  return `Hai ảnh tới cùng lúc: em lấy ảnh này làm LOGO, ảnh kia làm mẫu.\n${named ? 'Đúng thì nhắn "ok"' : "Đúng thì nhắn tên khách, thương hiệu"}, ngược thì nhắn "đổi".`;
}

/** Trả lời một ảnh gửi không kèm chữ, khi không có việc nào đang chờ ảnh. */
export function imageHint(isGroup: boolean): string {
  return `Em nhận ảnh rồi ạ. Làm theo mẫu thì nhắn "theo mẫu", làm catalog thì nhắn "catalog, tên khách, thương hiệu"${isGroup ? " (nhớ tag em)" : ""}.`;
}
