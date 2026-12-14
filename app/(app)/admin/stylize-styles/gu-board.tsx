"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { GraduationCapIcon, LibraryIcon, Loader2Icon, PowerIcon, SquareIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { isSeedStyle } from "@/lib/design/stylize-seed";
import { cn } from "@/lib/utils";
import { addSeedStylesAction, learnStylesAction, removeGuAction, setGuActiveAction } from "./actions";

export type BoardChoice = { id: string; name: string; total: number; unseen: number };
export type GuItem = {
  id: string;
  name: string;
  description: string;
  recipe: string;
  imageUrl: string;
  boardName: string | null;
  forCut: boolean;
  isActive: boolean;
};

/** Một lần bấm xem tối đa ngần này ảnh, để lỡ chọn bảng lớn không tốn credit ngoài ý muốn. */
const MAX_PER_CLICK = 30;

export function GuBoard({ boards, items, skipped, seedMissing, seedTotal }: { boards: BoardChoice[]; items: GuItem[]; skipped: number; seedMissing: number; seedTotal: number }) {
  return (
    <div className="flex flex-col gap-6">
      <SeedCard missing={seedMissing} total={seedTotal} />
      <LearnCard boards={boards} />
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Chưa có gu nào. Bấm thêm gu dựng sẵn ở trên, hoặc chọn một bảng có mẫu mác, patch rồi bấm Học.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <li key={item.id}>
              <GuCard item={item} />
            </li>
          ))}
        </ul>
      )}
      {skipped > 0 && <p className="text-sm text-muted-foreground">Có {skipped} ảnh không được dùng (không phải mẫu mác, trùng ảnh, hoặc bạn đã bỏ).</p>}
    </div>
  );
}

/** Bộ gu dựng sẵn của xưởng (D178): thêm một lần là có, không tốn credit AI. */
function SeedCard({ missing, total }: { missing: number; total: number }) {
  const [pending, startTransition] = useTransition();

  function add() {
    startTransition(async () => {
      const r = await addSeedStylesAction();
      if (r.error) toast.error(r.error);
      else toast.success(r.ok);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gu dựng sẵn của xưởng</CardTitle>
        <CardDescription>
          Bộ {total} gu viết sẵn theo kiểu mác, patch may lên quần áo, mũ, túi (mác quần jean, thẻ treo, tem tròn, tem bưu chính…), nằm chung với gu học từ Pinterest, bật, tắt hoặc bỏ từng gu được. Thêm gu
          dựng sẵn không tốn credit AI.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        {missing > 0 ? (
          <Button type="button" className="h-10 px-5" onClick={add} disabled={pending}>
            {pending ? <Loader2Icon className="animate-spin" /> : <LibraryIcon />} Thêm {missing} gu dựng sẵn
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Đã thêm đủ {total} gu dựng sẵn. Gu nào bạn đã bỏ sẽ không tự thêm lại.</p>
        )}
      </CardContent>
    </Card>
  );
}

function LearnCard({ boards }: { boards: BoardChoice[] }) {
  const [boardId, setBoardId] = useState("");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);
  const board = boards.find((b) => b.id === boardId);

  async function learn() {
    if (!board) return;
    stop.current = false;
    setRunning(true);
    setError(null);
    setStatus("AI đang xem những ảnh đầu tiên…");
    const avoid: string[] = [];
    let learned = 0;
    let seen = 0;
    let remaining = board.unseen;
    try {
      while (!stop.current && seen < MAX_PER_CLICK) {
        const r = await learnStylesAction(board.id, avoid);
        const step = r.learned + r.skipped + r.failedIds.length;
        learned += r.learned;
        seen += step;
        remaining = r.remaining;
        avoid.push(...r.failedIds);
        setStatus(`Đã xem ${seen} ảnh, học được ${learned} gu…`);
        if (r.error) {
          setError(r.error);
          break;
        }
        if (step === 0 || r.remaining === 0) break;
      }
      const failed = avoid.length ? `, ${avoid.length} ảnh chưa xem được (bấm Học để thử lại)` : "";
      setStatus(`Xong: xem ${seen} ảnh, học được ${learned} gu${failed}.${remaining > 0 ? ` Bảng còn ${remaining} ảnh chưa xem.` : ""}`);
    } catch {
      setError("Mất kết nối trong lúc học. Những gu đã học vẫn được lưu, bạn bấm Học để làm tiếp.");
      setStatus(null);
    } finally {
      setRunning(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Học gu từ Pinterest</CardTitle>
        <CardDescription>
          Trên Pinterest, lưu những mẫu mác, patch bạn thấy đẹp vào một bảng riêng (nên có 10 đến 20 mẫu), đồng bộ ở{" "}
          <Link href="/admin/connections/pinterest" className="underline">
            Kết nối &gt; Pinterest
          </Link>
          , rồi chọn bảng đó ở đây. AI chỉ học dáng, viền và bố cục, không chép tên hay logo của thương hiệu trong ảnh.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {boards.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có bảng Pinterest nào. Hãy kết nối và đồng bộ Pinterest trước.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-60 flex-col gap-1.5">
              <Label htmlFor="gu-board">Bảng để học</Label>
              <NativeSelect id="gu-board" value={boardId} onChange={(e) => setBoardId(e.target.value)} disabled={running} className="w-full">
                <option value="">Chọn một bảng…</option>
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.unseen > 0 ? `${b.unseen} ảnh chưa xem` : `đã xem hết ${b.total} ảnh`})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="button" className="h-10 px-5" onClick={learn} disabled={running || !board || board.unseen === 0}>
              {running ? <Loader2Icon className="animate-spin" /> : <GraduationCapIcon />}
              {running ? "Đang học" : `Học ${board && board.unseen > 0 ? `${Math.min(board.unseen, MAX_PER_CLICK)} ảnh` : "từ bảng này"}`}
            </Button>
            {running && (
              <Button type="button" variant="outline" className="h-10" onClick={() => (stop.current = true)}>
                <SquareIcon /> Dừng
              </Button>
            )}
          </div>
        )}
        {status && <p className="text-sm">{status}</p>}
        <p className="text-xs text-muted-foreground">Mỗi ảnh là một lượt AI xem, có trừ credit kie.ai. Ảnh đã xem không bị xem lại.</p>
      </CardContent>
    </Card>
  );
}

function GuCard({ item }: { item: GuItem }) {
  const [pending, startTransition] = useTransition();
  const builtin = isSeedStyle(item.imageUrl);

  function run(fn: () => Promise<{ error?: string; ok?: string }>) {
    startTransition(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else toast.success(r.ok);
    });
  }

  return (
    <Card className={cn("h-full", !item.isActive && "opacity-70")}>
      <CardContent className="flex h-full flex-col gap-3">
        {builtin ? (
          <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-muted-foreground" title="Gu dựng sẵn, không có ảnh mẫu">
            <LibraryIcon className="size-10" />
          </div>
        ) : (
          <a href={item.imageUrl} target="_blank" rel="noreferrer" title="Xem ảnh mẫu gốc" className="block overflow-hidden rounded-lg bg-muted">
            <PinThumb src={item.imageUrl} alt={`Ảnh mẫu của gu ${item.name}`} loading="lazy" sizes="(min-width: 1280px) 300px, 50vw" className="aspect-square w-full object-contain" />
          </a>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{item.name}</h3>
          {!item.isActive && <Badge variant="secondary">Đã tắt</Badge>}
          {!item.forCut && <Badge variant="outline">Chỉ cho hàng khắc</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{item.description}</p>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Công thức gửi cho AI</summary>
          <p className="mt-1">{item.recipe}</p>
        </details>
        {builtin ? (
          <p className="text-xs text-muted-foreground">Gu dựng sẵn của xưởng</p>
        ) : (
          item.boardName && <p className="text-xs text-muted-foreground">Học từ bảng {item.boardName}</p>
        )}
        <div className="mt-auto flex gap-2">
          <Button type="button" variant="outline" size="sm" className="h-9" disabled={pending} onClick={() => run(() => setGuActiveAction(item.id, !item.isActive))}>
            {pending ? <Loader2Icon className="animate-spin" /> : <PowerIcon />} {item.isActive ? "Tắt" : "Bật"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={pending}
            onClick={() => {
              if (window.confirm(builtin ? `Bỏ gu "${item.name}"? Nút thêm gu dựng sẵn sẽ không thêm lại gu này.` : `Bỏ gu "${item.name}"? Ảnh mẫu này sẽ không được học lại.`)) run(() => removeGuAction(item.id));
            }}
          >
            <Trash2Icon /> Bỏ
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
