"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type BoardTab = { id: string; name: string; pinCount: number; href: string };

/** Bề ngang phần mép bị lớp mờ và nút mũi tên che: tab nằm trong vùng này coi như chưa thấy rõ. */
const EDGE_PX = 56;

/**
 * Dải tab chọn board. Board nhiều hơn bề ngang trang thì dải lướt ngang được (vuốt, bàn di, Shift + lăn chuột) nhưng
 * KHÔNG hiện thanh cuộn của trình duyệt: mép nào còn board bị khuất thì mép đó mờ dần và có nút mũi tên để lướt tới.
 * Tab đang chọn tự trượt vào giữa nếu nó đang bị khuất (mở trang bằng link tới một board ở cuối dãy, hoặc vừa bấm
 * một tab nằm sát mép).
 */
export function BoardTabs({ tabs, activeId }: { tabs: BoardTab[]; activeId: string | null }) {
  const scroller = useRef<HTMLElement | null>(null);
  const [hidden, setHidden] = useState({ left: false, right: false });
  const positioned = useRef(false);

  // Mép nào còn board bị khuất: đo lại mỗi khi lướt và khi khung đổi bề ngang (ResizeObserver cũng tự gọi một lần lúc đầu).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setHidden((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, []);

  // Đưa tab đang chọn vào giữa nếu nó bị khuất. Chỉ lướt dải tab (scrollTo trên chính nó), không dùng scrollIntoView vì
  // hàm đó kéo cả trang lên theo. Lần đầu nhảy thẳng tới nơi, các lần sau trượt mượt.
  useEffect(() => {
    const el = scroller.current;
    const tab = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !tab) return;
    const box = el.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    if (rect.left < box.left + EDGE_PX || rect.right > box.right - EDGE_PX) {
      el.scrollTo({ left: el.scrollLeft + rect.left - box.left - (box.width - rect.width) / 2, behavior: positioned.current ? "smooth" : "auto" });
    }
    positioned.current = true;
  }, [activeId]);

  const page = (direction: -1 | 1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: direction * Math.max(el.clientWidth - 2 * EDGE_PX, 120), behavior: "smooth" });
  };

  return (
    <div className="relative">
      <nav
        ref={scroller}
        aria-label="Chọn board Pinterest"
        className="flex gap-5 overflow-x-auto border-b [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 px-0.5 pb-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
              aria-current={active ? "page" : undefined}
            >
              {tab.name}
              {/* số ảnh của board, trong chấm tròn màu đỏ Pinterest */}
              <span
                className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E60023] px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums"
                aria-label={`${tab.pinCount} ảnh`}
              >
                {tab.pinCount}
              </span>
            </Link>
          );
        })}
      </nav>
      <EdgeArrow side="left" show={hidden.left} onClick={() => page(-1)} />
      <EdgeArrow side="right" show={hidden.right} onClick={() => page(1)} />
    </div>
  );
}

/**
 * Lớp mờ ở một mép kèm nút mũi tên, chỉ hiện khi mép đó còn board bị khuất. Nút chỉ dành cho chuột (tabIndex -1, ẩn với
 * trình đọc màn hình): dùng bàn phím thì Tab qua từng board, trình duyệt tự lướt tới.
 */
function EdgeArrow({ side, show, onClick }: { side: "left" | "right"; show: boolean; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <div
      aria-hidden
      className={cn(
        // bottom-px: chừa lại đường kẻ dưới của dải tab, không để lớp mờ che mất
        "pointer-events-none absolute top-0 bottom-px flex w-16 items-start from-background from-45% to-transparent transition-opacity duration-200",
        side === "left" ? "left-0 justify-start bg-linear-to-r" : "right-0 justify-end bg-linear-to-l",
        show ? "opacity-100" : "opacity-0",
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        onClick={onClick}
        title={side === "left" ? "Các board phía trước" : "Các board phía sau"}
        className={cn(
          "-mt-0.5 flex size-6 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm transition-colors hover:text-foreground",
          show && "pointer-events-auto",
        )}
      >
        <Icon className="size-4" />
      </button>
    </div>
  );
}
