import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { loadAccountGroups } from "@/lib/zalo/personal/overview";
import { summarizeGroups } from "@/lib/zalo/personal/overview-stats";
import { AccountsBoard, type AccountRow } from "../accounts-board";

export const metadata: Metadata = { title: "Zalo: tài khoản cá nhân" };

/** Kết nối > Zalo > Zalo cá nhân (chỉ quản lý): các tài khoản Zalo cá nhân đăng nhập bằng mã QR, dùng cho Hộp thư Zalo. */
export default async function ZaloAccountsPage() {
  await requireAdmin();
  const rows = await db.zaloAccount.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { contacts: true } } } });
  // vài tài khoản là cùng: đếm tổng quan bằng đúng dữ liệu mà hộp quản lý nhóm sẽ hiện
  const summaries = new Map(await Promise.all(rows.map(async (a) => [a.id, summarizeGroups(await loadAccountGroups(a.id))] as const)));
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
    summary: summaries.get(a.id)!,
  }));
  return <AccountsBoard accounts={accounts} />;
}
