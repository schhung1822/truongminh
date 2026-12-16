import "server-only";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getKieCredits } from "@/lib/providers";
import type { AlertLogEntry } from "./engine";
import { channelsOf, type AlertGroup, type Channel } from "./rules";
import { loadState } from "./store";

/** Dữ liệu cho mục "Cảnh báo quản lý" ở Kết nối > Zalo > Cài đặt chung (D187). */

export type RecipientOption = {
  userId: string;
  name: string;
  role: string;
  channels: Channel[];
};

export type ActiveAlert = {
  key: string;
  group: AlertGroup;
  title: string;
  detail: string;
  /** lúc bắt đầu có vấn đề, đã định dạng theo múi giờ của web */
  sinceText: string;
  /** đã báo cho quản lý chưa (false = đang chờ hoặc gửi chưa được) */
  alerted: boolean;
  repeats: number;
};

export type AlertOverview = {
  recipients: RecipientOption[];
  active: ActiveAlert[];
  /** mới nhất trước */
  log: (AlertLogEntry & { atText: string })[];
  kieProvider: boolean;
  /** số dư kie.ai lúc mở trang; null = không dùng kie.ai thật hoặc không hỏi được */
  balance: number | null;
};

/** Các tài khoản web đã ghép nối Zalo (chọn được làm người nhận), kèm các đường gửi tin tới họ. */
export async function loadRecipientOptions(): Promise<RecipientOption[]> {
  const contacts = await db.zaloContact.findMany({
    where: { role: "STAFF", chatType: "PRIVATE", userId: { not: null }, user: { isActive: true } },
    orderBy: { createdAt: "asc" },
    select: {
      chatId: true,
      userId: true,
      accountId: true,
      botId: true,
      account: { select: { name: true, status: true } },
      bot: { select: { name: true, isActive: true } },
      user: { select: { name: true, role: true } },
    },
  });
  const byUser = new Map<string, { name: string; role: string; rows: typeof contacts }>();
  for (const c of contacts) {
    if (!c.userId || !c.user) continue;
    const entry = byUser.get(c.userId) ?? { name: c.user.name, role: c.user.role, rows: [] };
    entry.rows.push(c);
    byUser.set(c.userId, entry);
  }
  return [...byUser.entries()]
    .map(([userId, e]) => ({
      userId,
      name: e.name,
      role: e.role,
      channels: channelsOf(
        e.rows.map((c) => ({
          chatId: c.chatId,
          accountId: c.accountId,
          accountName: c.account?.name ?? null,
          accountStatus: c.account?.status ?? null,
          botId: c.botId,
          botName: c.bot?.name ?? null,
          botActive: c.bot ? c.bot.isActive : null,
        })),
      ),
    }))
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name, "vi") : a.role === "ADMIN" ? -1 : 1));
}

export async function loadAlertOverview(): Promise<AlertOverview> {
  const kieProvider = getEnv().IMAGE_PROVIDER === "kie";
  const [recipients, state, balance] = await Promise.all([loadRecipientOptions(), loadState(), kieProvider ? getKieCredits() : Promise.resolve(null)]);
  const f = new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hourCycle: "h23" });
  const at = (ms: number) => f.format(new Date(ms));
  const active = Object.entries(state.slots)
    .sort((a, b) => a[1].since - b[1].since)
    .map(([key, s]) => ({ key, group: s.group, title: s.title, detail: s.detail, sinceText: at(s.since), alerted: s.alertedAt !== null, repeats: s.repeats }));
  const log = [...state.log].reverse().slice(0, 20).map((e) => ({ ...e, atText: at(e.at) }));
  return { recipients, active, log, kieProvider, balance };
}
