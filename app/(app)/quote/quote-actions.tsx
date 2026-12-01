"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, RulerIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { acknowledgeRequoteAction, requestMeasureAction, setManualPriceAction } from "./actions";
import { fmtDec, fmtInt, fmtVnd } from "./format";

/** Sale bấm "Yêu cầu đo" khi khách cần giá chốt: báo giá được đưa vào Hàng chờ đo. */
export function RequestMeasureButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      className="h-9"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await requestMeasureAction(quoteId);
          if ("error" in r) return void toast.error(r.error);
          toast.success(r.created ? "Đã đưa báo giá vào Hàng chờ đo." : "Báo giá này đã có yêu cầu đo đang chờ.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <RulerIcon />}
      Yêu cầu đo
    </Button>
  );
}

/** Sale đã báo lại giá mới cho khách: các mốc "Cần báo lại" thành "Chốt". */
export function AcknowledgeRequoteButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      className="h-9"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await acknowledgeRequoteAction(quoteId);
          if ("error" in r) return void toast.error(r.error);
          toast.success("Đã ghi nhận: khách đã được báo giá mới.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
      Đã báo lại giá mới cho khách
    </Button>
  );
}

export type ManualLine = { quantity: number; unitPrice: number | null; manualUnitPrice: number | null };

/**
 * Ghi giá sale tính tay theo cách cũ cho từng mốc, để so với giá hệ thống trong thời gian chạy song song.
 * Chênh = (giá hệ thống - giá tính tay) / giá tính tay.
 */
export function ManualPriceEditor({ quoteId, lines, canEdit }: { quoteId: string; lines: ManualLine[]; canEdit: boolean }) {
  const router = useRouter();
  const [text, setText] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.quantity, l.manualUnitPrice === null ? "" : fmtInt(l.manualUnitPrice)])));
  const [busy, setBusy] = useState<number | null>(null);
  const [, start] = useTransition();

  function save(quantity: number) {
    setBusy(quantity);
    start(async () => {
      const r = await setManualPriceAction(quoteId, quantity, text[quantity] ?? "");
      setBusy(null);
      if ("error" in r) return void toast.error(r.error);
      toast.success("Đã lưu giá tính tay.");
      router.refresh();
    });
  }

  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">Số lượng</TableHead>
            <TableHead className="text-right">Giá hệ thống</TableHead>
            <TableHead>Giá tính tay (đ/cái)</TableHead>
            <TableHead className="text-right">Hệ thống so với tính tay</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => {
            const saved = l.manualUnitPrice;
            const diff = saved !== null && saved > 0 && l.unitPrice !== null ? ((l.unitPrice - saved) / saved) * 100 : null;
            const current = saved === null ? "" : fmtInt(saved);
            const dirty = (text[l.quantity] ?? "").trim() !== current;
            return (
              <TableRow key={l.quantity}>
                <TableCell className="text-right font-medium tabular-nums">{fmtInt(l.quantity)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.unitPrice === null ? "chờ đo" : fmtVnd(l.unitPrice)}</TableCell>
                <TableCell>
                  {canEdit ? (
                    <Input
                      inputMode="numeric"
                      autoComplete="off"
                      value={text[l.quantity] ?? ""}
                      onChange={(e) => setText((t) => ({ ...t, [l.quantity]: e.target.value }))}
                      placeholder="Chưa ghi"
                      aria-label={`Giá tính tay của mốc ${fmtInt(l.quantity)} cái`}
                      className="h-8 w-36 text-right tabular-nums"
                    />
                  ) : (
                    <span className="tabular-nums">{saved === null ? "—" : fmtVnd(saved)}</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{diff === null ? "—" : `${diff > 0 ? "+" : ""}${fmtDec(diff, 1)}%`}</TableCell>
                <TableCell className="text-right">
                  {canEdit && (
                    <Button type="button" size="sm" variant="outline" disabled={!dirty || busy !== null} onClick={() => save(l.quantity)} aria-label={`Lưu giá tính tay của mốc ${fmtInt(l.quantity)} cái`}>
                      {busy === l.quantity ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
                      Lưu
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
