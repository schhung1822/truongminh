"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon, PlugZapIcon, PlusIcon, QrCodeIcon, Trash2Icon, UnplugIcon, UserRoundIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES, isBotRole } from "@/lib/zalo/bot-roles";
import { cn } from "@/lib/utils";
import { connectAccountAction, disconnectAccountAction, listAccountGroupsAction, removeAccountAction, setAccountAgentAction, setGroupAgentModeAction, setGroupSampleFeedAction, type GroupRow } from "./account-actions";

export type AccountRow = {
  id: string;
  name: string;
  phone: string | null;
  avatarUrl: string | null;
  status: "CONNECTED" | "CONNECTING" | "DISCONNECTED" | "LOGGED_OUT";
  lastError: string | null;
  lastConnectedAt: string | null;
  autoConnect: boolean;
  contacts: number;
  /** vai trò của trợ lý chạy trên tài khoản này; null = tắt (D165) */
  agentRole: string | null;
  /** số nhóm đã bật trợ lý / tổng số nhóm tài khoản đã nhận tin (D166) */
  groupsOn: number;
  groupsTotal: number;
};

/** Vai trò chọn được cho tài khoản cá nhân: "Chỉ gửi tin" không có nghĩa ở đây (tài khoản chưa gửi bài chăm sóc hay mẫu Pinterest), nên không đưa vào. */
const AGENT_ROLES = BOT_ROLES.filter((r) => r !== "SILENT");

/** Ô bật / đổi vai trò / tắt trợ lý Zalo trên một tài khoản cá nhân, và nút chọn nhóm cho trợ lý làm việc. */
function AgentRoleField({ account, disabled, onChange, onGroups }: { account: AccountRow; disabled: boolean; onChange: (role: string | null) => void; onGroups: () => void }) {
  const role = isBotRole(account.agentRole) ? account.agentRole : null;
  return (
    <div className="flex basis-full flex-col gap-1.5 border-t pt-3">
      <Label className="text-xs">Trợ lý Zalo trong nhóm</Label>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect value={role ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} className="h-9 max-w-xs">
          <option value="">Tắt (chỉ lưu tin vào Hộp thư)</option>
          {AGENT_ROLES.map((r) => (
            <option key={r} value={r}>
              {BOT_ROLE_LABEL[r]}
            </option>
          ))}
        </NativeSelect>
        {role && (
          <Button type="button" variant="outline" size="sm" onClick={onGroups}>
            <UsersIcon /> Chọn nhóm ({account.groupsOn}/{account.groupsTotal})
          </Button>
        )}
      </div>
      {role ? (
        <>
          <p className="text-xs text-muted-foreground">
            {BOT_ROLE_DESC[role]} Tài khoản này <b>chỉ làm việc trong nhóm</b>, và chỉ ở những nhóm bạn bật ở nút &quot;Chọn nhóm&quot; (mặc định mọi nhóm đều tắt). Việc nhắn riêng vẫn là của bot Zalo.
          </p>
          {account.groupsOn === 0 && <p className="text-xs text-amber-700">Chưa bật nhóm nào nên trợ lý chưa làm gì. Bấm &quot;Chọn nhóm&quot; để bật.</p>}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Đang tắt: tài khoản chỉ nhận tin về Hộp thư, không tự trả lời ai.</p>
      )}
    </div>
  );
}

/** Loại nhóm khi bật trợ lý (D166). */
const GROUP_MODES = [
  { value: "", label: "Tắt" },
  { value: "CUSTOMER", label: "Nhóm có khách" },
  { value: "INTERNAL", label: "Nhóm nội bộ" },
] as const;

/** Hộp chọn nhóm cho trợ lý làm việc: mặc định mọi nhóm tắt, bật từng nhóm và nói rõ nhóm có khách hay nội bộ. */
function GroupsDialog({ account, onOpenChange, onChanged }: { account: AccountRow | null; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  return (
    <Dialog open={!!account} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Nhóm cho trợ lý làm việc{account ? `: ${account.name}` : ""}</DialogTitle>
          <DialogDescription>
            Chỉ nhóm được bật mới nhận lệnh. <b>Nhóm có khách</b>: trợ lý giấu thông tin nội bộ (không liệt kê khách khác, báo giá không kèm giá vốn). <b>Nhóm nội bộ</b>: chỉ nhân viên xưởng, trợ lý trả lời đầy đủ như ở chat riêng.
          </DialogDescription>
        </DialogHeader>
        {/* phần thân tự nạp danh sách khi hộp mở; đóng hộp là nó bị gỡ nên mở lại luôn bắt đầu sạch */}
        {account && <GroupsBody accountId={account.id} onChanged={onChanged} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function GroupsBody({ accountId, onChanged, onClose }: { accountId: string; onChanged: () => void; onClose: () => void }) {
  const [groups, setGroups] = useState<GroupRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listAccountGroupsAction(accountId).then((r) => {
      if (cancelled) return;
      if (r.error || !r.groups) setError(r.error ?? "Không tải được danh sách nhóm.");
      else setGroups(r.groups);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  async function change(id: string, value: string) {
    setSavingId(id);
    const mode = value === "CUSTOMER" || value === "INTERNAL" ? value : null;
    const r = await setGroupAgentModeAction(id, mode);
    setSavingId(null);
    if (r.error) {
      toast.error(r.error);
      return;
    }
    toast.success(r.ok ?? "Đã lưu.");
    setGroups((cur) => cur?.map((g) => (g.id === id ? { ...g, mode } : g)) ?? cur);
    // bật nhóm có khách thì nhóm có thêm thư mục khách: tải lại để hiện tên thư mục
    if (mode === "CUSTOMER") {
      const fresh = await listAccountGroupsAction(accountId);
      if (fresh.groups) setGroups(fresh.groups);
    }
    onChanged();
  }

  async function changeSampleFeed(id: string, on: boolean) {
    setSavingId(id);
    setGroups((cur) => cur?.map((g) => (g.id === id ? { ...g, sampleFeed: on } : g)) ?? cur);
    const r = await setGroupSampleFeedAction(id, on);
    setSavingId(null);
    if (r.error) {
      toast.error(r.error);
      setGroups((cur) => cur?.map((g) => (g.id === id ? { ...g, sampleFeed: !on } : g)) ?? cur);
      return;
    }
    toast.success(r.ok ?? "Đã lưu.");
  }

  const shown = (groups ?? []).filter((g) => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm nhóm theo tên" className="h-9" />
      <div className="flex max-h-96 flex-col gap-1.5 overflow-y-auto">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : groups === null ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" /> Đang tải nhóm...
          </div>
        ) : shown.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {groups.length === 0 ? "Tài khoản chưa nhận tin từ nhóm nào. Nhóm sẽ hiện ở đây sau khi có người nhắn trong nhóm đó (từ lúc tài khoản kết nối)." : "Không có nhóm nào khớp."}
          </p>
        ) : (
          shown.map((g) => (
            <div key={g.id} className="flex items-center gap-2 rounded-md border p-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{g.name}</p>
                <p className="text-xs text-muted-foreground">
                  {g.lastMessageAt ? `Tin gần nhất ${fmt.format(new Date(g.lastMessageAt))}` : "Chưa có tin"}
                  {g.folder ? ` · Thư mục khách: ${g.folder}` : ""}
                </p>
              </div>
              {g.mode === "CUSTOMER" && g.folder && (
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" title={"Pin mới ở board bật «Vẽ lại logo khách theo mẫu mới» (Kết nối > Pinterest): AI vẽ lại logo của khách theo mẫu rồi gửi vào nhóm này"}>
                  <Switch checked={g.sampleFeed} onCheckedChange={(v) => changeSampleFeed(g.id, v)} disabled={savingId === g.id} aria-label={`Nhận mẫu mới trong nhóm ${g.name}`} />
                  Nhận mẫu mới
                </label>
              )}
              <NativeSelect value={g.mode ?? ""} disabled={savingId === g.id} onChange={(e) => change(g.id, e.target.value)} className="h-8 w-36 text-xs">
                {GROUP_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ))
        )}
      </div>
      <div className="flex justify-end">
        <Button type="button" onClick={onClose}>
          Xong
        </Button>
      </div>
    </>
  );
}

const STATUS: Record<AccountRow["status"], { label: string; className: string }> = {
  CONNECTED: { label: "Đang kết nối", className: "bg-emerald-100 text-emerald-800 hover:bg-emerald-100" },
  CONNECTING: { label: "Đang nối...", className: "bg-amber-100 text-amber-800 hover:bg-amber-100" },
  DISCONNECTED: { label: "Đã ngắt", className: "bg-muted text-muted-foreground hover:bg-muted" },
  LOGGED_OUT: { label: "Cần quét QR lại", className: "bg-red-100 text-red-800 hover:bg-red-100" },
};

const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function AccountsBoard({ accounts }: { accounts: AccountRow[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busy, startBusy] = useTransition();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [groupsOf, setGroupsOf] = useState<string | null>(null);

  // có tài khoản đang nối thì tự làm mới danh sách vài giây một lần
  const connecting = accounts.some((a) => a.status === "CONNECTING");
  useEffect(() => {
    if (!connecting) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [connecting, router]);

  function act(fn: () => Promise<{ error?: string; ok?: string }>) {
    startBusy(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else if (r.ok) toast.success(r.ok);
      router.refresh();
    });
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              Tài khoản Zalo cá nhân <Badge variant="outline">Thử nghiệm</Badge>
            </CardTitle>
            <CardDescription className="mt-1">
              {accounts.length === 0 ? "Chưa có tài khoản nào." : `${accounts.length} tài khoản.`} Đăng nhập bằng QR như Zalo Web, tin nhắn gom về Hộp thư Zalo.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon /> Thêm tài khoản
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {accounts.map((a) => {
            const st = STATUS[a.status];
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                {a.avatarUrl ? (
                  <img src={a.avatarUrl} alt="" className="size-11 shrink-0 rounded-full border object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-muted">
                    <UserRoundIcon className="size-5 text-muted-foreground" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {a.name} <Badge className={st.className}>{st.label}</Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.phone ? `${a.phone} · ` : ""}
                    {a.contacts} hội thoại
                    {a.lastConnectedAt ? ` · kết nối lần cuối ${fmt.format(new Date(a.lastConnectedAt))}` : ""}
                    {!a.autoConnect && " · không tự nối lại"}
                  </p>
                  {a.lastError && a.status !== "CONNECTED" && <p className="mt-1 text-xs text-red-600">{a.lastError}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {a.status === "CONNECTED" || a.status === "CONNECTING" ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => act(() => disconnectAccountAction(a.id))}>
                      <UnplugIcon /> Ngắt
                    </Button>
                  ) : (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => act(() => connectAccountAction(a.id))}>
                      <PlugZapIcon /> Kết nối lại
                    </Button>
                  )}
                  {a.status === "LOGGED_OUT" && (
                    <Button type="button" size="sm" onClick={() => setAdding(true)}>
                      <QrCodeIcon /> Quét QR
                    </Button>
                  )}
                  {confirmRemove === a.id ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmRemove(null);
                        act(() => removeAccountAction(a.id));
                      }}
                    >
                      <Trash2Icon /> Bấm lại để xóa
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmRemove(a.id)} title="Xóa tài khoản và các hội thoại của nó">
                      <Trash2Icon />
                    </Button>
                  )}
                </div>
                <AgentRoleField account={a} disabled={busy} onChange={(role) => act(() => setAccountAgentAction(a.id, role))} onGroups={() => setGroupsOf(a.id)} />
              </div>
            );
          })}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Quy tắc trợ lý làm việc trong nhóm</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Mặc định mọi nhóm đều TẮT. Chỉ nhóm bạn bật (nút &quot;Chọn nhóm&quot;) mới có trợ lý; bật xong nên gỡ bot Zalo khỏi nhóm đó để mỗi nhóm chỉ có một bên trả lời.</li>
              <li>Chỉ nhân viên đã ghép nối @tag tài khoản mới là lệnh. Khách và người lạ tag thì im lặng; tin thường của ai cũng bị bỏ qua.</li>
              <li>Nhân viên ghép nối bằng cách nhắn riêng cho tài khoản này câu <b>/ghepnoi</b> kèm mã ở trang Tài khoản của tôi. Việc nhắn riêng khác là của bot Zalo.</li>
              <li>Câu trả lời đầu tiên trích dẫn đúng tin của người ra lệnh; khi việc làm xong, trợ lý gắn @tên người giao việc.</li>
              <li>Chỉ dùng ảnh do chính người ra lệnh gửi trong nhóm (24 giờ qua), không lấy ảnh của khách hay của đồng nghiệp.</li>
              <li>Nhóm có khách: giấu thông tin nội bộ. Nhóm nội bộ: trả lời đầy đủ.</li>
              <li>Chốt an toàn: mỗi nhóm tối đa 12 lệnh, mỗi người 6 lệnh trong 10 phút; vượt thì trợ lý nhắc một câu rồi im.</li>
              <li>Tin gửi đi cách nhau tối thiểu 1,2 giây (lệch ngẫu nhiên), mỗi nhóm xử lý lần lượt từng lệnh.</li>
            </ul>
          </details>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Lưu ý trước khi dùng</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Đây là cách không chính thức (mô phỏng Zalo Web), có nguy cơ tài khoản bị khóa: chỉ nên dùng thử.</li>
              <li>Mở Zalo Web bằng cùng tài khoản sẽ làm kết nối ở đây bị ngắt: bấm Kết nối lại.</li>
              <li>Máy chủ khởi động lại thì tự nối lại, không cần quét QR nếu phiên còn hạn.</li>
              <li>Chỉ nhận tin từ lúc kết nối, chưa tải tin cũ.</li>
              <li>Nên bật trợ lý cho số Zalo RIÊNG của xưởng, không phải số cá nhân của chủ. Cách này không chính thức nên tài khoản có thể bị Zalo khóa.</li>
            </ul>
          </details>
        </CardContent>
      </Card>

      <GroupsDialog account={accounts.find((a) => a.id === groupsOf) ?? null} onOpenChange={(o) => !o && setGroupsOf(null)} onChanged={() => router.refresh()} />

      <QrDialog
        open={adding}
        onOpenChange={setAdding}
        onDone={() => {
          router.refresh();
        }}
      />
    </>
  );
}

type LoginView = { id: string; status: "STARTING" | "QR" | "SCANNED" | "SUCCESS" | "FAILED" | "EXPIRED"; qr: string | null; scannedName: string | null; error: string | null };

/** Hộp quét QR: tạo lượt đăng nhập, hiện mã QR, theo dõi tới khi đăng nhập xong. */
function QrDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [view, setView] = useState<LoginView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loginId = useRef<string | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      if (cancelled || !loginId.current) return;
      try {
        const res = await fetch(`/api/zalo/personal/login/${loginId.current}`, { cache: "no-store" });
        const body = (await res.json()) as LoginView & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(body.error ?? "Không lấy được trạng thái đăng nhập.");
          return;
        }
        setView(body);
        if (body.status === "SUCCESS") {
          toast.success("Đã đăng nhập tài khoản Zalo.");
          onDoneRef.current();
          return;
        }
        if (body.status === "FAILED" || body.status === "EXPIRED") return;
      } catch {
        /* thử lại lần sau */
      }
      timer = setTimeout(poll, 1500);
    }

    (async () => {
      setView(null);
      setError(null);
      try {
        const res = await fetch("/api/zalo/personal/login", { method: "POST" });
        const body = (await res.json()) as { id?: string; error?: string };
        if (!res.ok || !body.id) throw new Error(body.error ?? "Không bắt đầu được đăng nhập.");
        loginId.current = body.id;
        void poll();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Không bắt đầu được đăng nhập.");
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      const id = loginId.current;
      loginId.current = null;
      if (id) void fetch(`/api/zalo/personal/login/${id}`, { method: "DELETE" }).catch(() => {});
    };
  }, [open]);

  const done = view?.status === "SUCCESS";
  const failed = view?.status === "FAILED" || view?.status === "EXPIRED";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Đăng nhập Zalo bằng QR</DialogTitle>
          <DialogDescription>Mở Zalo trên điện thoại của số cần thêm, vào mục quét mã QR và quét mã dưới đây, rồi xác nhận đăng nhập.</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-64 flex-col items-center justify-center gap-3">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : done ? (
            <p className="text-center text-emerald-700">Đăng nhập thành công. Tài khoản đang kết nối, tin nhắn sẽ về Hộp thư Zalo.</p>
          ) : failed ? (
            <p className="text-center text-red-600">{view?.error ?? "Đăng nhập không thành công."}</p>
          ) : view?.status === "SCANNED" ? (
            <div className="flex flex-col items-center gap-2 text-center">
              <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
              <p className="font-medium">{view.scannedName ?? "Đã quét"}</p>
              <p className="text-sm text-muted-foreground">Hãy bấm xác nhận đăng nhập trên điện thoại.</p>
            </div>
          ) : view?.qr ? (
            <img src={view.qr} alt="Mã QR đăng nhập Zalo" className={cn("size-56 rounded-lg border bg-white p-2")} />
          ) : (
            <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-6 animate-spin" /> Đang tạo mã QR...
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          {(failed || error) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
                setTimeout(() => onOpenChange(true), 50);
              }}
            >
              Thử lại
            </Button>
          )}
          <Button type="button" onClick={() => onOpenChange(false)}>
            {done ? "Xong" : "Đóng"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
