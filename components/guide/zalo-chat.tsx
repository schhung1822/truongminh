import { cn } from "@/lib/utils";

export type ChatMessage = { from: "me" | "bot"; who: string; body: React.ReactNode };

/**
 * Hình MINH HỌA một đoạn chat Zalo (vẽ bằng HTML, không phải ảnh chụp thật) để người đọc hình dung cách nhắn bot.
 * Chú thích bên dưới luôn ghi rõ là minh họa.
 */
export function ZaloChat({ title, sub, caption, messages }: { title: string; sub: string; caption: string; messages: ChatMessage[] }) {
  return (
    <figure>
      <div className="overflow-hidden rounded-2xl border border-slate-300 bg-[#e7edf5] text-sm shadow-sm">
        <div className="flex items-center gap-3 bg-[#0a68d8] px-4 py-2.5 text-white">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
            {title.slice(0, 1)}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-semibold">{title}</p>
            <p className="truncate text-xs text-white/80">{sub}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2 p-3.5">
          {messages.map((m, i) => (
            <div key={i} className={cn("max-w-[85%] rounded-xl px-3 py-2 leading-5 shadow-sm", m.from === "me" ? "self-end bg-[#d5e9ff]" : "self-start bg-white")}>
              <p className={cn("text-xs font-bold", m.from === "me" ? "text-[#20548f]" : "text-[#0a68d8]")}>{m.who}</p>
              <div className="text-neutral-800">{m.body}</div>
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 text-[13px] leading-5 text-neutral-500">{caption}</figcaption>
    </figure>
  );
}

/** Chỗ tag bot trong tin nhắn minh họa. */
export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold text-[#0a68d8]">{children}</span>;
}

/** Các ô ảnh giả trong tin bot gửi ảnh. */
export function ChatImages({ labels }: { labels: string[] }) {
  return (
    <span className="mt-1.5 flex gap-1.5">
      {labels.map((l) => (
        <span key={l} className="flex h-10 w-14 items-center justify-center rounded-md border border-slate-300 bg-gradient-to-br from-slate-300 to-slate-100 text-[10px] text-slate-500">
          {l}
        </span>
      ))}
    </span>
  );
}
