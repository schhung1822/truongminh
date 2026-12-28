import "server-only";
import type { TQuote } from "zca-js";
import { db } from "@/lib/db";
import { personalMessageId } from "./classify";
import { describeQuoted, pickQuotedRow, readQuoteRef, type QuotedContext, type QuotedRow, type QuoteRef } from "./quote-ref";
import { retryLostImage } from "./image-retry";

type QuoteLookup = { groupId: string; accountId: string; ownUid: string; quote: TQuote | undefined };

async function findQuotedRow(opts: QuoteLookup, ref: QuoteRef): Promise<QuotedRow | null> {
  const byTime = ref.ts ? [{ createdAt: new Date(ref.ts), ...(ref.ownerId && ref.ownerId !== opts.ownUid ? { senderId: ref.ownerId } : { direction: "OUT" as const }) }] : [];
  const byId = ref.msgId ? [{ zaloMessageId: personalMessageId(opts.accountId, ref.msgId) }] : [];
  const where = [...byId, ...byTime];
  if (where.length === 0) return null;
  const rows = await db.zaloMessage.findMany({
    where: { contactId: opts.groupId, OR: where },
    select: { id: true, direction: true, author: true, kind: true, text: true, mediaPath: true, senderName: true, senderId: true, createdAt: true, zaloMessageId: true },
    take: 5,
  });
  return pickQuotedRow(rows, ref, opts.accountId);
}

/**
 * Tin đang được trả lời (reply) có phải do TRỢ LÝ gửi không (D214); chữ của tin đó, null = không phải, hoặc không tìm thấy (thà im còn hơn
 * chen vào lúc người ta trả lời chính chủ).
 */
export async function quotedBotText(opts: QuoteLookup): Promise<string | null> {
  const ref = readQuoteRef(opts.quote);
  if (!ref) return null;
  try {
    const row = await findQuotedRow(opts, ref);
    return row?.direction === "OUT" && row.author === "BOT" ? (row.text ?? "") : null;
  } catch (e) {
    console.error("Zalo cá nhân: không đọc được tin được trả lời:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Tìm tin mà người ra lệnh đang trả lời (reply) trong một nhóm của tài khoản cá nhân và mô tả cho trợ lý (D168).
 * Tin gốc tìm theo mã tin, không thấy thì theo giờ gửi và người gửi; trong CSDL còn cả ảnh đã tải về nên dùng được luôn.
 * Mọi lỗi (CSDL, dữ liệu lạ) đều thành null: lệnh vẫn chạy như không có tin được trả lời, không bao giờ vì thế mà hỏng.
 */
export async function resolveQuoted(opts: QuoteLookup & { askerUid: string }): Promise<QuotedContext | null> {
  const ref = readQuoteRef(opts.quote);
  if (!ref) return null;
  try {
    const row = await findQuotedRow(opts, ref);
    // họ trả lời vào một ảnh mà lúc nhận tải hỏng: thử tải lại trước khi nói "em không tải được" (D208)
    if (row && row.direction === "IN" && row.kind === "IMAGE" && !row.mediaPath) row.mediaPath = await retryLostImage(row.id).catch(() => null);
    const quoted = describeQuoted(ref, row, opts.askerUid);
    // ảnh do chính tài khoản này gửi mà không có dòng tin (Zalo không dội lại, hoặc tin cũ đã dọn): vẫn biết giờ gửi, đủ để tìm đúng lượt
    // ảnh có số mẫu họ nói (D218). Không khớp lượt nào thì nơi dùng tự lùi về lượt gửi gần nhất.
    if (!row && quoted && ref.hasAttach && ref.ts && ref.ownerId === opts.ownUid) return { ...quoted, resultAt: new Date(ref.ts) };
    return quoted;
  } catch (e) {
    console.error("Zalo cá nhân: không đọc được tin được trả lời:", e instanceof Error ? e.message : e);
    return null;
  }
}
