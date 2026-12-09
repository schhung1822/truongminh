"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, BotIcon, CheckIcon, ChevronDownIcon, KeyRoundIcon, Loader2Icon, LockIcon, MoreHorizontalIcon, PlugIcon, SaveIcon, SendIcon, Trash2Icon, XIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES, type BotRole } from "@/lib/zalo/bot-roles";
import { ZALO_BASIC_LIMITS } from "@/lib/zalo/limits";
import { cn } from "@/lib/utils";
import { revokeStaffAction } from "../../../../zalo/feature-actions";
import { GroupsBoard, type Group } from "../../../../zalo/zalo-board";
import { StatusPill } from "../../../status";
import { checkZaloBotAction, registerZaloWebhookAction, setZaloBotOwnerAction, setZaloBotRoleAction, updateZaloBotAction, type BotActionResult } from "../../bot-actions";
import { BOT_HOME, LockBotDialog, Meter, PairCommand, RemoveBotDialog, ReplaceTokenDialog, report, useBotToggle } from "../../bot-parts";
import { botSteps, receivesMessages, statusOf, type BotStepKey, type BotView } from "../../bot-types";

export type BotPerson = { contactId: string; zaloName: string; userName: string | null; isMe: boolean; lastCommand: string | null };

type Props = {
  bot: BotView;
  isAdmin: boolean;
  isHttps: boolean;
  zaloOn: boolean;
  pairingOn: boolean;
  /** mã ghép nối của người đang xem; null = quyền "Không dùng bot" */
  myCode: string | null;
  iAmPaired: boolean;
  people: BotPerson[];
  groups: Group[];
  /** các tài khoản có thể làm chủ bot (chỉ quản lý nhận được danh sách này) */
  owners: { id: string; label: string }[];
};

/** Trang riêng của một bot: các bước thiết lập ở trên cùng, rồi tới từng phần của bot. Xem ./page.tsx. */
export function BotDetail(p: Props) {
  const { bot } = p;
  const router = useRouter();
  const fromEnv = bot.id === null;
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [locking, setLocking] = useState<BotView | null>(null);
  const [busy, startTransition] = useTransition();
  const { toggle, pending, blocked } = useBotToggle(bot, setLocking);
  const status = statusOf(bot);

  function run(fn: () => Promise<BotActionResult>) {
    startTransition(async () => report(await fn()));
  }
  const registerWebhook = () => run(() => registerZaloWebhookAction(bot.id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link href={BOT_HOME} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> Tất cả bot
        </Link>
        {/* màn hẹp: tên bot một hàng riêng, các nút điều khiển xuống hàng dưới để tên không bị cắt còn một chữ */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex w-full min-w-0 items-center gap-3 sm:w-auto sm:flex-1">
            <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full border bg-muted", !bot.isActive && "opacity-50")}>
              {bot.locked ? <LockIcon className="size-5 text-muted-foreground" /> : <BotIcon className="size-5 text-muted-foreground" />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xl font-semibold">{bot.name}</h2>
              <p className="truncate text-sm text-muted-foreground">
                {bot.bucket === "mine" ? "Bot của bạn" : bot.bucket === "shared" ? "Bot chung của xưởng" : `Bot của ${bot.owner?.name ?? "nhân viên"}`}
                {bot.accountName ? ` · ${bot.accountName}` : ""}
              </p>
            </div>
          </div>
          <StatusPill tone={status.tone}>{status.text}</StatusPill>
          {!fromEnv && (
            <label className="ml-auto flex items-center gap-2 text-sm sm:ml-0" title={blocked ? "Quản lý đã vô hiệu hóa bot này, bạn chưa bật lại được" : undefined}>
              <Switch checked={bot.isActive} disabled={pending || blocked} onCheckedChange={toggle} aria-label={`Bật bot ${bot.name}`} />
              <span className="text-muted-foreground">{bot.isActive ? "Đang bật" : "Đang tắt"}</span>
            </label>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" size="icon-sm" aria-label="Thao tác khác với bot" disabled={busy} />}>
              {busy ? <Loader2Icon className="animate-spin" /> : <MoreHorizontalIcon />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => run(() => checkZaloBotAction(bot.id))}>
                <PlugIcon /> Kiểm tra token
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!p.isHttps || !bot.webhookReady} onClick={registerWebhook}>
                <SendIcon /> Đăng ký lại webhook
              </DropdownMenuItem>
              {!fromEnv && (
                <>
                  <DropdownMenuItem onClick={() => setReplacing(true)}>
                    <KeyRoundIcon /> Đổi token
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                    <Trash2Icon /> Gỡ bot
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {bot.locked && (
        <Alert variant="destructive">
          <AlertDescription>
            Quản lý đã vô hiệu hóa bot này lúc {bot.locked.at}
            {bot.locked.note ? `: ${bot.locked.note}` : "."} {p.isAdmin ? "Bật lại bằng công tắc ở trên." : "Bot không gửi, không nhận tin cho tới khi quản lý mở lại."}
          </AlertDescription>
        </Alert>
      )}
      {!p.zaloOn && (
        <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          Zalo của cả xưởng đang tắt nên bot nào cũng chưa chạy. {p.isAdmin ? "Bật lại ở mục Cài đặt chung." : "Báo quản lý bật lại."}
        </p>
      )}
      {bot.usage.quotaHit && (
        <Alert variant="destructive">
          <AlertDescription>Zalo báo bot đã hết hạn mức tin tháng (lúc {bot.usage.quotaHit}). Bot không gửi được cho tới khi sang tháng: thêm bot khác và chuyển nhóm sang.</AlertDescription>
        </Alert>
      )}
      {bot.lastError && (
        <Alert variant="destructive">
          <AlertDescription>Lỗi gần nhất: {bot.lastError}</AlertDescription>
        </Alert>
      )}

      <StepsCard {...p} busy={busy} onRegister={registerWebhook} />

      <div className="grid gap-6 xl:grid-cols-2">
        <IdentityCard bot={bot} />
        <ConnectionCard {...p} busy={busy} onCheck={() => run(() => checkZaloBotAction(bot.id))} onRegister={registerWebhook} onReplace={() => setReplacing(true)} />
      </div>

      <PeopleCard {...p} />

      <Card id="nhom" className="scroll-mt-20">
        <CardHeader>
          <CardTitle>Nhóm của bot</CardTitle>
          <CardDescription>
            Nhóm tự hiện ở đây sau khi bot được thêm vào nhóm Zalo và có người tag bot một lần. Đặt lại tên nhóm cho dễ nhớ: bot lấy tên này làm tên khách khi được giao việc trong nhóm.
            Bật &quot;Nhận mẫu Pinterest&quot; thì nhóm nhận ảnh mới của các board xưởng đang theo dõi. Bật &quot;Nhóm nội bộ&quot; cho nhóm chỉ có nhân viên, không có khách: ở đó bot trả
            lời đầy đủ như chat riêng.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GroupsBoard tokenSet={bot.isActive} bots={[]} fixedBotId={bot.id ?? undefined} groups={p.groups} />
        </CardContent>
      </Card>

      {!fromEnv && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4">
          <p className="text-sm text-muted-foreground">Không dùng bot này nữa? Gỡ bot khỏi hệ thống: nhóm và hội thoại vẫn giữ, nhưng không gửi được cho tới khi gán bot khác.</p>
          <Button type="button" variant="outline" className="text-destructive" onClick={() => setRemoving(true)}>
            <Trash2Icon /> Gỡ bot
          </Button>
        </div>
      )}
      {fromEnv && <p className="text-xs text-muted-foreground">Bot này đặt trong file .env trên máy chủ (ZALO_BOT_TOKEN): muốn đổi token hoặc gỡ thì sửa file đó rồi khởi động lại.</p>}

      <ReplaceTokenDialog bot={replacing ? bot : null} onClose={() => setReplacing(false)} />
      <RemoveBotDialog bot={removing ? bot : null} onClose={() => setRemoving(false)} onRemoved={() => router.push(BOT_HOME)} />
      <LockBotDialog bot={locking} onClose={() => setLocking(null)} />
    </div>
  );
}

/** Các bước để bot dùng được trọn vẹn. Bước chưa xong hiện luôn việc cần làm ngay tại chỗ; xong hết thì thu gọn một dòng. */
function StepsCard({ bot, isHttps, myCode, pairingOn, busy, onRegister }: Props & { busy: boolean; onRegister: () => void }) {
  const steps = botSteps(bot);
  const done = steps.filter((s) => s.done).length;
  const allDone = done === steps.length;
  const [open, setOpen] = useState(!allDone);
  const tag = bot.tagName ?? bot.name;

  const todo: Record<BotStepKey, React.ReactNode> = {
    token: null,
    webhook: (
      <div className="flex flex-col items-start gap-2">
        <p>{bot.webhookReady ? "Bot cần đăng ký địa chỉ nhận tin với Zalo thì mới đọc được tin nhắn gửi cho nó." : "Thiếu ZALO_WEBHOOK_SECRET trong file .env trên máy chủ."}</p>
        {!isHttps && <p>Địa chỉ web của hệ thống chưa phải https công khai nên chưa đăng ký được.</p>}
        <Button type="button" size="sm" disabled={busy || !isHttps || !bot.webhookReady} onClick={onRegister}>
          <SendIcon /> Đăng ký webhook
        </Button>
      </div>
    ),
    tag: (
      <p>
        Điền đúng tên bot đang hiện trong Zalo vào ô &quot;Tên bot trên Zalo&quot; ở{" "}
        <a href="#ten" className="underline underline-offset-4">
          phần Tên và vai trò
        </a>{" "}
        bên dưới. Thiếu tên này thì bot không biết mình được @tag trong nhóm.
      </p>
    ),
    pair: myCode ? (
      <div className="flex flex-col items-start gap-2">
        <p>
          Mở Zalo, vào chat <b className="text-foreground">riêng</b> với bot này và gửi dòng lệnh dưới đây. Bot báo ghép nối xong là ra lệnh được. Người khác muốn dùng bot này thì gửi dòng lệnh
          với mã của chính họ.
        </p>
        <PairCommand code={myCode} />
        {!pairingOn && <p className="text-amber-800">Việc ghép nối qua Zalo đang tắt, báo quản lý bật rồi mới làm được.</p>}
      </div>
    ) : (
      <p>Tài khoản của bạn đang ở quyền &quot;Không dùng bot&quot; nên chưa có mã ghép nối. Người được dùng bot gửi cho bot dòng lệnh /ghepnoi kèm mã của họ.</p>
    ),
    group: (
      <ol className="list-decimal space-y-1 pl-5">
        <li>Trong Zalo Bot Creator, lấy link mời của bot rồi gửi vào nhóm Zalo cần dùng. Trưởng nhóm bấm xác nhận.</li>
        <li>
          Một người đã ghép nối gõ <code className="rounded bg-muted px-1 py-0.5">@{tag} /help</code> trong nhóm.
        </li>
        <li>
          Nhóm tự hiện ở{" "}
          <a href="#nhom" className="underline underline-offset-4">
            phần Nhóm của bot
          </a>
          . Bỏ qua bước này nếu bạn chỉ dùng bot ở chat riêng.
        </li>
      </ol>
    ),
  };
  const firstTodo = steps.find((s) => !s.done)?.key;

  return (
    <Card className="gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>{allDone ? "Bot đã sẵn sàng" : "Các bước để bot chạy"}</CardTitle>
          <span className="text-sm text-muted-foreground">
            {done}/{steps.length} bước
          </span>
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Thu gọn" : "Xem các bước"} <ChevronDownIcon className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </CardHeader>
      {open && (
        <CardContent>
          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={s.key} className={cn("flex items-start gap-3 rounded-lg border p-3", s.done && "bg-muted/30", s.key === firstTodo && "border-primary/50")}>
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", s.done ? "bg-emerald-500 text-white" : "border-2 border-primary text-primary")}>
                  {s.done ? <CheckIcon className="size-3.5" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-medium", s.done && "text-muted-foreground")}>{s.title}</p>
                  {!s.done && <div className="mt-1 text-sm text-muted-foreground">{todo[s.key]}</div>}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      )}
    </Card>
  );
}

/** Tên gợi nhớ, tên trên Zalo (để nhận @tag) và vai trò của bot. Lưu một lần cho cả ba. */
function IdentityCard({ bot }: { bot: BotView }) {
  const fromEnv = bot.id === null;
  const [name, setName] = useState(bot.name);
  const [tag, setTag] = useState(bot.tagName ?? "");
  const [role, setRole] = useState<BotRole>(bot.role);
  const [saving, startTransition] = useTransition();
  const dirty = name.trim() !== bot.name || tag.trim() !== (bot.tagName ?? "") || role !== bot.role;

  function save() {
    startTransition(async () => {
      if (bot.id && (name.trim() !== bot.name || tag.trim() !== (bot.tagName ?? ""))) {
        const r = await updateZaloBotAction(bot.id, { name, tagName: tag });
        if (r.error) return report(r);
      }
      if (role !== bot.role) {
        const r = await setZaloBotRoleAction(bot.id, role);
        if (r.error) return report(r);
      }
      report({ ok: "Đã lưu." });
    });
  }

  return (
    <Card id="ten" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Tên và vai trò</CardTitle>
        <CardDescription>Bot được gọi thế nào và nhận những việc gì.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {!fromEnv && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bot-tag">Tên bot trên Zalo</Label>
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">@</span>
                  <Input id="bot-tag" value={tag} onChange={(e) => setTag(e.target.value)} maxLength={100} placeholder="Ví dụ: Bot chat Công" className="h-10" />
                </div>
                <p className="text-xs text-muted-foreground">Gõ giống hệt tên bot hiện trong Zalo. Trong nhóm, bot chỉ nhận việc khi tin nhắn có @ kèm đúng tên này. Đổi tên bot trên Zalo thì sửa lại ở đây.</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bot-label">Tên gợi nhớ trong hệ thống</Label>
                <Input id="bot-label" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} className="h-10" />
                <p className="text-xs text-muted-foreground">Chỉ hiện trên web để bạn phân biệt các bot, ví dụ &quot;Bot nhóm khách sỉ&quot;. Không đổi tên bot trên Zalo.</p>
              </div>
            </>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bot-role">Vai trò</Label>
            <NativeSelect id="bot-role" value={role} onChange={(e) => setRole(e.target.value as BotRole)} className="h-10">
              {BOT_ROLES.map((r) => (
                <option key={r} value={r}>
                  {BOT_ROLE_LABEL[r]}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{BOT_ROLE_DESC[role]} Dù vai trò nào, bot cũng chỉ làm trong phạm vi quyền của người ra lệnh.</p>
          </div>
          <Button type="submit" className="self-start" disabled={!dirty || saving}>
            {saving ? <Loader2Icon className="animate-spin" /> : <SaveIcon />} Lưu
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/** Tình trạng kết nối với Zalo, hạn mức, và (với quản lý) bot này thuộc về ai. */
function ConnectionCard({ bot, isAdmin, isHttps, owners, busy, onCheck, onRegister, onReplace }: Props & { busy: boolean; onCheck: () => void; onRegister: () => void; onReplace: () => void }) {
  const fromEnv = bot.id === null;
  const [ownerId, setOwnerId] = useState(bot.owner?.id ?? "");
  const [savingOwner, startTransition] = useTransition();

  function changeOwner(next: string) {
    if (!bot.id) return;
    const id = bot.id;
    const prev = ownerId;
    setOwnerId(next);
    startTransition(async () => {
      const r = await setZaloBotOwnerAction(id, next || null);
      report(r);
      if (r.error) setOwnerId(prev);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kết nối và hạn mức</CardTitle>
        <CardDescription>Gói miễn phí của Zalo giới hạn mỗi bot theo tháng. Sắp đầy thì thêm bot khác rồi chuyển bớt nhóm sang.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-4">
          <Meter label="Tin tháng này" used={bot.usage.sent} limit={ZALO_BASIC_LIMITS.messagesPerMonth} />
          <Meter label="Người nhắn riêng" used={bot.people} limit={ZALO_BASIC_LIMITS.usersPerBot} />
          <Meter label="Nhóm" used={bot.groups} limit={ZALO_BASIC_LIMITS.groupsPerBot} />
        </div>
        {bot.usage.since && <p className="text-xs text-muted-foreground">Số tin tháng này đếm từ ngày {bot.usage.since}, nên có thể thiếu so với thực tế.</p>}

        <dl className="flex flex-col divide-y text-sm">
          <Row label="Token">
            <span>
              {bot.tokenHint ? `…${bot.tokenHint}` : "Không rõ"}
              {bot.lastChecked ? <span className="text-muted-foreground"> · kiểm tra {bot.lastChecked}</span> : null}
            </span>
            <span className="flex gap-1.5">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCheck}>
                <PlugIcon /> Kiểm tra
              </Button>
              {!fromEnv && (
                <Button type="button" variant="outline" size="sm" onClick={onReplace}>
                  <KeyRoundIcon /> Đổi token
                </Button>
              )}
            </span>
          </Row>
          <Row label="Nhận tin">
            <span>
              {receivesMessages(bot) ? (fromEnv ? "Đã đủ cấu hình webhook" : `Đã đăng ký webhook ${bot.webhookSetAt}`) : "Chưa đăng ký webhook"}
              {bot.canJoinGroups === false && <span className="block text-amber-800">Zalo báo bot này chưa được phép vào nhóm.</span>}
            </span>
            <Button type="button" variant="outline" size="sm" disabled={busy || !isHttps || !bot.webhookReady} onClick={onRegister}>
              <SendIcon /> {receivesMessages(bot) ? "Đăng ký lại" : "Đăng ký"}
            </Button>
          </Row>
          {isAdmin && !fromEnv && (
            <Row label="Chủ bot">
              <NativeSelect value={ownerId} disabled={savingOwner} onChange={(e) => changeOwner(e.target.value)} aria-label="Chủ bot" className="h-9 min-w-0 flex-1">
                <option value="">Bot chung của xưởng (quản lý quản)</option>
                {/* chủ hiện tại là tài khoản đã khóa thì không còn trong danh sách: vẫn hiện để không mất thông tin */}
                {bot.owner && !owners.some((o) => o.id === bot.owner!.id) && <option value={bot.owner.id}>{bot.owner.name} (tài khoản đang khóa)</option>}
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </Row>
          )}
        </dl>
        {isAdmin && !fromEnv && <p className="text-xs text-muted-foreground">Chủ bot tự quản lý bot này mà không cần qua quản lý. Bạn vẫn thấy và sửa được mọi bot.</p>}
      </CardContent>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">{children}</dd>
    </div>
  );
}

/** Những người đã ghép nối với bot này, và cách để người khác ghép nối. */
function PeopleCard({ bot, people, myCode, iAmPaired, pairingOn, isAdmin }: Props) {
  const [pending, startTransition] = useTransition();
  return (
    <Card id="nguoi-dung" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Người dùng bot</CardTitle>
        <CardDescription>
          Ai ghép nối với bot này thì ra lệnh được cho nó, ở chat riêng và trong các nhóm của bot. Bot làm việc dưới tên và quyền của tài khoản web của người ra lệnh: ảnh tạo ra thuộc về
          người đó và tính vào hạn mức ngày của họ.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {people.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Chưa ai ghép nối với bot này.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {people.map((x) => (
              <li key={x.contactId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{x.zaloName}</span>
                  {x.isMe && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Bạn</span>}
                  <span className="block text-xs text-muted-foreground">{x.userName ? `Tài khoản web: ${x.userName}` : "Chưa gắn tài khoản web nên trợ lý chưa nhận lệnh của người này"}</span>
                </span>
                <span className="text-xs text-muted-foreground">{x.lastCommand ? `Ra lệnh ${x.lastCommand}` : "Chưa ra lệnh lần nào"}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm(`Gỡ ghép nối của ${x.zaloName} với bot ${bot.name}? Bot sẽ thôi nhận lệnh từ Zalo này.`)) return;
                    startTransition(async () => report(await revokeStaffAction(x.contactId)));
                  }}
                >
                  <XIcon /> Gỡ
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3 text-sm">
          <p className="font-medium">{iAmPaired ? "Thêm người dùng bot này" : "Ghép nối với bot này"}</p>
          <p className="text-muted-foreground">
            Mỗi người mở Zalo, vào chat riêng với bot và gửi <code className="rounded bg-background px-1 py-0.5">/ghepnoi</code> kèm mã của chính mình (mã nằm ở trang Kết nối &gt; Zalo của từng
            người).
            {isAdmin && (
              <>
                {" "}
                Xem mã và quyền của mọi người ở{" "}
                <Link href={`${BOT_HOME}/people`} className="underline underline-offset-4">
                  Nhân viên và quyền
                </Link>
                .
              </>
            )}
          </p>
          {myCode && !iAmPaired && (
            <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
              Dòng lệnh của bạn: <PairCommand code={myCode} />
            </p>
          )}
          {!pairingOn && <p className="text-amber-800">Việc ghép nối qua Zalo đang tắt{isAdmin ? " (bật ở Cài đặt chung)." : ", báo quản lý bật."}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
