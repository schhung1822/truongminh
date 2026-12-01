"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { LAST_SHEET_LABEL, QUOTE_DEFAULTS } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { saveQuoteSettingsAction } from "../actions";
import { NumberInput } from "../number-input";
import { checkTierRows, MAX_QUANTITIES, MAX_TIERS, minuteToClock, parseQuantityList, parseWidthList, type SettingsRaw, type TierRaw } from "../settings-input";

const POLICY_HELP: Record<"" | "WHOLE_SHEET" | "PRO_RATA", string> = {
  "": "Chưa chọn thì vật liệu dạng tấm chưa báo giá được (vật liệu cuộn không cần mục này).",
  WHOLE_SHEET: "Phần lẻ của tấm cuối vẫn tính tiền cả tấm. Giá chắc ăn, hợp khi tấm lẻ khó dùng lại cho đơn khác.",
  PRO_RATA: "Tấm cuối chỉ tính theo phần đã dùng. Giá rẻ hơn khi đơn lẻ tấm, hợp khi xưởng dùng lại được phần tấm còn thừa.",
};

const DAYS = [
  { value: 1, label: "Thứ 2" },
  { value: 2, label: "Thứ 3" },
  { value: 3, label: "Thứ 4" },
  { value: 4, label: "Thứ 5" },
  { value: 5, label: "Thứ 6" },
  { value: 6, label: "Thứ 7" },
  { value: 0, label: "Chủ nhật" },
];

export function SettingsForm({ initial, configVersion, updated }: { initial: SettingsRaw; configVersion: number; updated: string }) {
  const [v, setV] = useState<SettingsRaw>(initial);
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<{ kind: "saved" | "error"; text: string } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [serverTierErrors, setServerTierErrors] = useState<(string | null)[] | null>(null);

  // sau khi lưu, máy chủ trả dữ liệu mới: nạp lại form
  const sig = JSON.stringify(initial);
  const [prevSig, setPrevSig] = useState(sig);
  if (sig !== prevSig) {
    setPrevSig(sig);
    setV(initial);
  }

  const tierCheck = useMemo(() => checkTierRows(v.tiers), [v.tiers]);
  const quantities = useMemo(() => parseQuantityList(v.quantities), [v.quantities]);
  const commonWidths = useMemo(() => parseWidthList(v.commonWidthsCm), [v.commonWidthsCm]);
  const tierErrors = serverTierErrors ?? tierCheck.rowErrors;
  const dirty = JSON.stringify(v) !== sig;

  function change(patch: Partial<SettingsRaw>) {
    setV((p) => ({ ...p, ...patch }));
    setStatus(null);
    setServerTierErrors(null);
  }
  function setTier(i: number, patch: Partial<TierRaw>) {
    change({ tiers: v.tiers.map((t, k) => (k === i ? { ...t, ...patch } : t)) });
  }
  function addTier() {
    // gợi ý "Từ SL" của dòng mới = "Đến SL" của dòng cuối + 1 (chỉ cho đỡ gõ)
    const last = v.tiers[v.tiers.length - 1];
    const lastTo = last ? Number(last.toQty.replace(/\./g, "")) : NaN;
    change({ tiers: [...v.tiers, { fromQty: Number.isInteger(lastTo) && lastTo >= 1 ? String(lastTo + 1) : "", toQty: "", pct: "" }] });
  }
  function toggleDay(day: number) {
    change({ workDays: v.workDays.includes(day) ? v.workDays.filter((d) => d !== day) : [...v.workDays, day].sort((a, b) => a - b) });
  }

  function save() {
    setShowErrors(true);
    start(async () => {
      const r = await saveQuoteSettingsAction(v);
      if (r.error) {
        setStatus({ kind: "error", text: r.error });
        setServerTierErrors(r.tierErrors ?? null);
      } else {
        setStatus({ kind: "saved", text: r.ok ?? "Đã lưu." });
        setServerTierErrors(null);
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Phiên bản thông số hiện tại: <b className="text-foreground tabular-nums">{configVersion}</b>
        {updated ? ` · cập nhật gần nhất ${updated}` : " · chưa lưu lần nào"}. Giá = giá vật liệu + phí thời gian máy; đơn giá phút và bảng mức phức tạp nằm ở mục <b>Đơn giá và mức phức tạp</b>. Bước làm tròn và mốc số lượng chưa có thì chưa báo giá được; các ô còn lại đã có sẵn mặc định của xưởng.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Làm tròn và mốc số lượng</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-round">Làm tròn đơn giá tới</Label>
            <NumberInput id="s-round" kind="money" unit="đồng" value={v.roundTo} onChange={(x) => change({ roundTo: x })} placeholder="Chưa có dữ liệu" className="h-10" />
            <p className="text-xs text-muted-foreground">Đơn giá luôn được làm tròn LÊN tới bội số này (ví dụ 10: 3.854,67 thành 3.860). Số nguyên đồng, từ 1 trở lên.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-qty">Các mốc số lượng hiển thị</Label>
            <Input id="s-qty" value={v.quantities} onChange={(e) => change({ quantities: e.target.value })} placeholder='Nhập kiểu "50, 100, 200, 500, 1000"' className="h-10" aria-invalid={"error" in quantities} />
            {"error" in quantities ? (
              <p className="text-sm text-red-700 dark:text-red-400">{quantities.error}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Ngăn cách bằng dấu phẩy, tối đa {MAX_QUANTITIES} mốc. Sale vẫn nhập thêm được số lượng khác khi tính giá.
                {quantities.values.length > MAX_QUANTITIES && <span className="text-red-700 dark:text-red-400"> Đang nhập {quantities.values.length} mốc, vượt giới hạn.</span>}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Vật liệu cuộn và xếp logo</CardTitle>
          <CardDescription>Lề từ mép tới logo và khe giữa hai logo để bóc tách an toàn. Dùng cho vật liệu không đặt số riêng.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <Label htmlFor="s-widths">Các khổ cuộn phổ biến</Label>
            <Input id="s-widths" value={v.commonWidthsCm} onChange={(e) => change({ commonWidthsCm: e.target.value })} placeholder="45; 67" className="h-10 sm:max-w-xl" aria-invalid={"error" in commonWidths} />
            {"error" in commonWidths ? (
              <p className="text-sm text-red-700 dark:text-red-400">{commonWidths.error}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Tính bằng cm, ngăn cách bằng dấu chấm phẩy (ví dụ 45; 67). Ở mục Vật liệu, vật liệu chưa có khổ nào sẽ hiện sẵn các khổ này để gõ giá 1 mét. Khổ riêng của từng vật liệu vẫn thêm bớt được.</p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-edge">Lề mặc định</Label>
            <NumberInput id="s-edge" unit="mm" value={v.defaultEdgeMarginMm} onChange={(x) => change({ defaultEdgeMarginMm: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.edgeMarginMm}`} className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-gap">Khe mặc định giữa hai logo</Label>
            <NumberInput id="s-gap" unit="mm" value={v.defaultGapMm} onChange={(x) => change({ defaultGapMm: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.gapMm}`} className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-mw">Bề ngang vùng làm việc của máy laser</Label>
            <NumberInput id="s-mw" unit="cm" value={v.machineWorkWidthCm} onChange={(x) => change({ machineWorkWidthCm: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.machineWorkWidthMm / 10}`} className="h-10" />
            <p className="text-xs text-muted-foreground">Khổ cuộn rộng hơn số này thì báo giá hiện cảnh báo (vẫn tính giá).</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-mh">Chiều dài vùng làm việc của máy laser</Label>
            <NumberInput id="s-mh" unit="cm" value={v.machineWorkHeightCm} onChange={(x) => change({ machineWorkHeightCm: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.machineWorkHeightMm / 10}`} className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <Label htmlFor="s-policy">Chính sách tính tấm cuối (vật liệu dạng tấm)</Label>
            <NativeSelect id="s-policy" value={v.lastSheetPolicy} onChange={(e) => change({ lastSheetPolicy: e.target.value as SettingsRaw["lastSheetPolicy"] })} className="sm:max-w-md">
              <option value="">Chưa chọn</option>
              <option value="WHOLE_SHEET">{LAST_SHEET_LABEL.WHOLE_SHEET}</option>
              <option value="PRO_RATA">{LAST_SHEET_LABEL.PRO_RATA}</option>
            </NativeSelect>
            <p className="text-sm">{POLICY_HELP[v.lastSheetPolicy]}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Thời gian máy và giữ giá</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-size">Ngưỡng logo</Label>
            <NumberInput id="s-size" unit="cm" value={v.sizeClassMaxCm} onChange={(x) => change({ sizeClassMaxCm: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.sizeClassMaxMm / 10}`} className="h-10" />
            <p className="text-xs text-muted-foreground">Cả hai cạnh không quá số này là &quot;logo&quot;, lớn hơn là &quot;hình to&quot; (đơn giá phút khác nhau).</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-tol">Giữ giá đã gửi khi chênh không quá</Label>
            <NumberInput id="s-tol" unit="± %" value={v.priceTolerancePct} onChange={(x) => change({ priceTolerancePct: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.priceTolerancePct}`} className="h-10" />
            <p className="text-xs text-muted-foreground">Giá sau khi đo chênh trong mức này thì giữ nguyên giá đã gửi khách; ngoài mức này thì báo giá chuyển &quot;Cần báo lại&quot;.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-deadline">Hạn xử lý yêu cầu đo</Label>
            <NumberInput id="s-deadline" unit="phút" value={v.measureDeadlineMinutes} onChange={(x) => change({ measureDeadlineMinutes: x })} placeholder={`Mặc định ${QUOTE_DEFAULTS.measureDeadlineMinutes}`} className="h-10" />
            <p className="text-xs text-muted-foreground">Chỉ đếm trong giờ làm. Quá hạn thì yêu cầu báo đỏ ở Hàng chờ đo.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="s-start">Giờ bắt đầu làm</Label>
              <Input id="s-start" value={v.workStart} onChange={(e) => change({ workStart: e.target.value })} placeholder={minuteToClock(QUOTE_DEFAULTS.workStartMinute)} className="h-10" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="s-end">Giờ kết thúc</Label>
              <Input id="s-end" value={v.workEnd} onChange={(e) => change({ workEnd: e.target.value })} placeholder={minuteToClock(QUOTE_DEFAULTS.workEndMinute)} className="h-10" />
            </div>
          </div>
          <fieldset className="flex flex-col gap-2 lg:col-span-2">
            <legend className="text-sm font-medium">Ngày làm việc</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {DAYS.map((d) => (
                <label key={d.value} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={v.workDays.includes(d.value)} onChange={() => toggleDay(d.value)} />
                  {d.label}
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>% điều chỉnh theo số lượng (không bắt buộc)</CardTitle>
          <CardDescription>
            Đơn giá 1 phút máy đã là giá bán nên mặc định không điều chỉnh gì. Chỉ thêm bậc khi xưởng muốn tăng hoặc giảm giá theo số lượng: nhập <b>số âm để giảm</b> (ví dụ -10 là giảm 10% từ 1.000 cái), số dương để tăng. % áp lên cả giá vật liệu và phí máy. Số lượng không thuộc bậc nào thì không điều chỉnh.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {v.tiers.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có bậc nào: mọi số lượng đều không điều chỉnh (0%).</p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="hidden grid-cols-[1fr_1fr_1.4fr_auto] gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid">
                <span>Từ SL</span>
                <span>Đến SL (trống = không giới hạn)</span>
                <span>% điều chỉnh (âm = giảm)</span>
                <span className="w-9" />
              </div>
              {v.tiers.map((t, i) => {
                const err = showErrors || serverTierErrors ? tierErrors[i] : null;
                return (
                  <div key={i} className="flex flex-col gap-1">
                    <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
                      <NumberInput value={t.fromQty} onChange={(x) => setTier(i, { fromQty: x })} placeholder="Từ SL" aria-label={`Bậc ${i + 1}: từ số lượng`} aria-invalid={!!err} className="h-10" />
                      <NumberInput value={t.toQty} onChange={(x) => setTier(i, { toQty: x })} placeholder="Không giới hạn" aria-label={`Bậc ${i + 1}: đến số lượng (trống là không giới hạn)`} aria-invalid={!!err} className="h-10" />
                      <Input value={t.pct} inputMode="decimal" autoComplete="off" onChange={(e) => setTier(i, { pct: e.target.value })} placeholder="Ví dụ -10" aria-label={`Bậc ${i + 1}: % điều chỉnh`} aria-invalid={!!err} className="h-10" />
                      <Button type="button" variant="outline" size="icon" className="size-10 text-destructive" onClick={() => change({ tiers: v.tiers.filter((_, k) => k !== i) })} aria-label={`Xóa bậc ${i + 1}`}>
                        <Trash2Icon />
                      </Button>
                    </div>
                    {err && <p className="text-sm text-red-700 dark:text-red-400">Dòng {i + 1}: {err}</p>}
                  </div>
                );
              })}
            </div>
          )}
          <div>
            <Button type="button" variant="outline" onClick={addTier} disabled={v.tiers.length >= MAX_TIERS}>
              <PlusIcon /> Thêm bậc
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className="h-10" onClick={save} disabled={pending || !dirty}>
          {pending && <Loader2Icon className="animate-spin" />}
          Lưu cấu hình giá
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
