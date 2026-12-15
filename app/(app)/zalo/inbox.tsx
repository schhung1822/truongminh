"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { BotIcon, MessageCircleIcon, MessagesSquareIcon, SearchIcon, XIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { listTime, type AccountOption, type ContactItem, type ListFilter } from "@/lib/zalo/inbox-view";
import type { Attachment } from "./attach";
import { Thread, type InfoState } from "./chat";
import { Avatar } from "./inbox-parts";

/**
 * Hộp thư Zalo nằm trọn vùng nội dung của hệ thống (giữ thanh đầu trang và menu), bố cục như ứng dụng nhắn tin: danh sách hội
 * thoại, khung chat và bảng thông tin. Màn hẹp thì danh sách và khung chat thay nhau hiện.
 */

const POLL_MS = 5000;

const FILTERS: { key: ListFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "unread", label: "Chưa đọc" },
  { key: "waiting", label: "Chờ người" },
  { key: "blocked", label: "Đã chặn" },
];

type Kind = "" | "private" | "group";

/* true sau khi đã chạy ở trình duyệt: giờ giấc chỉ tính ở máy người xem, không theo múi giờ của máy chủ. */
const noChange = () => () => {};

const Count = ({ n, className }: { n: number; className?: string }) =>
  n > 0 ? <span className={cn("flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white tabular-nums", className)}>{n > 99 ? "99+" : n}</span> : null;

/** Nút chọn xem tin của tài khoản nào: cùng kiểu nút tròn với các mục của trang Kết nối. */
function AccountPill({ active, label, unread, title, children, onClick }: { active: boolean; label: string; unread: number; title?: string; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={cn("flex h-9 shrink-0 items-center gap-2 rounded-full border pr-3 pl-2 text-[13px] font-medium transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}
    >
      {children}
      <span className="max-w-48 truncate">{label}</span>
      <Count n={unread} />
    </button>
  );
}

export function Inbox({
  initial,
  initialAccounts,
  initialBotUnread,
  initialActiveId,
  isAdmin,
}: {
  initial: ContactItem[];
  initialAccounts: AccountOption[];
  initialBotUnread: number;
  initialActiveId: string | null;
  isAdmin: boolean;
}) {
  const [contacts, setContacts] = useState(initial);
  const [accounts, setAccounts] = useState(initialAccounts);
  const [botUnread, setBotUnread] = useState(initialBotUnread);
  // "" = mọi tài khoản, "bot" = chỉ bot, còn lại là mã một tài khoản cá nhân
  const [account, setAccount] = useState("");
  const [filter, setFilter] = useState<ListFilter>("all");
  const [kind, setKind] = useState<Kind>("");
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string | null>(initialActiveId);
  const [info, setInfo] = useState<InfoState>(null);
  const [drafts] = useState(() => new Map<string, string>());
  const [trays] = useState(() => new Map<string, Attachment[]>());
  const inBrowser = useSyncExternalStore(noChange, () => true, () => false);

  const loadList = useCallback(async () => {
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (filter !== "all") sp.set("filter", filter);
      if (account) sp.set("account", account);
      const res = await fetch(`/api/zalo/contacts?${sp}`, { cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as { contacts: ContactItem[]; accounts: AccountOption[]; botUnread: number };
        setContacts(body.contacts);
        setAccounts(body.accounts);
        setBotUnread(body.botUnread);
      }
    } catch {
      /* mất mạng tạm thời: lần sau thử lại */
    }
  }, [q, filter, account]);

  useEffect(() => {
    // tải lại khi đổi bộ lọc/tìm kiếm, rồi cứ vài giây một lần
    const first = setTimeout(() => void loadList(), q ? 250 : 0);
    const t = setInterval(() => void loadList(), POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [loadList, q]);

  /** Mở một hội thoại; ghi vào địa chỉ trang để tải lại vẫn đứng đúng chỗ. */
  function open(id: string | null) {
    setActiveId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("c", id);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  }

  const shown = contacts.filter((c) => !kind || c.isGroup === (kind === "group"));
  const totalUnread = accounts.reduce((n, a) => n + a.unread, botUnread);

  return (
    // chiếm trọn vùng nội dung: cao đúng phần dưới thanh đầu trang (h-14), cuộn nằm trong từng cột
    <div className="flex h-[calc(100svh-3.5rem)] min-w-0 flex-1 flex-col md:gap-3 md:p-3">
      {/* không hiện tiêu đề: tên trang đã sáng ở menu bên trái; trình đọc màn hình vẫn có */}
      <h1 className="sr-only">Hộp thư Zalo</h1>
      {/* hàng tài khoản nằm ngoài khung, dùng hết bề ngang: màn rộng thì xuống dòng để thấy cả loạt (quá ba dòng mới cuộn),
          màn hẹp thì vuốt ngang; đang mở khung chat ở màn hẹp thì ẩn đi */}
      {accounts.length > 0 && (
        <div
          aria-label="Lọc theo tài khoản Zalo"
          role="group"
          className={cn("flex shrink-0 gap-2 overflow-x-auto border-b bg-card p-3 md:max-h-31 md:flex-wrap md:overflow-y-auto md:border-b-0 md:bg-transparent md:p-0", activeId && "hidden lg:flex")}
        >
          <AccountPill active={account === ""} label="Tất cả" unread={totalUnread} onClick={() => setAccount("")}>
            <MessagesSquareIcon className="ml-1 size-4" />
          </AccountPill>
          <AccountPill active={account === "bot"} label="Bot" unread={botUnread} title="Tin của bot Zalo" onClick={() => setAccount("bot")}>
            <BotIcon className="ml-1 size-4" />
          </AccountPill>
          {accounts.map((a) => (
            <AccountPill
              key={a.id}
              active={account === a.id}
              label={a.name}
              unread={a.unread}
              title={a.status === "CONNECTED" ? `Tài khoản ${a.name}` : `Tài khoản ${a.name} (chưa kết nối)`}
              onClick={() => setAccount(a.id)}
            >
              <span className="relative">
                <Avatar name={a.name} url={a.avatarUrl} className="size-6 text-[10px]" />
                <span className={cn("absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-card", a.status === "CONNECTED" ? "bg-emerald-500" : "bg-muted-foreground/50")} />
              </span>
            </AccountPill>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-hidden bg-card md:rounded-xl md:border">
        <aside className={cn("flex w-full min-w-0 flex-col border-r lg:w-80 lg:shrink-0 2xl:w-88", activeId && "hidden lg:flex")}>
          <div className="flex flex-col gap-2.5 border-b p-3">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên" className="h-9 pr-8 pl-9" aria-label="Tìm hội thoại" />
                {q && (
                  <button type="button" onClick={() => setQ("")} className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Xóa chữ tìm">
                    <XIcon className="size-4" />
                  </button>
                )}
              </div>
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Lọc nhóm hay cá nhân" className="h-9 w-[6.5rem] shrink-0 text-xs">
                <option value="">Mọi loại</option>
                <option value="group">Nhóm</option>
                <option value="private">Cá nhân</option>
              </NativeSelect>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn("rounded-md px-2 py-1 text-xs transition-colors", filter === f.key ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <ul aria-label="Danh sách hội thoại" className="min-h-0 flex-1 overflow-y-auto">
            {shown.length === 0 && (
              <li className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
                <MessageCircleIcon className="size-8 opacity-40" />
                {contacts.length === 0 && !q && filter === "all" ? "Chưa có hội thoại nào." : "Không có hội thoại nào khớp."}
              </li>
            )}
            {shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={activeId === c.id ? "true" : undefined}
                  className={cn("flex w-full items-center gap-3 border-b px-3 py-2.5 text-left transition-colors", activeId === c.id ? "bg-muted" : "hover:bg-muted/50")}
                >
                  <Avatar name={c.name} url={c.avatarUrl} group={c.isGroup} className="size-11" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>{c.name}</span>
                      <span className={cn("shrink-0 text-[11px]", c.unread > 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>{inBrowser ? listTime(c.lastAt) : ""}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-[13px]", c.unread > 0 ? "text-foreground" : "text-muted-foreground")}>{c.lastText ?? ""}</span>
                      {c.needsHuman && <span className="shrink-0 rounded bg-amber-100 px-1.5 text-[10px] font-medium text-amber-800">Chờ người</span>}
                      <Count n={c.unread} className="shrink-0" />
                    </span>
                    {/* đang xem chung mọi tài khoản thì ghi rõ tin vào số nào */}
                    {!account && accounts.length > 1 && <span className="truncate text-[11px] text-muted-foreground">qua {c.accountName ?? "Bot Zalo"}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section aria-label="Khung chat" className={cn("min-w-0 flex-1", activeId ? "flex" : "hidden lg:flex")}>
          {activeId ? (
            <Thread key={activeId} id={activeId} isAdmin={isAdmin} info={info} onInfo={setInfo} drafts={drafts} trays={trays} onBack={() => open(null)} onChanged={loadList} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-muted/40 p-6 text-center">
              <span className="flex size-16 items-center justify-center rounded-full border bg-card">
                <MessagesSquareIcon className="size-7 text-muted-foreground" />
              </span>
              <p className="font-semibold">Chọn một hội thoại</p>
              <p className="max-w-sm text-sm text-muted-foreground">Tin của bot Zalo và các tài khoản Zalo cá nhân đều ở đây. Bấm một hội thoại bên trái để xem và trả lời.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
