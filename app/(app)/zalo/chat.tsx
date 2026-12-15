"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  BanIcon,
  CalendarDaysIcon,
  CheckCheckIcon,
  FileIcon,
  FolderOpenIcon,
  ImagePlusIcon,
  ImagesIcon,
  Loader2Icon,
  PanelRightIcon,
  PinIcon,
  SendIcon,
  Settings2Icon,
  SparklesIcon,
  SwatchBookIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { albumSpans, avatarColor, bodyOf, captionOf, clock, linkParts, MAX_ATTACHMENTS, onlyImage, threadRows, UPLOAD_ACCEPT, type MessageItem, type ThreadData } from "@/lib/zalo/inbox-view";
import { GroupSettingsDialog } from "../admin/connections/zalo/group-manager";
import { draftReplyAction, markHandledAction, sendImageAction, sendReplyAction, sendSessionAction, setBlockedAction } from "./actions";
import { attachmentForm, AttachmentTray, fromFiles, MaterialPicker, PinPicker, releaseAttachment, type Attachment } from "./attach";
import { Avatar, Lightbox, SessionPicker, type Gallery } from "./inbox-parts";

/** Khung chat của một hội thoại: đầu khung, tin nhắn, ô soạn và bảng thông tin bên phải. */

const POLL_MS = 5000;

/** null = theo bề rộng màn hình (tự hiện ở màn rất rộng, còn lại ẩn); true/false = người dùng đã bấm. */
export type InfoState = boolean | null;

export function Thread({
  id,
  isAdmin,
  info,
  onInfo,
  drafts,
  trays,
  onBack,
  onChanged,
}: {
  id: string;
  isAdmin: boolean;
  info: InfoState;
  onInfo: (next: InfoState) => void;
  /** chữ đang gõ dở của từng hội thoại, giữ lại khi chuyển qua lại */
  drafts: Map<string, string>;
  /** ảnh đang chờ gửi của từng hội thoại, giữ lại như chữ gõ dở */
  trays: Map<string, Attachment[]>;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<ThreadData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(() => drafts.get(id) ?? "");
  const [files, setFiles] = useState<Attachment[]>(() => trays.get(id) ?? []);
  /** lượt đang gửi: chữ, ảnh xem trước và số ảnh đã đi */
  const [pending, setPending] = useState<{ text: string; previews: string[]; done: number } | null>(null);
  const [drafting, startDraft] = useTransition();
  const [busy, startBusy] = useTransition();
  const [picker, setPicker] = useState<"session" | "material" | "pin" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  /** đang đứng ở cuối khung chat: tin mới tới thì cuộn theo; đang đọc tin cũ thì không kéo người ta đi */
  const stick = useRef(true);

  const fetchThread = useCallback(async (): Promise<ThreadData | { error: string } | null> => {
    try {
      // đang nhìn thấy hội thoại thì tin mới coi như đã đọc
      const res = await fetch(`/api/zalo/contacts/${id}?read=${document.visibilityState === "visible" ? 1 : 0}`, { cache: "no-store" });
      const body = (await res.json()) as ThreadData & { error?: string };
      return res.ok ? body : { error: body.error ?? "Không tải được hội thoại." };
    } catch {
      return null; // mất mạng tạm thời: lần sau thử lại
    }
  }, [id]);

  const apply = useCallback((r: ThreadData | { error: string } | null) => {
    if (!r) return;
    if ("error" in r) return setError(r.error);
    setError(null);
    setData(r);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let first = true;
    const tick = () =>
      void fetchThread().then((r) => {
        if (cancelled) return;
        apply(r);
        // lần đầu mở xong thì danh sách bên trái bỏ số chưa đọc ngay
        if (first && r && !("error" in r)) {
          first = false;
          onChanged();
        }
      });
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [fetchThread, apply, onChanged]);

  const toBottom = useCallback((smooth = false) => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const lastId = data?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (stick.current) toBottom();
  }, [lastId, pending, toBottom]);

  function write(value: string) {
    setText(value);
    if (value) drafts.set(id, value);
    else drafts.delete(id);
  }

  function keep(next: Attachment[]) {
    setFiles(next);
    if (next.length) trays.set(id, next);
    else trays.delete(id);
  }

  /** Thêm ảnh vào dải chờ gửi; ảnh đã có thì bỏ qua, quá số cho phép thì cắt bớt. */
  function attach(list: Attachment[]) {
    const current = trays.get(id) ?? [];
    const next = [...current, ...list.filter((a) => !current.some((c) => c.key === a.key))];
    if (next.length > MAX_ATTACHMENTS) {
      toast.error(`Mỗi lượt gửi tối đa ${MAX_ATTACHMENTS} ảnh.`);
      next.slice(MAX_ATTACHMENTS).forEach(releaseAttachment);
    }
    keep(next.slice(0, MAX_ATTACHMENTS));
  }

  function act(fn: () => Promise<{ error?: string; ok?: string }>) {
    startBusy(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else if (r.ok) toast.success(r.ok);
      apply(await fetchThread());
      onChanged();
    });
  }

  const blocked = !!data?.contact.blocked;
  const offline = !!data?.contact.account && data.contact.account.status !== "CONNECTED";

  function send() {
    const t = text.trim();
    const queue = files;
    if ((!t && queue.length === 0) || pending || blocked || offline) return;
    // hiện ngay tin đang gửi, trả lại ô soạn nếu gửi hỏng
    stick.current = true;
    setPending({ text: t, previews: queue.map((a) => a.preview), done: 0 });
    write("");
    keep([]);
    void deliver(t, queue);
  }

  /** Ảnh đi trước, chữ đi sau. Một ảnh hỏng thì dừng lại và trả phần chưa gửi về ô soạn. */
  async function deliver(t: string, queue: Attachment[]) {
    const lost = () => ({ error: "Không gửi được yêu cầu tới máy chủ." });
    let sent = 0;
    let error: string | undefined;
    for (const a of queue) {
      const r = await sendImageAction(id, attachmentForm(a)).catch(lost);
      if (r.error) {
        error = r.error;
        break;
      }
      sent++;
      apply(await fetchThread());
      setPending((p) => p && { ...p, done: sent });
    }
    if (!error && t) error = (await sendReplyAction(id, t).catch(lost)).error;
    if (error) {
      toast.error(sent > 0 && sent < queue.length ? `${error} (đã gửi ${sent}/${queue.length} ảnh)` : error);
      if (sent < queue.length) keep([...queue.slice(sent), ...(trays.get(id) ?? [])]);
      if (t && !drafts.get(id)) write(t);
    }
    apply(await fetchThread());
    setPending(null);
    queue.slice(0, sent).forEach(releaseAttachment);
    onChanged();
  }

  function draft() {
    startDraft(async () => {
      const r = await draftReplyAction(id);
      if (r.error) toast.error(r.error);
      else if (r.text) write(r.text);
    });
  }

  if (error) return <div className="flex flex-1 items-center justify-center p-6 text-sm text-red-600">{error}</div>;
  if (!data) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2Icon className="animate-spin text-muted-foreground" />
      </div>
    );
  }
  const { contact, messages, features } = data;
  const subtitle = [
    contact.isGroup ? "Nhóm" : null,
    contact.account ? `qua ${contact.account.name}` : "Bot Zalo",
    offline ? "chưa kết nối" : null,
    contact.blocked ? "đã chặn" : null,
    contact.needsHuman && !contact.account ? "đang chờ nhân viên" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const toggleInfo = () => onInfo(info === null ? !window.matchMedia("(min-width: 1536px)").matches : !info);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b bg-card px-3">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={onBack} aria-label="Quay lại danh sách">
            <ArrowLeftIcon />
          </Button>
          <Avatar name={contact.name} url={contact.avatarUrl} group={contact.isGroup} className="size-10" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{contact.name}</h2>
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          </div>
          {!contact.account && contact.needsHuman && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => markHandledAction(id))}>
              <CheckCheckIcon /> <span className="hidden sm:inline">Đã xử lý</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={toggleInfo} aria-label="Thông tin hội thoại" title="Thông tin hội thoại">
            <PanelRightIcon />
          </Button>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              stick.current = near;
              setAway(!near);
            }}
            className="min-h-0 flex-1 overflow-y-auto bg-muted/40 px-3 py-3 md:px-5"
          >
            {messages.length === 0 && <p className="mt-10 text-center text-sm text-muted-foreground">Chưa có tin nhắn.</p>}
            {threadRows(messages).map(({ message, album, day, first, last }) => (
              <Fragment key={message.id}>
                {day && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-full border bg-card px-3 py-0.5 text-[11px] text-muted-foreground">{day}</span>
                  </div>
                )}
                <MessageRow m={message} album={album} first={first} last={last} contact={contact} onPhoto={(urls, at) => setGallery({ urls, at })} onPhotoLoad={() => stick.current && toBottom()} />
              </Fragment>
            ))}
            {pending && (
              <div className="mt-3 flex flex-col items-end gap-1 opacity-70">
                {pending.previews.length > pending.done && (
                  <div className="flex max-w-[min(26rem,80%)] flex-wrap justify-end gap-1">
                    {pending.previews.slice(pending.done).map((url) => (
                      <img key={url} src={url} alt="" onLoad={() => stick.current && toBottom()} className="size-20 rounded-lg border bg-white object-cover" />
                    ))}
                  </div>
                )}
                {pending.text && <p className="max-w-[min(36rem,80%)] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground">{pending.text}</p>}
                <p className="flex items-center gap-1 px-1 text-[10px] text-muted-foreground">
                  <Loader2Icon className="size-3 animate-spin" />
                  {pending.previews.length > pending.done ? ` Đang gửi ảnh ${pending.done + 1}/${pending.previews.length}...` : " Đang gửi..."}
                </p>
              </div>
            )}
          </div>
          {away && (
            <button
              type="button"
              onClick={() => {
                stick.current = true;
                toBottom(true);
              }}
              className="absolute right-4 bottom-3 flex size-9 items-center justify-center rounded-full border bg-card shadow-md hover:bg-muted"
              aria-label="Xuống tin mới nhất"
            >
              <ArrowDownIcon className="size-4" />
            </button>
          )}
        </div>

        {contact.blocked ? (
          <div className="flex items-center justify-center gap-3 border-t bg-card p-3 text-sm text-muted-foreground">
            Bạn đã chặn hội thoại này.
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => setBlockedAction(id, false))}>
              Bỏ chặn
            </Button>
          </div>
        ) : (
          <footer className="border-t bg-card">
            {offline && <p className="bg-amber-50 px-3 py-1.5 text-xs text-amber-800">Tài khoản Zalo này chưa kết nối nên chưa gửi được. Kết nối lại ở Kết nối &gt; Zalo &gt; Zalo cá nhân.</p>}
            <div className="flex items-center gap-0.5 border-b px-2 py-1">
              <ToolButton label="Gửi ảnh mẫu đã tạo" onClick={() => setPicker("session")} disabled={offline}>
                <ImagesIcon />
              </ToolButton>
              <ToolButton label="Gửi ảnh chất liệu" onClick={() => setPicker("material")} disabled={offline}>
                <SwatchBookIcon />
              </ToolButton>
              <ToolButton label="Gửi mẫu Pinterest" onClick={() => setPicker("pin")} disabled={offline}>
                <PinIcon />
              </ToolButton>
              <ToolButton label="Gửi ảnh từ máy" onClick={() => fileInput.current?.click()} disabled={offline}>
                <ImagePlusIcon />
              </ToolButton>
              <input
                ref={fileInput}
                type="file"
                accept={UPLOAD_ACCEPT}
                multiple
                hidden
                aria-label="Chọn ảnh từ máy"
                onChange={(e) => {
                  attach(fromFiles(e.target.files ?? []));
                  e.target.value = ""; // chọn lại đúng file đó lần nữa vẫn nhận
                }}
              />
              {features.aiDraft && (
                <>
                  <span aria-hidden className="mx-1 h-5 w-px bg-border" />
                  <ToolButton label="AI soạn câu trả lời" onClick={draft} disabled={drafting}>
                    {drafting ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                  </ToolButton>
                </>
              )}
              <span className="ml-auto hidden pr-2 text-[11px] text-muted-foreground lg:inline">Enter để gửi · Shift+Enter xuống dòng</span>
            </div>
            <AttachmentTray
              items={files}
              onRemove={(a) => {
                releaseAttachment(a);
                keep(files.filter((f) => f.key !== a.key));
              }}
            />
            <div className="flex items-end gap-2 p-2">
              <Textarea
                value={text}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return; // đang gõ dấu thì Enter là của bộ gõ
                  // điện thoại: Enter xuống dòng, gửi bằng nút; máy tính: Enter gửi như Zalo
                  if (e.ctrlKey || e.metaKey || (!e.shiftKey && !window.matchMedia("(pointer: coarse)").matches)) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={1}
                maxLength={6000}
                placeholder={files.length ? "Thêm lời nhắn (không bắt buộc)" : `Nhập tin nhắn tới ${contact.name}`}
                aria-label="Nội dung trả lời"
                className="max-h-48 min-h-10 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
              <Button type="button" size="icon" className="size-10 shrink-0" onClick={send} disabled={(!text.trim() && files.length === 0) || !!pending || offline} aria-label="Gửi">
                {pending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
              </Button>
            </div>
          </footer>
        )}
      </div>

      <InfoPanel
        data={data}
        isAdmin={isAdmin}
        state={info}
        busy={busy}
        onClose={() => onInfo(false)}
        onPhoto={(urls, at) => setGallery({ urls, at })}
        onSettings={() => setSettingsOpen(true)}
        onHandled={() => act(() => markHandledAction(id))}
        onBlock={(v) => act(() => setBlockedAction(id, v))}
      />

      <Lightbox gallery={gallery} onChange={setGallery} onClose={() => setGallery(null)} />
      {isAdmin && contact.isGroup && contact.account && (
        <GroupSettingsDialog
          open={settingsOpen}
          accountId={contact.account.id}
          groupId={contact.id}
          onOpenChange={setSettingsOpen}
          onChanged={() => {
            void fetchThread().then(apply);
            onChanged();
          }}
        />
      )}
      <MaterialPicker open={picker === "material"} onOpenChange={(o) => setPicker(o ? "material" : null)} room={MAX_ATTACHMENTS - files.length} onAdd={attach} />
      <PinPicker open={picker === "pin"} onOpenChange={(o) => setPicker(o ? "pin" : null)} room={MAX_ATTACHMENTS - files.length} onAdd={attach} />
      <SessionPicker
        open={picker === "session"}
        onOpenChange={(o) => setPicker(o ? "session" : null)}
        to={contact.name}
        busy={busy}
        onSend={(sessionId, mode) =>
          act(async () => {
            stick.current = true;
            const r = await sendSessionAction(id, sessionId, mode);
            if (!r.error) setPicker(null);
            return r;
          })
        }
      />
    </div>
  );
}

/** Nút biểu tượng trên thanh công cụ của ô soạn; rê chuột vào thì hiện tên. */
function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  );
}

/** Chữ trong bong bóng, link bấm được. */
function Body({ text }: { text: string }) {
  return (
    <p className="break-words whitespace-pre-wrap">
      {linkParts(text).map((p, i) =>
        p.href ? (
          <a key={i} href={p.href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 break-all">
            {p.text}
          </a>
        ) : (
          p.text
        ),
      )}
    </p>
  );
}

/** Màu tên người nói trong nhóm: cùng một người cùng một màu (phần chữ của màu ảnh đại diện). */
const nameColor = (name: string) => avatarColor(name).split(" ")[1];

type OpenPhotos = (urls: string[], at: number) => void;

function MessageRow({
  m,
  album,
  first,
  last,
  contact,
  onPhoto,
  onPhotoLoad,
}: {
  m: MessageItem;
  album: MessageItem[] | null;
  first: boolean;
  last: boolean;
  contact: ThreadData["contact"];
  onPhoto: OpenPhotos;
  onPhotoLoad: () => void;
}) {
  if (m.failed) {
    return (
      <div className="mx-auto mt-3 max-w-[90%] rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-center text-xs text-red-700">
        {m.text ?? "Gửi không thành công."} {m.error && <span className="block opacity-80">{m.error}</span>}
      </div>
    );
  }
  if (m.author === "SYSTEM") return <div className="mx-auto mt-3 w-fit max-w-[90%] rounded-full border bg-card px-3 py-1 text-center text-xs whitespace-pre-line text-muted-foreground">{m.text}</div>;

  const mine = m.direction === "OUT";
  const sender = m.senderName ?? contact.name;
  // album: một lời kèm chung cho cả loạt ảnh; giờ hiện là giờ của ảnh cuối
  const caption = album ? (album.map(captionOf).find(Boolean) ?? "") : "";
  const bare = album ? !caption : onlyImage(m);
  const body = album ? caption : bodyOf(m);
  const at = album ? album.at(-1)!.at : m.at;
  // bong bóng tối của nhân viên thì giờ và dòng lỗi phải sáng màu
  const dark = mine && !bare && m.author !== "BOT";
  const time = <p className={cn("mt-1 text-[10px]", dark ? "text-primary-foreground/60" : "text-muted-foreground", bare && "px-1")}>{clock(at)}</p>;

  const content = (
    <>
      {album ? (
        <Album photos={album} onPhoto={onPhoto} onPhotoLoad={onPhotoLoad} />
      ) : (
        m.mediaUrl &&
        (m.kind === "IMAGE" ? (
          <button type="button" onClick={() => onPhoto([m.mediaUrl!], 0)} className="block overflow-hidden rounded-xl" aria-label="Xem ảnh lớn">
            <img src={m.mediaUrl} alt="Ảnh trong hội thoại" loading="lazy" onLoad={onPhotoLoad} className="max-h-72 max-w-full object-cover" />
          </button>
        ) : (
          <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 underline underline-offset-2">
            <FileIcon className="size-4" /> Mở tệp
          </a>
        ))
      )}
      {!bare && body && <div className={cn(album && "mt-1.5")}>{<Body text={body} />}</div>}
      {m.error && <p className={cn("mt-1 text-xs", dark ? "text-red-300" : "text-red-600")}>{m.error}</p>}
    </>
  );

  if (!mine) {
    return (
      <div className={cn("flex items-end gap-2", first ? "mt-3" : "mt-1")}>
        <div className="w-8 shrink-0">{last && <Avatar name={sender} url={contact.isGroup ? null : contact.avatarUrl} className="size-8 text-xs" />}</div>
        <div className={cn("max-w-[min(36rem,80%)] text-sm", !bare && "rounded-2xl rounded-bl-md border bg-card px-3 py-2")}>
          {first && contact.isGroup && <p className={cn("mb-0.5 text-xs font-semibold", nameColor(sender))}>{sender}</p>}
          {content}
          {last && time}
        </div>
      </div>
    );
  }
  // tin đi: của bot, của nhân viên gửi từ web, hoặc chính chủ tài khoản gõ trên điện thoại
  const who = m.author === "BOT" ? "Bot AI" : (m.byName ?? (contact.account ? "Gửi từ điện thoại" : "Nhân viên"));
  return (
    <div className={cn("flex flex-col items-end", first ? "mt-3" : "mt-1")}>
      {first && <span className="mb-0.5 px-1 text-[11px] text-muted-foreground">{who}</span>}
      <div
        className={cn(
          "max-w-[min(36rem,80%)] text-sm",
          !bare && "rounded-2xl rounded-br-md px-3 py-2",
          // bot và nhân viên khác màu để nhìn là biết ai trả lời
          !bare && (m.author === "BOT" ? "border border-amber-200 bg-amber-50" : "bg-primary text-primary-foreground"),
        )}
      >
        {content}
        {last && time}
      </div>
    </div>
  );
}

/** Các ảnh gửi cùng lượt xếp thành lưới vuông, hàng nào cũng đầy; bấm một ảnh thì lật xem được cả loạt. */
function Album({ photos, onPhoto, onPhotoLoad }: { photos: MessageItem[]; onPhoto: OpenPhotos; onPhotoLoad: () => void }) {
  const spans = albumSpans(photos.length);
  const urls = photos.map((p) => p.mediaUrl!);
  return (
    <div aria-label={`Album ${photos.length} ảnh`} role="group" className="grid w-[min(26rem,66vw)] grid-cols-6 gap-1 overflow-hidden rounded-xl">
      {photos.map((p, i) => (
        <button key={p.id} type="button" onClick={() => onPhoto(urls, i)} className={cn("aspect-square overflow-hidden bg-muted", spans[i] === 3 ? "col-span-3" : "col-span-2")} aria-label={`Xem ảnh ${i + 1} của album`}>
          <img src={p.mediaUrl!} alt="" loading="lazy" onLoad={onPhotoLoad} className="size-full object-cover" />
        </button>
      ))}
    </div>
  );
}

/* ---------- Bảng thông tin bên phải ---------- */

const MODE_LABEL = { CUSTOMER: "Nhóm có khách", INTERNAL: "Nhóm nội bộ" } as const;

function InfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function InfoPanel({
  data,
  isAdmin,
  state,
  busy,
  onClose,
  onPhoto,
  onSettings,
  onHandled,
  onBlock,
}: {
  data: ThreadData;
  isAdmin: boolean;
  state: InfoState;
  busy: boolean;
  onClose: () => void;
  onPhoto: OpenPhotos;
  onSettings: () => void;
  onHandled: () => void;
  onBlock: (blocked: boolean) => void;
}) {
  const { contact, messages } = data;
  const photos = messages.filter((m) => m.kind === "IMAGE" && m.mediaUrl).reverse();
  const photoUrls = photos.map((p) => p.mediaUrl!);
  const personalGroup = contact.isGroup && !!contact.account;
  const link = "flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted";

  return (
    <aside
      aria-label="Thông tin hội thoại"
      className={cn(
        "absolute inset-y-0 right-0 z-10 w-72 max-w-full flex-col overflow-y-auto border-l bg-card shadow-xl xl:static xl:shrink-0 xl:shadow-none 2xl:w-80",
        state === null ? "hidden 2xl:flex" : state ? "flex" : "hidden",
      )}
    >
      <div className="flex h-16 shrink-0 items-center justify-between border-b px-4">
        <h3 className="font-semibold">Thông tin {contact.isGroup ? "nhóm" : "hội thoại"}</h3>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Đóng bảng thông tin">
          <XIcon />
        </Button>
      </div>
      <div className="flex flex-col items-center gap-2 p-4 text-center">
        <Avatar name={contact.name} url={contact.avatarUrl} group={contact.isGroup} className="size-20 text-xl" />
        <p className="font-semibold break-words">{contact.name}</p>
        <p className="text-xs text-muted-foreground">{contact.account ? `Tài khoản ${contact.account.name}` : "Qua bot Zalo"}</p>
        <div className="flex flex-wrap justify-center gap-2">
          {!contact.account && contact.needsHuman && (
            <Button size="sm" variant="outline" disabled={busy} onClick={onHandled}>
              <CheckCheckIcon /> Đã xử lý
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onBlock(!contact.blocked)}>
            <BanIcon /> {contact.blocked ? "Bỏ chặn" : "Chặn"}
          </Button>
        </div>
      </div>

      {personalGroup && (
        <InfoSection title="Trợ lý trong nhóm">
          <p className="text-sm text-muted-foreground">{contact.agentMode ? MODE_LABEL[contact.agentMode] : "Đang tắt: trợ lý không nhận lệnh ở nhóm này."}</p>
          {contact.account && !contact.account.agentRole && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">Trợ lý trên tài khoản này đang tắt nên chưa nhóm nào nhận lệnh.</p>}
          {isAdmin && (
            <Button type="button" variant="outline" size="sm" onClick={onSettings}>
              <Settings2Icon /> Thiết lập nhóm
            </Button>
          )}
          <div className="-mx-2 flex flex-col">
            {contact.folder?.logoId && (
              <Link href={`/customers?logoId=${encodeURIComponent(contact.folder.logoId)}`} className={link}>
                <FolderOpenIcon className="size-4 text-muted-foreground" /> Thư mục khách {contact.folder.name}
              </Link>
            )}
            {contact.folder && !contact.folder.logoId && <p className="px-2 py-1 text-xs text-muted-foreground">Thư mục khách {contact.folder.name}: chưa có logo.</p>}
            {contact.agentMode === "CUSTOMER" && contact.careId && (
              <Link href={`/zalo/care?nhom=${encodeURIComponent(contact.careId)}`} className={link}>
                <CalendarDaysIcon className="size-4 text-muted-foreground" /> Kịch bản chăm sóc
              </Link>
            )}
          </div>
        </InfoSection>
      )}

      <InfoSection title={`Ảnh trong hội thoại${photos.length ? ` (${photos.length})` : ""}`}>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có ảnh.</p>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {photos.slice(0, 60).map((m, i) => (
              <button key={m.id} type="button" onClick={() => onPhoto(photoUrls, i)} className="aspect-square overflow-hidden rounded-md border" aria-label="Xem ảnh lớn">
                <img src={m.mediaUrl!} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </InfoSection>
    </aside>
  );
}
