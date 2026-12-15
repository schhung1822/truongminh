import "server-only";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { fmtAgo, fmtDateTime } from "@/lib/fb/format";
import { dayKey } from "@/lib/time";
import { botBucket, canManageBot, isBotAdmin } from "@/lib/zalo/bot-access";
import { botRoleOf } from "@/lib/zalo/bot-roles";
import { getZaloSettings } from "@/lib/zalo/settings";
import { botKeyOf, loadBotUsage, type BotUsage } from "@/lib/zalo/usage";
import type { BotView } from "./bot-types";

/**
 * Các bot Zalo mà một người được THẤY ở Kết nối > Zalo (D150), kèm số liệu dùng để vẽ thẻ:
 * - quản lý: mọi bot (bot của mình, bot chung của xưởng, bot của từng nhân viên);
 * - người khác: bot của chính mình, và bot chung của xưởng ở dạng chỉ xem (để biết nhắn bot nào mà ghép nối).
 * Bot đặt trong .env đứng đầu nhóm bot chung. `only` = chỉ lấy đúng một bot (trang của bot đó): "env" hoặc id.
 */
export async function loadBotViews(user: SessionUser, only?: string): Promise<BotView[]> {
  const env = getEnv();
  const admin = isBotAdmin(user);
  const wantEnv = !only || only === "env";
  const where = only && only !== "env" ? { id: only } : admin ? {} : { OR: [{ ownerId: user.id }, { ownerId: null }] };

  const [settings, rows, usage] = await Promise.all([
    getZaloSettings(),
    only === "env"
      ? []
      : db.zaloBot.findMany({
          where,
          orderBy: { createdAt: "asc" },
          include: { owner: { select: { id: true, name: true, isActive: true } }, _count: { select: { groups: true } } },
        }),
    loadBotUsage(),
  ]);
  // người khác không được thấy bot riêng của nhau, kể cả khi mở thẳng đường dẫn
  const visible = rows.filter((b) => admin || b.ownerId === null || b.ownerId === user.id);
  const showEnv = wantEnv && !!env.ZALO_BOT_TOKEN;
  if (visible.length === 0 && !showEnv) return [];

  const ids = visible.map((b) => b.id);
  // bot .env không có dòng trong zalo_bots: nhóm và hội thoại của nó có botId trống
  const scope = showEnv ? { OR: [{ botId: { in: ids } }, { botId: null }] } : { botId: { in: ids } };
  const [envGroups, peopleRows, staffRows] = await Promise.all([
    showEnv ? db.zaloGroup.count({ where: { botId: null, contactId: null } }) : 0,
    // người đã nhắn riêng với từng bot (hội thoại của tài khoản Zalo cá nhân không tính cho bot)
    db.zaloContact.groupBy({ by: ["botId"], where: { chatType: "PRIVATE", accountId: null, ...scope }, _count: { _all: true } }),
    db.zaloContact.findMany({
      where: { role: "STAFF", chatType: "PRIVATE", accountId: null, ...scope },
      orderBy: { displayName: "asc" },
      select: { botId: true, displayName: true, user: { select: { name: true } } },
    }),
  ]);
  const people = new Map(peopleRows.map((r) => [r.botId, r._count._all]));
  const staffOf = (botId: string | null) => [...new Set(staffRows.filter((s) => s.botId === botId).map((s) => s.user?.name ?? s.displayName))];
  const usageOf = (botId: string | null): BotView["usage"] => {
    const u: BotUsage | undefined = usage.get(botKeyOf(botId));
    if (!u) return { sent: 0, since: null, quotaHit: null };
    // bắt đầu đếm sau ngày 1 của tháng thì số tháng này chưa đủ: ghi rõ đếm từ ngày nào
    const day = u.since ? dayKey(u.since, env.APP_TIMEZONE) : null; // "2026-11-28"
    const startedLate = day !== null && Number(day.slice(8, 10)) > 1;
    return { sent: u.sent, since: startedLate ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : null, quotaHit: u.quotaHitAt ? fmtDateTime(u.quotaHitAt) : null };
  };

  const out: BotView[] = [];
  if (showEnv) {
    out.push({
      id: null,
      key: "env",
      name: "Bot trong file .env",
      tagName: null,
      accountName: null,
      role: settings.envBotRole,
      isActive: true,
      locked: null,
      owner: null,
      bucket: "shared",
      canManage: admin,
      canJoinGroups: null,
      groups: envGroups,
      people: people.get(null) ?? 0,
      staff: staffOf(null),
      usage: usageOf(null),
      webhookReady: !!env.ZALO_WEBHOOK_SECRET,
      webhookSetAt: null,
      lastChecked: null,
      lastError: null,
      tokenHint: admin ? (env.ZALO_BOT_TOKEN ?? "").slice(-4) : null,
    });
  }
  for (const b of visible) {
    const manage = canManageBot(user, b);
    out.push({
      id: b.id,
      key: b.id,
      name: b.name,
      tagName: b.tagName,
      accountName: b.accountName,
      role: botRoleOf(b.role),
      isActive: b.isActive,
      locked: b.lockedAt ? { at: fmtDateTime(b.lockedAt), note: b.lockedNote } : null,
      owner: b.owner ? { id: b.owner.id, name: b.owner.name, active: b.owner.isActive } : null,
      bucket: botBucket(user, b),
      canManage: manage,
      canJoinGroups: b.canJoinGroups,
      groups: b._count.groups,
      people: people.get(b.id) ?? 0,
      staff: staffOf(b.id),
      usage: usageOf(b.id),
      webhookReady: true,
      webhookSetAt: b.webhookSetAt ? fmtDateTime(b.webhookSetAt) : null,
      lastChecked: b.lastCheckedAt ? fmtAgo(b.lastCheckedAt) : null,
      // lỗi gốc có thể lộ địa chỉ máy chủ: chỉ người sửa được bot mới xem
      lastError: manage ? b.lastError : null,
      tokenHint: manage ? b.tokenHint : null,
    });
  }
  return out;
}
