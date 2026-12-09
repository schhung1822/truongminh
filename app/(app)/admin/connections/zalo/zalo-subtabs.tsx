"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const BASE = "/admin/connections/zalo";

const TABS = [
  { href: BASE, label: "Bot" },
  { href: `${BASE}/groups`, label: "Nhóm" },
  { href: `${BASE}/people`, label: "Nhân viên và quyền" },
  { href: `${BASE}/settings`, label: "Cài đặt chung" },
  { href: `${BASE}/activity`, label: "Hoạt động" },
  { href: `${BASE}/accounts`, label: "Zalo cá nhân" },
];

/**
 * Các mục con của Kết nối > Zalo (D150), chỉ quản lý thấy: nhân viên chỉ có mục Bot nên không cần thanh chọn. Mục Bot sáng
 * cả khi đang ở trang riêng của một bot (./bot/...).
 */
export function ZaloSubTabs({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Các mục của Zalo" className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm">
      {isAdmin &&
        TABS.map((t) => {
          const active = t.href === BASE ? pathname === BASE || pathname.startsWith(`${BASE}/bot/`) : pathname === t.href || pathname.startsWith(t.href + "/");
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn("rounded-md px-3 py-1.5 transition-colors", active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")}
            >
              {t.label}
            </Link>
          );
        })}
      <Link href="/zalo/guide" className="ml-auto flex items-center gap-1.5 rounded-md px-3 py-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <BookOpenIcon className="size-4" /> Hướng dẫn sử dụng
      </Link>
    </nav>
  );
}
