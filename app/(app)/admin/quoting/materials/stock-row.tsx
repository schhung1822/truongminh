"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckIcon, Loader2Icon, SaveIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { TableCell, TableRow } from "@/components/ui/table";
import { rollWidthText } from "@/lib/quoting/roll";
import { STOCK_FORM_LABEL } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { saveMaterialPricingAction, saveMaterialStockAction } from "../actions";
import type { MaterialRow } from "../data";
import { groupDigits, numToText } from "../format";
import { NumberInput } from "../number-input";
import { inlinePriceText, inlineWidthRows, inlineWidths, pricingToRaw, processesText } from "../pricing-form";
import { MATERIAL_MISSING_SHORT } from "../status";
import { sameRaw, stockToRaw, type StockRaw } from "../stock-form";
import { PricingEditor } from "./pricing-editor";

/**
 * Một dòng bảng vật liệu. Vật liệu cuộn (mặc định): mỗi khổ một ô nhập giá 1 mét ngay trên dòng; vật liệu chưa có khổ nào thì
 * hiện sẵn các khổ phổ biến của xưởng để gõ giá luôn (khổ để trống giá không được lưu). Thêm khổ khác, hao hụt, công đoạn sửa
 * trong hộp "Khổ, hao hụt, công đoạn". Vật liệu tấm: nhập kích thước tấm (cm) và giá tấm. Lề, khe (mm) và cho xoay dùng chung.
 * Nút Lưu của dòng lưu cả giá lẫn lề, khe.
 */
export function StockRow({
  row,
  defaultGapMm,
  defaultEdgeMarginMm,
  commonWidthsMm,
  selected,
  selectedIds,
  onToggle,
}: {
  row: MaterialRow;
  defaultGapMm: number;
  defaultEdgeMarginMm: number;
  commonWidthsMm: number[];
  selected: boolean;
  selectedIds: string[];
  onToggle: () => void;
}) {
  const baseline = stockToRaw({ stockWidthMm: row.stockWidthMm, stockHeightMm: row.stockHeightMm, stockPrice: row.stockPrice, edgeMarginMm: row.edgeMarginMm, gapMm: row.gapMm, allowRotate: row.allowRotate });
  const isRoll = row.form === "ROLL";
  const shown = inlineWidths(row.rollWidths, commonWidthsMm);
  const priceBaseline = inlinePriceText(shown.widths);
  const sig = JSON.stringify([baseline, priceBaseline, isRoll]);
  const [draft, setDraft] = useState<StockRaw>(baseline);
  const [prices, setPrices] = useState<Record<string, string>>(priceBaseline);
  const [prevSig, setPrevSig] = useState(sig);
  const [status, setStatus] = useState<{ kind: "saved" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  // dữ liệu thật vừa đổi (lưu xong, hoặc đổi hàng loạt): nạp lại ô nhập theo dữ liệu mới
  if (sig !== prevSig) {
    setPrevSig(sig);
    setDraft(baseline);
    setPrices(priceBaseline);
  }

  const stockDirty = !sameRaw(draft, baseline);
  const pricesDirty = isRoll && JSON.stringify(prices) !== JSON.stringify(priceBaseline);
  const dirty = stockDirty || pricesDirty;
  const set = (patch: Partial<StockRaw>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setStatus(null);
  };

  function save() {
    start(async () => {
      let changed = false;
      if (pricesDirty) {
        const r = await saveMaterialPricingAction(row.id, { ...pricingToRaw(row), widths: inlineWidthRows(shown, prices) });
        if (r.error) return setStatus({ kind: "error", text: r.error });
        changed = true;
      }
      if (stockDirty) {
        const r = await saveMaterialStockAction(row.id, draft);
        if (r.error) return setStatus({ kind: "error", text: changed ? `Đã lưu giá, nhưng lề và khe chưa lưu được: ${r.error}` : r.error });
      }
      setStatus({ kind: "saved", text: "Đã lưu." });
    });
  }

  const label = (what: string) => `${what} của ${row.code}`;

  return (
    <TableRow data-state={selected ? "selected" : undefined} className={cn("align-top", dirty && "bg-amber-50/60 dark:bg-amber-950/20")}>
      <TableCell className="pt-3">
        <Checkbox checked={selected} onCheckedChange={onToggle} aria-label={`Chọn ${row.code}`} />
      </TableCell>
      <TableCell className="max-w-64 min-w-48 whitespace-normal">
        <Link href={`/admin/materials/${row.id}`} className="font-medium underline-offset-4 hover:underline">
          {row.code}
        </Link>
        <div className="text-sm">{row.name}</div>
        <div className="text-xs text-muted-foreground">
          {row.group}
          {row.techniqueLabel ? ` · ${row.techniqueLabel}` : ""}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          {!isRoll && (
            <Badge variant="secondary" className="h-5">
              {STOCK_FORM_LABEL[row.form]}
            </Badge>
          )}
          <span className="text-muted-foreground">
            Công đoạn: {processesText(row.processes)}
            {row.processesSet === null && row.processes !== null ? " (theo công nghệ)" : ""}
            {row.wastePct ? ` · hao hụt ${groupDigits(row.wastePct)}%` : ""}
          </span>
        </div>
        <div className="mt-1.5">
          <PricingEditor row={row} selectedIds={selectedIds} commonWidthsMm={commonWidthsMm} />
        </div>
      </TableCell>
      {isRoll ? (
        <TableCell className="min-w-64 whitespace-normal">
          <div className="flex flex-col gap-1.5">
            {shown.widths.map((w) => (
              <label key={w.widthMm} className="flex items-center gap-2 text-sm">
                <span className="w-16 shrink-0 tabular-nums">{rollWidthText(w.widthMm)}</span>
                <NumberInput
                  kind="money"
                  unit="đ/m"
                  value={prices[String(w.widthMm)] ?? ""}
                  onChange={(v) => {
                    setPrices((p) => ({ ...p, [String(w.widthMm)]: v }));
                    setStatus(null);
                  }}
                  placeholder="Chưa có giá"
                  aria-label={label(`Giá 1 mét khổ ${rollWidthText(w.widthMm)}`)}
                  className="h-8 w-40 text-right tabular-nums"
                />
              </label>
            ))}
            {!shown.explicit && shown.widths.length > 0 && <p className="text-xs text-muted-foreground">Khổ phổ biến gợi ý: gõ giá cho khổ vật liệu này có, khổ để trống không được lưu.</p>}
            {shown.widths.length === 0 && <p className="text-xs text-red-700 dark:text-red-400">Chưa có khổ nào. Bấm &quot;Khổ, hao hụt, công đoạn&quot; để thêm.</p>}
          </div>
        </TableCell>
      ) : (
        <TableCell className="min-w-64 whitespace-normal">
          <div className="flex flex-col gap-1.5">
            <label className="flex items-center gap-2 text-sm">
              <span className="w-16 shrink-0">Rộng</span>
              <NumberInput unit="cm" value={draft.widthCm} onChange={(v) => set({ widthCm: v })} placeholder="Chưa có" aria-label={label("Rộng tấm (cm)")} className="h-8 w-40 text-right tabular-nums" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="w-16 shrink-0">Cao</span>
              <NumberInput unit="cm" value={draft.heightCm} onChange={(v) => set({ heightCm: v })} placeholder="Chưa có" aria-label={label("Cao tấm (cm)")} className="h-8 w-40 text-right tabular-nums" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="w-16 shrink-0">Giá tấm</span>
              <NumberInput kind="money" unit="đ" value={draft.price} onChange={(v) => set({ price: v })} placeholder="Chưa có" aria-label={label("Giá tấm (đồng)")} className="h-8 w-40 text-right tabular-nums" />
            </label>
          </div>
        </TableCell>
      )}
      <TableCell>
        <NumberInput
          value={draft.edgeMarginMm}
          onChange={(v) => set({ edgeMarginMm: v })}
          placeholder={`Chung: ${numToText(defaultEdgeMarginMm)}`}
          aria-label={label("Lề (mm), để trống là dùng mặc định chung")}
          className="h-8 w-24 text-right tabular-nums"
        />
      </TableCell>
      <TableCell>
        <NumberInput
          value={draft.gapMm}
          onChange={(v) => set({ gapMm: v })}
          placeholder={`Chung: ${numToText(defaultGapMm)}`}
          aria-label={label("Khe giữa hai logo (mm), để trống là dùng mặc định chung")}
          className="h-8 w-24 text-right tabular-nums"
        />
      </TableCell>
      <TableCell className="pt-3">
        <Switch checked={draft.allowRotate} onCheckedChange={(c) => set({ allowRotate: c })} aria-label={label("Cho xoay logo")} />
      </TableCell>
      <TableCell className="max-w-44 whitespace-normal">
        {row.missing.length === 0 ? (
          <span className="text-xs text-emerald-700 dark:text-emerald-400">Đủ</span>
        ) : (
          <span className="text-xs text-red-700 dark:text-red-400">Thiếu: {row.missing.map((c) => MATERIAL_MISSING_SHORT[c] ?? c).join(", ")}</span>
        )}
      </TableCell>
      <TableCell className="min-w-28 whitespace-normal">
        <Button type="button" size="sm" onClick={save} disabled={!dirty || pending} aria-label={`Lưu ${row.code}`}>
          {pending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
          Lưu
        </Button>
        {status && (
          <p role="status" className={cn("mt-1 flex items-start gap-1 text-xs", status.kind === "saved" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
            {status.kind === "saved" && <CheckIcon className="mt-0.5 size-3 shrink-0" />}
            {status.text}
          </p>
        )}
      </TableCell>
    </TableRow>
  );
}
