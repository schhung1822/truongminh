"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** `extra`: mục không đánh số (ví dụ Tra cứu thêm), khớp với phần thân trang. */
export type GuideTocItem = {
  id: string;
  label: string;
  admin?: boolean;
  extra?: boolean;
};

/** Dòng mốc tính từ mép trên màn hình: mục nào đã cuộn qua dòng này là mục đang đọc (thanh đầu trang cao 3,5rem). */
const READ_LINE_PX = 120;

/**
 * Mục lục dính bên trái của trang Hướng dẫn Zalo: cuộn tới đâu đi theo tới đó và tô đậm mục đang đọc.
 * Dính dưới thanh đầu trang màu tối (cao 3,5rem, cũng dính), nên top là 4,5rem chứ không phải sát mép.
 */
export function GuideToc({ items }: { items: GuideTocItem[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = items[0]?.id ?? "";
      for (const item of items) {
        const el = document.getElementById(item.id);
        if (el && el.getBoundingClientRect().top <= READ_LINE_PX) current = item.id;
      }
      // cuộn chạm đáy trang thì mục cuối là mục đang đọc, dù tiêu đề của nó chưa lên tới dòng mốc
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = items.at(-1)?.id ?? current;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [items]);

  return (
    <nav aria-label="Mục lục" className="sidebar-scroll sticky top-[4.5rem] max-h-[calc(100svh-5.5rem)] overflow-y-auto rounded-2xl border bg-card p-4 shadow-sm">
      <p className="mb-3 px-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">Trong trang này</p>
      <ol className="space-y-0.5">
        {items.map((item, i) => {
          const on = item.id === active;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={on ? "location" : undefined}
                className={cn(
                  "flex gap-2 rounded-lg px-2 py-1.5 text-sm leading-5 transition-colors",
                  on ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className={cn("w-4 shrink-0 tabular-nums", on ? "text-primary" : "text-muted-foreground/70")}>{item.extra ? "·" : i + 1}</span>
                <span className="min-w-0">
                  {item.label}
                  {item.admin && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">QTV</span>}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
