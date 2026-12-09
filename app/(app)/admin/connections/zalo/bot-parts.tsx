"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, Loader2Icon, LockIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { usageLevel } from "@/lib/zalo/limits";
import { cn } from "@/lib/utils";
import { addZaloBotAction, deleteZaloBotAction, replaceZaloBotTokenAction, updateZaloBotAction, type BotActionResult } from "./bot-actions";
import type { BotView } from "./bot-types";

/** Các mảnh dùng chung của trang danh sách bot và trang riêng của từng bot (D150). */

export const BOT_HOME = "/admin/connections/zalo";
export const botHref = (b: Pick<BotView, "key">) => `${BOT_HOME}/bot/${b.key}`;

export function report(r: BotActionResult) {
  if (r.error) toast.error(r.error);
  else if (r.ok) toast.success(r.ok);
}

/** Một con số so với giới hạn của Zalo: thanh mảnh đầy dần, đổi màu khi từ 80% và khi chạm giới hạn. */
export function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const level = usageLevel(used, limit);
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className="flex min-w-0 flex-col gap-1" title={level === "full" ? "Đã chạm giới hạn của Zalo" : level === "warn" ? "Sắp chạm giới hạn của Zalo" : undefined}>
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className={cn("text-sm whitespace-nowrap tabular-nums", level === "full" && "font-medium text-destructive", level === "warn" && "font-medium text-amber-700")}>
        {used.toLocaleString("vi-VN")}
        <span className="text-muted-foreground"> / {limit.toLocaleString("vi-VN")}</span>
      </span>
      <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit}>
        <div className={cn("h-full rounded-full", level === "full" ? "bg-destructive" : level === "warn" ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Dòng lệnh ghép nối của chính người đang xem, kèm nút chép. Dán vào chat RIÊNG với bot là bot nhận ra tài khoản web của họ. */
export function PairCommand({ code, className }: { code: string; className?: string }) {
  const command = `/ghepnoi ${code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      toast.success("Đã chép. Mở Zalo, dán vào chat riêng với bot rồi gửi.");
    } catch {
      toast.error("Trình duyệt không cho chép tự động. Hãy gõ lại dòng lệnh trong Zalo.");
    }
  }
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <code className="rounded-lg bg-muted px-3 py-1.5 font-mono text-sm font-semibold tracking-wider">{command}</code>
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        <CopyIcon /> Chép
      </Button>
    </span>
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

/**
 * Thêm bot: chỉ hỏi hai thứ là tên bot trên Zalo và token. Thêm xong chuyển thẳng sang trang của bot để làm nốt các bước còn
 * lại (ghép nối, thêm vào nhóm). Quản lý chọn thêm bot này là bot chung của xưởng hay bot riêng của mình.
 */
export function AddBotDialog({ open, onOpenChange, isAdmin }: { open: boolean; onOpenChange: (o: boolean) => void; isAdmin: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [shared, setShared] = useState(true);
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
          <DialogDescription>Tạo bot trong mini app Zalo Bot Creator trên điện thoại (hoặc chọn bot có sẵn), sao chép token của nó rồi dán vào đây.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const r = await addZaloBotAction({ name, token, shared: isAdmin && shared });
              if (r.error) return setError(r.error);
              report(r);
              close(false);
              if (r.id) router.push(`${BOT_HOME}/bot/${r.id}`);
            });
          }}
        >
          <FormError error={error} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bot-name">Tên bot trên Zalo</Label>
            <Input id="bot-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder="Ví dụ: Bot chat Công" className="h-10" />
            <p className="text-xs text-muted-foreground">Gõ đúng tên bot đang hiện trong Zalo. Bot dựa vào tên này để biết mình được @tag trong nhóm; sửa lại sau được.</p>
          </div>
          <TokenField id="bot-token" value={token} onChange={setToken} />
          {isAdmin && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bot-owner-kind">Bot này của ai</Label>
              <NativeSelect id="bot-owner-kind" value={shared ? "shared" : "mine"} onChange={(e) => setShared(e.target.value === "shared")} className="h-10">
                <option value="shared">Bot chung của xưởng (quản lý quản)</option>
                <option value="mine">Bot riêng của tôi</option>
              </NativeSelect>
            </div>
          )}
          <DialogButtons pending={pending} onCancel={() => close(false)} label="Kiểm tra và thêm" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReplaceTokenDialog({ bot, onClose }: { bot: BotView | null; onClose: () => void }) {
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
          <DialogDescription>Dùng khi bạn đã tạo lại token cho chính bot này trên Zalo. Nhóm, hội thoại và người đã ghép nối giữ nguyên.</DialogDescription>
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

/** Gỡ bot. `onRemoved`: trang của bot dùng để quay về danh sách sau khi gỡ. */
export function RemoveBotDialog({ bot, onClose, onRemoved }: { bot: BotView | null; onClose: () => void; onRemoved?: () => void }) {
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
              ? `${bot.groups} nhóm và ${bot.people} hội thoại của bot này vẫn được giữ nhưng không gửi được cho tới khi gán bot khác.${bot.staff.length > 0 ? ` ${bot.staff.length} người đang ghép nối với bot này sẽ phải ghép lại với bot khác.` : ""}`
              : "Bot chưa có nhóm hay hội thoại nào."}{" "}
            Muốn tạm dừng thôi thì chỉ cần tắt bot.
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
              onRemoved?.();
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

/** Quản lý vô hiệu hóa bot của một nhân viên: bot tắt ngay và chủ bot không tự bật lại được. Lý do (nếu ghi) hiện cho chủ bot. */
export function LockBotDialog({ bot, onClose }: { bot: BotView | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function close() {
    setNote("");
    setError(null);
    onClose();
  }

  return (
    <Dialog open={!!bot} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Vô hiệu hóa bot &quot;{bot?.name}&quot;?</DialogTitle>
          <DialogDescription>
            Bot của {bot?.owner?.name ?? "nhân viên"} sẽ ngừng gửi và ngừng nhận tin ngay. Người đó vẫn thấy bot nhưng không tự bật lại được cho tới khi bạn bật. Nhóm và người đã ghép nối
            giữ nguyên.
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
              const r = await updateZaloBotAction(id, { isActive: false, lockNote: note });
              if (r.error) return setError(r.error);
              report(r);
              close();
            });
          }}
        >
          <FormError error={error} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lock-note">Lý do (không bắt buộc, chủ bot đọc được)</Label>
            <Input id="lock-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ví dụ: bot gửi nhầm nhóm khách" className="h-10" />
          </div>
          <DialogButtons pending={pending} onCancel={close} label="Vô hiệu hóa" icon={<LockIcon />} destructive />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Bật/tắt một bot đúng theo quyền của người bấm (D150): quản lý tắt bot của người khác thì mở hộp thoại vô hiệu hóa (qua
 * `askLock`), các trường hợp còn lại bật/tắt ngay. Trả về hàm dùng cho công tắc.
 */
export function useBotToggle(bot: BotView, askLock: (b: BotView) => void) {
  const [pending, startTransition] = useTransition();
  function toggle(next: boolean) {
    if (!bot.id) return;
    if (!next && bot.bucket === "others") return askLock(bot);
    const id = bot.id;
    startTransition(async () => report(await updateZaloBotAction(id, { isActive: next })));
  }
  /** chủ bot không bật lại được bot đang bị quản lý khóa */
  const blocked = !!bot.locked && bot.bucket === "mine";
  return { toggle, pending, blocked };
}
