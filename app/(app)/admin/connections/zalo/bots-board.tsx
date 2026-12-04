"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { BotIcon, CheckIcon, ChevronDownIcon, KeyRoundIcon, Loader2Icon, MoreHorizontalIcon, PencilIcon, PlugIcon, PlusIcon, SendIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES, type BotRole } from "@/lib/zalo/bot-roles";
import { usageLevel, ZALO_BASIC_LIMITS } from "@/lib/zalo/limits";
import { cn } from "@/lib/utils";
import { StatusPill, type Tone } from "../status";
import {
  addZaloBotAction,
  checkZaloBotAction,
  deleteZaloBotAction,
  registerZaloWebhookAction,
  replaceZaloBotTokenAction,
  setZaloBotRoleAction,
  updateZaloBotAction,
  type BotActionResult,
} from "./bot-actions";

export type BotRow = {
  /** null = bot đặt trong file .env (chỉ xem và kiểm tra, không sửa/xóa ở đây) */
  id: string | null;
  name: string;
  /** vai trò của bot: quyết định bot nhận nhóm việc nào khi nhân viên ra lệnh (D138) */
  role: BotRole;
  accountName: string | null;
  tokenHint: string | null;
  isActive: boolean;
  canJoinGroups: boolean | null;
  groups: number;
  /** số người đã nhắn riêng với bot (Zalo giới hạn số người một bot tương tác) */
  people: number;
  /** tên nhân viên đã ghép nối với bot này */
  staff: string[];
  /** tin đã gửi tháng này do hệ thống đếm; `since` = "28/11" khi bắt đầu đếm giữa tháng; `quotaHit` = lúc Zalo báo hết hạn mức */
  usage: { sent: number; since: string | null; quotaHit: string | null };
  webhookUrl: string;
  /** đủ điều kiện đăng ký webhook (bot .env cần có ZALO_WEBHOOK_SECRET) */
  webhookReady: boolean;
  webhookSetAt: string | null;
  lastChecked: string | null;
  lastError: string | null;
};

function report(r: BotActionResult) {
  if (r.error) toast.error(r.error);
  else if (r.ok) toast.success(r.ok);
}

/** Những điều cần người quản trị để ý ở một bot, hiện thành nhãn ngắn ngay trên dòng của bot. */
function issuesOf(b: BotRow): { tone: Tone; text: string }[] {
  const out: { tone: Tone; text: string }[] = [];
  if (b.usage.quotaHit) out.push({ tone: "error", text: "Hết hạn mức tháng" });
  if (b.lastError) out.push({ tone: "error", text: "Có lỗi" });
  if (b.canJoinGroups === false) out.push({ tone: "warn", text: "Chưa được vào nhóm" });
  if (b.id === null ? !b.webhookReady : !b.webhookSetAt) out.push({ tone: "warn", text: "Chưa nhận được tin" });
  return out;
}

const GRID = "md:grid md:grid-cols-[minmax(0,1.5fr)_11rem_repeat(3,minmax(0,0.8fr))_auto] md:items-center md:gap-4";

/** Danh sách bot Zalo đã kết nối: mỗi bot một dòng, bấm vào dòng để xem chi tiết. Thêm bao nhiêu bot cũng được. */
export function BotsBoard({ bots, isHttps }: { bots: BotRow[]; isHttps: boolean }) {
  const [adding, setAdding] = useState(false);
  const [replacing, setReplacing] = useState<BotRow | null>(null);
  const [renaming, setRenaming] = useState<BotRow | null>(null);
  const [removing, setRemoving] = useState<BotRow | null>(null);

  const on = bots.filter((b) => b.isActive).length;
  const needs = bots.filter((b) => issuesOf(b).length > 0).length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <CardTitle>Bot Zalo</CardTitle>
          <CardDescription className="mt-1">
            {bots.length === 0 ? "Chưa kết nối bot nào." : `${bots.length} bot · ${on} đang bật${needs > 0 ? ` · ${needs} cần xem` : ""}`}
          </CardDescription>
        </div>
        <Button type="button" onClick={() => setAdding(true)}>
          <PlusIcon /> Thêm bot
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!isHttps && (
          <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
            Địa chỉ web (APP_URL) chưa phải https công khai nên bot chưa nhận được tin, chỉ gửi đi được.
          </p>
        )}

        {bots.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-10 text-center">
            <BotIcon className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Bấm &quot;Thêm bot&quot; rồi dán token của bot để bắt đầu.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <div className={cn("hidden border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground", GRID)}>
              <span>Bot</span>
              <span>Vai trò</span>
              <span>Tin tháng này</span>
              <span>Người nhắn riêng</span>
              <span>Nhóm</span>
              <span className="w-26 pr-9 text-right">Bật</span>
            </div>
            <ul className="divide-y">
              {bots.map((b) => (
                <BotItem
                  key={`${b.id ?? "env"}:${b.name}`}
                  bot={b}
                  isHttps={isHttps}
                  onReplace={() => setReplacing(b)}
                  onRename={() => setRenaming(b)}
                  onRemove={() => setRemoving(b)}
                />
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <p>
            Gói miễn phí của Zalo, mỗi bot: {ZALO_BASIC_LIMITS.messagesPerMonth.toLocaleString("vi-VN")} tin/tháng (ảnh cũng tính 1 tin), {ZALO_BASIC_LIMITS.usersPerBot} người nhắn riêng,{" "}
            {ZALO_BASIC_LIMITS.groupsPerBot} nhóm. Bot nào sắp đầy thì thêm bot khác rồi chuyển bớt nhóm sang. Mỗi nhóm và hội thoại tự đi qua đúng bot đang ở trong đó.
          </p>
          <details>
            <summary className="cursor-pointer font-medium text-foreground">Cách thêm một bot mới</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Trong mini app Zalo Bot Creator trên điện thoại: tạo bot (hoặc chọn bot có sẵn), sao chép token.</li>
              <li>Ở đây bấm &quot;Thêm bot&quot;, đặt tên gợi nhớ, dán token. Token đúng mới lưu, và bot tự được nối để nhận tin.</li>
              <li>
                Nhân viên nhắn riêng cho bot mới <code className="rounded bg-muted px-1 py-0.5">/ghepnoi</code> kèm mã của mình (mã ở{" "}
                <Link href="/admin/zalo/staff" className="underline underline-offset-4">
                  Nhân viên và quyền
                </Link>
                ). Mỗi người làm một lần cho mỗi bot.
              </li>
              <li>Muốn bot vào nhóm: gửi link của bot (trong Zalo Bot Creator) vào nhóm, trưởng nhóm bấm xác nhận, rồi ai đó gõ @tên bot trong nhóm.</li>
            </ol>
          </details>
        </div>
      </CardContent>

      <AddBotDialog open={adding} onOpenChange={setAdding} />
      <ReplaceTokenDialog bot={replacing} onClose={() => setReplacing(null)} />
      <RenameDialog bot={renaming} onClose={() => setRenaming(null)} />
      <RemoveDialog bot={removing} onClose={() => setRemoving(null)} />
    </Card>
  );
}

function BotItem({ bot, isHttps, onReplace, onRename, onRemove }: { bot: BotRow; isHttps: boolean; onReplace: () => void; onRename: () => void; onRemove: () => void }) {
  const fromEnv = bot.id === null;
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<BotRole>(bot.role);
  const roleId = `bot-role-${bot.id ?? "env"}`;
  const issues = issuesOf(bot);

  function run(fn: () => Promise<BotActionResult>, after?: (r: BotActionResult) => void) {
    startTransition(async () => {
      const r = await fn();
      report(r);
      after?.(r);
    });
  }

  function saveRole(next: BotRole) {
    const prev = role;
    setRole(next);
    run(() => setZaloBotRoleAction(bot.id, next), (r) => r.error && setRole(prev));
  }

  return (
    <li className={cn(!bot.isActive && "bg-muted/30")}>
      <div className={cn("relative flex flex-col gap-3 px-4 py-3", GRID)}>
        {/* Bot: bấm vào để mở/đóng chi tiết. Màn hẹp: chừa chỗ bên phải cho công tắc và nút ⋯ (đặt nổi ở góc trên) */}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={cn("flex min-w-0 items-center gap-3 text-left md:pr-0", fromEnv ? "pr-10" : "pr-24")}>
          <span className={cn("relative flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted", !bot.isActive && "opacity-50")}>
            <BotIcon className="size-4 text-muted-foreground" />
            <span
              className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card", !bot.isActive ? "bg-muted-foreground/50" : issues.length > 0 ? "bg-amber-500" : "bg-emerald-500")}
              aria-hidden
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className={cn("truncate font-medium", !bot.isActive && "text-muted-foreground")}>{bot.name}</span>
              <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {fromEnv ? "Cài trên máy chủ bằng file .env" : bot.accountName ? `Trên Zalo: ${bot.accountName}` : "Chưa rõ tên trên Zalo"}
              {!bot.isActive && " · Đang tắt"}
            </span>
            {issues.length > 0 && (
              <span className="mt-1 flex flex-wrap gap-1">
                {issues.map((i) => (
                  <StatusPill key={i.text} tone={i.tone} className="px-2 text-[11px]">
                    {i.text}
                  </StatusPill>
                ))}
              </span>
            )}
          </span>
        </button>

        <div className="flex items-center gap-2 md:block">
          <Label htmlFor={roleId} className="w-24 shrink-0 text-xs text-muted-foreground md:sr-only">
            Vai trò
          </Label>
          <NativeSelect id={roleId} value={role} disabled={pending} onChange={(e) => saveRole(e.target.value as BotRole)} title={BOT_ROLE_DESC[role]} className="h-8 w-full text-sm">
            {BOT_ROLES.map((r) => (
              <option key={r} value={r}>
                {BOT_ROLE_LABEL[r]}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="grid grid-cols-3 gap-3 md:contents">
          <Meter label="Tin tháng này" short="Tin/tháng" used={bot.usage.sent} limit={ZALO_BASIC_LIMITS.messagesPerMonth} />
          <Meter label="Người nhắn riêng" short="Người nhắn" used={bot.people} limit={ZALO_BASIC_LIMITS.usersPerBot} />
          <Meter label="Nhóm" short="Nhóm" used={bot.groups} limit={ZALO_BASIC_LIMITS.groupsPerBot} />
        </div>

        <div className="absolute top-3 right-4 flex items-center justify-end gap-1 md:static md:w-26">
          {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" />}
          {!fromEnv && (
            <Switch checked={bot.isActive} disabled={pending} onCheckedChange={(v) => run(() => updateZaloBotAction(bot.id!, { isActive: v }))} aria-label={`Bật bot ${bot.name}`} />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Thao tác với bot ${bot.name}`} disabled={pending} />}>
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {!fromEnv && (
                <DropdownMenuItem onClick={onRename}>
                  <PencilIcon /> Đổi tên
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => run(() => checkZaloBotAction(bot.id))}>
                <PlugIcon /> Kiểm tra token
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!isHttps || !bot.webhookReady} onClick={() => run(() => registerZaloWebhookAction(bot.id))}>
                <SendIcon /> Đăng ký webhook
              </DropdownMenuItem>
              {!fromEnv && (
                <>
                  <DropdownMenuItem onClick={onReplace}>
                    <KeyRoundIcon /> Đổi token
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={onRemove}>
                    <Trash2Icon /> Gỡ bot
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {open && <BotDetails bot={bot} role={role} />}
    </li>
  );
}

/** Phần mở ra dưới dòng của bot: những thông tin ít khi cần xem. */
function BotDetails({ bot, role }: { bot: BotRow; role: BotRole }) {
  const fromEnv = bot.id === null;
  return (
    <div className="flex flex-col gap-3 border-t bg-muted/30 px-4 py-3 text-sm">
      {bot.usage.quotaHit && (
        <Alert variant="destructive">
          <AlertDescription>
            Zalo báo bot đã hết hạn mức tin tháng (lúc {bot.usage.quotaHit}). Bot không gửi được cho tới khi sang tháng: thêm bot khác và chuyển nhóm sang.
          </AlertDescription>
        </Alert>
      )}
      {bot.lastError && (
        <Alert variant="destructive">
          <AlertDescription>Lỗi gần nhất: {bot.lastError}</AlertDescription>
        </Alert>
      )}
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Vai trò</dt>
        <dd>
          <span className="font-medium">{BOT_ROLE_LABEL[role]}</span>: {BOT_ROLE_DESC[role]}
        </dd>
        <dt className="text-muted-foreground">Nhân viên đã ghép nối</dt>
        <dd>
          {bot.staff.length === 0 ? "Chưa có ai." : bot.staff.join(", ")}{" "}
          <Link href="/admin/zalo/staff" className="text-muted-foreground underline underline-offset-4">
            Quản lý
          </Link>
        </dd>
        <dt className="text-muted-foreground">Nhận tin</dt>
        <dd>
          {fromEnv
            ? bot.webhookReady
              ? "Bot không trả lời thì bấm nút ⋯ > Đăng ký webhook."
              : "Thiếu ZALO_WEBHOOK_SECRET trong file .env."
            : bot.webhookSetAt
              ? `Đã đăng ký webhook ${bot.webhookSetAt}`
              : "Chưa đăng ký webhook: bấm nút ⋯ > Đăng ký webhook."}
        </dd>
        {bot.usage.since && (
          <>
            <dt className="text-muted-foreground">Số tin tháng này</dt>
            <dd>Đếm từ ngày {bot.usage.since}, nên có thể thiếu so với thực tế.</dd>
          </>
        )}
        <dt className="text-muted-foreground">Token</dt>
        <dd>
          {bot.tokenHint ? `…${bot.tokenHint}` : "Không rõ"}
          {bot.lastChecked ? ` · kiểm tra ${bot.lastChecked}` : ""}
        </dd>
      </dl>
      {fromEnv && <p className="text-xs text-muted-foreground">Bot này đặt trong file .env trên máy chủ (ZALO_BOT_TOKEN): muốn đổi hoặc gỡ thì sửa file đó rồi khởi động lại.</p>}
    </div>
  );
}

/** Một con số so với giới hạn của Zalo: thanh mảnh đầy dần, đổi màu khi từ 80% và khi chạm giới hạn. */
function Meter({ label, short, used, limit }: { label: string; short: string; used: number; limit: number }) {
  const level = usageLevel(used, limit);
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className="flex min-w-0 flex-col gap-1" title={level === "full" ? "Đã chạm giới hạn của Zalo" : level === "warn" ? "Sắp chạm giới hạn của Zalo" : undefined}>
      {/* tên cột đã có ở hàng tiêu đề trên màn rộng; màn hẹp hiện tên ngắn ngay trên số */}
      <span className="text-xs text-muted-foreground md:hidden">{short}</span>
      <span className="sr-only">{label}</span>
      <span className={cn("text-xs whitespace-nowrap tabular-nums sm:text-sm", level === "full" && "font-medium text-destructive", level === "warn" && "font-medium text-amber-700")}>
        {used.toLocaleString("vi-VN")}
        <span className="text-muted-foreground"> / {limit.toLocaleString("vi-VN")}</span>
      </span>
      <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit}>
        <div className={cn("h-full rounded-full", level === "full" ? "bg-destructive" : level === "warn" ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function TokenField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Token của bot</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        autoComplete="off"
        spellCheck={false}
        maxLength={300}
        placeholder="Dán token lấy ở Zalo Bot Creator"
        className="h-10 font-mono text-sm"
      />
      <p className="text-xs text-muted-foreground">Token được kiểm tra với Zalo ngay khi bấm lưu, lưu ở dạng mã hóa và không hiện lại.</p>
    </div>
  );
}

function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  );
}

function DialogButtons({ pending, onCancel, label, icon, destructive }: { pending: boolean; onCancel: () => void; label: string; icon?: React.ReactNode; destructive?: boolean }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
        Hủy
      </Button>
      <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" /> : (icon ?? <CheckIcon />)} {label}
      </Button>
    </div>
  );
}

function AddBotDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close(o: boolean) {
    if (!o) {
      setName("");
      setToken("");
      setError(null);
    }
    onOpenChange(o);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Thêm bot Zalo</DialogTitle>
          <DialogDescription>Kết nối thêm một bot bằng token của nó. Các bot đang chạy không bị ảnh hưởng.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const r = await addZaloBotAction({ name, token });
              if (r.error) return setError(r.error);
              report(r);
              close(false);
            });
          }}
        >
          <FormError error={error} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bot-name">Tên gợi nhớ</Label>
            <Input id="bot-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder="Ví dụ: Bot nhóm khách sỉ" className="h-10" />
          </div>
          <TokenField id="bot-token" value={token} onChange={setToken} />
          <DialogButtons pending={pending} onCancel={() => close(false)} label="Kiểm tra và lưu" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReplaceTokenDialog({ bot, onClose }: { bot: BotRow | null; onClose: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    setToken("");
    setError(null);
    onClose();
  }

  return (
    <Dialog open={!!bot} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Đổi token của {bot?.name}</DialogTitle>
          <DialogDescription>Dùng khi bạn đã tạo lại token cho chính bot này trên Zalo. Nhóm, hội thoại và nhân viên đã ghép nối giữ nguyên.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!bot?.id) return;
            const id = bot.id;
            setError(null);
            startTransition(async () => {
              const r = await replaceZaloBotTokenAction(id, token);
              if (r.error) return setError(r.error);
              report(r);
              close();
            });
          }}
        >
          <FormError error={error} />
          <TokenField id="bot-token-new" value={token} onChange={setToken} />
          <DialogButtons pending={pending} onCancel={close} label="Kiểm tra và lưu" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ bot, onClose }: { bot: BotRow | null; onClose: () => void }) {
  return (
    <Dialog open={!!bot} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Đổi tên bot</DialogTitle>
          <DialogDescription>Tên gợi nhớ chỉ hiện trong hệ thống, không đổi tên bot trên Zalo.</DialogDescription>
        </DialogHeader>
        {/* key: mở bot khác thì ô nhập lấy lại tên của bot đó */}
        {bot?.id && <RenameForm key={bot.id} id={bot.id} current={bot.name} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ id, current, onDone }: { id: string; current: string; onDone: () => void }) {
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const next = name.trim();
        if (!next || next === current) return onDone();
        setError(null);
        startTransition(async () => {
          const r = await updateZaloBotAction(id, { name: next });
          if (r.error) return setError(r.error);
          report(r);
          onDone();
        });
      }}
    >
      <FormError error={error} />
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} aria-label="Tên gợi nhớ của bot" className="h-10" />
      <DialogButtons pending={pending} onCancel={onDone} label="Lưu" />
    </form>
  );
}

function RemoveDialog({ bot, onClose }: { bot: BotRow | null; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    setError(null);
    onClose();
  }

  const used = bot && bot.groups + bot.people > 0;
  return (
    <Dialog open={!!bot} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Gỡ bot &quot;{bot?.name}&quot;?</DialogTitle>
          <DialogDescription>
            {used
              ? `${bot.groups} nhóm và ${bot.people} hội thoại của bot này vẫn được giữ nhưng không gửi được cho tới khi gán bot khác.${bot.staff.length > 0 ? ` ${bot.staff.length} nhân viên đang ghép nối với bot này sẽ phải ghép nối lại với bot khác.` : ""}`
              : "Bot chưa có nhóm hay hội thoại nào."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!bot?.id) return;
            const id = bot.id;
            setError(null);
            startTransition(async () => {
              const r = await deleteZaloBotAction(id);
              if (r.error) return setError(r.error);
              report(r);
              close();
            });
          }}
        >
          <FormError error={error} />
          <DialogButtons pending={pending} onCancel={close} label="Gỡ bot" icon={<Trash2Icon />} destructive />
        </form>
      </DialogContent>
    </Dialog>
  );
}
