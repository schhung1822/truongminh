import type { PinnedImage } from "../agent/sender";
import { personalMessageId } from "./classify";
import { brandOfCaption, numbersOfCaption } from "./sent-photos";

/**
 * Tin mà người ra lệnh đang TRẢ LỜI (reply) trong nhóm của tài khoản Zalo cá nhân (D168). Phần thuần, có test.
 *
 * Zalo gắn vào tin trả lời một khối "quote" ghi tin gốc (mã, giờ gửi, người gửi, chữ, tệp đính kèm). Khối này do Zalo viết và
 * thư viện không đảm bảo kiểu dữ liệu (mã tin là số nên có thể mất chính xác), nên mọi trường đều được đọc phòng thủ. Tin gốc
 * ưu tiên tìm lại trong CSDL của ta (đã lưu cả ảnh): chắc hơn nhiều so với đoán từ khối quote.
 */

export type QuoteRef = {
  /** mã tin gốc dạng chữ; null khi Zalo gửi số quá lớn đã mất chính xác */
  msgId: string | null;
  /** giờ gửi tin gốc (mili giây) */
  ts: number | null;
  /** mã Zalo của người đã gửi tin gốc */
  ownerId: string | null;
  fromName: string;
  /** chữ của tin gốc (tin ảnh, nhãn dán... thường trống) */
  text: string;
  /** tin gốc có tệp đính kèm (ảnh, tệp) */
  hasAttach: boolean;
};

/** Gọn một đoạn chữ lấy từ người khác: bỏ ký tự điều khiển, gộp khoảng trắng, bỏ dấu ngoặc nhọn (kiểu JSON), cắt độ dài. */
export function cleanQuoted(raw: string, max: number): string {
  const t = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[{}`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * Mã tin ở dạng chữ số. zca-js đọc tin bằng json-bigint nên số trên 15 chữ số (mã tin Zalo) tới dưới dạng đối tượng BigNumber,
 * không phải số hay chữ; `toFixed()` của nó vẫn đúng từng chữ số. Số thường đã vượt giới hạn chính xác thì bỏ.
 */
function idText(v: unknown): string | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
  const big = v && typeof v === "object" ? (v as { toFixed?: () => string }) : null;
  const s = typeof v === "string" ? v : typeof big?.toFixed === "function" ? big.toFixed() : "";
  return /^\d{1,24}$/.test(s) ? s : null;
}

export function readQuoteRef(raw: unknown): QuoteRef | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Record<string, unknown>;

  const msgId = idText(q.globalMsgId);
  const ts = typeof q.ts === "number" && Number.isFinite(q.ts) && q.ts > 0 ? q.ts : typeof q.ts === "string" && /^\d{1,16}$/.test(q.ts) ? Number(q.ts) : null;
  const owner = typeof q.ownerId === "string" ? q.ownerId.trim() : typeof q.ownerId === "number" ? String(q.ownerId) : "";
  const ownerId = owner && owner !== "0" ? owner.slice(0, 100) : null;
  const fromName = typeof q.fromD === "string" ? cleanQuoted(q.fromD, 80) : "";

  let text = typeof q.msg === "string" ? cleanQuoted(q.msg, 500) : "";
  const attach = typeof q.attach === "string" ? q.attach.trim() : "";
  let hasAttach = attach.length > 2 && attach !== "{}" && attach !== "null";
  // tin ảnh, tệp, danh thiếp: Zalo hay đặt vào "msg" một khối JSON, không phải chữ người viết
  if (typeof q.msg === "string" && /^\s*\{[\s\S]*\}\s*$/.test(q.msg)) {
    text = "";
    hasAttach = true;
  }

  if (!msgId && !ts && !text && !hasAttach) return null;
  return { msgId, ts, ownerId, fromName, text, hasAttach };
}

/** Một dòng tin đã lưu trong CSDL, đủ để mô tả và để chọn đúng tin gốc. */
export type QuotedRow = {
  id: string;
  direction: string;
  author: string;
  kind: string;
  text: string | null;
  mediaPath: string | null;
  senderName: string | null;
  senderId: string | null;
  createdAt: Date;
  zaloMessageId: string | null;
};

/**
 * Chọn tin gốc trong các dòng ứng viên: khớp mã tin trước; không có thì khớp đúng giờ gửi (mili giây). Nơi gọi đã lọc ứng viên
 * theo người gửi, nên khớp giờ là đủ (mã tin là số lớn, qua JSON có thể mất chính xác).
 */
export function pickQuotedRow<T extends Pick<QuotedRow, "zaloMessageId" | "createdAt">>(rows: T[], ref: QuoteRef, accountId: string): T | null {
  if (ref.msgId) {
    const want = personalMessageId(accountId, ref.msgId);
    const exact = rows.find((r) => r.zaloMessageId === want);
    if (exact) return exact;
  }
  if (ref.ts) return rows.find((r) => r.createdAt.getTime() === ref.ts) ?? null;
  return null;
}

export type QuotedContext = {
  /** câu mô tả tin được trả lời, đưa vào lời dặn của AI */
  text: string;
  /** ảnh khách hay đồng nghiệp gửi mà người ra lệnh đang trả lời: dùng làm ảnh chính của lệnh (mediaPath trống = tải hỏng) */
  image: PinnedImage | null;
  /** họ trả lời vào một ẢNH KẾT QUẢ trợ lý đã gửi (ảnh catalog, ảnh cách điệu...): tên logo của kết quả đó (D208) */
  resultBrand?: string;
  /**
   * Giờ gửi của tin kết quả họ trả lời (ảnh trong album, hoặc câu "Xong rồi ạ..." đứng trước album): số mẫu họ nói là số in trên đúng
   * album đó, không phải album gửi sau cùng (D218).
   */
  resultAt?: Date;
  /** Các số mẫu in trên ĐÚNG ảnh cách điệu họ trả lời vào (D220): "tiếp tục đi" không kèm số là nói các mẫu này. */
  resultNumbers?: number[];
};

/** Câu báo xong việc của trợ lý, gửi ngay trước album ảnh (tasks.ts). */
const DONE_LINE = /^Xong rồi ạ\./;

const TEXT_MAX = 300;
const nameOf = (row: QuotedRow | null, ref: QuoteRef): string => cleanQuoted(row?.senderName || ref.fromName || "", 60) || "một người trong nhóm";

/** Chữ tin trong nhóm được lưu kèm "Tên: " ở đầu để biết ai nói; bỏ phần đó khi nói lại. */
function bodyOf(row: QuotedRow): string {
  const raw = (row.text ?? "").trim();
  const name = row.senderName?.trim();
  return cleanQuoted(name && raw.startsWith(`${name}: `) ? raw.slice(name.length + 2) : raw, TEXT_MAX);
}

/**
 * Viết lại tin được trả lời cho AI hiểu. `row` = tin tìm thấy trong CSDL (null nếu không còn); `askerUid` = mã Zalo của người
 * ra lệnh, để biết họ đang trả lời CHÍNH MÌNH hay người khác. Trả null khi không có gì đáng nói.
 */
export function describeQuoted(ref: QuoteRef, row: QuotedRow | null, askerUid: string): QuotedContext | null {
  if (row) {
    // tin của trợ lý (em) hoặc của chủ tài khoản gõ tay
    if (row.direction === "OUT") {
      const who = row.author === "BOT" ? "tin của em (trợ lý)" : "tin của chủ tài khoản";
      if (row.kind === "IMAGE") {
        // ảnh trợ lý gửi mang nhãn "ảnh catalog chất liệu của logo X" (sent-photos.ts): nói rõ là kết quả của logo nào (D208)
        const brand = row.author === "BOT" ? brandOfCaption(row.text) : null;
        if (brand) {
          const numbers = numbersOfCaption(row.text);
          return {
            text: `${who}: ${cleanQuoted(row.text ?? "", 220)}, em đã gửi trước đó. Số mẫu, "ảnh này", "mẫu này" trong lệnh là nói về kết quả của logo "${cleanQuoted(brand, 140)}" (đây là kết quả đã làm, không phải ảnh mới để làm logo hay mẫu)`,
            image: null,
            resultBrand: brand,
            // ảnh "logo đã lưu" (D209) không thuộc lượt ảnh nào có đánh số mẫu
            ...(/^ảnh logo đã lưu /i.test((row.text ?? "").trim()) ? {} : { resultAt: row.createdAt }),
            ...(numbers.length > 0 ? { resultNumbers: numbers } : {}),
          };
        }
        return { text: `${who}: một ảnh kết quả em đã gửi trước đó (đây là kết quả đã làm, không phải ảnh mới để làm logo hay mẫu)`, image: null };
      }
      const body = bodyOf(row);
      return body ? { text: `${who}: "${body}"`, image: null, ...(row.author === "BOT" && DONE_LINE.test(body) ? { resultAt: row.createdAt } : {}) } : null;
    }
    const mine = !!row.senderId && row.senderId === askerUid;
    const who = mine ? "chính anh/chị (người ra lệnh)" : nameOf(row, ref);
    if (row.kind === "IMAGE") {
      const image = { id: row.id, mediaPath: row.mediaPath, createdAt: row.createdAt };
      return row.mediaPath
        ? { text: `ảnh do ${who} gửi. Em đã có ảnh này: lệnh nói "mẫu này", "ảnh này", "logo này" là nói ảnh đó, dùng đúng ảnh đó`, image }
        : { text: `ảnh do ${who} gửi nhưng em không tải được ảnh đó về`, image };
    }
    const body = bodyOf(row);
    return body ? { text: `tin của ${who}: "${body}"`, image: null } : null;
  }
  // không còn trong CSDL (tin cũ hơn lúc tài khoản kết nối, hoặc đã xóa): dùng chữ Zalo kèm theo
  const who = nameOf(null, ref);
  if (ref.text) return { text: `tin của ${who}: "${cleanQuoted(ref.text, TEXT_MAX)}"`, image: null };
  if (ref.hasAttach) return { text: `một ảnh hoặc tệp của ${who} mà em không có trong hệ thống (không dùng được; nhờ họ gửi lại)`, image: null };
  return null;
}
