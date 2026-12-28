import { stripTag } from "../agent/parse";

/**
 * Tin trong nhóm có đang gọi tài khoản Zalo cá nhân này không (D165). Phần thuần, có test.
 *
 * Khác bot: tài khoản cá nhân nhận MỌI tin trong nhóm, kể cả tin người ta nói chuyện với nhau hay với chính chủ. Nên chỉ coi là
 * lệnh khi tin @tag đúng tài khoản này:
 * - ưu tiên danh sách "mentions" Zalo gắn vào tin (người gõ @ rồi chọn đúng tên trong gợi ý), có mã người dùng nên không
 *   nhầm tên;
 * - người gõ tay "@Tên" (không chọn gợi ý) thì Zalo không gắn mention: nhận theo tên tài khoản, bắt buộc có dấu @ ngay trước.
 * Trả lời (reply) vào tin của tài khoản được xét riêng ở triage.ts và agent.ts (D214): chỉ tính là gọi khi tin gốc do TRỢ LÝ gửi. Tin
 * chính chủ gõ tay trên điện thoại cũng mang mã của tài khoản này, mà trả lời chính chủ thì không phải là ra lệnh cho trợ lý.
 */

export type MentionRef = { uid: string; pos: number; len: number; type?: number };

export type Addressing = { addressed: boolean; text: string };

const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * @param text nội dung tin (đã là chữ)
 * @param mentions danh sách mention Zalo gắn vào tin
 * @param ownUid mã Zalo của chính tài khoản
 * @param names các tên gọi tài khoản này (tên tài khoản trên Zalo, tên gõ ở Cài đặt chung)
 * Trả về `text` đã bỏ chữ "@Tên" của tài khoản.
 */
export function addressedToAccount(input: { text: string; mentions?: MentionRef[] | null; ownUid: string | null; names: string[] }): Addressing {
  const { text, ownUid } = input;
  const own = (input.mentions ?? []).filter((m) => ownUid && m.uid === ownUid && m.type !== 1 && Number.isFinite(m.pos) && Number.isFinite(m.len) && m.len > 0 && m.pos >= 0 && m.pos + m.len <= text.length);
  if (own.length > 0) {
    // cắt từ cuối về đầu để vị trí các đoạn phía trước không bị lệch
    let out = text;
    for (const m of [...own].sort((a, b) => b.pos - a.pos)) out = `${out.slice(0, m.pos)} ${out.slice(m.pos + m.len)}`;
    return { addressed: true, text: squeeze(out) };
  }
  const names = input.names.map((n) => n.trim()).filter(Boolean);
  if (names.length > 0) {
    // names rỗng thì stripTag coi mọi tin là lệnh, nên chỉ gọi khi có tên; tên đưa vào ô "aliases" để buộc phải có dấu @ ngay trước
    const probe = stripTag(text, [], names);
    if (probe.text !== text.trim()) return { addressed: true, text: probe.text };
  }
  return { addressed: false, text: squeeze(text) };
}
