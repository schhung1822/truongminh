"use client";

import { useState, useTransition } from "react";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COMPLEXITY_LABEL, PROCESS_LABEL, SIZE_CLASS_LABEL, type ComplexityLevel, type Process, type SizeClass } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { applyComplexityCalibrationAction } from "../actions";
import { groupDigits } from "../format";

export type ComplexityCell = {
  process: Process;
  sizeClass: SizeClass;
  level: ComplexityLevel;
  n: number;
  current: number | null;
  /** trung vị giây/cái thật, đã làm tròn: đúng số sẽ được lưu khi bấm Áp dụng */
  suggested: number | null;
  errorPct: number | null;
};

const keyOf = (c: Pick<ComplexityCell, "process" | "sizeClass" | "level">) => `${c.process}:${c.sizeClass}:${c.level}`;

/**
 * Báo cáo từng ô của bảng mức phức tạp: số lần đo, số đang dùng, trung vị giây/cái thật và sai số. Admin tick ô muốn đổi rồi
 * bấm Áp dụng; bảng chỉ đổi khi bấm. Ô ít số đo (dưới `minSamples`) vẫn chọn được nhưng có nhắc.
 */
export function ComplexityPanel({ cells, minSamples }: { cells: ComplexityCell[]; minSamples: number }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<{ kind: "saved" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const applicable = (c: ComplexityCell) => c.suggested !== null && c.suggested !== c.current;
  const toggle = (k: string) => {
    setStatus(null);
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  };

  function apply() {
    const picks = cells.filter((c) => picked.has(keyOf(c)) && c.suggested !== null).map((c) => ({ process: c.process, sizeClass: c.sizeClass, level: c.level, value: c.suggested as number }));
    start(async () => {
      const r = await applyComplexityCalibrationAction(picks);
      if (r.error) return setStatus({ kind: "error", text: r.error });
      setStatus({ kind: "saved", text: r.ok ?? "Đã áp dụng." });
      setPicked(new Set());
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Công đoạn</TableHead>
              <TableHead>Nhóm</TableHead>
              <TableHead>Mức</TableHead>
              <TableHead className="text-right">Số lần đo</TableHead>
              <TableHead className="text-right">Bảng đang dùng</TableHead>
              <TableHead className="text-right">Trung vị thật</TableHead>
              <TableHead className="text-right">Sai số của bảng</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cells.map((c) => {
              const k = keyOf(c);
              const big = c.errorPct !== null && Math.abs(c.errorPct) > 15;
              return (
                <TableRow key={k} className={cn(c.n === 0 && "text-muted-foreground")}>
                  <TableCell>{applicable(c) && <Checkbox checked={picked.has(k)} onCheckedChange={() => toggle(k)} aria-label={`Áp dụng trung vị cho ${PROCESS_LABEL[c.process]}, ${SIZE_CLASS_LABEL[c.sizeClass]}, ${COMPLEXITY_LABEL[c.level]}`} />}</TableCell>
                  <TableCell>{PROCESS_LABEL[c.process]}</TableCell>
                  <TableCell>{SIZE_CLASS_LABEL[c.sizeClass]}</TableCell>
                  <TableCell>{COMPLEXITY_LABEL[c.level]}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {c.n}
                    {c.n > 0 && c.n < minSamples && <span className="block text-xs text-amber-700 dark:text-amber-400">còn ít</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.current === null ? "Trống (phải đo)" : `${groupDigits(c.current)} giây`}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{c.suggested === null ? "—" : `${groupDigits(c.suggested)} giây`}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", big && "font-medium text-red-700 dark:text-red-400")}>{c.errorPct === null ? "—" : `${c.errorPct > 0 ? "+" : ""}${groupDigits(c.errorPct, 2)}%`}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Sai số = (số trong bảng - trung vị thật) ÷ trung vị thật. Dương nghĩa là bảng đang tính dư thời gian (giá tạm tính cao hơn thực tế), âm là đang tính thiếu. Mỗi mức nên có ít nhất {minSamples} lần đo trước khi áp dụng.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className="h-10" disabled={pending || picked.size === 0} onClick={apply}>
          {pending && <Loader2Icon className="animate-spin" />}
          Áp dụng {picked.size > 0 ? `${picked.size} ô đã chọn` : "các ô đã chọn"} vào bảng
        </Button>
        {status && (
          <span role="status" className={cn("flex items-center gap-1 text-sm", status.kind === "saved" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
            {status.kind === "saved" && <CheckIcon className="size-4" />}
            {status.text}
          </span>
        )}
      </div>
    </div>
  );
}
