/**
 * Phần thuần của việc TÍNH GIÁ qua trợ lý Zalo (docs/DECISIONS.md D137): đọc tham số AI đưa, viết bảng giá thành chữ, và
 * giữ "bảng giá vừa tính" trong trí nhớ của mạch để lệnh lưu báo giá chạy lại đúng các tham số đó.
 *
 * Trợ lý KHÔNG tự tính giá: mọi con số đến từ lib/quoting (cùng hàm với trang Báo giá sản xuất), và câu chữ có số do máy chủ
 * viết ở đây, AI không được diễn đạt lại. Có hai bản chữ:
 *  - bản cho NHÂN VIÊN (chat riêng với bot): có khổ cuộn, tiền vật liệu, phí từng công đoạn, nguồn thời gian máy, lý do thiếu;
 *  - bản cho NHÓM (có thể có khách đọc): chỉ số lượng, đơn giá, thành tiền và câu giữ giá, đúng như nút "Sao chép bảng giá gửi
 *    khách" trên web; không nêu giá vật liệu, phí máy hay lý do nội bộ.
 * Không đụng CSDL hay mạng; có test.
 */
import { rollWidthText } from "@/lib/quoting/roll";
import { COMPLEXITY_LABEL, COMPLEXITY_LEVELS, PRICE_STATUS_LABEL, PROCESS_SHORT, SIZE_CLASS_LABEL, TIME_SOURCE_LABEL, type ComplexityLevel, type QuoteLine } from "@/lib/quoting/types";
import type { SaleQuoteView } from "@/lib/quoting/view";
import { fold } from "../text";

/** Mỗi lần tính giá qua Zalo tối đa ngần này chất liệu (tin nhắn Zalo dài tối đa 2000 ký tự). */
export const MAX_QUOTE_MATERIALS = 3;
export const MAX_QUOTE_QUANTITIES = 6;

/* ---------- Đọc tham số AI đưa ---------- */

/**
 * "4,8", "4.8 cm", 4.8 → 4.8; không đọc được thì trả nguyên để schema báo lỗi. Trống thì undefined.
 * Số 0 cũng coi là trống: model thật hay điền rong_cm = 0 khi người ra lệnh chưa nói kích thước (đã gặp khi thử), lúc đó
 * cần nhắc hỏi lại chứ không phải báo "tham số sai".
 */
export function numberish(v: unknown): unknown {
  if (v === null || v === undefined || v === "" || v === 0) return undefined;
  if (typeof v !== "string") return v;
  const t = v.trim().toLowerCase().replace(/\s*(cm|xen ti met|xentimet)\.?$/, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return v;
  return Number(t) === 0 ? undefined : Number(t);
}

/** Số lượng: 1000, "1000", "1.000", "1,000", "2k" → số nguyên; không đọc được thì trả nguyên để schema báo lỗi. */
export function quantityish(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim().toLowerCase().replace(/\s*(cai|cái|chiec|chiếc|pcs|c)\.?$/, "").trim();
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  if (/^\d+$/.test(t)) return Number(t);
  const k = /^(\d+(?:[.,]\d+)?)\s*k$/.exec(t);
  if (k) return Math.round(Number(k[1].replace(",", ".")) * 1000);
  return v;
}

const LEVEL_BY_KEY: Record<string, ComplexityLevel> = {
  don_gian: "DON_GIAN",
  de: "DON_GIAN",
  vua: "VUA",
  trung_binh: "VUA",
  binh_thuong: "VUA",
  phuc_tap: "PHUC_TAP",
  kho: "PHUC_TAP",
  rat_phuc_tap: "RAT_PHUC_TAP",
  rat_kho: "RAT_PHUC_TAP",
};

/** "Rất phức tạp", "rat_phuc_tap", "RAT_PHUC_TAP" → RAT_PHUC_TAP. Không nhận ra thì null; trống thì undefined. */
export function levelOf(v: unknown): ComplexityLevel | null | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  if (typeof v !== "string") return null;
  const key = fold(v).trim().replace(/[\s-]+/g, "_");
  if ((COMPLEXITY_LEVELS as readonly string[]).includes(key.toUpperCase())) return key.toUpperCase() as ComplexityLevel;
  return LEVEL_BY_KEY[key] ?? null;
}

/** cm → mm, làm tròn tới 0,1 mm (giống ô nhập của trang Báo giá). */
export const cmToMm = (cm: number): number => Math.round(cm * 100) / 10;

/* ---------- Bảng giá vừa tính (để lưu) ---------- */

export type LastQuoteItem = {
  logoId: string;
  materialId: string;
  materialLabel: string;
  widthMm: number;
  heightMm: number;
  complexity: ComplexityLevel;
  /** số lượng đã tính (người ra lệnh nêu, hoặc mốc tham khảo); null = các mốc chuẩn ở Cấu hình giá */
  quantities: number[] | null;
};

/** Các tham số của lần tính giá gần nhất trong mạch, đủ để lưu lại đúng như đã tính (AI không phải nhắc lại con số nào). */
export type LastQuote = {
  at: string;
  /** tên thương hiệu của logo, để nhắc trong bối cảnh và câu trả lời */
  brand: string;
  items: LastQuoteItem[];
};

/** Bảng giá tính quá lâu thì không lưu nữa (giá vật liệu, đơn giá phút có thể đã đổi): tính lại rồi lưu. */
export const LAST_QUOTE_MAX_AGE_MS = 2 * 60 * 60_000;

export function quoteAlive(q: LastQuote | null | undefined, now = Date.now()): q is LastQuote {
  if (!q || !Array.isArray(q.items) || q.items.length === 0) return false;
  const at = Date.parse(q.at);
  return !Number.isNaN(at) && now - at <= LAST_QUOTE_MAX_AGE_MS;
}

/** Đọc lại bảng giá vừa tính từ cột JSON của mạch; dữ liệu lạ hoặc hỏng thì coi như không có. */
export function readLastQuote(raw: unknown): LastQuote | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.at !== "string" || typeof o.brand !== "string" || !Array.isArray(o.items)) return null;
  const items: LastQuoteItem[] = [];
  for (const it of o.items) {
    if (!it || typeof it !== "object") return null;
    const i = it as Record<string, unknown>;
    const level = levelOf(i.complexity);
    const okNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
    if (typeof i.logoId !== "string" || typeof i.materialId !== "string" || typeof i.materialLabel !== "string" || !okNum(i.widthMm) || !okNum(i.heightMm) || !level) return null;
    const quantities = Array.isArray(i.quantities) && i.quantities.every((n) => Number.isInteger(n) && (n as number) > 0) ? (i.quantities as number[]) : null;
    items.push({ logoId: i.logoId, materialId: i.materialId, materialLabel: i.materialLabel, widthMm: i.widthMm, heightMm: i.heightMm, complexity: level, quantities });
  }
  return items.length > 0 && items.length <= MAX_QUOTE_MATERIALS ? { at: o.at, brand: o.brand, items } : null;
}

/** Một dòng tả bảng giá vừa tính, đưa vào bối cảnh của lời dặn: "NORTHWIND, logo rộng 7 cm, chất liệu lw102, da201". */
export function lastQuoteSummary(q: LastQuote): string {
  return `${q.brand}, logo rộng ${cm(q.items[0].widthMm)} cm, chất liệu ${q.items.map((i) => i.materialLabel.split(" · ")[0]).join(", ")}`;
}

/* ---------- Ý muốn lưu ---------- */

const SAVE = /^(luu|luu lai|luu bao gia|luu gia|luu bang gia|luu bao gia nhap|luu bao gia nay|luu lai bao gia)$/;
const SAVE_FILLER = /\b(ok|oke|okay|okie|nhe|nha|a|ah|em|di|voi|giup|anh|chi|luon|roi|oi|da|vang|nao|cho|minh|cai|nay|do)\b/g;

/**
 * Tin ngắn chỉ để bảo lưu bảng giá vừa tính ("lưu báo giá", "lưu lại giúp anh"): làm thẳng, khỏi hỏi AI.
 * Có thêm ý khác (ghi chú, đổi số lượng...) thì trả false để AI đọc.
 */
export function saveIntent(text: string): boolean {
  const t = fold(text).replace(/[.!,?~…"']+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 40) return false;
  if (SAVE.test(t)) return true;
  const core = t.replace(SAVE_FILLER, " ").replace(/\s+/g, " ").trim();
  return SAVE.test(core);
}

/* ---------- Tin chỉ hỏi giá ---------- */

const PRICE_PHRASE = /\b(bao gia|tinh gia|hoi gia|xin gia|gia bao nhieu|bao nhieu tien|gia sao|gia the nao|gia nhu nao|gia ca)\b/;
// "cách điệu", "biến tấu", "gắn logo lên..." cũng là lời bảo tạo ảnh (D208): thiếu thì tin "cách điệu số 50 rồi báo giá luôn" bị coi là chỉ hỏi giá
const CREATE_PHRASE = /\b(catalog|thiet ke|tao anh|lam anh|ra anh|tao lai|lam lai|tao cho|tao theo|mockup|cach dieu|bien tau|gan logo|ghep logo|lam logo)\b/;
/** Lời NHẮC TỚI việc đã làm ("mẫu vừa thiết kế", "thiết kế xong rồi", "catalog lúc nãy"), không phải lời bảo làm. */
const DONE_REF =
  /\b(vua|da|moi)\s+(thiet ke|lam catalog|tao catalog|tao anh|lam anh|cach dieu|bien tau|gan logo|ghep logo|lam logo)\b|\b(thiet ke|catalog|cach dieu|bien tau)\s+(xong|roi|vua|luc nay|hom qua|hom truoc|cu|truoc|do|kia)\b|\b(mau|anh|ban|kieu|hinh)\s+(cach dieu|bien tau)\b/g;

/**
 * Tin CHỈ hỏi giá: có lời hỏi giá và không có lời nào bảo tạo ảnh, làm catalog hay thiết kế. Với tin như vậy máy chủ không
 * cho chạy lệnh tạo ảnh dù AI có chọn (đã gặp khi thử với model thật: hỏi "mẫu số 3 giá bao nhiêu?" mà AI ra lệnh tao_catalog,
 * tức tốn lượt tạo ảnh oan). Chữ "giá" phải có dấu, hoặc nằm trong một cụm hỏi giá: "gia" không dấu còn là "gia công".
 */
export function priceOnlyQuestion(text: string): boolean {
  const t = fold(text).replace(/\s+/g, " ");
  if (!/giá/i.test(text.normalize("NFC")) && !PRICE_PHRASE.test(t)) return false;
  return !CREATE_PHRASE.test(t.replace(DONE_REF, " "));
}

/** Câu trả cho AI khi nó chọn lệnh tạo ảnh cho một tin chỉ hỏi giá. */
export const PRICE_ONLY_BLOCK =
  "Người ra lệnh đang HỎI GIÁ, không yêu cầu tạo ảnh hay catalog: lệnh này không được chạy. Dùng tinh_gia (chất liệu nói theo số ô thì đưa vào chon); thiếu bề ngang logo thì hỏi lại một câu ngắn.";

/* ---------- Viết bảng giá thành chữ ---------- */

const num = (n: number) => Math.round(n).toLocaleString("vi-VN");
const vnd = (n: number) => `${num(n)} đ`;
/** mm → cm, tối đa 1 chữ số thập phân, dấu phẩy kiểu Việt: 52 → "5,2", 70 → "7". */
const cm = (mm: number) => String(Math.round(mm) / 10).replace(".", ",");
const meters = (mm: number) => `${(mm / 1000).toFixed(2).replace(".", ",")} m`;
const sec = (s: number) => String(Number(s.toFixed(3))).replace(".", ",");

export type QuoteBlock = { materialLabel: string; view: SaleQuoteView };

export type QuoteTextInput = {
  /** tên thương hiệu của logo */
  brand: string;
  widthMm: number;
  heightMm: number;
  complexity: ComplexityLevel;
  /** người ra lệnh không nêu mức phức tạp nên bot lấy mặc định */
  complexityAssumed: boolean;
  /** người ra lệnh không nêu số lượng: bảng giá là giá tham khảo theo các mốc chuẩn, hỏi họ cần số lượng nào (D213) */
  quantityAssumed?: boolean;
  blocks: QuoteBlock[];
  /** lưu ý về chính logo (tách nền tự động, tính theo khung chữ nhật...): chỉ đưa cho nhân viên */
  logoWarnings: string[];
  /** người ra lệnh không nêu chất liệu nên bot lấy các chất liệu của lần thiết kế vừa xong */
  fromDesign?: boolean;
};

/** Mốc số lượng của giá tham khảo khi người nhắn không nói số lượng và Cấu hình giá cũng chưa đặt mốc (D213, chủ dự án chốt). */
export const REFERENCE_QUANTITIES = [100, 500, 1000];

const REFERENCE_NOTE = "Đây là giá tham khảo. Mình muốn tính giá theo số lượng cụ thể khác không ạ?";

/** Có hỏi lại số lượng không: người ra lệnh chưa nêu, và bảng giá có ít nhất một con số để gọi là giá tham khảo. */
const asksQuantity = (i: QuoteTextInput) => !!i.quantityAssumed && i.blocks.some((b) => b.view.ok && b.view.lines.some((l) => l.unitPrice !== null));

const sizeText = (i: Pick<QuoteTextInput, "widthMm" | "heightMm">) => `${cm(i.widthMm)} x ${cm(i.heightMm)} cm`;

/** Câu giữ giá của giá tạm tính (mục 5.4 của tài liệu thiết kế), dùng chung cho hai bản chữ. */
const holdNote = (tolerancePct: number) => `Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±${tolerancePct}%.`;

function usedRoll(l: QuoteLine): string {
  if (l.roll) return `khổ ${rollWidthText(l.roll.widthMm)}${l.roll.cut ? ", cắt từng đoạn, xếp hàng lối" : l.roll.rotated ? " xoay" : ""}, dài ${meters(l.roll.billableMm)}`;
  return l.sheetsNeeded > 0 ? `${num(l.sheetsNeeded)} tấm` : "";
}

/** Phần trong ngoặc của một mốc ở bản cho nhân viên: vật liệu dùng, tiền vật liệu, phí từng công đoạn. */
function breakdown(l: QuoteLine): string {
  const parts = [usedRoll(l)];
  if (l.materialAmount !== null) parts.push(`vật liệu ${vnd(l.materialAmount)}`);
  for (const f of l.processFees) parts.push(`${PROCESS_SHORT[f.process].toLowerCase()} ${f.fee === null ? "chờ đo" : vnd(f.fee)}`);
  return parts.filter(Boolean).join("; ");
}

function staffBlock(b: QuoteBlock, detailed: boolean): string {
  const v = b.view;
  if (!v.ok) {
    if (v.reason === "MISSING") return `${b.materialLabel}: chưa tính được, thiếu thông số:\n${v.missing.map((m) => `• ${m.label} (bổ sung tại: ${m.hint})`).join("\n")}`;
    return `${b.materialLabel}: chưa tính được. ${v.error}`;
  }
  const lines = v.lines.map((l) => {
    const detail = detailed ? breakdown(l) : usedRoll(l);
    const tail = detail ? ` (${detail})` : "";
    if (l.unitPrice === null || l.totalPrice === null) return `• ${num(l.quantity)} cái: chưa có đơn giá, chờ đo thời gian máy${tail}`;
    return `• ${num(l.quantity)} cái: ${vnd(l.unitPrice)}/cái, thành tiền ${vnd(l.totalPrice)}${tail}`;
  });
  const out = [`${b.materialLabel}: ${PRICE_STATUS_LABEL[v.status].toLowerCase()}`, ...lines];
  if (v.processes.length > 0) {
    out.push(`Thời gian máy: ${v.processes.map((p) => `${PROCESS_SHORT[p.process].toLowerCase()} ${p.secPerPiece === null ? "chờ đo" : `${sec(p.secPerPiece)} giây/cái${p.source ? ` (${TIME_SOURCE_LABEL[p.source].toLowerCase()})` : ""}`}`).join(", ")}.`);
  }
  if (v.needsMeasure) out.push(`Cần đo thời gian máy${v.measureReason ? `: ${v.measureReason}` : "."}`);
  for (const w of v.warnings) out.push(`Lưu ý: ${w}`);
  return out.join("\n");
}

/**
 * Bảng giá cho NHÂN VIÊN (chat riêng với bot). `canSave` = có ít nhất một chất liệu ra được bảng giá nên lưu được.
 * Một chất liệu thì kèm chi tiết từng mốc (khổ, tiền vật liệu, phí công đoạn); nhiều chất liệu thì chỉ kèm khổ cho gọn.
 */
export function staffQuoteText(i: QuoteTextInput, opts: { canSave: boolean }): string {
  const first = i.blocks.find((b) => b.view.ok)?.view;
  const sizeClass = first && first.ok ? ` (nhóm ${SIZE_CLASS_LABEL[first.sizeClass].toLowerCase()})` : "";
  const level = `mức ${COMPLEXITY_LABEL[i.complexity]}${i.complexityAssumed ? " (em lấy mặc định; logo đơn giản hay phức tạp hơn thì nhắn em tính lại)" : ""}`;
  const out = [`Báo giá logo ${i.brand}, ${sizeText(i)}${sizeClass}, ${level}.`];
  if (i.fromDesign) out.push("Em tính theo các chất liệu của lần thiết kế vừa xong.");
  for (const b of i.blocks) out.push("", staffBlock(b, i.blocks.length === 1));

  const tails: string[] = [];
  const provisional = i.blocks.find((b) => b.view.ok && b.view.lines.some((l) => l.status === "TAM_TINH" && l.unitPrice !== null))?.view;
  const reference = asksQuantity(i);
  if (!reference && provisional && provisional.ok) tails.push(`Giá tạm tính: ${holdNote(provisional.tolerancePct).replace(/^Giá chốt/, "giá chốt")}`);
  for (const w of i.logoWarnings) tails.push(`Lưu ý về logo: ${w}`);
  if (opts.canSave) tails.push('Nhắn "lưu báo giá" để em lưu thành báo giá nháp trên hệ thống (cần đo thì em đưa luôn vào Hàng chờ đo).');
  if (reference) tails.push(REFERENCE_NOTE);
  if (tails.length > 0) out.push("", ...tails);
  return out.join("\n");
}

function groupBlock(b: QuoteBlock): string {
  const v = b.view;
  const head = `Chất liệu ${b.materialLabel}:`;
  if (!v.ok) return `${head} em chưa tính được giá với kích thước này, em báo lại sau ạ.`;
  if (v.lines.every((l) => l.unitPrice === null)) return `${head} mẫu này xưởng cần đo thời gian máy trước khi báo giá, em báo lại ngay khi có ạ.`;
  const rows = v.lines.map((l) => (l.unitPrice === null || l.totalPrice === null ? `${num(l.quantity)} cái: chờ đo thời gian máy, báo giá sau` : `${num(l.quantity)} cái: ${vnd(l.unitPrice)}/cái, thành tiền ${vnd(l.totalPrice)}`));
  return [head, ...rows].join("\n");
}

/**
 * Bảng giá gửi vào NHÓM (có thể có khách đọc): chỉ số lượng, đơn giá, thành tiền và câu giữ giá. Không nêu giá vật liệu, phí
 * máy, mức phức tạp hay lý do nội bộ; chất liệu chưa tính được thì chỉ hẹn báo lại, và nhắc nhân viên nhắn riêng để xem lý do.
 */
export function groupQuoteText(i: QuoteTextInput): string {
  const out = [`Báo giá logo ${i.brand}, kích thước ${sizeText(i)}:`];
  for (const b of i.blocks) out.push("", groupBlock(b));
  const provisional = i.blocks.find((b) => b.view.ok && b.view.lines.some((l) => l.status === "TAM_TINH" && l.unitPrice !== null))?.view;
  const reference = asksQuantity(i);
  if (!reference && provisional && provisional.ok) out.push("", `Giá trên là giá tạm tính. ${holdNote(provisional.tolerancePct)}`);
  if (i.blocks.some((b) => !b.view.ok)) out.push("", "(Anh/chị phụ trách nhắn riêng cho em để xem lý do chưa tính được.)");
  if (reference) out.push("", REFERENCE_NOTE);
  return out.join("\n");
}

/* ---------- Câu báo sau khi lưu ---------- */

export type SavedQuote = { materialLabel: string; id: string; measureRequested: boolean; url: string | null };
export type FailedSave = { materialLabel: string; error: string };

/** Câu báo sau khi lưu. Trong nhóm chỉ xác nhận ngắn (không link, không lý do nội bộ). */
export function savedQuoteText(saved: SavedQuote[], failed: FailedSave[], isGroup: boolean): string {
  if (isGroup) {
    if (saved.length === 0) return "Em chưa lưu được báo giá này. Anh/chị phụ trách nhắn riêng cho em để xem lý do ạ.";
    return "Dạ em đã lưu báo giá trên hệ thống ạ.";
  }
  const out: string[] = [];
  if (saved.length > 0) {
    out.push(saved.length === 1 ? "Em đã lưu báo giá nháp:" : `Em đã lưu ${saved.length} báo giá nháp:`);
    for (const s of saved) out.push(`• ${s.materialLabel}${s.measureRequested ? " (đã đưa vào Hàng chờ đo)" : ""}${s.url ? `\n  ${s.url}` : ""}`);
    if (saved.some((s) => !s.url)) out.push('Xem trên web ở mục Báo giá sản xuất, chọn logo này, phần "Báo giá đã lưu của logo này".');
    if (saved.some((s) => s.measureRequested)) out.push("Thợ đo xong thời gian máy là báo giá có giá chốt.");
  }
  for (const f of failed) out.push(`Chưa lưu được ${f.materialLabel}: ${f.error}`);
  return out.join("\n");
}
