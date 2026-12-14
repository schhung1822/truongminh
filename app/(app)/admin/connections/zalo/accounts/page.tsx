import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { AccountsBoard, type AccountRow } from "../accounts-board";

export const metadata: Metadata = { title: "Zalo: tài khoản cá nhân" };

/** Kết nối > Zalo > Zalo cá nhân (chỉ quản lý): các tài khoản Zalo cá nhân đăng nhập bằng mã QR, dùng cho Hộp thư Zalo. */
export default async function ZaloAccountsPage() {
  await requireAdmin();
  const [rows, groupTotals, groupsOn] = await Promise.all([
    db.zaloAccount.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { contacts: true } } } }),
    db.zaloContact.groupBy({ by: ["accountId"], where: { accountId: { not: null }, chatType: "GROUP" }, _count: { _all: true } }),
    db.zaloContact.groupBy({ by: ["accountId"], where: { accountId: { not: null }, chatType: "GROUP", agentMode: { not: null } }, _count: { _all: true } }),
  ]);
  const totalOf = new Map(groupTotals.map((g) => [g.accountId, g._count._all]));
  const onOf = new Map(groupsOn.map((g) => [g.accountId, g._count._all]));
  const accounts: AccountRow[] = rows.map((a) => ({
    id: a.id,
    name: a.name,
    phone: a.phone,
    avatarUrl: a.avatarUrl,
    status: a.status,
    lastError: a.lastError,
    lastConnectedAt: a.lastConnectedAt ? a.lastConnectedAt.toISOString() : null,
    autoConnect: a.autoConnect,
    contacts: a._count.contacts,
    agentRole: a.agentRole,
    groupsOn: onOf.get(a.id) ?? 0,
    groupsTotal: totalOf.get(a.id) ?? 0,
  }));
  return <AccountsBoard accounts={accounts} />;
}
