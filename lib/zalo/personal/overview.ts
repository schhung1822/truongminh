import "server-only";
import { db } from "@/lib/db";
import { chatUsage30d, NO_CHAT } from "../agent/converse/usage";
import { portraitsOf } from "../agent/insight-store";
import { syncPersonalCareGroups } from "../care-personal-load";
import { sortGroups, type GroupCare, type PersonalGroup } from "./overview-stats";

/** Nạp dữ liệu cho trang quản lý nhóm của một tài khoản Zalo cá nhân (tổng quan và chi tiết từng nhóm). */

const DAY = 86400_000;

/** Số liệu kịch bản chăm sóc của các dòng nhóm cho trước. */
async function careNumbers(groups: { id: string; requireApproval: boolean }[]): Promise<Map<string, Pick<GroupCare, "pending" | "waiting" | "sent30d" | "nextAt">>> {
  if (groups.length === 0) return new Map();
  const ids = groups.map((g) => g.id);
  const [open, sent] = await Promise.all([
    db.zaloPost.findMany({ where: { groupId: { in: ids }, status: { in: ["PLANNED", "FAILED"] } }, orderBy: { scheduledAt: "asc" }, select: { groupId: true, status: true, approvedAt: true, scheduledAt: true } }),
    db.zaloPost.groupBy({ by: ["groupId"], where: { groupId: { in: ids }, status: "SENT", sentAt: { gte: new Date(Date.now() - 30 * DAY) } }, _count: { _all: true } }),
  ]);
  const sentOf = new Map(sent.map((s) => [s.groupId, s._count._all]));
  return new Map(
    groups.map((g) => {
      const mine = open.filter((p) => p.groupId === g.id);
      return [
        g.id,
        {
          pending: mine.length,
          waiting: g.requireApproval ? mine.filter((p) => p.status === "PLANNED" && !p.approvedAt).length : 0,
          sent30d: sentOf.get(g.id) ?? 0,
          nextAt: mine.find((p) => p.status === "PLANNED")?.scheduledAt.toISOString() ?? null,
        },
      ];
    }),
  );
}

/**
 * Các nhóm mà tài khoản đã thấy tin ít nhất một lần (nhóm chưa có tin nào từ lúc kết nối thì chưa có), nhóm đang bật xếp trước.
 * Nhóm chưa bật chỉ có dòng tên: tin và ảnh của nó không được lưu (D196).
 */
export async function loadAccountGroups(accountId: string): Promise<PersonalGroup[]> {
  // nhóm "Có khách" bật trước khi có kịch bản chăm sóc (D180) cũng phải có dòng để thiết lập được
  await syncPersonalCareGroups().catch((e) => console.error("Không đồng bộ được nhóm vào kịch bản chăm sóc:", e instanceof Error ? e.message : e));

  const rows = await db.zaloContact.findMany({
    where: { accountId, chatType: "GROUP" },
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }],
    take: 1000,
    select: {
      id: true,
      chatId: true,
      displayName: true,
      avatarUrl: true,
      agentMode: true,
      lastMessageAt: true,
      lastMessageText: true,
      sampleFeed: true,
      chatOn: true,
      learnedInsight: true,
      customerId: true,
      customer: { select: { name: true } },
      careGroup: { select: { id: true, careEnabled: true, postsPerWeek: true, postsPerDay: true, requireApproval: true, logoPosts: true, insight: true } },
    },
  });
  if (rows.length === 0) return [];

  const customerIds = rows.map((r) => r.customerId).filter((x): x is string => !!x);
  const [messages, brands, numbers, chats, portraits] = await Promise.all([
    db.zaloMessage.groupBy({ by: ["contactId"], where: { contactId: { in: rows.map((r) => r.id) }, direction: "IN", createdAt: { gte: new Date(Date.now() - 7 * DAY) } }, _count: { _all: true } }),
    customerIds.length ? db.brand.findMany({ where: { customerId: { in: customerIds } }, select: { customerId: true, logos: { orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } } } }) : [],
    careNumbers(rows.map((r) => r.careGroup).filter((g): g is NonNullable<typeof g> => !!g)),
    chatUsage30d(rows),
    portraitsOf(rows.filter((r) => r.agentMode === "CUSTOMER")),
  ]);
  const messagesOf = new Map(messages.map((m) => [m.contactId, m._count._all]));
  const logosOf = new Map<string, { id: string; createdAt: Date }[]>();
  for (const b of brands) logosOf.set(b.customerId, [...(logosOf.get(b.customerId) ?? []), ...b.logos]);

  return sortGroups(
    rows.map((r): PersonalGroup => {
      const logos = (r.customerId ? (logosOf.get(r.customerId) ?? []) : []).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const care = r.careGroup;
      return {
        id: r.id,
        name: r.displayName,
        avatarUrl: r.avatarUrl,
        mode: r.agentMode === "CUSTOMER" || r.agentMode === "INTERNAL" ? r.agentMode : null,
        lastMessageAt: r.lastMessageAt ? r.lastMessageAt.toISOString() : null,
        lastMessageText: r.lastMessageText,
        messages7d: messagesOf.get(r.id) ?? 0,
        sampleFeed: r.sampleFeed,
        chatOn: r.chatOn,
        chat30d: chats.get(r.id) ?? NO_CHAT,
        folder: r.customer ? { name: r.customer.name, logos: logos.length, logoId: logos[0]?.id ?? null } : null,
        portrait: portraits.get(r.id) ?? [],
        care: care
          ? {
              id: care.id,
              careEnabled: care.careEnabled,
              postsPerWeek: care.postsPerWeek,
              postsPerDay: care.postsPerDay,
              requireApproval: care.requireApproval,
              logoPosts: care.logoPosts,
              insight: care.insight ?? "",
              ...(numbers.get(care.id) ?? { pending: 0, waiting: 0, sent30d: 0, nextAt: null }),
            }
          : null,
      };
    }),
  );
}
