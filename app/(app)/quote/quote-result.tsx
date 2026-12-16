"use client";

import { useState } from "react";
import { ClockIcon, LightbulbIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { rollKey, rollWidthText } from "@/lib/quoting/roll";
import type { QuoteResponse } from "@/lib/quoting/store";
import type { SizeSuggestion } from "@/lib/quoting/suggest";
import { COMPLEXITY_LABEL, PROCESS_SHORT, SIZE_CLASS_LABEL, type ProcessTime, type RollOption } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { fmtCm, fmtDec, fmtInt, fmtPct, suggestionText } from "./format";
import { LayoutPanel } from "./layout-panel";
import { MissingBox } from "./missing-box";
import { Collapsible, CopyPriceButton, InternalDetails, ParamsDetails, PriceStatusBadge, PriceTable, ProcessTimes, RollOptionsTable } from "./price-parts";

/** Một thông tin tóm tắt của lần tính: nhãn nhỏ phía trên, giá trị phía dưới. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/**
 * Cảnh báo về logo và bố cục. `compact` = bản nhỏ đặt ngay dưới ô chọn logo trong form (không có tiêu đề);
 * bản đầy đủ đặt trên kết quả tính giá.
 */
export function WarningBox({ warnings, compact }: { warnings: string[]; compact?: boolean }) {
  if (warnings.length === 0) return null;
  if (compact) {
    return (
      <ul role="alert" className="flex flex-col gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        {warnings.map((w, i) => (
          <li key={i} className="flex gap-1.5">
            <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>{w}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <TriangleAlertIcon className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">Lưu ý về logo và bố cục</p>
        <ul className="flex list-disc flex-col gap-0.5 pl-4">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Giải thích trạng thái giá của lần tính này bằng một câu. */
function statusNote(status: string, tolerancePct: number): string {
  if (status === "CHOT") return "Giá chốt: thời gian máy lấy từ số đo hoặc lịch sử đo của logo này (hoặc vật liệu không có công đoạn máy).";
  if (status === "TAM_TINH") return `Giá tạm tính: thời gian máy lấy theo mức phức tạp bạn chọn. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±${tolerancePct}%.`;
  return "Chờ đo: mức này chưa có thời gian máy nên chưa ra đơn giá. Giá vật liệu đã tính sẵn; lưu báo giá để thợ đo, có số đo là có giá ngay.";
}

const STATUS_NOTE_CLASS: Record<string, string> = {
  CHO_DO: "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100",
  TAM_TINH: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100",
  CHOT: "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100",
};

const secText = (sec: number) => fmtDec(sec, 3).replace(/,?0+$/, "");

/** Tóm tắt thời gian máy cho dòng tiêu đề của khối gập: "Cắt 19 giây/cái · Khắc chờ đo". */
function timeHint(processes: ProcessTime[]): string {
  if (processes.length === 0) return "vật liệu không có công đoạn máy";
  return processes.map((p) => `${PROCESS_SHORT[p.process]} ${p.secPerPiece === null ? "chờ đo" : `${secText(p.secPerPiece)} giây/cái`}`).join(" · ");
}

/**
 * Kết quả một lần tính giá. Thứ sale cần nhất nằm trên cùng trong một khối: tóm tắt, trạng thái giá, bảng giá, nút sao chép và
 * `footer` (ô ghi chú + nút lưu của nơi gọi). Phần ít dùng hơn (thời gian máy, phương án khổ cuộn, chi tiết xếp tấm) gập lại.
 */
export function QuoteResultView({
  data,
  brandName,
  logoUrl,
  stale,
  rollChoice,
  onApplySuggestion,
  onChooseRoll,
  footer,
}: {
  data: QuoteResponse;
  brandName: string;
  logoUrl: string | null;
  /** thông số trong form đã đổi sau lần tính này */
  stale: boolean;
  /** khổ sale đã tự chọn cho lần tính này (null = hệ thống chọn rẻ nhất cho từng mốc) */
  rollChoice: { widthMm: number; rotated: boolean; cut?: boolean } | null;
  onApplySuggestion: (s: SizeSuggestion) => void;
  onChooseRoll: (choice: { widthMm: number; rotated: boolean; cut?: boolean } | null) => void;
  /** đặt cạnh nút sao chép bảng giá, ví dụ ô ghi chú và nút Lưu báo giá */
  footer?: React.ReactNode;
}) {
  const { view, logo } = data;
  const sizeText = `${fmtCm(logo.widthMm)} x ${fmtCm(logo.heightMm)} cm`;
  const warnings = [...new Set([...logo.warnings, ...(view.ok ? view.warnings : [])])];
  const [optionQty, setOptionQty] = useState<number | null>(null);
  // Khối phương án khổ: mở sẵn khi sale đang tự chọn khổ; đã mở thì giữ nguyên qua các lần tính lại, chỉ người dùng tự gập
  const [rollOpen, setRollOpen] = useState(!!rollChoice);

  const lines = view.ok ? view.lines : [];
  const optionLine = lines.find((l) => l.quantity === optionQty) ?? lines[lines.length - 1] ?? null;
  const processList = view.ok ? view.processes.map((p) => p.process) : [];
  const usedRoll = optionLine?.roll ?? null;

  return (
    <div className="flex flex-col gap-4">
      {stale && (
        <p role="status" className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
          Bạn đã đổi thông số. Kết quả dưới đây là của lần tính trước, bấm <b>Tính giá</b> để cập nhật.
        </p>
      )}

      <WarningBox warnings={warnings} />

      {!view.ok && view.reason === "MISSING" && <MissingBox message={view.message} missing={view.missing} />}
      {!view.ok && view.reason !== "MISSING" && (
        <div role="alert" className="flex gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">{view.reason === "NESTING" ? "Không xếp được logo lên vật liệu" : "Thông tin chưa hợp lệ"}</p>
            <p>{view.error}</p>
            {view.reason === "NESTING" && <p className="mt-1 text-muted-foreground">Thử giảm kích thước logo hoặc chọn vật liệu có khổ lớn hơn.</p>}
          </div>
        </div>
      )}

      {view.ok && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Bảng giá theo số lượng</CardTitle>
              <CardDescription>Giá = tiền vật liệu + phí thời gian máy; đơn giá làm tròn lên.</CardDescription>
              <CardAction>
                <PriceStatusBadge status={view.status} className="h-6 px-2.5 text-sm" />
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-muted/50 p-3 lg:grid-cols-4">
                <Fact label="Chất liệu">{data.materialLabel}</Fact>
                <Fact label="Kích thước logo">
                  {sizeText} <span className="font-normal text-muted-foreground">(nhóm {SIZE_CLASS_LABEL[view.sizeClass].toLowerCase()})</span>
                </Fact>
                <Fact label="Mức phức tạp">{COMPLEXITY_LABEL[view.complexity]}</Fact>
                {view.form === "SHEET" ? (
                  <Fact label="Vật liệu tấm">
                    {fmtInt(view.perSheet)} logo mỗi tấm <span className="font-normal text-muted-foreground">(hiệu suất {fmtPct(view.efficiencyPct)})</span>
                  </Fact>
                ) : (
                  <Fact label="Vật liệu cuộn">
                    {usedRoll ? (
                      <>
                        Khổ {rollWidthText(usedRoll.widthMm)} <span className="font-normal text-muted-foreground">({fmtInt(usedRoll.logosPerMeter)} logo mỗi mét)</span>
                      </>
                    ) : (
                      "Cuộn"
                    )}
                  </Fact>
                )}
              </dl>

              <div role="status" className={cn("rounded-lg border px-3 py-2 text-sm", STATUS_NOTE_CLASS[view.status] ?? STATUS_NOTE_CLASS.CHOT)}>
                <p>{statusNote(view.status, view.tolerancePct)}</p>
                {view.needsMeasure && (
                  <p className="mt-1 flex items-start gap-1.5 font-medium">
                    <ClockIcon className="mt-0.5 size-4 shrink-0" />
                    <span>Khi lưu báo giá, hệ thống tự tạo yêu cầu đo. {view.measureReason}</span>
                  </p>
                )}
              </div>

              <PriceTable lines={view.lines} processes={processList} tolerancePct={view.tolerancePct} />

              <div className="flex flex-wrap items-start gap-2">
                <CopyPriceButton lines={view.lines} title={`Báo giá logo ${sizeText}, chất liệu ${data.materialLabel}`} tolerancePct={view.tolerancePct} />
                {footer}
              </div>
            </CardContent>
          </Card>

          <Collapsible title="Thời gian máy" hint={`(${timeHint(view.processes)})`}>
            <p className="text-xs text-muted-foreground">Phí mỗi công đoạn = giây mỗi cái × số lượng ÷ 60 × đơn giá 1 phút.</p>
            <ProcessTimes processes={view.processes} />
          </Collapsible>

          {view.form === "ROLL" && optionLine && (
            <Collapsible
              title="Phương án khổ cuộn"
              hint={usedRoll ? `(đang dùng khổ ${rollWidthText(usedRoll.widthMm)}${usedRoll.cut ? ", cắt từng đoạn, xếp hàng lối" : usedRoll.rotated ? ", xoay 90°" : ""}; mở để đổi khổ khi hết cuộn)` : undefined}
              open={rollOpen}
              onOpenChange={setRollOpen}
            >
              <p className="text-xs text-muted-foreground">
                {rollChoice
                  ? `Bạn đang tự chọn khổ ${rollWidthText(rollChoice.widthMm)}${rollChoice.cut ? ", cắt từng đoạn, xếp hàng lối" : rollChoice.rotated ? ", xoay 90°" : ""} cho mọi mốc.`
                  : "Mỗi mốc số lượng tự lấy khổ rẻ nhất. Hết cuộn khổ đó thì bấm Dùng khổ này ở khổ khác để tính lại."}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label htmlFor="roll-qty">Xem phương án của mốc</label>
                <NativeSelect id="roll-qty" value={String(optionLine.quantity)} onChange={(e) => setOptionQty(Number(e.target.value))} className="w-40">
                  {lines.map((l) => (
                    <option key={l.quantity} value={l.quantity}>
                      {fmtInt(l.quantity)} cái
                    </option>
                  ))}
                </NativeSelect>
                {rollChoice && (
                  <Button type="button" variant="outline" size="sm" disabled={stale} onClick={() => onChooseRoll(null)}>
                    Để hệ thống tự chọn khổ rẻ nhất
                  </Button>
                )}
              </div>
              <RollOptionsTable
                options={optionLine.rollOptions}
                usedKey={optionLine.roll ? rollKey(optionLine.roll) : null}
                disabled={stale}
                onChoose={(o: RollOption) => onChooseRoll({ widthMm: o.widthMm, rotated: o.rotated, ...(o.cut ? { cut: true } : {}) })}
              />
            </Collapsible>
          )}

          {view.layout && (
            <Card>
              <CardHeader>
                <CardTitle>{view.layout.strategy === "roll-cut" ? "Bố cục một đoạn cuộn" : "Bố cục xếp logo trên tấm"}</CardTitle>
                <CardDescription>
                  {data.materialLabel}
                  {view.layout.strategy === "roll-cut" ? ". Cuộn được cắt lần lượt từng đoạn nằm gọn trong vùng làm việc của máy." : ""}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <LayoutPanel
                  layout={{ stock: view.layout.stock, placements: view.layout.placements, label: view.layout.label, cut: view.layout.cut, segment: view.layout.strategy === "roll-cut" }}
                  logoUrl={logoUrl}
                  title={`${brandName ? `${brandName} · ` : ""}${data.materialLabel} · logo ${sizeText}`}
                />
              </CardContent>
            </Card>
          )}

          {(() => {
            const better = data.suggestions.filter((s) => s.perSheet > view.perSheet);
            if (better.length === 0) return null;
            return (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <LightbulbIcon className="size-5 text-amber-500" />
                    Gợi ý đổi kích thước
                  </CardTitle>
                  <CardDescription>Đổi nhẹ kích thước logo có thể xếp được nhiều logo hơn trên mỗi tấm, tiền vật liệu mỗi logo giảm theo.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="flex flex-col gap-2">
                    {better.map((s) => (
                      <li key={`${s.widthMm}-${s.heightMm}`} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                        <p className="min-w-0 flex-1 text-sm">{suggestionText({ widthMm: logo.widthMm, perSheet: view.perSheet }, s)}.</p>
                        <Button type="button" variant="outline" className="h-9" onClick={() => onApplySuggestion(s)}>
                          Thử kích thước này
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })()}

          {view.layout && <InternalDetails efficiencyPct={view.efficiencyPct} perSheet={view.perSheet} layoutLabel={view.layout.label} strategy={view.layout.strategy} candidates={view.layout.candidates} />}

          {"params" in view && view.params ? <ParamsDetails params={view.params} /> : null}
        </>
      )}
    </div>
  );
}
