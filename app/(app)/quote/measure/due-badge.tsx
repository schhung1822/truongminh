"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** "còn 12 phút", "còn 1 giờ 05 phút", "quá hạn 8 phút". */
export function dueText(msLeft: number): string {
  const minutes = Math.floor(Math.abs(msLeft) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const span = h > 0 ? `${h} giờ ${String(m).padStart(2, "0")} phút` : `${m} phút`;
  return msLeft >= 0 ? `còn ${span}` : `quá hạn ${span}`;
}

/** Đếm ngược tới hạn xử lý của một yêu cầu đo (hạn đã tính theo giờ làm ở máy chủ). Quá hạn thì báo đỏ. */
export function DueBadge({ dueAt, dueLabel }: { dueAt: string; dueLabel: string }) {
  const due = new Date(dueAt).getTime();
  // lần vẽ đầu ở máy chủ chưa có giờ của trình duyệt: hiện giờ hạn, sau đó mới đếm ngược
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, []);

  const left = now === null ? null : due - now;
  const overdue = left !== null && left < 0;
  const soon = left !== null && left >= 0 && left <= 10 * 60_000;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums",
        overdue
          ? "border-red-300 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          : soon
            ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
            : "border-border bg-muted text-foreground",
      )}
      title={`Hạn ${dueLabel}`}
    >
      {left === null ? `Hạn ${dueLabel}` : `${dueText(left)} · hạn ${dueLabel}`}
    </span>
  );
}
