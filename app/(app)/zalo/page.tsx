import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { loadAccounts, loadContacts } from "@/lib/zalo/inbox-load";
import { getZaloSettings } from "@/lib/zalo/settings";
import { Inbox } from "./inbox";

export const metadata: Metadata = { title: "Hộp thư Zalo" };

export default async function ZaloInboxPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const user = await requireUser();
  const s = await getZaloSettings();

  if (!s.enabled || !s.inbox) {
    return (
      <div className="flex flex-col gap-3 p-4 md:p-8">
        <h1 className="text-2xl font-semibold">Hộp thư Zalo</h1>
        <p className="text-muted-foreground">
          Hộp thư Zalo đang tắt.{" "}
          {user.role === "ADMIN" ? (
            <>
              Bật lại ở <Link href="/admin/settings" className="underline">Hệ thống &gt; Cấu hình</Link> (công tắc Hộp thư Zalo); Zalo cũng phải đang bật ở{" "}
              <Link href="/admin/connections/zalo/settings" className="underline">Kết nối &gt; Zalo &gt; Cài đặt chung</Link>.
            </>
          ) : (
            "Báo quản trị viên nếu cần dùng."
          )}
        </p>
      </div>
    );
  }

  const [{ c }, contacts, accounts] = await Promise.all([searchParams, loadContacts(), loadAccounts()]);

  // hộp thư dùng hết vùng nội dung (inbox.tsx), nên trang không có tiêu đề hay lề riêng
  return <Inbox initial={contacts} initialAccounts={accounts.accounts} initialBotUnread={accounts.botUnread} initialActiveId={c?.slice(0, 191) || null} isAdmin={user.role === "ADMIN"} />;
}
