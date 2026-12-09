import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { fmtAgo } from "@/lib/fb/format";
import { roleLabel } from "@/lib/roles";
import { getZaloSettings } from "@/lib/zalo/settings";
import { loadMyZalo, loadPairedZalo } from "@/lib/zalo/staff";
import { loadBotViews } from "../../bot-data";
import { BotDetail } from "./bot-detail";

export const metadata: Metadata = { title: "Zalo: bot" };

const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" });

/**
 * Trang riêng của một bot Zalo (D150): mọi việc với bot đó ở một chỗ, theo đúng thứ tự cần làm (kết nối, tên, ghép nối, nhóm).
 * Chỉ chủ bot và quản lý vào được; `id` = "env" là bot đặt trong file .env (chỉ quản lý).
 */
export default async function ZaloBotPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [bot] = id.length <= 40 ? await loadBotViews(user, id) : [];
  if (!bot || !bot.canManage) redirect("/admin/connections/zalo");
  const isAdmin = user.role === "ADMIN";

  const [settings, people, groups, my, owners] = await Promise.all([
    getZaloSettings(),
    loadPairedZalo({ botId: bot.id }),
    db.zaloGroup.findMany({ where: { botId: bot.id }, orderBy: { createdAt: "asc" } }),
    loadMyZalo(user.id),
    isAdmin && bot.id !== null ? db.user.findMany({ where: { isActive: true }, orderBy: [{ role: "asc" }, { name: "asc" }], select: { id: true, name: true, role: true } }) : [],
  ]);

  return (
    <BotDetail
      bot={bot}
      isAdmin={isAdmin}
      isHttps={getEnv().APP_URL.startsWith("https://")}
      zaloOn={settings.enabled}
      pairingOn={settings.enabled && settings.pairing}
      myCode={my?.code ?? null}
      iAmPaired={people.some((p) => p.userId === user.id)}
      people={people.map((p) => ({ contactId: p.contactId, zaloName: p.zaloName, userName: p.userName, isMe: p.userId === user.id, lastCommand: p.lastCommandAt ? fmtAgo(p.lastCommandAt) : null }))}
      groups={groups.map((g) => ({ id: g.id, chatId: g.chatId, name: g.name, isActive: g.isActive, lastSeen: g.lastSeenAt ? fmt.format(g.lastSeenAt) : null, botId: g.botId ?? "", pinFeed: g.pinFeed, isInternal: g.isInternal }))}
      owners={owners.map((o) => ({ id: o.id, label: `${o.name} (${roleLabel(o.role)})` }))}
    />
  );
}
