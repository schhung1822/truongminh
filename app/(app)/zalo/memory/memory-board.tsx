"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, PencilIcon, PlusIcon, RefreshCwIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MEMORY_DAY_MAX, MEMORY_KIND_LABEL, MEMORY_KINDS, MEMORY_PERSON_MAX, MEMORY_SOURCE_LABEL, MEMORY_TEXT_MAX, type MemoryKind, type MemorySource } from "@/lib/zalo/agent/memory";
import { deleteMemoryAction, readNowAction, saveMemoryAction, saveMemoryDayAction, setMemoryStatusAction, toggleMemoryAction, wipeMemoryAction } from "./actions";
import { InsightCard, type InsightsVM } from "./insight-card";

export type GroupItem = { id: string; name: string; notes: number; internal: boolean; /** đang bật trợ lý và đang bật trí nhớ */ active: boolean };
export type NoteVM = { id: string; kind: MemoryKind; person: string | null; text: string; source: MemorySource; byName: string | null; done: boolean; date: string };
export type DayVM = { day: string; label: string; text: string };
export type GroupMemory = {
  id: string;
  name: string;
  account: string | null;
  /** null = nhóm đã tắt trợ lý, chỉ còn trí nhớ cũ */
  mode: "CUSTOMER" | "INTERNAL" | null;
  memoryOn: boolean;
  readAt: string | null;
  insights: InsightsVM;
  notes: NoteVM[];
  old: NoteVM[];
  days: DayVM[];
};

type R = { error?: string; ok?: string };
type Act = (fn: () => Promise<R>, after?: () => void) => void;

/** Hộp thoại đang mở. */
type Open =
  | { type: "note"; note: NoteVM | null }
  | { type: "text"; title: string; hint: string; value: string; max: number; save: (text: string) => Promise<R> }
  | { type: "confirm"; title: string; body: string; button: string; run: () => Promise<R> };

export function MemoryBoard({ groups, current, admin }: { groups: GroupItem[]; current: GroupMemory; admin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<Open | null>(null);
  const act: Act = (fn, after) =>
    start(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else {
        if (r.ok) toast.success(r.ok);
        after?.();
      }
      router.refresh();
    });
  const go = (id: string) => start(() => router.push(`/zalo/memory?nhom=${encodeURIComponent(id)}`));
  const { items, dropped, oldText } = current.insights;
  const empty = current.notes.length + current.old.length + current.days.length + items.length + dropped.length === 0 && !oldText;

  return (
    <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <NativeSelect className="lg:hidden" aria-label="Chọn nhóm" value={current.id} onChange={(e) => go(e.target.value)} disabled={pending}>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} ({g.notes})
          </option>
        ))}
      </NativeSelect>
      <nav aria-label="Các nhóm" className="hidden flex-col gap-1 self-start lg:flex">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => go(g.id)}
            aria-current={g.id === current.id ? "page" : undefined}
            className={cn("flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted", g.id === current.id && "bg-muted font-medium", !g.active && "text-muted-foreground")}
          >
            <span className="min-w-0 truncate">{g.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{g.active ? g.notes : `tắt · ${g.notes}`}</span>
          </button>
        ))}
      </nav>

      <div className="flex min-w-0 flex-col gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {current.name}
              <Badge variant="outline">{current.mode === "INTERNAL" ? "Nhóm nội bộ" : current.mode === "CUSTOMER" ? "Nhóm khách" : "Đã tắt trợ lý"}</Badge>
            </CardTitle>
            <CardDescription>
              {current.account ? `Tài khoản ${current.account}. ` : ""}
              {current.readAt ? `Đã đọc tin tới ${current.readAt}.` : "Chưa đọc tin nào của nhóm này."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            {admin && current.mode && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={current.memoryOn} disabled={pending} onCheckedChange={(on) => act(() => toggleMemoryAction(current.id, on))} /> Dùng trí nhớ trong nhóm này
              </label>
            )}
            {!admin && !current.memoryOn && <span className="text-sm text-muted-foreground">Trí nhớ của nhóm này đang tắt.</span>}
            <div className="ml-auto flex flex-wrap gap-2">
              {current.mode && current.memoryOn && (
                <Button variant="outline" disabled={pending} onClick={() => act(() => readNowAction(current.id))}>
                  {pending ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Đọc tin mới ngay
                </Button>
              )}
              {!empty && (
                <Button
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    setOpen({
                      type: "confirm",
                      title: "Xóa toàn bộ trí nhớ?",
                      body: `Mọi điều đã nhớ, nhật ký và chân dung của nhóm "${current.name}" sẽ bị xóa hẳn, không lấy lại được. Tin nhắn gốc của nhóm vẫn còn nên trợ lý vẫn tìm lại được khi có người hỏi.`,
                      button: "Xóa toàn bộ",
                      run: () => wipeMemoryAction(current.id),
                    })
                  }
                >
                  <Trash2Icon /> Xóa toàn bộ
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {current.mode !== "INTERNAL" && <InsightCard contactId={current.id} data={current.insights} writable={current.mode === "CUSTOMER" && current.memoryOn} pending={pending} act={act} confirm={setOpen} />}

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Điều đã nhớ ({current.notes.length})</CardTitle>
            <Button size="sm" disabled={pending} onClick={() => setOpen({ type: "note", note: null })}>
              <PlusIcon /> Thêm
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {current.notes.length === 0 && <p className="text-sm text-muted-foreground">Chưa nhớ điều gì. Trợ lý tự ghi sau khi nhóm nói chuyện, thường trong vòng một giờ.</p>}
            {MEMORY_KINDS.map((k) => {
              const items = current.notes.filter((n) => n.kind === k);
              return items.length === 0 ? null : (
                <section key={k} className="flex flex-col gap-1">
                  <h3 className="text-sm font-medium text-muted-foreground">{MEMORY_KIND_LABEL[k]}</h3>
                  <NoteList notes={items} contactId={current.id} act={act} pending={pending} setOpen={setOpen} />
                </section>
              );
            })}
            {current.old.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">Đã cất đi ({current.old.length}): việc đã xong, hoặc đã có điều mới thay. Trợ lý không dùng nữa.</summary>
                <div className="mt-2 opacity-80">
                  <NoteList notes={current.old} contactId={current.id} act={act} pending={pending} setOpen={setOpen} stored />
                </div>
              </details>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nhật ký theo ngày</CardTitle>
            <CardDescription>Mỗi ngày nhóm có nói chuyện, AI tóm tắt một đoạn.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {current.days.length === 0 && <p className="text-sm text-muted-foreground">Chưa có nhật ký.</p>}
            {current.days.map((d) => (
              <div key={d.day} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium first-letter:uppercase">{d.label}</p>
                  <p className="text-sm text-muted-foreground">{d.text}</p>
                </div>
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Sửa nhật ký ${d.label}`}
                    disabled={pending}
                    onClick={() => setOpen({ type: "text", title: `Nhật ký ${d.label}`, hint: "Để trống rồi lưu là xóa ngày này.", value: d.text, max: MEMORY_DAY_MAX, save: (t) => saveMemoryDayAction(current.id, d.day, t) })}
                  >
                    <PencilIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Xóa nhật ký ${d.label}`}
                    disabled={pending}
                    onClick={() => setOpen({ type: "confirm", title: "Xóa nhật ký ngày này?", body: `${d.label}: ${d.text}`, button: "Xóa", run: () => saveMemoryDayAction(current.id, d.day, "") })}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {open && <OpenDialog key={open.type} open={open} contactId={current.id} act={act} pending={pending} onClose={() => setOpen(null)} />}
    </div>
  );
}

function NoteList({ notes, contactId, act, pending, setOpen, stored }: { notes: NoteVM[]; contactId: string; act: Act; pending: boolean; setOpen: (o: Open) => void; stored?: boolean }) {
  return (
    <ul className="flex flex-col divide-y">
      {notes.map((n) => (
        <li key={n.id} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-sm">
              {n.person && <span className="font-medium">{n.person}: </span>}
              {n.text}
            </p>
            <p className="text-xs text-muted-foreground">
              {n.date} · {MEMORY_SOURCE_LABEL[n.source]}
              {n.byName ? ` (${n.byName})` : ""}
              {stored ? (n.done ? " · đã xong" : " · đã có điều mới thay") : ""}
            </p>
          </div>
          <div className="flex shrink-0">
            {!stored && (
              <Button variant="ghost" size="icon-sm" aria-label={`Sửa: ${n.text}`} title="Sửa" disabled={pending} onClick={() => setOpen({ type: "note", note: n })}>
                <PencilIcon />
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" aria-label={`${stored ? "Dùng lại" : "Cất đi"}: ${n.text}`} title={stored ? "Dùng lại" : "Đã xong, cất đi"} disabled={pending} onClick={() => act(() => setMemoryStatusAction(contactId, n.id, stored ? "ACTIVE" : "DONE"))}>
              {stored ? <RotateCcwIcon /> : <CheckIcon />}
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Xóa: ${n.text}`} title="Xóa" disabled={pending} onClick={() => setOpen({ type: "confirm", title: "Xóa điều này?", body: n.text, button: "Xóa", run: () => deleteMemoryAction(contactId, n.id) })}>
              <Trash2Icon />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function OpenDialog({ open, contactId, act, pending, onClose }: { open: Open; contactId: string; act: Act; pending: boolean; onClose: () => void }) {
  const note = open.type === "note" ? open.note : null;
  const [kind, setKind] = useState<MemoryKind>(note?.kind ?? "GU");
  const [person, setPerson] = useState(note?.person ?? "");
  const [text, setText] = useState(open.type === "text" ? open.value : (note?.text ?? ""));
  const max = open.type === "text" ? open.max : MEMORY_TEXT_MAX;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (open.type === "note") act(() => saveMemoryAction(contactId, { ...(note ? { id: note.id } : {}), kind, person, text }), onClose);
    else if (open.type === "text") act(() => open.save(text), onClose);
    else act(open.run, onClose);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{open.type === "note" ? (note ? "Sửa điều đã nhớ" : "Thêm điều cần nhớ") : open.title}</DialogTitle>
            <DialogDescription className="break-words">{open.type === "note" ? "Điều nhân viên ghi thì AI không tự thay." : open.type === "text" ? open.hint : open.body}</DialogDescription>
          </DialogHeader>
          {open.type === "note" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="memory-kind">Loại</Label>
                <NativeSelect id="memory-kind" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
                  {MEMORY_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {MEMORY_KIND_LABEL[k]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="memory-person">Về ai</Label>
                <Input id="memory-person" value={person} onChange={(e) => setPerson(e.target.value)} maxLength={MEMORY_PERSON_MAX} placeholder="Bỏ trống = cả nhóm" className="h-10" />
              </div>
            </div>
          )}
          {open.type !== "confirm" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="memory-text">Nội dung</Label>
              <Textarea id="memory-text" value={text} onChange={(e) => setText(e.target.value)} rows={open.type === "text" ? 6 : 3} maxLength={max} autoFocus />
              <p className="text-right text-xs text-muted-foreground tabular-nums">
                {text.length}/{max}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Thôi
            </Button>
            <Button type="submit" variant={open.type === "confirm" ? "destructive" : "default"} disabled={pending || (open.type === "note" && text.trim().length < 3)}>
              {pending && <Loader2Icon className="animate-spin" />}
              {open.type === "confirm" ? open.button : "Lưu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
