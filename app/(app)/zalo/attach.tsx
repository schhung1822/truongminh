"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, SearchIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { pinThumbUrl } from "@/lib/pinterest/image-url";
import { cn } from "@/lib/utils";
import { MAX_ATTACHMENTS, MAX_UPLOAD_BYTES, UPLOAD_ACCEPT } from "@/lib/zalo/inbox-view";
import { listMaterialsForSendAction, listPinsForSendAction, type MaterialChoice, type PinChoice } from "./actions";

/** Ảnh đính kèm của khung chat: dải ảnh chờ gửi trên ô soạn và hai hộp chọn ảnh (chất liệu, mẫu Pinterest). */

/** Một ảnh đang chờ gửi. `preview` là địa chỉ ảnh nhỏ để xem trước. */
export type Attachment = { key: string; preview: string; label: string } & ({ source: "material" | "pin"; id: string } | { source: "upload"; file: File });

export function attachmentForm(a: Attachment): FormData {
  const form = new FormData();
  form.set("source", a.source);
  if (a.source === "upload") form.set("file", a.file);
  else form.set("id", a.id);
  return form;
}

/** Trả lại bộ nhớ của ảnh xem trước tạo từ file trên máy. */
export function releaseAttachment(a: Attachment) {
  if (a.source === "upload") URL.revokeObjectURL(a.preview);
}

/** File người dùng chọn từ máy thành ảnh chờ gửi; file sai loại hoặc quá lớn thì báo và bỏ qua. */
export function fromFiles(files: Iterable<File>): Attachment[] {
  const out: Attachment[] = [];
  const accepted = UPLOAD_ACCEPT.split(",");
  for (const [i, file] of Array.from(files).entries()) {
    if (!accepted.includes(file.type)) toast.error(`${file.name}: chỉ gửi được ảnh JPG, PNG hoặc WEBP.`);
    else if (file.size > MAX_UPLOAD_BYTES) toast.error(`${file.name}: ảnh quá lớn (tối đa 15MB).`);
    else out.push({ key: `upload:${Date.now()}-${i}-${file.name}`, preview: URL.createObjectURL(file), label: file.name, source: "upload", file });
  }
  return out;
}

export function AttachmentTray({ items, onRemove }: { items: Attachment[]; onRemove: (a: Attachment) => void }) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label="Ảnh chờ gửi" className="flex items-center gap-3 overflow-x-auto px-3 pt-3 pb-1">
      {items.map((a) => (
        <span key={a.key} className="relative shrink-0">
          <img src={a.preview} alt={a.label} title={a.label} className="size-16 rounded-lg border bg-white object-cover" />
          <button type="button" onClick={() => onRemove(a)} aria-label={`Bỏ ảnh ${a.label}`} className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full border bg-card shadow hover:bg-muted">
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <span className="shrink-0 text-xs text-muted-foreground">{items.length} ảnh</span>
    </div>
  );
}

/* ---------- Hộp chọn ảnh ---------- */

type Choice = { attachment: Attachment; title: string; sub?: string; image: React.ReactNode };

type PickerProps = { open: boolean; onOpenChange: (open: boolean) => void; /** còn thêm được bao nhiêu ảnh */ room: number; onAdd: (items: Attachment[]) => void };

/** Lưới ảnh chọn nhiều tấm, bấm Thêm thì đưa vào ô soạn (chưa gửi). */
function PickGrid({
  choices,
  empty,
  more,
  onMore,
  room,
  onAdd,
  className,
}: {
  choices: Choice[] | null;
  empty: string;
  more: boolean;
  onMore: () => void;
  room: number;
  onAdd: (items: Attachment[]) => void;
  className: string;
}) {
  // nhớ theo thứ tự bấm chọn: đó cũng là thứ tự gửi
  const [chosen, setChosen] = useState<Map<string, Attachment>>(() => new Map());
  function toggle(a: Attachment) {
    const next = new Map(chosen);
    if (next.has(a.key)) next.delete(a.key);
    else if (next.size >= room) return void toast.error(`Mỗi lượt gửi tối đa ${MAX_ATTACHMENTS} ảnh.`);
    else next.set(a.key, a);
    setChosen(next);
  }
  return (
    <>
      <div className="max-h-[55vh] min-h-40 overflow-y-auto">
        {choices === null && <p className="p-6 text-center text-sm text-muted-foreground">Đang tải...</p>}
        {choices?.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{empty}</p>}
        <ul className="grid grid-cols-3 gap-2 p-0.5 sm:grid-cols-4">
          {choices?.map((c) => {
            const on = chosen.has(c.attachment.key);
            return (
              <li key={c.attachment.key} className="min-w-0">
                <button type="button" aria-pressed={on} title={c.sub ? `${c.title} · ${c.sub}` : c.title} onClick={() => toggle(c.attachment)} className={cn("flex w-full flex-col gap-1 rounded-lg border p-1 text-left transition-colors", on ? "border-primary ring-2 ring-primary" : "hover:bg-muted")}>
                  <span className={cn("relative block w-full overflow-hidden rounded-md bg-white", className)}>
                    {c.image}
                    {on && (
                      <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <CheckIcon className="size-3.5" />
                      </span>
                    )}
                  </span>
                  <span className="w-full truncate text-xs font-medium">{c.title}</span>
                  {c.sub && <span className="-mt-1 w-full truncate text-[11px] text-muted-foreground">{c.sub}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {more && (
          <div className="flex justify-center py-2">
            <Button type="button" variant="outline" size="sm" onClick={onMore}>
              Xem thêm
            </Button>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <span className="text-sm text-muted-foreground">{chosen.size ? `Đã chọn ${chosen.size} ảnh` : "Bấm vào ảnh để chọn"}</span>
        <Button type="button" disabled={chosen.size === 0} onClick={() => onAdd([...chosen.values()])}>
          Thêm vào tin nhắn
        </Button>
      </div>
    </>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-9 pl-9" />
    </div>
  );
}

/** Khung hộp thoại chung; nội dung chỉ dựng khi hộp mở nên mỗi lần mở là chọn lại từ đầu. */
function PickerDialog({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: React.ReactNode }) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={popup} initialFocus={popup} className="grid-cols-[minmax(0,1fr)] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function MaterialList({ room, onAdd }: { room: number; onAdd: (items: Attachment[]) => void }) {
  const [search, setSearch] = useState({ q: "", page: 1 });
  const [items, setItems] = useState<MaterialChoice[] | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(
      () =>
        void listMaterialsForSendAction(search.q, search.page).then((r) => {
          if (cancelled) return;
          if (r.error) toast.error(r.error);
          setItems((prev) => (search.page === 1 ? r.materials : [...(prev ?? []), ...r.materials]));
          setMore(r.more);
        }),
      search.q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search]);

  return (
    <>
      <div className="flex">
        <SearchBox value={search.q} onChange={(q) => setSearch({ q, page: 1 })} placeholder="Tìm theo mã hoặc tên chất liệu" />
      </div>
      <PickGrid
        className="aspect-[4/3]"
        choices={
          items &&
          items.map((m) => ({
            attachment: { key: `material:${m.id}`, preview: m.url, label: m.code, source: "material" as const, id: m.id },
            title: m.code,
            sub: m.name,
            image: <img src={m.url} alt={m.name} loading="lazy" className="size-full object-contain" />,
          }))
        }
        empty="Không có chất liệu nào khớp."
        more={more}
        onMore={() => setSearch((s) => ({ ...s, page: s.page + 1 }))}
        room={room}
        onAdd={onAdd}
      />
    </>
  );
}

function PinList({ room, onAdd }: { room: number; onAdd: (items: Attachment[]) => void }) {
  const [search, setSearch] = useState({ board: "", q: "", page: 1 });
  const [boards, setBoards] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<PinChoice[] | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(
      () =>
        void listPinsForSendAction(search.board, search.q, search.page).then((r) => {
          if (cancelled) return;
          if (r.error) toast.error(r.error);
          else setBoards(r.boards);
          setItems((prev) => (search.page === 1 ? r.pins : [...(prev ?? []), ...r.pins]));
          setMore(r.more);
        }),
      search.q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search]);

  return (
    <>
      <div className="flex gap-2">
        <SearchBox value={search.q} onChange={(q) => setSearch((s) => ({ ...s, q, page: 1 }))} placeholder="Tìm trong mẫu Pinterest" />
        <NativeSelect value={search.board} onChange={(e) => setSearch((s) => ({ ...s, board: e.target.value, page: 1 }))} aria-label="Chọn board" className="h-9 w-40 shrink-0">
          <option value="">Mọi board</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <PickGrid
        className="aspect-[3/4]"
        choices={
          items &&
          items.map((p) => ({
            attachment: { key: `pin:${p.id}`, preview: pinThumbUrl(p.src), label: p.title, source: "pin" as const, id: p.id },
            title: p.title,
            image: <PinThumb src={p.src} alt={p.title} loading="lazy" sizes="(min-width: 640px) 170px, 30vw" className="size-full object-cover" />,
          }))
        }
        empty={search.q || search.board ? "Không có mẫu nào khớp." : "Chưa có mẫu Pinterest nào. Đồng bộ ở Kết nối > Pinterest."}
        more={more}
        onMore={() => setSearch((s) => ({ ...s, page: s.page + 1 }))}
        room={room}
        onAdd={onAdd}
      />
    </>
  );
}

export function MaterialPicker({ open, onOpenChange, room, onAdd }: PickerProps) {
  return (
    <PickerDialog open={open} onOpenChange={onOpenChange} title="Ảnh chất liệu" description="Chọn một hay nhiều ảnh. Mỗi ảnh gửi đi kèm mã và tên chất liệu để khách chọn.">
      <MaterialList
        room={room}
        onAdd={(items) => {
          onAdd(items);
          onOpenChange(false);
        }}
      />
    </PickerDialog>
  );
}

export function PinPicker({ open, onOpenChange, room, onAdd }: PickerProps) {
  return (
    <PickerDialog open={open} onOpenChange={onOpenChange} title="Mẫu Pinterest" description="Chọn một hay nhiều mẫu. Ảnh gửi đi không kèm chữ.">
      <PinList
        room={room}
        onAdd={(items) => {
          onAdd(items);
          onOpenChange(false);
        }}
      />
    </PickerDialog>
  );
}
