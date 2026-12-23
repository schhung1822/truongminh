"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { BotIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, HeartHandshakeIcon, Loader2Icon, SendIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cleanupStatusAction, clearOldMessagesAction, purgeProgressAction, purgeUnkeptAction, toggleZaloFeatureAction } from "./feature-actions";
import type { BoolKey } from "./settings-kit";

export type CleanupStatus = Awaited<ReturnType<typeof cleanupStatusAction>>;

const num = (n: number) => n.toLocaleString("vi-VN");

/**
 * Dọn tin nhắn Zalo đã lưu để bảng tin nhắn và kho ảnh không phình mãi (D196). Hai việc: dọn tin của các hội thoại Zalo cá nhân
 * không còn được lưu (nhóm chưa bật trợ lý, chat riêng), và xóa tin cũ hơn N ngày. Cả hai xóa kèm ảnh khách gửi đã tải về kho và chạy nền trên
 * máy chủ; thẻ tự hỏi tiến độ vài giây một lần trong lúc chạy.
 */
export function CleanupCard({ initial }: { initial: CleanupStatus }) {
  const [status, setStatus] = useState(initial);
  const [days, setDays] = useState(90);
  const [pending, startTransition] = useTransition();
  const { unkept, purge } = status;
  const busy = pending || purge.running;

  useEffect(() => {
    if (!purge.running) return;
    // trong lúc chạy chỉ hỏi tiến độ (không đụng CSDL); xong mới đếm lại số tin còn lưu
    const timer = setInterval(() => {
      void purgeProgressAction()
        .then((p) => (p.running ? setStatus((s) => ({ ...s, purge: p })) : cleanupStatusAction().then(setStatus)))
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [purge.running]);

  function start(action: () => Promise<{ error?: string; ok?: string }>) {
    startTransition(async () => {
      const r = await action();
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "Đã bắt đầu.");
      setStatus(await cleanupStatusAction());
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dọn dữ liệu</CardTitle>
        <CardDescription>
          Hiện đang lưu {num(status.messages)} tin nhắn hội thoại. Dọn tin xóa luôn ảnh khách gửi đã tải về kho của các tin đó; không ảnh hưởng ảnh đã gửi nhóm, ảnh mẫu,
          kịch bản chăm sóc hay danh sách nhân viên.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {(purge.running || purge.finishedAt) && (
          <p className={`rounded-lg border p-3 text-sm ${purge.error ? "border-destructive/40 text-destructive" : "bg-muted/40"}`} role="status">
            {purge.running ? <Loader2Icon className="mr-1.5 inline size-4 animate-spin" /> : null}
            {purge.label}: {purge.running ? "đang chạy, " : purge.error ? "dừng vì lỗi, " : "đã xong, "}
            đã xóa {num(purge.done.messages)} tin và {num(purge.done.files)} ảnh.{purge.error ? ` ${purge.error}` : ""}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Nhóm chưa bật và chat riêng của Zalo cá nhân</p>
          <p className="text-sm text-muted-foreground">
            Tài khoản Zalo cá nhân chỉ lưu tin và ảnh của nhóm đã bật trợ lý (Có khách hoặc Nội bộ). Nhóm chưa bật chỉ có tên trong danh sách nhóm; chat riêng không bao
            giờ được lưu, kể cả khi bật Hộp thư.{" "}
            {unkept.messages > 0
              ? `Còn lưu từ trước: ${num(unkept.messages)} tin và ${num(unkept.images)} ảnh của ${num(unkept.contacts)} nhóm chưa bật và chat riêng.`
              : "Không còn tin nào của nhóm chưa bật hay chat riêng."}
          </p>
          <div>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={busy || unkept.messages === 0}
              onClick={() => {
                if (!confirm(`Xóa ${num(unkept.messages)} tin và ${num(unkept.images)} ảnh của ${num(unkept.contacts)} nhóm chưa bật và chat riêng Zalo cá nhân? Không khôi phục được.`)) return;
                start(purgeUnkeptAction);
              }}
            >
              {busy ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />} Dọn nhóm chưa bật và chat riêng
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cleanup-days">Xóa tin cũ hơn (ngày)</Label>
            <Input id="cleanup-days" type="number" min={1} max={3650} value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-10 w-32" />
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Xóa mọi tin nhắn Zalo cũ hơn ${days} ngày kèm ảnh khách gửi của các tin đó? Không khôi phục được.`)) return;
              start(() => clearOldMessagesAction(days));
            }}
          >
            {busy ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />} Xóa tin cũ
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export type FeatureItem = { key: BoolKey; title: string; desc: string; href: string; tab: string };
export type FeatureGroup = { title: string; icon: "send" | "bot" | "users" | "heart"; items: FeatureItem[] };

const GROUP_ICON = { send: SendIcon, bot: BotIcon, users: UsersIcon, heart: HeartHandshakeIcon } as const;

/**
 * Các chức năng Zalo theo nhóm việc, mỗi chức năng một công tắc lưu ngay khi gạt (cùng hàm với các trang cài đặt con) và
 * đường sang trang cấu hình chi tiết.
 */
export function FeatureBoard({ groups, initial, masterOn }: { groups: FeatureGroup[]; initial: Record<string, boolean>; masterOn: boolean }) {
  const [v, setV] = useState(initial);
  const [pending, startTransition] = useTransition();

  function change(key: BoolKey, value: boolean) {
    setV((p) => ({ ...p, [key]: value }));
    startTransition(async () => {
      const r = await toggleZaloFeatureAction(key, value);
      if (r.error) {
        setV((p) => ({ ...p, [key]: !value }));
        toast.error(r.error);
      }
    });
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((g) => {
        const Icon = GROUP_ICON[g.icon];
        return (
          <Card key={g.title} className="gap-3">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-4" />
                </span>
                {g.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              {g.items.map((it) => (
                <div key={it.key} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Switch checked={!!v[it.key]} disabled={pending} onCheckedChange={(c) => change(it.key, c)} className="mt-0.5" aria-label={it.title} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {it.title}
                      {v[it.key] && !masterOn && <span className="text-xs font-normal text-amber-700">(chờ bật Zalo)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">{it.desc}</p>
                  </div>
                  <Link href={it.href} className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground" title={`Cấu hình ở ${it.tab}`}>
                    Cấu hình <ChevronRightIcon className="size-3.5" />
                  </Link>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export type SetupStep = { title: string; desc: string; done: boolean; href?: string; action?: string };

/** Các bước thiết lập lần đầu, có tiến độ; bước chưa xong có nút sang đúng chỗ làm. Xong hết thì thu gọn còn một dòng. */
export function SetupChecklist({ steps, enabled, tokenSet }: { steps: SetupStep[]; enabled: boolean; tokenSet: boolean }) {
  const done = steps.filter((s) => s.done).length;
  const allDone = done === steps.length;
  const [open, setOpen] = useState(!allDone);
  return (
    <Card className="gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>{allDone ? "Zalo đã sẵn sàng" : "Bắt đầu dùng Zalo"}</CardTitle>
          <span className="text-sm text-muted-foreground">
            {done}/{steps.length} bước
          </span>
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Thu gọn" : "Xem các bước"} <ChevronDownIcon className={open ? "rotate-180 transition-transform" : "transition-transform"} />
          </Button>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <MasterSwitchInline enabled={enabled} tokenSet={tokenSet} />
        {open && (
          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={s.title} className={`flex items-start gap-3 rounded-lg border p-3 ${s.done ? "bg-muted/30" : ""}`}>
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.done ? "bg-emerald-500 text-white" : "border-2 border-primary text-primary"}`}
                >
                  {s.done ? <CheckIcon className="size-3.5" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium ${s.done ? "text-muted-foreground line-through decoration-muted-foreground/40" : ""}`}>{s.title}</p>
                  {!s.done && <p className="text-xs text-muted-foreground">{s.desc}</p>}
                </div>
                {!s.done && s.href && (
                  <Link href={s.href} className={buttonVariants({ size: "sm", variant: "outline" })}>
                    {s.action ?? "Làm ngay"}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

/** Công tắc tổng của Zalo dạng một hàng: đứng đầu trang Cài đặt chung (D150). */
export function MasterSwitchInline({ enabled, tokenSet }: { enabled: boolean; tokenSet: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, startTransition] = useTransition();
  function change(value: boolean) {
    setOn(value);
    startTransition(async () => {
      const r = await toggleZaloFeatureAction("enabled", value);
      if (r.error) {
        setOn(!value);
        toast.error(r.error);
      } else toast.success(value ? "Đã bật Zalo." : "Đã tắt Zalo.");
    });
  }
  return (
    <label className={`flex items-center gap-3 rounded-lg border-2 p-3 ${on ? "border-emerald-500/50 bg-emerald-50/60 dark:bg-emerald-950/20" : "border-amber-400/60 bg-amber-50/60 dark:bg-amber-950/20"}`}>
      <Switch checked={on} onCheckedChange={change} disabled={!tokenSet || pending} />
      <span className="flex flex-col">
        <span className="text-sm font-semibold">{on ? "Zalo đang bật" : "Zalo đang tắt"}</span>
        <span className="text-xs text-muted-foreground">
          {tokenSet ? "Công tắc tổng: tắt là bot ngừng gửi, ngừng nhận và ngừng trả lời; cấu hình vẫn giữ nguyên." : "Chưa kết nối bot Zalo nào nên chưa bật được."}
        </span>
      </span>
    </label>
  );
}
