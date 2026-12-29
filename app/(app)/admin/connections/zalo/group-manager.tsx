"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, CalendarDaysIcon, CheckIcon, FolderOpenIcon, Loader2Icon, PencilIcon, SaveIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES, isBotRole } from "@/lib/zalo/bot-roles";
import { chatAdvice, filterGroups, GROUP_FILTERS, keepOrder, summarizeGroups, type GroupCare, type GroupFilter, type PersonalGroup, type PersonalGroupMode } from "@/lib/zalo/personal/overview-stats";
import { saveGroupCareAction } from "@/app/(app)/zalo/care/actions";
import { ACCOUNT_STATUS, type AccountRow } from "./account-types";
import { listAccountGroupsAction, renameAccountAction, setAccountAgentAction, setGroupAgentModeAction, setGroupChatAction, setGroupSampleFeedAction } from "./account-actions";

/**
 * Hộp quản lý nhóm của một tài khoản Zalo cá nhân: bên trái là danh sách nhóm (lọc, tìm, bật tắt nhanh), bên phải là chi tiết
 * và thiết lập của nhóm đang chọn. Trên điện thoại hai phần thay nhau hiện.
 */

/** Vai trò chọn được cho tài khoản cá nhân: "Chỉ gửi tin" không có nghĩa ở đây, nên không đưa vào. */
export const AGENT_ROLES = BOT_ROLES.filter((r) => r !== "SILENT");

const MODES: { value: PersonalGroupMode; label: string; short: string; desc: string }[] = [
  { value: null, label: "Tắt", short: "Tắt", desc: "Trợ lý không nhận lệnh và không đăng bài vào nhóm này." },
  { value: "CUSTOMER", label: "Nhóm có khách", short: "Có khách", desc: "Nhận lệnh, giấu thông tin nội bộ. Có thư mục khách và kịch bản chăm sóc." },
  { value: "INTERNAL", label: "Nhóm nội bộ", short: "Nội bộ", desc: "Chỉ nhân viên xưởng. Trợ lý trả lời đầy đủ, duyệt kịch bản ngay tại đây." },
];
const toMode = (v: string): PersonalGroupMode => (v === "CUSTOMER" || v === "INTERNAL" ? v : null);

const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
const when = (iso: string | null) => (iso ? fmt.format(new Date(iso)) : null);

const VND_PER_USD = 26_000;
/** Mức dùng trò chuyện 30 ngày qua của nhóm; chưa có gì thì không ghi. */
function chatCost({ turns, usd, avgSec, failed, blocked }: PersonalGroup["chat30d"]): string | null {
  if (turns + failed + blocked === 0) return null;
  const vnd = Math.round((usd * VND_PER_USD) / 1000) * 1000;
  const trouble = [failed > 0 ? `${failed} lần Claude lỗi` : "", blocked > 0 ? `${blocked} lần chặn giá chưa tra` : ""].filter(Boolean).join(", ");
  return `30 ngày qua: ${turns.toLocaleString("vi-VN")} tin, khoảng ${vnd > 0 ? `${vnd.toLocaleString("vi-VN")} đ` : "dưới 1.000 đ"} tiền Claude, trung bình ${avgSec} giây mỗi tin.${trouble ? ` ${trouble}.` : ""}`;
}

/** Dòng nhắc dưới công tắc trò chuyện: hôm nay dùng tới đâu, hoặc có nên bật cho nhóm có khách này chưa. */
function ChatNote({ group, care }: { group: PersonalGroup; care: CareState }) {
  const { today } = group.chat30d;
  if (group.chatOn) {
    if (care.chatDailyMax <= 0) return null;
    const out = today >= care.chatDailyMax;
    return (
      <span className={cn("block text-xs", out ? "text-amber-700" : "text-muted-foreground")}>
        {out ? `Hôm nay đã đủ ${care.chatDailyMax} tin: trợ lý trả lời theo lệnh tới hết ngày.` : `Hôm nay ${today}/${care.chatDailyMax} tin.`}
      </span>
    );
  }
  if (group.mode !== "CUSTOMER") return null;
  const advice = chatAdvice(care.chatTrial);
  return <span className={cn("block text-xs", advice.ready ? "text-emerald-700" : "text-amber-700")}>{advice.text}</span>;
}

type Run = (id: string, work: () => Promise<{ error?: string; ok?: string }>) => Promise<void>;

export function GroupManagerDialog({ account, filter, onFilter, onOpenChange, onChanged }: { account: AccountRow | null; filter: GroupFilter; onFilter: (f: GroupFilter) => void; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={!!account} onOpenChange={onOpenChange}>
      {/* phải ghi sm: thì mới thắng được bề rộng mặc định sm:max-w-sm của hộp thoại; mở ra thì tiêu điểm ở cả hộp, không ở nút đổi tên */}
      <DialogContent ref={popup} initialFocus={popup} className="flex h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        {/* phần thân tự nạp danh sách khi hộp mở; đóng hộp là nó bị gỡ nên mở lại luôn bắt đầu sạch */}
        {account && <Manager key={account.id} account={account} filter={filter} onFilter={onFilter} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  );
}

/** Hộp thiết lập MỘT nhóm, mở thẳng từ khung chat: cùng phần chi tiết với hộp quản lý nhóm. */
export function GroupSettingsDialog({ open, accountId, groupId, onOpenChange, onChanged }: { open: boolean; accountId: string; groupId: string; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={popup} initialFocus={popup} className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="border-b p-4 pr-12">
          <DialogTitle>Thiết lập nhóm</DialogTitle>
          <DialogDescription>Thay đổi có hiệu lực từ tin kế tiếp.</DialogDescription>
        </DialogHeader>
        {open && <SingleGroup key={groupId} accountId={accountId} groupId={groupId} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  );
}

function SingleGroup({ accountId, groupId, onChanged }: { accountId: string; groupId: string; onChanged: () => void }) {
  const { groups, care, agentRole, error, saving, run } = useAccountGroups(accountId, onChanged);
  const group = groups?.find((g) => g.id === groupId) ?? null;
  const role = isBotRole(agentRole) ? agentRole : null;

  if (error) {
    return (
      <Alert variant="destructive" className="m-4 w-auto">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (groups === null) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" /> Đang tải...
      </div>
    );
  }
  if (!group) return <p className="p-6 text-sm text-muted-foreground">Không tìm thấy nhóm này trên tài khoản.</p>;

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {/* vai trò trợ lý là của cả tài khoản: đang tắt thì bật nhóm cũng chưa có tác dụng */}
      <div className={cn("flex flex-wrap items-center gap-2 rounded-lg border p-3", !role && "border-amber-300 bg-amber-50")}>
        <div className="min-w-48 flex-1">
          <Label htmlFor="single-role" className="text-sm">
            Vai trò trợ lý của tài khoản
          </Label>
          <p className="text-xs text-muted-foreground">{role ? "Áp dụng cho mọi nhóm của tài khoản này." : "Đang tắt: chưa nhóm nào nhận lệnh. Chọn một vai trò để trợ lý làm việc."}</p>
        </div>
        <NativeSelect id="single-role" value={role ?? ""} disabled={saving !== null} onChange={(e) => void run(group.id, () => setAccountAgentAction(accountId, e.target.value || null))} className="h-9 w-full sm:w-64">
          <option value="">Tắt (trợ lý không nhận lệnh)</option>
          {AGENT_ROLES.map((r) => (
            <option key={r} value={r}>
              {BOT_ROLE_LABEL[r]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <GroupDetail group={group} care={care} busy={saving !== null} run={run} onMode={(mode) => void run(group.id, () => setGroupAgentModeAction(group.id, mode))} />
    </div>
  );
}

function Avatar({ url, className }: { url: string | null; className: string }) {
  return url ? (
    <img src={url} alt="" className={cn("shrink-0 rounded-full border object-cover", className)} referrerPolicy="no-referrer" />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full border bg-muted", className)}>
      <UsersIcon className="size-4 text-muted-foreground" />
    </span>
  );
}

/** Nạp nhóm của một tài khoản và chạy các thay đổi trên chúng; dùng cho cả hộp quản lý lẫn hộp thiết lập một nhóm. */
/** Cài đặt chung mà hộp nhóm cần biết: kịch bản chăm sóc, tự đăng, mức quyền của người chưa ghép nối (D199), và việc thử trò chuyện (D216). */
type CareState = { on: boolean; autoRun: boolean; guestAccess: "FULL" | "LOOKUP" | "NONE"; /** số tin trò chuyện mỗi nhóm mỗi ngày, 0 = không giới hạn */ chatDailyMax: number; chatTrial: { turns: number; failed: number } };

const GUEST_ACCESS_NOTE = {
  FULL: "Ai trong nhóm tag tài khoản này cũng ra lệnh được như nhân viên, không cần ghép nối.",
  LOOKUP: "Ai trong nhóm tag tài khoản này cũng tra cứu, tính giá được mà không cần ghép nối; tạo ảnh thì chỉ nhân viên đã ghép nối.",
  NONE: "Chỉ nhân viên đã ghép nối tag tài khoản này mới ra lệnh được.",
} as const;

function useAccountGroups(accountId: string, onChanged: () => void) {
  const [groups, setGroups] = useState<PersonalGroup[] | null>(null);
  const [care, setCare] = useState<CareState>({ on: true, autoRun: false, guestAccess: "FULL", chatDailyMax: 0, chatTrial: { turns: 0, failed: 0 } });
  const [agentRole, setAgentRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const fetchGroups = useCallback(
    () => listAccountGroupsAction(accountId).catch(() => ({ error: "Không tải được danh sách nhóm.", groups: undefined, careOn: undefined, autoRun: undefined, agentRole: undefined, guestAccess: undefined, chatDailyMax: undefined, chatTrial: undefined })),
    [accountId],
  );
  const apply = useCallback((r: Awaited<ReturnType<typeof listAccountGroupsAction>>) => {
    if (r.error || !r.groups) return setError(r.error ?? "Không tải được danh sách nhóm.");
    const fresh = r.groups;
    setCare({ on: !!r.careOn, autoRun: !!r.autoRun, guestAccess: r.guestAccess ?? "FULL", chatDailyMax: r.chatDailyMax ?? 0, chatTrial: r.chatTrial ?? { turns: 0, failed: 0 } });
    setAgentRole(r.agentRole ?? null);
    setGroups((cur) => (cur ? keepOrder(cur, fresh) : fresh));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchGroups().then((r) => {
      if (!cancelled) apply(r);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchGroups, apply]);

  /** Chạy một thay đổi rồi nạp lại, để số liệu và thư mục khách hiện đúng như máy chủ đang có. */
  const run: Run = async (id, work) => {
    setSaving(id);
    try {
      const r = await work();
      if (r.error) toast.error(r.error);
      else if (r.ok) toast.success(r.ok);
      apply(await fetchGroups());
      onChanged();
    } catch {
      toast.error("Không gửi được yêu cầu tới máy chủ.");
    } finally {
      setSaving(null);
    }
  };

  return { groups, care, agentRole, error, saving, run };
}

function Manager({ account, filter, onFilter, onChanged }: { account: AccountRow; filter: GroupFilter; onFilter: (f: GroupFilter) => void; onChanged: () => void }) {
  const { groups, care, error, saving, run } = useAccountGroups(account.id, onChanged);
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** chỉ dùng trên điện thoại: đang xem chi tiết một nhóm thay cho danh sách */
  const [detail, setDetail] = useState(false);

  const all = groups ?? [];
  const summary = summarizeGroups(all);
  const shown = filterGroups(all, filter, q);
  const current = all.find((g) => g.id === selectedId) ?? shown[0] ?? null;
  const setMode = (g: PersonalGroup, mode: PersonalGroupMode) => {
    setSelectedId(g.id);
    void run(g.id, () => setGroupAgentModeAction(g.id, mode));
  };

  return (
    <>
      <Header account={account} onChanged={onChanged} />

      {error ? (
        <Alert variant="destructive" className="m-4 w-auto">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : groups === null ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" /> Đang tải nhóm...
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] md:grid-cols-[25rem_minmax(0,1fr)]">
          <div className={cn("min-h-0 flex-col gap-2.5 p-3 md:flex md:border-r", detail ? "hidden" : "flex")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên nhóm hoặc tên khách" className="h-9" />
            <div className="flex flex-wrap gap-1.5">
              {GROUP_FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => onFilter(f.value)}
                  className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors", filter === f.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
                >
                  {f.label} <span className="tabular-nums opacity-70">{summary[f.value]}</span>
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                {all.length === 0 ? "Tài khoản chưa nhận tin từ nhóm nào. Nhóm sẽ hiện ở đây sau khi có người nhắn trong nhóm đó (từ lúc tài khoản kết nối)." : "Không có nhóm nào khớp."}
              </p>
            ) : (
              <ul aria-label="Danh sách nhóm" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1">
                {shown.map((g) => (
                  <li key={g.id} className={cn("flex items-center gap-2 rounded-lg border p-2", current?.id === g.id && "md:border-primary md:bg-primary/5")}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(g.id);
                        setDetail(true);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <Avatar url={g.avatarUrl} className="size-9" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium">{g.name}</span>
                        <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span>{g.mode ? (when(g.lastMessageAt) ?? "Chưa có tin") : "Chưa bật, không lưu tin"}</span>
                          {g.mode && g.chatOn && <span className="text-sky-700">· trò chuyện</span>}
                          {g.mode === "CUSTOMER" && g.care?.careEnabled && <span className="text-emerald-700">· chăm sóc</span>}
                          {g.mode === "CUSTOMER" && !!g.care?.waiting && <span className="font-medium text-amber-700">· {g.care.waiting} chờ duyệt</span>}
                        </span>
                      </span>
                    </button>
                    {saving === g.id && <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" />}
                    <NativeSelect
                      value={g.mode ?? ""}
                      disabled={saving !== null}
                      onChange={(e) => setMode(g, toMode(e.target.value))}
                      aria-label={`Chế độ của nhóm ${g.name}`}
                      className={cn("h-8 w-28 shrink-0 text-xs", g.mode === "CUSTOMER" && "text-emerald-700", g.mode === "INTERNAL" && "text-sky-700")}
                    >
                      {MODES.map((m) => (
                        <option key={m.short} value={m.value ?? ""}>
                          {m.short}
                        </option>
                      ))}
                    </NativeSelect>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={cn("min-h-0 overflow-y-auto p-4 md:block", detail ? "block" : "hidden")}>
            {current ? (
              <GroupDetail
                key={current.id}
                group={current}
                care={care}
                busy={saving !== null}
                run={run}
                onMode={(mode) => setMode(current, mode)}
                onBack={() => setDetail(false)}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">Chọn một nhóm ở danh sách bên trái để xem chi tiết và thiết lập.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Đầu hộp: tài khoản đang quản lý, đổi tên gợi nhớ và vai trò trợ lý. */
function Header({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(account.name);
  const [busy, setBusy] = useState(false);
  const role = isBotRole(account.agentRole) ? account.agentRole : null;
  const st = ACCOUNT_STATUS[account.status];

  async function apply(work: () => Promise<{ error?: string; ok?: string }>) {
    setBusy(true);
    const r = await work().catch(() => ({ error: "Không gửi được yêu cầu tới máy chủ.", ok: undefined }));
    setBusy(false);
    if (r.error) return toast.error(r.error);
    if (r.ok) toast.success(r.ok);
    setRenaming(false);
    onChanged();
  }

  return (
    <DialogHeader className="border-b p-4 pr-12">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar url={account.avatarUrl} className="size-11" />
        {/* giữ bề rộng tối thiểu để trên điện thoại ô vai trò xuống dòng, chữ không bị ép thành một cột */}
        <div className="min-w-48 flex-1">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
            {renaming ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void apply(() => renameAccountAction(account.id, name));
                }}
              >
                <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={150} aria-label="Tên tài khoản" className="h-8 w-56" />
                <Button type="submit" size="icon-sm" disabled={busy} aria-label="Lưu tên">
                  <CheckIcon />
                </Button>
              </form>
            ) : (
              <>
                {account.name}
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => setRenaming(true)} aria-label="Đổi tên tài khoản" title="Đổi tên hiển thị trong hệ thống">
                  <PencilIcon />
                </Button>
                <Badge className={st.className}>{st.label}</Badge>
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            {account.phone}
            <span className="hidden sm:inline">{account.phone ? " · " : ""}Danh sách gồm các nhóm đã có tin nhắn từ lúc tài khoản kết nối.</span>
          </DialogDescription>
        </div>
        <div className="flex w-full flex-col gap-1 sm:w-auto">
          <Label htmlFor="agent-role" className="text-xs">
            Vai trò trợ lý
          </Label>
          <NativeSelect id="agent-role" value={role ?? ""} disabled={busy} onChange={(e) => void apply(() => setAccountAgentAction(account.id, e.target.value || null))} className="h-9 w-full sm:w-56">
            <option value="">Tắt (trợ lý không nhận lệnh)</option>
            {AGENT_ROLES.map((r) => (
              <option key={r} value={r}>
                {BOT_ROLE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      {role ? (
        <p className="hidden text-xs text-muted-foreground sm:block">{BOT_ROLE_DESC[role]}</p>
      ) : (
        <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">Trợ lý đang tắt trên tài khoản này: bật nhóm bên dưới cũng chưa có tác dụng cho tới khi chọn một vai trò.</p>
      )}
    </DialogHeader>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function GroupDetail({ group, care, busy, run, onMode, onBack }: { group: PersonalGroup; care: CareState; busy: boolean; run: Run; onMode: (mode: PersonalGroupMode) => void; onBack?: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      {onBack && (
        <Button type="button" variant="ghost" size="sm" className="self-start md:hidden" onClick={onBack}>
          <ArrowLeftIcon /> Danh sách nhóm
        </Button>
      )}

      <div className="flex items-start gap-3">
        <Avatar url={group.avatarUrl} className="size-12" />
        <div className="min-w-0">
          <h2 className="text-base font-semibold wrap-break-word">{group.name}</h2>
          <p className="text-xs text-muted-foreground">
            {group.mode
              ? `${group.lastMessageAt ? `Tin gần nhất ${when(group.lastMessageAt)}` : "Chưa có tin"} · ${group.messages7d} tin nhận trong 7 ngày`
              : "Nhóm chưa bật: tin và ảnh của nhóm không được lưu, tag trợ lý ở đây cũng không được trả lời. Bật trợ lý thì có hiệu lực từ tin kế tiếp."}
          </p>
          {group.mode && group.lastMessageText && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground italic">&quot;{group.lastMessageText}&quot;</p>}
        </div>
      </div>

      <Section title="Trợ lý trong nhóm">
        <div role="radiogroup" aria-label="Chế độ của nhóm" className="grid gap-2 lg:grid-cols-3">
          {MODES.map((m) => (
            <button
              key={m.label}
              type="button"
              role="radio"
              aria-checked={group.mode === m.value}
              disabled={busy}
              onClick={() => group.mode !== m.value && onMode(m.value)}
              className={cn("flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors disabled:opacity-60", group.mode === m.value ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/60")}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {m.label}
                {group.mode === m.value && <CheckIcon className="size-4" />}
              </span>
              <span className="text-xs text-muted-foreground">{m.desc}</span>
            </button>
          ))}
        </div>
        {group.mode && (
          <p className="text-xs text-muted-foreground">
            {GUEST_ACCESS_NOTE[care.guestAccess]} Đổi mức này và số lượt tạo ảnh mỗi ngày ở{" "}
            <Link href="/admin/connections/zalo/settings?muc=tro-ly#ai-ra-lenh" className="underline underline-offset-4">
              Cài đặt chung &gt; Trợ lý AI
            </Link>
            .
          </p>
        )}
        {group.mode && (
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={group.chatOn} disabled={busy} onCheckedChange={(on) => void run(group.id, () => setGroupChatAction(group.id, on))} className="mt-0.5" />
            <span>
              Trò chuyện tự nhiên (thử nghiệm)
              <span className="block text-xs text-muted-foreground">
                Claude trả lời như một chatbot, xem được ảnh và tự gọi lệnh khi cần. Vẫn chỉ trả lời khi được tag hoặc trả lời tin.
              </span>
              {chatCost(group.chat30d) && <span className="block text-xs text-muted-foreground">{chatCost(group.chat30d)}</span>}
              <ChatNote group={group} care={care} />
            </span>
          </label>
        )}
      </Section>

      {group.mode === "CUSTOMER" && (
        <>
          <Section title="Thư mục khách">
            {group.folder ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-medium">{group.folder.name}</span>
                <span className="text-muted-foreground">{group.folder.logos > 0 ? `${group.folder.logos} logo` : "Chưa có logo"}</span>
                {group.folder.logoId && (
                  <Link href={`/customers?logoId=${encodeURIComponent(group.folder.logoId)}`} className="inline-flex items-center gap-1 underline underline-offset-4">
                    <FolderOpenIcon className="size-4" /> Mở thư mục
                  </Link>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Chưa có thư mục. Hệ thống lập thư mục mang tên nhóm khi nhận tin kế tiếp.</p>
            )}
            <label className="flex items-start gap-3 text-sm">
              <Switch checked={group.sampleFeed} disabled={busy} onCheckedChange={(on) => void run(group.id, () => setGroupSampleFeedAction(group.id, on))} className="mt-0.5" />
              <span>
                Nhận mẫu mới
                <span className="block text-xs text-muted-foreground">Pin mới ở board bật &quot;Vẽ lại logo khách theo mẫu mới&quot; (Kết nối &gt; Pinterest) được vẽ lại logo của khách rồi gửi vào nhóm theo giờ gửi đã đặt (Cài đặt chung &gt; Gửi ảnh vào nhóm). Thư mục chưa có logo thì nhóm nhận nguyên ảnh mẫu.</span>
              </span>
            </label>
          </Section>

          <Section title="Kịch bản chăm sóc">
            {!care.on ? (
              <p className="text-sm text-muted-foreground">
                Kịch bản chăm sóc đang tắt. Bật ở{" "}
                <Link href="/admin/connections/zalo/settings?muc=cham-soc" className="underline underline-offset-4">
                  Cài đặt chung &gt; Chăm sóc nhóm
                </Link>
                .
              </p>
            ) : group.care ? (
              <CareForm
                // đổi một thiết lập đã lưu thì nạp lại ô nhập; bật tắt chăm sóc không làm mất chữ đang gõ dở
                key={[group.care.postsPerWeek, group.care.postsPerDay, group.care.requireApproval, group.care.logoPosts, group.care.insight].join("|")}
                group={group}
                care={group.care}
                autoRun={care.autoRun}
                busy={busy}
                run={run}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Nhóm chưa có trong kịch bản chăm sóc. Đóng hộp rồi mở lại.</p>
            )}
          </Section>
        </>
      )}

      {group.mode === "INTERNAL" && (
        <Section title="Làm được gì trong nhóm này">
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
            <li>Nhân viên đã ghép nối tag tài khoản để ra mọi loại việc, trợ lý trả lời đầy đủ.</li>
            <li>Kịch bản chăm sóc các nhóm khách: &quot;xem kịch bản&quot;, &quot;lên kịch bản nhóm ...&quot;, &quot;xem B2&quot;, &quot;duyệt B1 B2&quot;, &quot;đăng B1 ngay&quot;.</li>
          </ul>
        </Section>
      )}

      {group.mode && (
        <Section title="Trợ lý nhớ gì về nhóm này">
          {group.portrait.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
              {group.portrait.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <Link href={`/zalo/memory?nhom=${group.id}`} className="text-sm underline">
            Xem, sửa, xóa ở Trí nhớ nhóm
          </Link>
        </Section>
      )}
    </div>
  );
}

/** Thiết lập chăm sóc của một nhóm: cùng một thao tác lưu với trang Kịch bản chăm sóc. */
function CareForm({ group, care, autoRun, busy, run }: { group: PersonalGroup; care: GroupCare; autoRun: boolean; busy: boolean; run: Run }) {
  const [perWeek, setPerWeek] = useState(care.postsPerWeek);
  const [perDay, setPerDay] = useState(care.postsPerDay);
  const [requireApproval, setRequireApproval] = useState(care.requireApproval);
  const [logoPosts, setLogoPosts] = useState(care.logoPosts);
  const [insight, setInsight] = useState(care.insight);
  const dirty = perWeek !== care.postsPerWeek || perDay !== care.postsPerDay || requireApproval !== care.requireApproval || logoPosts !== care.logoPosts || insight !== care.insight;

  const tiles = [
    { label: "Bài chờ đăng", value: String(care.pending) },
    { label: "Chờ duyệt", value: String(care.waiting), tone: care.waiting > 0 ? "text-amber-700" : undefined },
    { label: "Đã đăng 30 ngày", value: String(care.sent30d) },
    { label: "Bài tới", value: when(care.nextAt) ?? "Chưa có" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center gap-3 text-sm">
        <Switch
          checked={care.careEnabled}
          disabled={busy}
          onCheckedChange={(on) => void run(group.id, () => saveGroupCareAction(care.id, { insight: care.insight, careEnabled: on, postsPerDay: care.postsPerDay }))}
        />
        <span className={care.careEnabled ? "font-medium" : "text-muted-foreground"}>{care.careEnabled ? "Đang chăm sóc nhóm này" : "Chưa chăm sóc nhóm này"}</span>
      </label>

      <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.label} className="rounded-lg border bg-muted/30 px-3 py-2">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className={cn("text-sm font-semibold tabular-nums", t.tone)}>{t.value}</p>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`freq-${care.id}`}>Tần suất đăng</Label>
            <NativeSelect id={`freq-${care.id}`} value={perWeek ?? 0} onChange={(e) => setPerWeek(Number(e.target.value) || null)} className="h-9">
              <option value={1}>1 bài mỗi tuần</option>
              <option value={2}>2 bài mỗi tuần</option>
              <option value={3}>3 bài mỗi tuần</option>
              <option value={4}>4 bài mỗi tuần</option>
              {perWeek !== null && perWeek > 4 && <option value={perWeek}>{perWeek} bài mỗi tuần</option>}
              <option value={0}>Mỗi ngày</option>
            </NativeSelect>
            {perWeek === null && (
              <>
                <NativeSelect value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} aria-label="Tối đa mỗi ngày" className="h-9">
                  <option value={1}>Tối đa 1 bài mỗi ngày</option>
                  <option value={2}>Tối đa 2 bài mỗi ngày</option>
                  <option value={3}>Tối đa 3 bài mỗi ngày</option>
                </NativeSelect>
                <p className="text-xs text-amber-700">Zalo cá nhân tự đăng hằng ngày dễ bị Zalo để ý hoặc khóa. Nên để theo tuần.</p>
              </>
            )}
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={requireApproval} onCheckedChange={setRequireApproval} className="mt-0.5" />
            <span>
              Duyệt trước khi đăng
              <span className="block text-xs text-muted-foreground">Bài chưa duyệt không tự đăng; quá giờ 6 tiếng thì bỏ.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={logoPosts} onCheckedChange={setLogoPosts} className="mt-0.5" />
            <span>
              Bài mang logo khách
              <span className="block text-xs text-muted-foreground">Mỗi tuần một bài dựng thử logo mới nhất theo mẫu Pinterest, tốn một lượt tạo ảnh.</span>
              {logoPosts && !group.folder?.logos && <span className="block text-xs text-amber-700">Thư mục khách chưa có logo nào nên chưa dựng được.</span>}
            </span>
          </label>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`insight-${care.id}`}>Mô tả nhóm cho AI</Label>
          <Textarea
            id={`insight-${care.id}`}
            value={insight}
            onChange={(e) => setInsight(e.target.value)}
            rows={6}
            maxLength={3000}
            placeholder="Khách là ai, làm nghề gì, hay đặt sản phẩm gì, thích giọng văn thế nào."
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={busy || !dirty}
          onClick={() =>
            void run(group.id, () =>
              saveGroupCareAction(care.id, { insight, careEnabled: care.careEnabled, postsPerDay: perDay, plan: { postsPerWeek: perWeek, requireApproval, logoPosts } }),
            )
          }
        >
          <SaveIcon /> Lưu thiết lập
        </Button>
        <Link href={`/zalo/care?nhom=${encodeURIComponent(care.id)}`} className="inline-flex items-center gap-1 text-sm underline underline-offset-4">
          <CalendarDaysIcon className="size-4" /> Mở lịch đăng
        </Link>
        {!autoRun && <span className="text-xs text-muted-foreground">Máy chủ chưa bật tự đăng đúng giờ.</span>}
      </div>
    </div>
  );
}
