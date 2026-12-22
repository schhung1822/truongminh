"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon, PlugZapIcon, PlusIcon, QrCodeIcon, Settings2Icon, Trash2Icon, UnplugIcon, UserRoundIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { BOT_ROLE_LABEL, isBotRole } from "@/lib/zalo/bot-roles";
import type { GroupFilter } from "@/lib/zalo/personal/overview-stats";
import { cn } from "@/lib/utils";
import { connectAccountAction, disconnectAccountAction, removeAccountAction, setAccountAgentAction } from "./account-actions";
import { ACCOUNT_STATUS, type AccountRow } from "./account-types";
import { AGENT_ROLES, GroupManagerDialog } from "./group-manager";

export type { AccountRow };

/** Các số tổng quan của một tài khoản; bấm vào là mở hộp quản lý đúng bộ lọc đó. */
const TILES: { label: string; filter: GroupFilter; tone?: string }[] = [
  { label: "Nhóm", filter: "all" },
  { label: "Đang bật", filter: "on" },
  { label: "Có khách", filter: "customer" },
  { label: "Nội bộ", filter: "internal" },
  { label: "Đang chăm sóc", filter: "care" },
  { label: "Bài chờ duyệt", filter: "waiting", tone: "text-amber-700" },
];

/** Một tài khoản: thông tin, số liệu tổng quan, vai trò trợ lý và lối vào hộp quản lý nhóm. */
function AccountCard({ account, disabled, children, onOpen, onRole }: { account: AccountRow; disabled: boolean; children: React.ReactNode; onOpen: (filter: GroupFilter) => void; onRole: (role: string | null) => void }) {
  const st = ACCOUNT_STATUS[account.status];
  const role = isBotRole(account.agentRole) ? account.agentRole : null;
  const { summary } = account;
  // ô "Bài chờ duyệt" đếm BÀI, các ô còn lại đếm nhóm
  const value = (f: GroupFilter) => (f === "waiting" ? summary.waitingPosts : summary[f]);
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => onOpen("all")} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left hover:opacity-80" title="Xem các nhóm của tài khoản này">
          {account.avatarUrl ? (
            <img src={account.avatarUrl} alt="" className="size-12 shrink-0 rounded-full border object-cover" referrerPolicy="no-referrer" />
          ) : (
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full border bg-muted">
              <UserRoundIcon className="size-5 text-muted-foreground" />
            </span>
          )}
          <span className="flex min-w-0 flex-col">
            <span className="flex flex-wrap items-center gap-2 font-medium">
              {account.name} <Badge className={st.className}>{st.label}</Badge>
              {!role && <Badge variant="outline">Trợ lý đang tắt</Badge>}
            </span>
            <span className="text-xs text-muted-foreground">
              {account.phone ? `${account.phone} · ` : ""}
              {account.contacts} hội thoại
              {account.lastConnectedAt ? ` · kết nối lần cuối ${fmt.format(new Date(account.lastConnectedAt))}` : ""}
              {!account.autoConnect && " · không tự nối lại"}
            </span>
          </span>
        </button>
        <div className="flex flex-wrap gap-1.5">{children}</div>
      </div>
      {account.lastError && account.status !== "CONNECTED" && <p className="text-xs text-red-600">{account.lastError}</p>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {TILES.map((t) => (
          <button key={t.filter} type="button" onClick={() => onOpen(t.filter)} className="rounded-lg border bg-muted/30 px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary/5">
            <span className="block text-xs text-muted-foreground">{t.label}</span>
            <span className={cn("block text-2xl font-semibold tabular-nums", value(t.filter) > 0 && t.tone)}>{value(t.filter)}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`role-${account.id}`} className="text-xs">
            Trợ lý Zalo trong nhóm
          </Label>
          <NativeSelect id={`role-${account.id}`} value={role ?? ""} disabled={disabled} onChange={(e) => onRole(e.target.value || null)} className="h-9 w-64">
            <option value="">Tắt (trợ lý không nhận lệnh)</option>
            {AGENT_ROLES.map((r) => (
              <option key={r} value={r}>
                {BOT_ROLE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="button" onClick={() => onOpen("all")}>
          <Settings2Icon /> Quản lý nhóm ({summary.on}/{summary.all})
        </Button>
        {role && summary.on === 0 && <p className="basis-full text-xs text-amber-700">Chưa bật nhóm nào nên trợ lý chưa làm gì.</p>}
      </div>
    </div>
  );
}

const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function AccountsBoard({ accounts }: { accounts: AccountRow[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busy, startBusy] = useTransition();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [managing, setManaging] = useState<string | null>(null);
  const [filter, setFilter] = useState<GroupFilter>("all");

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
              {accounts.length === 0 ? "Chưa có tài khoản nào." : `${accounts.length} tài khoản.`} Đăng nhập bằng QR như Zalo Web. Chỉ nhóm đã bật trợ lý mới được lưu tin và ảnh; nhóm khác chỉ hiện tên trong danh sách nhóm.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon /> Thêm tài khoản
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {accounts.map((a) => (
            <AccountCard
              key={a.id}
              account={a}
              disabled={busy}
              onOpen={(f) => {
                setFilter(f);
                setManaging(a.id);
              }}
              onRole={(role) => act(() => setAccountAgentAction(a.id, role))}
            >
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
            </AccountCard>
          ))}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Quy tắc trợ lý làm việc trong nhóm</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Mặc định mọi nhóm đều TẮT. Chỉ nhóm bạn bật (nút &quot;Quản lý nhóm&quot;) mới có trợ lý; bật xong nên gỡ bot Zalo khỏi nhóm đó để mỗi nhóm chỉ có một bên trả lời.</li>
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

      <GroupManagerDialog
        account={accounts.find((a) => a.id === managing) ?? null}
        filter={filter}
        onFilter={setFilter}
        onOpenChange={(o) => !o && setManaging(null)}
        onChanged={() => router.refresh()}
      />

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
            <p className="text-center text-emerald-700">Đăng nhập thành công. Tài khoản đang kết nối. Vào danh sách nhóm để bật trợ lý cho nhóm cần dùng: chỉ nhóm đã bật mới được lưu tin.</p>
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
