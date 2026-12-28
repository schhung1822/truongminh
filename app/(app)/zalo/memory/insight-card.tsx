"use client";

import { useState } from "react";
import { CheckIcon, Loader2Icon, PencilIcon, PlusIcon, RotateCcwIcon, SparklesIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { INSIGHT_ASPECT_INFO, INSIGHT_ASPECTS, INSIGHT_SOURCE_LABEL, type InsightAspect, type InsightSource } from "@/lib/zalo/agent/insight";
import { MEMORY_TEXT_MAX } from "@/lib/zalo/agent/memory";
import { clearOldPortraitAction, confirmInsightAction, purgeInsightAction, saveInsightAction, setInsightDroppedAction, writeInsightNowAction } from "./actions";

/** Thẻ "Chân dung khách" ở trang Trí nhớ nhóm (D216): từng ý theo mục, ghi rõ khách nói hay AI đoán, kèm căn cứ để kiểm lại. */

export type InsightVM = { id: string; aspect: InsightAspect; text: string; source: InsightSource; byName: string | null; basis: string[] };
export type InsightsVM = { items: InsightVM[]; dropped: InsightVM[]; writtenAt: string | null; /** nhận xét kiểu cũ, còn tới khi AI viết xong chân dung */ oldText: string };

type R = { error?: string; ok?: string };
type Confirm = { type: "confirm"; title: string; body: string; button: string; run: () => Promise<R> };

const TONE: Record<InsightSource, string> = {
  STATED: "border-emerald-300 bg-emerald-50 text-emerald-800",
  DATA: "border-sky-300 bg-sky-50 text-sky-800",
  STAFF: "border-emerald-300 bg-emerald-50 text-emerald-800",
  INFERRED: "border-amber-300 bg-amber-50 text-amber-800",
};

export function InsightCard({ contactId, data, writable, pending, act, confirm }: { contactId: string; data: InsightsVM; /** nhóm khách đang bật trí nhớ: AI viết được */ writable: boolean; pending: boolean; act: (fn: () => Promise<R>, after?: () => void) => void; confirm: (c: Confirm) => void }) {
  const [editing, setEditing] = useState<InsightVM | "new" | null>(null);
  const { items, dropped, oldText } = data;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
          <CardTitle>Chân dung khách</CardTitle>
          <CardDescription>
            AI rút ra từ điều đã nhớ, nhật ký và lịch sử làm ảnh. {data.writtenAt ? `Viết lần cuối ${data.writtenAt}.` : items.length > 0 ? "Sẽ được viết lại ở lượt đọc tới." : "Tự viết khi nhóm có đủ chuyện để nhớ."}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {writable && (
            <Button variant="outline" size="sm" disabled={pending} onClick={() => act(() => writeInsightNowAction(contactId))}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />} Viết lại ngay
            </Button>
          )}
          <Button size="sm" disabled={pending} onClick={() => setEditing("new")}>
            <PlusIcon /> Thêm ý
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {items.length === 0 && !oldText && <p className="text-sm text-muted-foreground">Chưa có ý nào.</p>}
        {oldText && (
          <div className="flex items-start justify-between gap-3 rounded-lg bg-muted/50 p-3">
            <p className="min-w-0 text-sm whitespace-pre-line text-muted-foreground">
              <span className="font-medium">Nhận xét cũ: </span>
              {oldText}
            </p>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Xóa nhận xét cũ"
              title="Xóa"
              disabled={pending}
              onClick={() => confirm({ type: "confirm", title: "Xóa nhận xét cũ?", body: "Trợ lý thôi dùng đoạn này. Chân dung mới vẫn được viết khi tới lượt.", button: "Xóa", run: () => clearOldPortraitAction(contactId) })}
            >
              <Trash2Icon />
            </Button>
          </div>
        )}
        {INSIGHT_ASPECTS.map((a) => {
          const list = items.filter((x) => x.aspect === a);
          if (list.length === 0) return null;
          return (
            <section key={a} className="flex flex-col gap-1">
              <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
                {INSIGHT_ASPECT_INFO[a].label}
                {INSIGHT_ASPECT_INFO[a].staffOnly && <span className="text-xs font-normal">(chỉ hiện ở đây, trợ lý trong nhóm không biết)</span>}
              </h3>
              <ul className="flex flex-col divide-y">
                {list.map((x) => (
                  <InsightRow key={x.id} item={x}>
                    {x.source !== "STAFF" && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Xác nhận đúng: ${x.text}`} title="Đúng, giữ ý này" disabled={pending} onClick={() => act(() => confirmInsightAction(contactId, x.id))}>
                        <CheckIcon />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label={`Sửa ý: ${x.text}`} title="Sửa" disabled={pending} onClick={() => setEditing(x)}>
                      <PencilIcon />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Bỏ ý: ${x.text}`} title="Sai, bỏ ý này" disabled={pending} onClick={() => act(() => setInsightDroppedAction(contactId, x.id, true))}>
                      <Trash2Icon />
                    </Button>
                  </InsightRow>
                ))}
              </ul>
            </section>
          );
        })}
        {dropped.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground">Ý đã bỏ ({dropped.length}): AI không viết lại các ý này.</summary>
            <ul className="mt-2 flex flex-col divide-y opacity-80">
              {dropped.map((x) => (
                <InsightRow key={x.id} item={x}>
                  <Button variant="ghost" size="icon-sm" aria-label={`Dùng lại ý: ${x.text}`} title="Dùng lại" disabled={pending} onClick={() => act(() => setInsightDroppedAction(contactId, x.id, false))}>
                    <RotateCcwIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Xóa hẳn ý: ${x.text}`}
                    title="Xóa hẳn"
                    disabled={pending}
                    onClick={() => confirm({ type: "confirm", title: "Xóa hẳn ý này?", body: `${x.text}\n\nXóa hẳn rồi thì AI có thể viết lại ý này nếu thấy dấu hiệu.`, button: "Xóa hẳn", run: () => purgeInsightAction(contactId, x.id) })}
                  >
                    <Trash2Icon />
                  </Button>
                </InsightRow>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
      {editing && <InsightDialog item={editing === "new" ? null : editing} contactId={contactId} pending={pending} act={act} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function InsightRow({ item, children }: { item: InsightVM; children: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm">{item.text}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <Badge variant="outline" className={cn("font-normal", TONE[item.source])}>
            {INSIGHT_SOURCE_LABEL[item.source]}
          </Badge>
          {item.byName && <span>{item.byName}</span>}
          {item.basis.length > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer">Căn cứ ({item.basis.length})</summary>
              <ul className="mt-1 list-disc pl-4">
                {item.basis.map((b, i) => (
                  <li key={i} className="wrap-break-word">
                    {b}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
      <div className="flex shrink-0">{children}</div>
    </li>
  );
}

function InsightDialog({ item, contactId, pending, act, onClose }: { item: InsightVM | null; contactId: string; pending: boolean; act: (fn: () => Promise<R>, after?: () => void) => void; onClose: () => void }) {
  const [aspect, setAspect] = useState<InsightAspect>(item?.aspect ?? "GU");
  const [text, setText] = useState(item?.text ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => saveInsightAction(contactId, { ...(item ? { id: item.id } : {}), aspect, text }), onClose);
          }}
        >
          <DialogHeader>
            <DialogTitle>{item ? "Sửa ý về khách" : "Thêm ý về khách"}</DialogTitle>
            <DialogDescription>Ý nhân viên ghi thì AI giữ nguyên, không tự thay.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="insight-aspect">Mục</Label>
            <NativeSelect id="insight-aspect" value={aspect} onChange={(e) => setAspect(e.target.value as InsightAspect)}>
              {INSIGHT_ASPECTS.map((a) => (
                <option key={a} value={a}>
                  {INSIGHT_ASPECT_INFO[a].label}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              {INSIGHT_ASPECT_INFO[aspect].staffOnly ? "Mục này chỉ hiện trên web, trợ lý trong nhóm không biết." : "Trợ lý dựa vào mục này để trả lời hợp ý khách, nhưng không kể lại cho khách."}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="insight-text">Nội dung</Label>
            <Textarea id="insight-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={MEMORY_TEXT_MAX} autoFocus />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Thôi
            </Button>
            <Button type="submit" disabled={pending || text.trim().length < 6}>
              {pending && <Loader2Icon className="animate-spin" />}
              Lưu
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
