import { addressedToAccount, type MentionRef } from "./addressing";
import type { PersonalKind } from "./classify";

/**
 * Bước SÀNG đầu tiên cho trợ lý chạy trên tài khoản Zalo cá nhân (D165): tin nào đáng đưa cho trợ lý, tin nào bỏ qua ngay.
 * Phần thuần, có test. Việc còn lại (tin của ai, người đó có phải nhân viên đã ghép nối không) cần CSDL nên nằm ở agent.ts.
 *
 * Nguyên tắc: tài khoản cá nhân nhìn thấy MỌI tin, nên mặc định là im. Chỉ hai loại tin đi tiếp:
 * - nhắn riêng cho tài khoản (người gửi có phải nhân viên hay không sẽ xét sau);
 * - trong nhóm: tin @tag đúng tài khoản này.
 */

/** Tin cũ hơn ngần này (lúc kết nối lại, Zalo có thể dội lại tin cũ) thì không còn là lệnh nữa: làm theo là làm một việc đã qua. */
export const MAX_MESSAGE_AGE_MS = 3 * 60_000;

export type Triage = { act: "ignore"; why: string } | { act: "direct" } | { act: "group"; text: string };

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
}): Triage {
  // Tin của chính tài khoản không bao giờ là lệnh: nếu không, tin trợ lý vừa gửi được dội lại sẽ thành lệnh mới và nó tự nói chuyện với chính nó
  if (input.isSelf) return { act: "ignore", why: "tin của chính tài khoản" };
  if (input.ageMs > MAX_MESSAGE_AGE_MS) return { act: "ignore", why: "tin đã cũ" };
  if (input.kind !== "TEXT" && input.kind !== "IMAGE") return { act: "ignore", why: "không phải chữ hay ảnh" };
  if (!input.isGroup) return { act: "direct" };
  const r = addressedToAccount({ text: input.text, mentions: input.mentions, ownUid: input.ownUid, names: input.names });
  return r.addressed ? { act: "group", text: r.text } : { act: "ignore", why: "tin trong nhóm không tag tài khoản" };
}
