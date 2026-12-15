"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, FileArchiveIcon, ImageIcon, Loader2Icon, SendIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { avatarColor, initials } from "@/lib/zalo/inbox-view";
import { listSessionsForSendAction, type SessionChoice } from "./actions";

/** Ảnh đại diện tròn; không có ảnh thì chữ cái đầu trên nền màu (nhóm thì thêm hình người). */
export function Avatar({ name, url, group = false, className }: { name: string; url: string | null; group?: boolean; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) return <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("shrink-0 rounded-full object-cover", className)} />;
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-full text-sm font-semibold", avatarColor(name), className)}>
      {group ? <UsersIcon className="size-1/2" /> : initials(name)}
    </span>
  );
}

/** Các ảnh đang xem và ảnh đang đứng ở đâu. */
export type Gallery = { urls: string[]; at: number };

/** Xem ảnh cỡ lớn; nhiều ảnh thì lật bằng nút hoặc phím mũi tên. */
export function Lightbox({ gallery, onChange, onClose }: { gallery: Gallery | null; onChange: (next: Gallery) => void; onClose: () => void }) {
  const popup = useRef<HTMLDivElement>(null);
  const url = gallery ? gallery.urls[gallery.at] : null;
  const many = !!gallery && gallery.urls.length > 1;
  const step = (by: number) => {
    if (gallery) onChange({ urls: gallery.urls, at: (gallery.at + by + gallery.urls.length) % gallery.urls.length });
  };
  const arrow = "absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border bg-card/90 shadow-md hover:bg-muted";
  return (
    <Dialog open={!!gallery} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        ref={popup}
        initialFocus={popup}
        className="max-h-[94vh] gap-2 p-3 sm:max-w-5xl"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") step(-1);
          if (e.key === "ArrowRight") step(1);
        }}
      >
        <DialogHeader>
          <DialogTitle>{many ? `Ảnh ${gallery.at + 1} / ${gallery.urls.length}` : "Ảnh"}</DialogTitle>
        </DialogHeader>
        {url && (
          <>
            <div className="relative flex min-h-40 items-center justify-center">
              <img src={url} alt="Ảnh cỡ lớn" className="max-h-[75vh] w-auto max-w-full rounded-lg object-contain" />
              {many && (
                <>
                  <button type="button" onClick={() => step(-1)} className={cn(arrow, "left-1")} aria-label="Ảnh trước">
                    <ChevronLeftIcon className="size-5" />
                  </button>
                  <button type="button" onClick={() => step(1)} className={cn(arrow, "right-1")} aria-label="Ảnh sau">
                    <ChevronRightIcon className="size-5" />
                  </button>
                </>
              )}
            </div>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 justify-self-center text-sm underline underline-offset-4">
              <DownloadIcon className="size-4" /> Mở ảnh gốc
            </a>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export type SendMode = "images" | "pdf" | "zip";

const MODES: { key: SendMode; label: string; icon: React.ReactNode }[] = [
  { key: "pdf", label: "File PDF", icon: <FileArchiveIcon /> },
  { key: "images", label: "Từng ảnh", icon: <ImageIcon /> },
  { key: "zip", label: "File ZIP", icon: <FileArchiveIcon /> },
];

/** Chọn một phiên ảnh đã tạo để gửi vào hội thoại. */
export function SessionPicker({ open, onOpenChange, onSend, busy, to }: { open: boolean; onOpenChange: (o: boolean) => void; onSend: (sessionId: string, mode: SendMode) => void; busy: boolean; to: string }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<SessionChoice[] | null>(null);
  const [mode, setMode] = useState<SendMode>("pdf");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(
      () =>
        void listSessionsForSendAction(q).then((r) => {
          if (!cancelled) setItems(r.sessions);
        }),
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, q]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Gửi ảnh mẫu cho {to}</DialogTitle>
          <DialogDescription>Chọn cách gửi rồi bấm Gửi ở phiên cần gửi. Ảnh gửi đi là ảnh đã hoàn thiện (có nhãn chất liệu).</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={mode === m.key}
              onClick={() => setMode(m.key)}
              className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs [&_svg]:size-3.5", mode === m.key ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {m.icon} {m.label}
            </button>
          ))}
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên thương hiệu hoặc khách" className="h-9" aria-label="Tìm phiên" />
        <ul className="flex max-h-[55vh] flex-col gap-1.5 overflow-y-auto">
          {items === null && <li className="p-4 text-center text-sm text-muted-foreground">Đang tải...</li>}
          {items?.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">Không có phiên nào có ảnh.</li>}
          {items?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-lg border p-2">
              {s.thumbId ? (
                <img src={`/api/images/${s.thumbId}/thumb`} alt="" loading="lazy" className="size-14 shrink-0 rounded-md border object-cover" />
              ) : (
                <span className="flex size-14 shrink-0 items-center justify-center rounded-md border bg-muted">
                  <ImageIcon className="size-5 text-muted-foreground" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{s.title}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {s.subtitle} · {s.images} ảnh
                </span>
                {mode === "images" && s.images > 20 && <span className="block text-xs text-amber-700">Hơn 20 ảnh: gửi dạng PDF hoặc ZIP.</span>}
              </span>
              <Button size="sm" disabled={busy || (mode === "images" && s.images > 20)} onClick={() => onSend(s.id, mode)}>
                {busy ? <Loader2Icon className="animate-spin" /> : <SendIcon />} Gửi
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
