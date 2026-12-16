"use client";

import { CopyIcon, TriangleAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { provisionalNote } from "@/lib/quoting/price";
import { rollKey, rollWidthText } from "@/lib/quoting/roll";
import {
  LAST_SHEET_LABEL,
  PRICE_STATUS_LABEL,
  PROCESS_LABEL,
  PROCESS_SHORT,
  TIME_SOURCE_LABEL,
  type PriceStatus,
  type Process,
  type ProcessFee,
  type ProcessTime,
  type RollOption,
  type StockForm,
} from "@/lib/quoting/types";
import { customerPriceText } from "@/lib/quoting/view";
import { cn } from "@/lib/utils";
import { copyToClipboard } from "./client-utils";
import { fmtDec, fmtInt, fmtPct, fmtVnd } from "./format";

/** Một mốc số lượng để hiển thị: dùng chung cho kết quả vừa tính và báo giá đã lưu. */
export type PriceRow = {
  quantity: number;
  sheetsNeeded: number;
  roll: RollOption | null;
  materialAmount: number | null;
  processFees: ProcessFee[];
  unitPrice: number | null;
  totalPrice: number | null;
  /** null ở báo giá lập theo công thức cũ */
  status: PriceStatus | null;
  sentUnitPrice?: number | null;
  measuredUnitPrice?: number | null;
  diffPct?: number | null;
};

const STATUS_CLASS: Record<PriceStatus, string> = {
  TAM_TINH: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  CHOT: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  CHO_DO: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  CAN_BAO_LAI: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
};

/** Nhãn trạng thái giá: Tạm tính / Chốt / Chờ đo / Cần báo lại. */
export function PriceStatusBadge({ status, className }: { status: PriceStatus | null; className?: string }) {
  if (!status) return null;
  return (
    <Badge variant="outline" className={cn(STATUS_CLASS[status], className)}>
      {PRICE_STATUS_LABEL[status]}
    </Badge>
  );
}

const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : fmtVnd(n));
const meters = (mm: number) => `${fmtDec(mm / 1000, 2)} m`;

/** Vật liệu dùng cho một mốc: số tấm, hoặc khổ cuộn và chiều dài. */
function materialUse(l: PriceRow): string {
  if (l.roll) return `Khổ ${rollWidthText(l.roll.widthMm)}${l.roll.rotated ? ", xoay" : ""} · ${meters(l.roll.billableMm)}`;
  return l.sheetsNeeded > 0 ? `${fmtInt(l.sheetsNeeded)} tấm` : "—";
}

/** Câu báo giá của một mốc để dán cho khách; giá tạm tính thì kèm câu giữ giá của mục 5.4. */
function lineSentence(l: PriceRow, tolerancePct: number | null): string | null {
  if (l.unitPrice === null || l.totalPrice === null) return null;
  const base = `${fmtInt(l.quantity)} cái: ${fmtVnd(l.unitPrice)}/cái, thành tiền ${fmtVnd(l.totalPrice)}.`;
  return l.status === "TAM_TINH" && tolerancePct !== null ? `${base} ${provisionalNote(l.unitPrice, tolerancePct)}` : base;
}

/**
 * Bảng giá theo mốc số lượng: vật liệu dùng, tiền vật liệu, phí từng công đoạn, đơn giá, thành tiền, nhãn trạng thái và nút
 * sao chép câu báo giá của từng mốc. Báo giá đã gửi mà có số đo mới thì hiện thêm giá đã gửi, giá sau đo và % chênh.
 */
export function PriceTable({ lines, processes, tolerancePct }: { lines: PriceRow[]; processes: Process[]; tolerancePct: number | null }) {
  const detailed = lines.some((l) => l.materialAmount !== null);
  const measured = lines.some((l) => l.measuredUnitPrice != null);
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">Số lượng</TableHead>
            <TableHead>Vật liệu dùng</TableHead>
            {detailed && <TableHead className="text-right">Tiền vật liệu</TableHead>}
            {detailed &&
              processes.map((p) => (
                <TableHead key={p} className="text-right">
                  Phí {PROCESS_SHORT[p].toLowerCase()}
                </TableHead>
              ))}
            <TableHead className="text-right">Đơn giá</TableHead>
            <TableHead className="text-right">Thành tiền</TableHead>
            {measured && <TableHead className="text-right">Đã gửi khách</TableHead>}
            {measured && <TableHead className="text-right">Giá sau đo</TableHead>}
            {measured && <TableHead className="text-right">Chênh</TableHead>}
            <TableHead>Trạng thái</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => {
            const sentence = lineSentence(l, tolerancePct);
            return (
              <TableRow key={l.quantity}>
                <TableCell className="text-right font-medium tabular-nums">{fmtInt(l.quantity)}</TableCell>
                <TableCell className="whitespace-normal">{materialUse(l)}</TableCell>
                {detailed && <TableCell className="text-right tabular-nums">{money(l.materialAmount)}</TableCell>}
                {detailed &&
                  processes.map((p) => {
                    const f = l.processFees.find((x) => x.process === p);
                    return (
                      <TableCell key={p} className="text-right tabular-nums">
                        {f && f.fee !== null ? fmtVnd(f.fee) : <span className="text-sky-700 dark:text-sky-400">chờ đo</span>}
                      </TableCell>
                    );
                  })}
                <TableCell className="text-right tabular-nums">{l.unitPrice === null ? "—" : fmtVnd(l.unitPrice)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{l.totalPrice === null ? "—" : fmtVnd(l.totalPrice)}</TableCell>
                {measured && <TableCell className="text-right tabular-nums">{money(l.sentUnitPrice)}</TableCell>}
                {measured && <TableCell className="text-right tabular-nums">{money(l.measuredUnitPrice)}</TableCell>}
                {measured && (
                  <TableCell className="text-right tabular-nums">{l.diffPct === null || l.diffPct === undefined ? "—" : `${l.diffPct > 0 ? "+" : ""}${fmtDec(l.diffPct, 2)}%`}</TableCell>
                )}
                <TableCell>
                  <PriceStatusBadge status={l.status} />
                </TableCell>
                <TableCell>
                  {sentence && (
                    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Sao chép câu báo giá của mốc ${fmtInt(l.quantity)} cái`} title="Sao chép câu báo giá của mốc này" onClick={() => void copyToClipboard(sentence, "Đã sao chép câu báo giá.")}>
                      <CopyIcon />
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

/** Sao chép bảng giá gửi khách: chỉ có số lượng, đơn giá, thành tiền; giá tạm tính thì kèm câu giữ giá. */
export function CopyPriceButton({ lines, title, tolerancePct, className }: { lines: PriceRow[]; title: string; tolerancePct: number | null; className?: string }) {
  const rows = lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, totalPrice: l.totalPrice, status: l.status ?? "CHOT" }));
  return (
    <Button
      type="button"
      variant="outline"
      className={className ?? "h-9"}
      disabled={lines.length === 0}
      onClick={() => void copyToClipboard(customerPriceText(rows, { title, tolerancePct: tolerancePct ?? undefined }), "Đã sao chép bảng giá gửi khách.")}
    >
      <CopyIcon />
      Sao chép bảng giá gửi khách
    </Button>
  );
}

/** Thời gian máy của từng công đoạn: giây/cái, nguồn thời gian, đơn giá 1 phút. */
export function ProcessTimes({ processes }: { processes: ProcessTime[] }) {
  if (processes.length === 0) return <p className="text-sm text-muted-foreground">Vật liệu này không có công đoạn máy: giá chỉ gồm vật liệu và luôn là giá chốt.</p>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Công đoạn</TableHead>
            <TableHead className="text-right">Giây mỗi cái</TableHead>
            <TableHead>Nguồn thời gian</TableHead>
            <TableHead className="text-right">Đơn giá 1 phút</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {processes.map((p) => (
            <TableRow key={p.process}>
              <TableCell className="font-medium">{PROCESS_LABEL[p.process]}</TableCell>
              <TableCell className="text-right tabular-nums">{p.secPerPiece === null ? <span className="text-sky-700 dark:text-sky-400">chờ đo</span> : fmtDec(p.secPerPiece, 3).replace(/,?0+$/, "")}</TableCell>
              <TableCell>{p.source ? TIME_SOURCE_LABEL[p.source] : "Chưa có, phải đo"}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtVnd(p.minuteRate)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Bảng phương án khổ cuộn của một mốc số lượng: khổ, hướng, logo mỗi hàng, số hàng, chiều dài, định mức, tiền vật liệu.
 * Có `onChoose` thì sale đổi khổ được (ví dụ hết cuộn khổ rẻ nhất). `usedKey` là khóa của phương án đang dùng, tính bằng
 * rollKey của lib/quoting/roll (hàm thuần: trang máy chủ gọi được, khác với hàm nằm trong file "use client" này).
 */
export function RollOptionsTable({ options, usedKey, onChoose, disabled }: { options: RollOption[]; usedKey: string | null; onChoose?: (o: RollOption) => void; disabled?: boolean }) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Khổ</TableHead>
            <TableHead>Cách xếp</TableHead>
            <TableHead className="text-right">Logo mỗi hàng</TableHead>
            <TableHead className="text-right">Số hàng</TableHead>
            <TableHead className="text-right">Chiều dài</TableHead>
            <TableHead className="text-right">Định mức</TableHead>
            <TableHead className="text-right">Tiền vật liệu</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {options.map((o, i) => {
            const key = rollKey(o);
            const used = key === usedKey;
            return (
              <TableRow key={key} data-state={used ? "selected" : undefined}>
                <TableCell className="font-medium whitespace-normal">
                  {rollWidthText(o.widthMm)}
                  {o.overMachineWidth && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-amber-700 dark:text-amber-400">
                      <TriangleAlertIcon className="size-3 shrink-0" /> rộng hơn vùng máy
                    </span>
                  )}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {o.cut ? (
                    <>
                      Xếp hàng lối
                      <span className="block text-xs text-muted-foreground">cắt từng đoạn {fmtInt(o.rowPitchMm)} mm</span>
                    </>
                  ) : o.rotated ? (
                    "Xoay 90°"
                  ) : (
                    "Không xoay"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtInt(o.perRow)}
                  {o.cut && <span className="block text-xs text-muted-foreground">mỗi đoạn</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtInt(o.rows)}
                  {o.cut && <span className="block text-xs text-muted-foreground">đoạn</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {meters(o.billableMm)}
                  {o.billableMm !== o.lengthMm && <span className="block text-xs text-muted-foreground">cắt {meters(o.lengthMm)}</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtDec(o.mmPerLogo, 3).replace(/,?0+$/, "")} mm/logo
                  <span className="block text-xs text-muted-foreground">{fmtInt(o.logosPerMeter)} logo/mét</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{fmtVnd(o.amount)}</TableCell>
                <TableCell className="text-right">
                  {used ? (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đang dùng{i === 0 ? " (rẻ nhất)" : ""}</span>
                  ) : onChoose ? (
                    <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChoose(o)}>
                      Dùng khổ này
                    </Button>
                  ) : i === 0 ? (
                    <span className="text-xs text-muted-foreground">Rẻ nhất</span>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Khối gập: tên + nội dung. Dùng thẻ details của trình duyệt (mặc định gập, bàn phím và đọc màn hình dùng được).
 * Truyền `open` + `onOpenChange` khi nơi gọi cần tự giữ trạng thái mở (ví dụ mở sẵn rồi giữ nguyên qua các lần tính lại).
 */
export function Collapsible({
  title,
  hint,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  hint?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <details open={open || undefined} onToggle={onOpenChange ? (e) => onOpenChange(e.currentTarget.open) : undefined} className="group rounded-xl bg-card ring-1 ring-foreground/10">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl px-4 py-3 text-sm font-medium marker:content-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="inline-block text-muted-foreground transition-transform group-open:rotate-90" aria-hidden>
          ▸
        </span>
        <span>{title}</span>
        {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      </summary>
      <div className="flex flex-col gap-4 border-t px-4 py-3">{children}</div>
    </details>
  );
}

export type CandidateRow = { strategy: string; label: string; count: number; efficiencyPct: number };

/** "Chi tiết xếp tấm": hiệu suất, phương án xếp và các phương án đã thử (chỉ có với vật liệu tấm). Gập lại mặc định. */
export function InternalDetails({ efficiencyPct, perSheet, layoutLabel, strategy, candidates }: { efficiencyPct: number; perSheet: number; layoutLabel: string; strategy: string; candidates?: CandidateRow[] }) {
  return (
    <Collapsible title="Chi tiết xếp tấm" hint="(không gửi cho khách)">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Phương án xếp</dt>
          <dd>{layoutLabel || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Số logo mỗi tấm</dt>
          <dd className="tabular-nums">{fmtInt(perSheet)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Hiệu suất dùng tấm</dt>
          <dd className="tabular-nums">{fmtPct(efficiencyPct)}</dd>
        </div>
      </dl>

      {candidates && candidates.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">Các phương án xếp đã thử</p>
          <p className="text-xs text-muted-foreground">Hệ thống chọn phương án xếp được nhiều logo nhất; bằng nhau thì chọn cách đơn giản hơn.</p>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Phương án</TableHead>
                  <TableHead className="text-right">Logo/tấm</TableHead>
                  <TableHead className="text-right">Hiệu suất</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {candidates.map((c, i) => (
                  <TableRow key={`${c.strategy}-${i}`}>
                    <TableCell className="whitespace-normal">{c.label || c.strategy}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(c.count)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtPct(c.efficiencyPct)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{c.strategy === strategy ? "Được chọn" : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </Collapsible>
  );
}

/* ---------- Thông số đã dùng lúc tính (CHỈ ADMIN) ---------- */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const numText = (n: number): string => (Number.isInteger(n) ? fmtInt(n) : fmtDec(n, 2).replace(/,?0+$/, ""));

const FORM_LABEL: Record<StockForm, string> = { SHEET: "Tấm", ROLL: "Cuộn" };

function materialRows(m: Rec, p: Rec): [string, string][] {
  const rows: [string, string][] = [];
  const form = m.form === "ROLL" ? "ROLL" : "SHEET";
  rows.push(["Dạng vật liệu", FORM_LABEL[form]]);
  if (form === "ROLL" && Array.isArray(m.rollWidths)) {
    rows.push(["Khổ cuộn và giá 1 mét", m.rollWidths.filter(isRec).map((w) => `${rollWidthText(Number(w.widthMm))}: ${typeof w.pricePerMeter === "number" ? `${fmtVnd(w.pricePerMeter)}/m` : "chưa có giá"}`).join("; ") || "—"]);
  } else {
    rows.push(["Tấm", typeof m.stockWidthMm === "number" && typeof m.stockHeightMm === "number" ? `${numText(m.stockWidthMm)} x ${numText(m.stockHeightMm)} mm` : "—"]);
    rows.push(["Giá một tấm", typeof m.stockPrice === "number" ? fmtVnd(m.stockPrice) : "—"]);
  }
  rows.push(["Lề đã dùng", typeof p.edgeMarginMm === "number" ? `${numText(p.edgeMarginMm)} mm` : "—"]);
  rows.push(["Khe đã dùng", typeof p.gapMm === "number" ? `${numText(p.gapMm)} mm` : "—"]);
  rows.push(["Hao hụt đã dùng", typeof p.wastePct === "number" ? `${numText(p.wastePct)}%` : "—"]);
  rows.push(["Cho xoay 90°", m.allowRotate === true ? "Có" : "Không"]);
  rows.push(["Công đoạn", Array.isArray(m.processes) ? m.processes.map((x) => PROCESS_LABEL[x as Process] ?? String(x)).join(" + ") || "Không có" : "—"]);
  return rows;
}

function configRows(c: Rec): [string, string][] {
  const tiers = Array.isArray(c.adjustTiers) ? c.adjustTiers.filter(isRec) : [];
  return [
    ["Làm tròn đơn giá lên tới", typeof c.roundTo === "number" ? fmtVnd(c.roundTo) : "—"],
    ["Cách tính tấm cuối", typeof c.lastSheetPolicy === "string" ? (LAST_SHEET_LABEL[c.lastSheetPolicy as keyof typeof LAST_SHEET_LABEL] ?? c.lastSheetPolicy) : "—"],
    ["Ngưỡng logo", typeof c.sizeClassMaxMm === "number" ? rollWidthText(c.sizeClassMaxMm) : "—"],
    ["Dung sai giữ giá", typeof c.priceTolerancePct === "number" ? `±${numText(c.priceTolerancePct)}%` : "—"],
    ["% điều chỉnh theo số lượng", tiers.length === 0 ? "Không điều chỉnh" : tiers.map((t) => `từ ${numText(Number(t.fromQty))}${t.toQty == null ? " trở lên" : ` đến ${numText(Number(t.toQty))}`}: ${numText(Number(t.pct))}%`).join("; ")],
  ];
}

function PairList({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium">{title}</p>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * "Thông số đã dùng": bảng giá vật liệu và cấu hình lúc tính. CHỈ được render khi dữ liệu đến từ AdminQuoteView (view.params)
 * hoặc StoredQuote.cost: sale không nhận hai thứ này. Báo giá lập theo công thức cũ có cấu trúc khác thì hiện dạng thô.
 */
export function ParamsDetails({ params }: { params: unknown }) {
  if (!isRec(params)) return null;
  const material = isRec(params.material) ? params.material : null;
  const config = isRec(params.config) ? params.config : null;
  const isNew = material !== null && "form" in material;
  return (
    <Collapsible title="Thông số đã dùng lúc tính" hint="(chỉ quản trị viên thấy)">
      {isNew && material ? <PairList title="Vật liệu" rows={materialRows(material, params)} /> : null}
      {isNew && config ? <PairList title="Cấu hình giá" rows={configRows(config)} /> : null}
      {!isNew && <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(params, null, 2)}</pre>}
    </Collapsible>
  );
}
