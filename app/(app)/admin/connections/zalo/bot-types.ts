import type { BotRole } from "@/lib/zalo/bot-roles";
import type { Tone } from "../status";

/**
 * Một bot Zalo như trang Kết nối > Zalo hiện ra cho NGƯỜI ĐANG XEM (D150). File thuần (không "use client") để trang máy chủ
 * và các thành phần trình duyệt dùng chung.
 */
export type BotView = {
  /** null = bot đặt trong file .env trên máy chủ */
  id: string | null;
  /** phần cuối của đường dẫn trang bot: id, hoặc "env" */
  key: string;
  /** tên gợi nhớ trong hệ thống */
  name: string;
  /** tên bot hiện trên Zalo, thứ gõ sau dấu @ trong nhóm; null = chưa nhập */
  tagName: string | null;
  /** mã bot Zalo trả về (bot.xxxx) */
  accountName: string | null;
  role: BotRole;
  isActive: boolean;
  /** quản lý đã vô hiệu hóa bot: chủ bot không tự bật lại được */
  locked: { at: string; note: string | null } | null;
  /** chủ bot; null = bot chung của xưởng */
  owner: { id: string; name: string; active: boolean } | null;
  /** với người đang xem: bot của tôi, bot chung của xưởng, hay bot của người khác (chỉ quản lý thấy) */
  bucket: "mine" | "shared" | "others";
  /** người đang xem sửa được bot này */
  canManage: boolean;
  canJoinGroups: boolean | null;
  groups: number;
  /** số người đã nhắn riêng với bot (Zalo giới hạn số người một bot tương tác) */
  people: number;
  /** tên nhân viên đã ghép nối với bot này */
  staff: string[];
  /** tin đã gửi tháng này do hệ thống đếm; `since` = "28/11" khi bắt đầu đếm giữa tháng; `quotaHit` = lúc Zalo báo hết hạn mức */
  usage: { sent: number; since: string | null; quotaHit: string | null };
  /** đủ điều kiện đăng ký webhook (bot .env cần có ZALO_WEBHOOK_SECRET) */
  webhookReady: boolean;
  webhookSetAt: string | null;
  lastChecked: string | null;
  lastError: string | null;
  /** vài ký tự cuối của token; chỉ có khi người xem sửa được bot */
  tokenHint: string | null;
};

/** Bot đã nhận được tin chưa: bot thường cần đã đăng ký webhook; bot .env không ghi lại lần đăng ký nên chỉ xét đủ cấu hình. */
export function receivesMessages(b: BotView): boolean {
  return b.id === null ? b.webhookReady : !!b.webhookSetAt;
}

/** Những điều cần để ý ở một bot, hiện thành nhãn ngắn trên thẻ của bot. */
export function issuesOf(b: BotView): { tone: Tone; text: string }[] {
  const out: { tone: Tone; text: string }[] = [];
  if (b.usage.quotaHit) out.push({ tone: "error", text: "Hết hạn mức tháng" });
  if (b.lastError) out.push({ tone: "error", text: "Có lỗi" });
  if (b.canJoinGroups === false) out.push({ tone: "warn", text: "Chưa được vào nhóm" });
  if (!receivesMessages(b)) out.push({ tone: "warn", text: "Chưa nhận được tin" });
  if (b.id !== null && !b.tagName) out.push({ tone: "warn", text: "Chưa có tên trên Zalo" });
  return out;
}

/** Trạng thái chung của bot: một nhãn duy nhất ở góc thẻ. */
export function statusOf(b: BotView): { tone: Tone; text: string } {
  if (b.locked) return { tone: "error", text: "Quản lý đã khóa" };
  if (!b.isActive) return { tone: "off", text: "Đang tắt" };
  const issues = issuesOf(b);
  if (issues.some((i) => i.tone === "error")) return { tone: "error", text: "Có lỗi" };
  if (issues.length > 0) return { tone: "warn", text: "Cần hoàn tất" };
  return { tone: "ok", text: "Đang chạy" };
}

/** Các bước để một bot dùng được trọn vẹn, theo đúng thứ tự người dùng cần làm. */
export type BotStepKey = "token" | "webhook" | "tag" | "pair" | "group";

export function botSteps(b: BotView): { key: BotStepKey; title: string; done: boolean }[] {
  return [
    { key: "token", title: "Kết nối token của bot", done: true },
    { key: "webhook", title: "Bot nhận được tin nhắn", done: receivesMessages(b) },
    { key: "tag", title: "Nhập tên bot trên Zalo", done: b.id === null || !!b.tagName },
    { key: "pair", title: "Ghép nối người dùng bot", done: b.staff.length > 0 },
    { key: "group", title: "Thêm bot vào nhóm", done: b.groups > 0 },
  ];
}
