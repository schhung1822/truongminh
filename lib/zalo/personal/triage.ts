import { confirmIntent } from "../agent/protocol";
import { fold } from "../text";
import { addressedToAccount, type MentionRef } from "./addressing";
import type { PersonalKind } from "./classify";

/**
 * Bước SÀNG đầu tiên cho trợ lý chạy trên tài khoản Zalo cá nhân (D165): tin nào đáng đưa cho trợ lý, tin nào bỏ qua ngay.
 * Phần thuần, có test. Việc còn lại (tin của ai, người đó có phải nhân viên đã ghép nối không) cần CSDL nên nằm ở agent.ts.
 *
 * Nguyên tắc: tài khoản cá nhân nhìn thấy MỌI tin, nên mặc định là im. Chỉ ba loại tin đi tiếp:
 * - nhắn riêng cho tài khoản (người gửi có phải nhân viên hay không sẽ xét sau);
 * - trong nhóm: tin @tag đúng tài khoản này;
 * - trong nhóm: tin chữ TRẢ LỜI (reply) vào một tin của tài khoản này mà không tag ai khác (D214). Tin gốc có thể do chính chủ gõ tay nên
 *   agent.ts còn phải xem trong CSDL đó có đúng là tin của trợ lý không (replyIsCommand).
 */

/** Tin cũ hơn ngần này (lúc kết nối lại, Zalo có thể dội lại tin cũ) thì không còn là lệnh nữa: làm theo là làm một việc đã qua. */
export const MAX_MESSAGE_AGE_MS = 3 * 60_000;

export type Triage = { act: "ignore"; why: string } | { act: "direct" } | { act: "group"; text: string } | { act: "reply"; text: string };

export function triage(input: {
  /** tin do chính tài khoản gửi (gõ trên điện thoại, từ web, hoặc chính trợ lý) */
  isSelf: boolean;
  isGroup: boolean;
  kind: PersonalKind;
  text: string;
  ageMs: number;
  mentions?: MentionRef[] | null;
  ownUid: string | null;
  /** các tên gọi tài khoản này, để nhận ra "@tên" gõ tay */
  names: string[];
  /** mã Zalo của người đã gửi tin đang được trả lời (reply); bỏ trống = không trả lời tin nào */
  quoteOwner?: string | null;
}): Triage {
  // Tin của chính tài khoản không bao giờ là lệnh: nếu không, tin trợ lý vừa gửi được dội lại sẽ thành lệnh mới và nó tự nói chuyện với chính nó
  if (input.isSelf) return { act: "ignore", why: "tin của chính tài khoản" };
  if (input.ageMs > MAX_MESSAGE_AGE_MS) return { act: "ignore", why: "tin đã cũ" };
  if (input.kind !== "TEXT" && input.kind !== "IMAGE") return { act: "ignore", why: "không phải chữ hay ảnh" };
  if (!input.isGroup) return { act: "direct" };
  const r = addressedToAccount({ text: input.text, mentions: input.mentions, ownUid: input.ownUid, names: input.names });
  if (r.addressed) return { act: "group", text: r.text };
  // trả lời tin của tài khoản mà lại tag người khác (hay @All) là đang nói với người đó
  if (input.kind === "TEXT" && r.text && input.ownUid && input.quoteOwner === input.ownUid && !input.mentions?.length) return { act: "reply", text: r.text };
  return { act: "ignore", why: "tin trong nhóm không tag tài khoản" };
}

const THANKS = /^((da|vang|ok|oke|okie|uh|um|u|a|oi|em|anh|chi|minh|ban|be|nhe|nha|nhieu|lam|qua|that|cung|rat|hay|cam on|cam on|thank|thanks|thank you|tks|tk|dep|xinh|tuyet|tuyet voi|xin|dinh|chat|good|nice|gioi|chuan|haha|hihi|hehe|kaka|hi|he|ha)( |$))+$/;

/**
 * Tin trả lời vào một tin của TRỢ LÝ có phải lời nói với trợ lý không (D214). Người ta hay reply chỉ để cảm ơn hay khen: trả lời lại
 * từng câu như vậy là làm phiền nhóm. Câu đồng ý hoặc từ chối ngắn ("ok em", "thôi") chỉ là lệnh khi trợ lý đang chờ họ quyết.
 * @param asked trợ lý đang chờ câu trả lời: có việc chờ xác nhận, hoặc chính tin được trả lời là một câu hỏi
 */
export function replyIsCommand(text: string, asked: boolean): boolean {
  if (/[?？]/.test(text)) return true;
  const t = fold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!t) return false; // chỉ có biểu tượng cảm xúc
  if (asked && confirmIntent(text)) return true;
  if (THANKS.test(t)) return false;
  return confirmIntent(text) === null;
}
