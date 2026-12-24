"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { PlatformIcon, type Platform } from "./platform-icon";

type Tab = { href: string; label: string; /** ai thấy mục này: mọi người, người quản lý extension Facebook, hay chỉ quản trị viên */ who: "all" | "fb" | "admin"; platform?: Platform };

const TABS: Tab[] = [
  { href: "/admin/connections", label: "Tổng quan", who: "admin" },
  { href: "/admin/connections/extension", label: "Extension Facebook", who: "fb", platform: "facebook" },
  { href: "/admin/connections/pinterest", label: "Pinterest", who: "admin", platform: "pinterest" },
  { href: "/admin/connections/kie", label: "Kie.ai", who: "admin", platform: "kie" },
  { href: "/admin/connections/anthropic", label: "Claude (Anthropic)", who: "admin", platform: "anthropic" },
  { href: "/admin/connections/zalo", label: "Zalo", who: "all", platform: "zalo" },
];

/**
 * Thanh mục con của khu Hệ thống > Kết nối. Quản trị viên thấy hết; người khác thấy mục Zalo (bot của mình, D150), Marketing
 * thêm mục Extension Facebook (`fb`). Chỉ còn một mục thì không cần thanh chọn. Tổng quan chỉ sáng khi đúng /admin/connections.
 */
export function ConnectionsTabs({ isAdmin, fb }: { isAdmin: boolean; fb: boolean }) {
  const pathname = usePathname();
  const tabs = TABS.filter((t) => (t.who === "all" || isAdmin || (t.who === "fb" && fb)) && (t.who !== "fb" || fb));
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Các kết nối của hệ thống" className="flex flex-wrap items-center gap-1.5 border-b pb-3">
      {tabs.map((t) => {
        const active = t.href === "/admin/connections" ? pathname === t.href : pathname === t.href || pathname.startsWith(t.href + "/");
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
          >
            {/* nền trắng để logo có phần trong suốt (chữ P của Pinterest, logo kie.ai) vẫn rõ trên mục đang chọn màu tối */}
            {t.platform && <PlatformIcon platform={t.platform} className="size-[18px] rounded bg-white p-0.5" />}
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
