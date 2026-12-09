"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRightIcon, BotIcon, LockIcon, PlusIcon, RefreshCwIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { BOT_ROLE_LABEL } from "@/lib/zalo/bot-roles";
import { ZALO_BASIC_LIMITS } from "@/lib/zalo/limits";
import { cn } from "@/lib/utils";
import { regenMyPairCodeAction } from "../../../account/actions";
import { StatusPill } from "../status";
import { AddBotDialog, botHref, LockBotDialog, Meter, PairCommand, useBotToggle } from "./bot-parts";
import { issuesOf, statusOf, type BotView } from "./bot-types";

export type MyPairing = {
  /** null = tài khoản đang ở quyền "Không dùng bot" */
  code: string | null;
  /** lệnh /ghepnoi đang chạy được (Zalo bật và công tắc Ghép nối nhân viên bật) */
  pairingOn: boolean;
  zalo: { contactId: string; zaloName: string; botName: string }[];
};

/**
 * Trang Kết nối > Zalo (D150): mọi bot người đang xem được thấy, mỗi bot một thẻ. Bấm vào thẻ để mở trang riêng của bot, nơi
 * làm hết mọi việc với bot đó (kết nối, tên, vai trò, người dùng, nhóm). Nhân viên thấy bot của mình và bot chung của xưởng;
 * quản lý thấy thêm bot của từng nhân viên và khóa được chúng.
 */
export function BotsHub({ bots, isAdmin, addBlocked, isHttps, me }: { bots: BotView[]; isAdmin: boolean; addBlocked: string | null; isHttps: boolean; me: MyPairing }) {
  const [adding, setAdding] = useState(false);
  const [locking, setLocking] = useState<BotView | null>(null);

  const mine = bots.filter((b) => b.bucket === "mine");
  const shared = bots.filter((b) => b.bucket === "shared");
  const others = bots.filter((b) => b.bucket === "others");
  // bot của nhân viên gom theo từng người để quản lý nhìn một lượt là biết ai có bot nào
  const byOwner = new Map<string, { name: string; active: boolean; bots: BotView[] }>();
  for (const b of others) {
    const o = b.owner!;
    const g = byOwner.get(o.id) ?? { name: o.name, active: o.active, bots: [] };
    g.bots.push(b);
    byOwner.set(o.id, g);
  }
  const on = bots.filter((b) => b.isActive).length;
  const needs = bots.filter((b) => b.canManage && b.isActive && issuesOf(b).length > 0).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Bot Zalo</h2>
          <p className="text-sm text-muted-foreground">
            {bots.length === 0 ? "Chưa có bot nào." : `${bots.length} bot · ${on} đang bật${needs > 0 ? ` · ${needs} cần hoàn tất` : ""}.`}
            {isAdmin ? " Bạn thấy và quản lý được bot của mọi người." : " Bạn tự thêm và tự quản lý bot của mình."}
          </p>
        </div>
        <Button type="button" onClick={() => setAdding(true)} disabled={!!addBlocked} title={addBlocked ?? undefined}>
          <PlusIcon /> Thêm bot
        </Button>
      </div>

      {!isHttps && (
        <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          Địa chỉ web (APP_URL) chưa phải https công khai nên bot chưa nhận được tin, chỉ gửi đi được.
        </p>
      )}
      {addBlocked && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{addBlocked}</p>}

      <PairBox me={me} hasBots={bots.length > 0} />

      {(mine.length > 0 || !isAdmin) && (
        <Section title="Bot của tôi" hint="Bạn là chủ các bot này: tự đổi tên, vai trò, token, quản lý nhóm, bật/tắt và gỡ.">
          {mine.length === 0 ? (
            <EmptyMine onAdd={() => setAdding(true)} disabled={!!addBlocked} />
          ) : (
            <Grid>
              {mine.map((b) => (
                <BotCard key={b.key} bot={b} askLock={setLocking} />
              ))}
            </Grid>
          )}
        </Section>
      )}

      {(shared.length > 0 || isAdmin) && (
        <Section
          title="Bot chung của xưởng"
          hint={isAdmin ? "Bot do quản lý quản, cả xưởng dùng chung." : "Bot do quản lý quản. Bạn dùng được ngay: nhắn riêng cho bot dòng lệnh ghép nối ở trên."}
        >
          {shared.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có bot chung nào. Bấm &quot;Thêm bot&quot; và chọn &quot;Bot chung của xưởng&quot;.</p>
          ) : (
            <Grid>
              {shared.map((b) => (
                <BotCard key={b.key} bot={b} askLock={setLocking} />
              ))}
            </Grid>
          )}
        </Section>
      )}

      {isAdmin && others.length > 0 && (
        <Section title="Bot của nhân viên" hint="Nhân viên tự thêm và tự quản lý. Bạn mở được từng bot để xem hoặc sửa; tắt một bot ở đây là vô hiệu hóa, chủ bot không tự bật lại được.">
          <div className="flex flex-col gap-5">
            {[...byOwner.entries()].map(([ownerId, g]) => (
              <div key={ownerId} className="flex flex-col gap-2">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <UsersIcon className="size-4 text-muted-foreground" />
                  {g.name}
                  <span className="font-normal text-muted-foreground">
                    · {g.bots.length} bot{!g.active && " · tài khoản đang bị khóa"}
                  </span>
                </p>
                <Grid>
                  {g.bots.map((b) => (
                    <BotCard key={b.key} bot={b} askLock={setLocking} />
                  ))}
                </Grid>
              </div>
            ))}
          </div>
        </Section>
      )}

      <p className="text-xs text-muted-foreground">
        Gói miễn phí của Zalo, mỗi bot: {ZALO_BASIC_LIMITS.messagesPerMonth.toLocaleString("vi-VN")} tin/tháng (ảnh cũng tính 1 tin), {ZALO_BASIC_LIMITS.usersPerBot} người nhắn riêng,{" "}
        {ZALO_BASIC_LIMITS.groupsPerBot} nhóm. Bot nào sắp đầy thì thêm bot khác rồi chuyển bớt nhóm sang. Mỗi nhóm và hội thoại tự đi qua đúng bot đang ở trong đó.
      </p>

      <AddBotDialog open={adding} onOpenChange={setAdding} isAdmin={isAdmin} />
      <LockBotDialog bot={locking} onClose={() => setLocking(null)} />
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{children}</ul>;
}

function EmptyMine({ onAdd, disabled }: { onAdd: () => void; disabled: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
      <BotIcon className="size-8 text-muted-foreground" />
      <div className="max-w-md text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Bạn chưa có bot riêng</p>
        <p>Tạo bot trong mini app Zalo Bot Creator trên điện thoại, sao chép token rồi bấm nút bên dưới. Mất khoảng 2 phút, không cần qua quản lý.</p>
      </div>
      <Button type="button" onClick={onAdd} disabled={disabled}>
        <PlusIcon /> Thêm bot của tôi
      </Button>
    </div>
  );
}

/** Thẻ của một bot. Bot sửa được: bấm tên hoặc nút "Quản lý" để mở trang riêng. Bot chỉ xem: chỉ hiện thông tin. */
function BotCard({ bot, askLock }: { bot: BotView; askLock: (b: BotView) => void }) {
  const { toggle, pending, blocked } = useBotToggle(bot, askLock);
  const status = statusOf(bot);
  const issues = bot.isActive ? issuesOf(bot) : [];
  const sub = [bot.tagName ? `@${bot.tagName}` : (bot.accountName ?? (bot.id === null ? "Cài trên máy chủ" : "Chưa có tên trên Zalo")), BOT_ROLE_LABEL[bot.role]].join(" · ");

  return (
    <li className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", !bot.isActive && "bg-muted/30")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full border bg-muted", !bot.isActive && "opacity-50")}>
          {bot.locked ? <LockIcon className="size-4 text-muted-foreground" /> : <BotIcon className="size-4 text-muted-foreground" />}
        </span>
        <div className="min-w-0 flex-1">
          {bot.canManage ? (
            <Link href={botHref(bot)} className="block truncate font-medium underline-offset-4 hover:underline">
              {bot.name}
            </Link>
          ) : (
            <p className="truncate font-medium">{bot.name}</p>
          )}
          <p className="truncate text-xs text-muted-foreground">{sub}</p>
        </div>
        <StatusPill tone={status.tone}>{status.text}</StatusPill>
      </div>

      {bot.locked && (
        <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          Quản lý đã vô hiệu hóa bot này lúc {bot.locked.at}
          {bot.locked.note ? `: ${bot.locked.note}` : "."}
        </p>
      )}
      {issues.length > 0 && bot.canManage && (
        <div className="flex flex-wrap gap-1">
          {issues.map((i) => (
            <StatusPill key={i.text} tone={i.tone} className="px-2 text-[11px]">
              {i.text}
            </StatusPill>
          ))}
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Meter label="Tin tháng này" used={bot.usage.sent} limit={ZALO_BASIC_LIMITS.messagesPerMonth} />
        <Meter label="Người nhắn riêng" used={bot.people} limit={ZALO_BASIC_LIMITS.usersPerBot} />
        <Meter label="Nhóm" used={bot.groups} limit={ZALO_BASIC_LIMITS.groupsPerBot} />
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
        {!bot.canManage ? (
          <span className="text-xs text-muted-foreground">{bot.staff.length > 0 ? `${bot.staff.length} người đã ghép nối` : "Chưa ai ghép nối"}</span>
        ) : bot.id === null ? (
          <span className="text-xs text-muted-foreground">Bật/tắt bằng file .env</span>
        ) : (
          <label className="flex items-center gap-2 text-sm" title={blocked ? "Quản lý đã vô hiệu hóa bot này, bạn chưa bật lại được" : undefined}>
            <Switch checked={bot.isActive} disabled={pending || blocked} onCheckedChange={toggle} aria-label={`Bật bot ${bot.name}`} />
            <span className="text-muted-foreground">{bot.isActive ? "Đang bật" : "Đang tắt"}</span>
          </label>
        )}
        {bot.canManage && (
          <Link href={botHref(bot)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Quản lý <ArrowRightIcon />
          </Link>
        )}
      </div>
    </li>
  );
}

/** Mã ghép nối của chính người đang xem: một dòng lệnh dùng được với mọi bot, ghép mỗi bot một lần. */
function PairBox({ me, hasBots }: { me: MyPairing; hasBots: boolean }) {
  const [pending, startTransition] = useTransition();
  if (!me.code) {
    return <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Tài khoản của bạn đang ở quyền &quot;Không dùng bot&quot; nên chưa có mã ghép nối. Cần dùng thì báo quản lý.</p>;
  }
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Mã ghép nối của bạn</CardTitle>
        <CardDescription>
          Để một bot nhận ra bạn: mở Zalo, vào chat <b className="text-foreground">riêng</b> với bot đó và gửi dòng lệnh này. Mỗi bot làm một lần. Bot làm việc dưới tên và quyền của tài khoản web
          của bạn.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!me.pairingOn && <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">Việc ghép nối qua Zalo đang tắt. Báo quản lý bật rồi mới làm được.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <PairCommand code={me.code} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Đổi mã ghép nối? Mã cũ sẽ không dùng được nữa; các tài khoản Zalo đã ghép vẫn giữ.")) return;
              startTransition(async () => {
                const r = await regenMyPairCodeAction();
                if (r.error) toast.error(r.error);
                else toast.success(r.ok ?? "Đã đổi mã.");
              });
            }}
          >
            <RefreshCwIcon className={pending ? "animate-spin" : undefined} /> Đổi mã
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {me.zalo.length === 0
            ? hasBots
              ? "Bạn chưa ghép nối với bot nào."
              : "Chưa có bot nào để ghép nối."
            : `Đã ghép: ${me.zalo.map((z) => `${z.zaloName} với ${z.botName}`).join("; ")}.`}{" "}
          Mã này là của riêng bạn, đừng gửi vào nhóm.
        </p>
      </CardContent>
    </Card>
  );
}
