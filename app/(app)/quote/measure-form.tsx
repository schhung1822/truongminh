"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, TimerIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { MeasureOutcome } from "@/lib/quoting/store";
import { MEASURE_SOURCES, MEASURE_SOURCE_LABEL, PRICE_STATUS_LABEL, PROCESS_LABEL, QUOTE_DEFAULTS, type MeasureSource, type Process } from "@/lib/quoting/types";
import { previewSecPerPiece } from "../admin/quoting/time-form";
import { submitMeasurementAction } from "./actions";
import { fmtDec, fmtInt, fmtVnd } from "./format";

export type MeasureProcess = { process: Process; quotedSec: number | null };

const secText = (n: number) => fmtDec(n, 3).replace(/,?0+$/, "");

/** Một dòng kết quả sau khi đo: "1.000 cái: 3.860 đ/cái · Chốt (đã gửi khách ..., giá sau đo ..., chênh +4,15%)". */
function outcomeLine(l: MeasureOutcome["lines"][number]): string {
  const price = l.unitPrice === null ? "chưa có giá (còn công đoạn chưa đo)" : `${fmtVnd(l.unitPrice)}/cái`;
  const status = l.status ? ` · ${PRICE_STATUS_LABEL[l.status]}` : "";
  const compare = l.sentUnitPrice !== null && l.measuredUnitPrice !== null && l.diffPct !== null ? ` (đã gửi khách ${fmtVnd(l.sentUnitPrice)}, giá sau đo ${fmtVnd(l.measuredUnitPrice)}, chênh ${l.diffPct > 0 ? "+" : ""}${fmtDec(l.diffPct, 2)}%)` : "";
  return `${fmtInt(l.quantity)} cái: ${price}${status}${compare}`;
}

/**
 * Form nhập số đo thời gian máy cho một báo giá: mỗi công đoạn nhập TỔNG GIÂY và SỐ CÁI (thường nhân 10 cái), hệ thống tự
 * chia ra giây/cái và tính lại giá. Dùng ở Hàng chờ đo, trang chi tiết báo giá và trang Thời gian máy thực tế.
 */
export function MeasureForm({
  requestId,
  quoteId,
  processes,
  defaultSource = "QUICK",
  showSource = false,
  idPrefix,
}: {
  requestId?: string;
  quoteId?: string;
  processes: MeasureProcess[];
  defaultSource?: MeasureSource;
  /** cho chọn nguồn số đo (đo nhanh, file thiết kế, sản xuất); ở Hàng chờ đo luôn là đo nhanh */
  showSource?: boolean;
  idPrefix: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, { totalSeconds: string; pieces: string }>>(() => Object.fromEntries(processes.map((p) => [p.process, { totalSeconds: "", pieces: String(QUOTE_DEFAULTS.measureSamplePieces) }])));
  const [source, setSource] = useState<MeasureSource>(defaultSource);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<MeasureOutcome | null>(null);
  const [pending, start] = useTransition();

  const set = (process: Process, patch: Partial<{ totalSeconds: string; pieces: string }>) => {
    setRows((r) => ({ ...r, [process]: { ...r[process], ...patch } }));
    setError(null);
  };

  function submit() {
    start(async () => {
      const r = await submitMeasurementAction({ requestId: requestId ?? null, quoteId: quoteId ?? null, source, rows: processes.map((p) => ({ process: p.process, ...rows[p.process] })) });
      if ("error" in r) return setError(r.error);
      setOutcome(r.outcome);
      // ở Hàng chờ đo, thẻ yêu cầu biến mất ngay khi trang tải lại: thông báo nổi giữ kết quả cho người nhập thấy
      toast.success("Đã ghi số đo và tính lại giá.", { description: r.outcome.lines.map(outcomeLine).join("\n"), duration: 12_000 });
      router.refresh();
    });
  }

  if (outcome) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
        <p className="flex items-center gap-1.5 font-semibold">
          <CheckIcon className="size-4" /> Đã ghi số đo và tính lại giá.
        </p>
        <ul className="flex flex-col gap-0.5">
          {outcome.lines.map((l) => (
            <li key={l.quantity} className="tabular-nums">
              {outcomeLine(l)}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        {processes.map((p) => {
          const row = rows[p.process];
          const preview = previewSecPerPiece(row.totalSeconds, row.pieces);
          return (
            <div key={p.process} className="grid grid-cols-2 items-end gap-2 rounded-lg border p-2 sm:grid-cols-[9rem_1fr_1fr_1.4fr]">
              <div className="col-span-2 sm:col-span-1">
                <p className="text-sm font-semibold">{PROCESS_LABEL[p.process]}</p>
                <p className="text-xs text-muted-foreground">Lúc báo: {p.quotedSec === null ? "chưa có" : `${secText(p.quotedSec)} giây/cái`}</p>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${idPrefix}-${p.process}-s`} className="text-xs">
                  Tổng số giây
                </Label>
                <Input id={`${idPrefix}-${p.process}-s`} inputMode="decimal" autoComplete="off" value={row.totalSeconds} onChange={(e) => set(p.process, { totalSeconds: e.target.value })} placeholder="Ví dụ 8,4" className="h-9" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${idPrefix}-${p.process}-n`} className="text-xs">
                  Số cái đã nạp
                </Label>
                <Input id={`${idPrefix}-${p.process}-n`} inputMode="numeric" autoComplete="off" value={row.pieces} onChange={(e) => set(p.process, { pieces: e.target.value })} placeholder="10" className="h-9" />
              </div>
              <p className="col-span-2 flex items-center gap-1 text-sm tabular-nums sm:col-span-1">
                <TimerIcon className="size-4 shrink-0 text-muted-foreground" />
                {preview === null ? <span className="text-muted-foreground">Nhập tổng giây và số cái</span> : <b>{secText(preview)} giây/cái</b>}
              </p>
            </div>
          );
        })}
      </div>
      {showSource && (
        <div className="flex flex-col gap-1 sm:max-w-xs">
          <Label htmlFor={`${idPrefix}-source`} className="text-xs">
            Nguồn số đo
          </Label>
          <NativeSelect id={`${idPrefix}-source`} value={source} onChange={(e) => setSource(e.target.value as MeasureSource)}>
            {MEASURE_SOURCES.map((s) => (
              <option key={s} value={s}>
                {MEASURE_SOURCE_LABEL[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div>
        <Button type="button" className="h-9" onClick={submit} disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Ghi số đo và tính lại giá
        </Button>
        {processes.length > 1 && <span className="ml-3 text-xs text-muted-foreground">Công đoạn nào chưa đo thì để trống cả hai ô.</span>}
      </div>
    </div>
  );
}
