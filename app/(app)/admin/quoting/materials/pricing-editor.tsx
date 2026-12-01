"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PlusIcon, Settings2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { pricePerMeterFromM2 } from "@/lib/quoting/config";
import { rollWidthText } from "@/lib/quoting/roll";
import { STOCK_FORM_LABEL } from "@/lib/quoting/types";
import { applyBulkPricingAction, saveMaterialPricingAction } from "../actions";
import type { MaterialRow } from "../data";
import { groupDigits } from "../format";
import { NumberInput } from "../number-input";
import { parseCmToMm, parseGrouped } from "../parse";
import { commonWidthRows, MAX_WIDTHS, PROCESS_MODES, PROCESS_MODE_LABEL, pricingToRaw, processesText, widthCmText, type PricingRaw, type WidthRaw } from "../pricing-form";

/**
 * Hộp sửa một vật liệu: các khổ cuộn (cm) kèm giá 1 mét dài, hao hụt, công đoạn và dạng vật liệu (cuộn hoặc tấm).
 * Vật liệu cuộn chưa có khổ nào thì mở ra đã có sẵn các khổ phổ biến của xưởng (45, 67 cm) để gõ giá.
 * Xưởng có giá theo m2 thì gõ giá m2 vào ô phụ, hệ thống quy đổi: giá 1 mét = giá m2 x khổ (mét).
 */
export function PricingEditor({
  row,
  selectedIds,
  commonWidthsMm,
}: {
  row: MaterialRow;
  /** các vật liệu đang được tick trong bảng (để áp dụng cùng thông số cho nhiều dòng) */
  selectedIds: string[];
  /** các khổ cuộn phổ biến của xưởng (mm) */
  commonWidthsMm: number[];
}) {
  /** Giá trị mở hộp: vật liệu cuộn chưa có khổ thì điền sẵn các khổ phổ biến (chưa có giá). */
  const initial = (): PricingRaw => {
    const raw = pricingToRaw(row);
    return raw.stockForm === "ROLL" && raw.widths.length === 0 ? { ...raw, widths: commonWidthRows(commonWidthsMm) } : raw;
  };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<PricingRaw>(initial);
  const [m2, setM2] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function show() {
    setV(initial());
    setM2({});
    setError(null);
    setOpen(true);
  }
  const change = (patch: Partial<PricingRaw>) => {
    setV((p) => ({ ...p, ...patch }));
    setError(null);
  };
  const setWidth = (i: number, patch: Partial<WidthRaw>) => change({ widths: v.widths.map((w, k) => (k === i ? { ...w, ...patch } : w)) });

  /** Quy đổi giá m2 sang giá 1 mét cho khổ ở dòng i. */
  function convert(i: number) {
    const widthMm = parseCmToMm(v.widths[i].widthCm);
    const price = parseGrouped(m2[i] ?? "");
    if (typeof widthMm !== "number" || widthMm <= 0) return setError("Nhập khổ (cm) trước khi quy đổi giá m2.");
    if (typeof price !== "number" || price <= 0) return setError("Giá m2 phải là số lớn hơn 0.");
    setWidth(i, { pricePerMeter: groupDigits(pricePerMeterFromM2(price, widthMm), 2) });
  }

  /** Khổ phổ biến chưa có trong danh sách: bấm để thêm nhanh. */
  const used = new Set(v.widths.map((w) => parseCmToMm(w.widthCm)));
  const quickAdd = commonWidthsMm.filter((w) => !used.has(w));

  /** Đổi sang dạng cuộn mà chưa có khổ nào thì điền sẵn các khổ phổ biến. */
  function changeForm(form: PricingRaw["stockForm"]) {
    change({ stockForm: form, widths: form === "ROLL" && v.widths.length === 0 ? commonWidthRows(commonWidthsMm) : v.widths });
  }

  function save() {
    start(async () => {
      const r = await saveMaterialPricingAction(row.id, v);
      if (r.error) return setError(r.error);
      toast.success(`${row.code}: ${r.ok ?? "Đã lưu."}`);
      setOpen(false);
    });
  }

  // áp dụng cho dòng này và mọi dòng đang được tick
  const bulkIds = [...new Set([row.id, ...selectedIds])];
  function saveAll() {
    start(async () => {
      const r = await applyBulkPricingAction({ ids: bulkIds, raw: v });
      if (r.error) return setError(r.error);
      toast.success(r.ok ?? "Đã lưu.");
      setOpen(false);
    });
  }

  const autoText = processesText(row.processesSet === null ? row.processes : null);

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={show} aria-label={`Sửa khổ cuộn, hao hụt và công đoạn của ${row.code}`}>
        <Settings2Icon />
        Khổ, hao hụt, công đoạn
      </Button>
      <Dialog open={open} onOpenChange={(o) => !o && !pending && setOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {row.code} · {row.name}
            </DialogTitle>
            <DialogDescription>Khổ cuộn và giá 1 mét dài, hao hụt, công đoạn. Lề, khe và cho xoay sửa ngay trên bảng.</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-5">
            {v.stockForm === "ROLL" ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Các khổ cuộn đang dùng</p>
                <p className="text-xs text-muted-foreground">Khổ nhập bằng cm. Chưa có giá thì cứ để trống ô giá, bổ sung sau; vật liệu chỉ báo giá được khi mọi khổ trong danh sách đã có giá. Vật liệu không có khổ nào đó thì bấm thùng rác để bỏ.</p>
                {v.widths.length === 0 && <p className="text-sm text-muted-foreground">Chưa có khổ nào.</p>}
                {v.widths.map((w, i) => (
                  <div key={i} className="grid grid-cols-[1fr_1.3fr_auto] items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1.3fr_1.6fr_auto]">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`pe-w-${i}`} className="text-xs">
                        Khổ
                      </Label>
                      <NumberInput id={`pe-w-${i}`} unit="cm" value={w.widthCm} onChange={(x) => setWidth(i, { widthCm: x })} placeholder="45" className="h-9" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`pe-p-${i}`} className="text-xs">
                        Giá 1 mét dài
                      </Label>
                      <NumberInput id={`pe-p-${i}`} kind="money" unit="đ/m" value={w.pricePerMeter} onChange={(x) => setWidth(i, { pricePerMeter: x })} placeholder="Chưa có" className="h-9" />
                    </div>
                    <div className="col-span-3 flex items-end gap-1 sm:col-span-1">
                      <div className="flex flex-1 flex-col gap-1">
                        <Label htmlFor={`pe-m2-${i}`} className="text-xs text-muted-foreground">
                          Hoặc nhập giá m2 rồi quy đổi
                        </Label>
                        <NumberInput id={`pe-m2-${i}`} kind="money" unit="đ/m2" value={m2[i] ?? ""} onChange={(x) => setM2((p) => ({ ...p, [i]: x }))} placeholder="Giá m2" className="h-9" />
                      </div>
                      <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => convert(i)}>
                        Quy đổi
                      </Button>
                    </div>
                    <Button type="button" variant="outline" size="icon" className="size-9 text-destructive" onClick={() => change({ widths: v.widths.filter((_, k) => k !== i) })} aria-label={`Xóa khổ thứ ${i + 1}`}>
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => change({ widths: [...v.widths, { widthCm: "", pricePerMeter: "" }] })} disabled={v.widths.length >= MAX_WIDTHS}>
                    <PlusIcon /> Thêm khổ khác
                  </Button>
                  {quickAdd.map((w) => (
                    <Button key={w} type="button" variant="ghost" size="sm" disabled={v.widths.length >= MAX_WIDTHS} onClick={() => change({ widths: [...v.widths, { widthCm: widthCmText(w), pricePerMeter: "" }] })}>
                      <PlusIcon /> Khổ {rollWidthText(w)}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Vật liệu dạng tấm: kích thước tấm và giá một tấm nhập ngay trên bảng.</p>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pe-waste">Hao hụt vật liệu</Label>
                <NumberInput id="pe-waste" unit="%" value={v.wastePct} onChange={(x) => change({ wastePct: x })} placeholder="0" className="h-9" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pe-proc">Công đoạn</Label>
                <NativeSelect id="pe-proc" value={v.processMode} onChange={(e) => change({ processMode: e.target.value as PricingRaw["processMode"] })}>
                  {PROCESS_MODES.map((m) => (
                    <option key={m} value={m}>
                      {PROCESS_MODE_LABEL[m]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pe-form">Dạng vật liệu</Label>
                <NativeSelect id="pe-form" value={v.stockForm} onChange={(e) => changeForm(e.target.value as PricingRaw["stockForm"])}>
                  <option value="ROLL">{STOCK_FORM_LABEL.ROLL} (tính theo mét dài)</option>
                  <option value="SHEET">{STOCK_FORM_LABEL.SHEET} (tính theo tấm)</option>
                </NativeSelect>
              </div>
            </div>
            {v.processMode === "AUTO" && (
              <p className="text-xs text-muted-foreground">
                Theo công nghệ &quot;{row.techniqueLabel || "chưa có"}&quot;: {row.processesSet === null ? autoText : "cắt laser thì chỉ cắt, khắc laser thì khắc + cắt"}.
              </p>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Hủy
            </Button>
            {bulkIds.length > 1 && (
              <Button type="button" variant="outline" onClick={saveAll} disabled={pending} title="Ghi cùng khổ, giá 1 mét, hao hụt, công đoạn và dạng vật liệu này cho mọi vật liệu đang được tick trong bảng">
                Lưu cho cả {bulkIds.length} vật liệu đang chọn
              </Button>
            )}
            <Button type="button" onClick={save} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Lưu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
