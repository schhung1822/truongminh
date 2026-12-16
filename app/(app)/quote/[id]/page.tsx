import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, ClockIcon, TriangleAlertIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { rollKey } from "@/lib/quoting/roll";
import { getQuote } from "@/lib/quoting/store";
import { COMPLEXITY_LABEL, ENGRAVE_LEVEL_LABEL, SIZE_CLASS_LABEL } from "@/lib/quoting/types";
import { fileUrl } from "@/lib/storage";
import { fmtCm, fmtInt, fmtPct } from "../format";
import { LayoutPanel } from "../layout-panel";
import { MeasureForm } from "../measure-form";
import { Collapsible, CopyPriceButton, ParamsDetails, PriceStatusBadge, PriceTable, ProcessTimes, RollOptionsTable } from "../price-parts";
import { AcknowledgeRequoteButton, ManualPriceEditor, RequestMeasureButton } from "../quote-actions";
import { StatusControl } from "../status-control";
import { QuoteStatusBadge } from "../status-badge";

export const metadata: Metadata = { title: "Chi tiết báo giá" };

const dateFmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  // store trả đúng góc nhìn theo vai: bảng thông số đã dùng chỉ có khi là admin
  const quote = await getQuote({ id: user.id, role: user.role }, id);
  if (!quote) notFound();

  const logo = await db.logo.findUnique({
    where: { id: quote.logoId },
    select: { normalizedPath: true, brand: { select: { name: true, customer: { select: { name: true, phone: true } } } } },
  });
  const logoUrl = fileUrl(logo?.normalizedPath);
  const brandName = logo?.brand.name ?? "(logo đã xóa)";
  const customer = logo?.brand.customer;

  const sizeText = `${fmtCm(quote.logoWidthMm)} x ${fmtCm(quote.logoHeightMm)} cm`;
  const backHref = `/quote?logoId=${encodeURIComponent(quote.logoId)}${quote.sessionId ? `&sessionId=${encodeURIComponent(quote.sessionId)}` : ""}`;
  const canManage = user.role === "ADMIN" || quote.createdById === user.id;
  const processList = quote.processes.map((p) => p.process);
  const openRequest = quote.measureRequests.find((r) => r.status === "OPEN") ?? null;
  const unmeasured = quote.processes.filter((p) => p.source !== "MEASURED");
  // cuộn cắt từng đoạn: có đường cắt thật thì vẽ đường cắt, chưa có (đường cắt tạm) thì vẽ khung chữ nhật quanh logo
  const rollCutLayout = quote.form === "ROLL" && quote.layout.strategy === "roll-cut";
  const hasLayout = (quote.form === "SHEET" || rollCutLayout) && quote.layout.stock !== null && quote.layout.placements.length > 0;
  const rollLines = quote.lines.filter((l) => l.rollOptions.length > 0);
  const tolerance = quote.tolerancePct;

  return (
    <div className="flex flex-col gap-6">
      <Link href={backHref} className={buttonVariants({ variant: "ghost", size: "sm", className: "self-start" })}>
        <ArrowLeftIcon /> Về công cụ báo giá
      </Link>

      <div className="flex items-start gap-4">
        <div
          className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border"
          style={{
            backgroundColor: "#fff",
            backgroundImage:
              "linear-gradient(45deg,#e5e5e5 25%,transparent 25%),linear-gradient(-45deg,#e5e5e5 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e5e5 75%),linear-gradient(-45deg,transparent 75%,#e5e5e5 75%)",
            backgroundSize: "16px 16px",
            backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
          }}
        >
          {logoUrl ? <img src={logoUrl} alt="Logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Không có ảnh</span>}
        </div>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            Báo giá {brandName}
            <QuoteStatusBadge status={quote.status} />
            <PriceStatusBadge status={quote.priceStatus} />
          </h1>
          <p className="text-muted-foreground">{customer ? `${customer.name}${customer.phone ? ` · ${customer.phone}` : ""}` : ""}</p>
          <p className="text-xs text-muted-foreground">
            Lập lúc {dateFmt.format(quote.createdAt)} bởi {quote.createdByName}
            {quote.sentAt ? ` · gửi khách ${dateFmt.format(quote.sentAt)}` : ""}
            {quote.wonAt ? ` · khách chốt ${dateFmt.format(quote.wonAt)}` : ""}
            {" · mã "}
            <span className="font-mono">{quote.id}</span>
          </p>
        </div>
      </div>

      {quote.priceStatus === "CAN_BAO_LAI" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
          <p className="flex items-start gap-2">
            <TriangleAlertIcon className="mt-0.5 size-5 shrink-0" />
            <span>
              <b>Cần báo lại khách.</b> Giá tính theo thời gian máy thực tế chênh quá ±{tolerance ?? 10}% so với giá đã gửi. Đơn giá trong bảng dưới là giá mới; báo lại khách xong thì bấm nút bên cạnh.
            </span>
          </p>
          {canManage && <AcknowledgeRequoteButton quoteId={quote.id} />}
        </div>
      )}
      {quote.legacy && <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">Báo giá này lập theo công thức cũ (trước khi đổi sang giá vật liệu + phí thời gian máy). Giá giữ nguyên như lúc lập; muốn tính theo công thức mới thì lập báo giá mới.</p>}

      <Card>
        <CardHeader>
          <CardTitle>Thông tin</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Chất liệu">{quote.materialLabel}</Field>
            <Field label="Kích thước logo">
              {sizeText}
              {quote.sizeClass ? ` (nhóm ${SIZE_CLASS_LABEL[quote.sizeClass].toLowerCase()})` : ""}
            </Field>
            {quote.legacy ? <Field label="Mức khắc">{ENGRAVE_LEVEL_LABEL[quote.engraveLevel] ?? quote.engraveLevel}</Field> : <Field label="Mức phức tạp">{quote.complexity ? COMPLEXITY_LABEL[quote.complexity] : "—"}</Field>}
            {quote.form === "ROLL" ? (
              <Field label="Vật liệu">{quote.layout.label || "Cuộn"}</Field>
            ) : (
              <>
                <Field label="Logo mỗi tấm">{fmtInt(quote.perSheet)}</Field>
                <Field label="Hiệu suất dùng tấm">{fmtPct(quote.efficiencyPct)}</Field>
                <Field label="Phương án xếp">{quote.layout.label || "—"}</Field>
              </>
            )}
            {quote.sessionId && (
              <Field label="Phiên tư vấn">
                <Link href={`/sessions/${quote.sessionId}`} className="text-primary underline underline-offset-2">
                  Mở phiên
                </Link>
              </Field>
            )}
            {quote.note && (
              <div className="flex flex-col gap-0.5 sm:col-span-2 lg:col-span-3">
                <dt className="text-xs text-muted-foreground">Ghi chú</dt>
                <dd className="text-sm whitespace-pre-wrap">{quote.note}</dd>
              </div>
            )}
          </dl>
          <StatusControl id={quote.id} status={quote.status} backHref={backHref} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bảng giá theo số lượng</CardTitle>
          <CardDescription>
            Giá vật liệu và đơn giá phút giữ nguyên như lúc lập báo giá, không tự đổi khi bảng giá thay đổi sau này. Chỉ thời gian máy được cập nhật khi có số đo.
            {quote.priceStatus === "TAM_TINH" && tolerance !== null ? ` Giá tạm tính: giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±${tolerance}%.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <PriceTable lines={quote.lines} processes={processList} tolerancePct={tolerance} />
          <div>
            <CopyPriceButton lines={quote.lines} title={`Báo giá logo ${sizeText}, chất liệu ${quote.materialLabel}`} tolerancePct={tolerance} />
          </div>
        </CardContent>
      </Card>

      {!quote.legacy && (
        <Card>
          <CardHeader>
            <CardTitle>Thời gian máy và đo</CardTitle>
            <CardDescription>Giây mỗi cái của từng công đoạn và nguồn của số đó. Có số đo thì giá thành giá chốt.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ProcessTimes processes={quote.processes} />
            {openRequest && (
              <p className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
                <ClockIcon className="size-4 shrink-0" />
                Đang ở Hàng chờ đo{openRequest.auto ? " (hệ thống tự tạo)" : ""}, hạn {dateFmt.format(openRequest.dueAt)}.{openRequest.reason ? ` ${openRequest.reason}` : ""}
                <Link href="/quote/measure" className="font-medium underline underline-offset-2">
                  Mở Hàng chờ đo
                </Link>
              </p>
            )}
            {unmeasured.length > 0 && !openRequest && canManage && (
              <div className="flex flex-wrap items-center gap-3">
                <RequestMeasureButton quoteId={quote.id} />
                <span className="text-sm text-muted-foreground">Bấm khi khách cần giá chốt: thợ mở file logo, nạp 10 cái vào phần mềm máy rồi nhập số giây.</span>
              </div>
            )}
            {unmeasured.length > 0 && (
              <Collapsible title="Nhập số đo ngay tại đây" hint="(cho người đã có số giây từ phần mềm máy)">
                <MeasureForm quoteId={quote.id} requestId={openRequest?.id} processes={quote.processes.map((p) => ({ process: p.process, quotedSec: p.secPerPiece }))} showSource idPrefix="detail" />
              </Collapsible>
            )}
          </CardContent>
        </Card>
      )}

      {!quote.legacy && (
        <Card>
          <CardHeader>
            <CardTitle>Giá tính tay để so sánh</CardTitle>
            <CardDescription>Trong thời gian chạy song song, ghi giá bạn tự tính theo cách cũ vào đây. Xưởng dùng số này để chỉnh bảng mức phức tạp và hao hụt cho tới khi hai cách khớp nhau.</CardDescription>
          </CardHeader>
          <CardContent>
            <ManualPriceEditor quoteId={quote.id} canEdit={canManage} lines={quote.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, manualUnitPrice: l.manualUnitPrice }))} />
          </CardContent>
        </Card>
      )}

      {rollLines.length > 0 && (
        <Collapsible title="Phương án khổ cuộn lúc báo" hint="(khổ, số hàng, chiều dài, định mức của từng mốc)">
          {rollLines.map((l) => (
            <div key={l.quantity} className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">{fmtInt(l.quantity)} cái</p>
              <RollOptionsTable options={l.rollOptions} usedKey={l.roll ? rollKey(l.roll) : null} />
            </div>
          ))}
        </Collapsible>
      )}

      {hasLayout && (
        <Card>
          <CardHeader>
            <CardTitle>{rollCutLayout ? "Bố cục một đoạn cuộn" : "Bố cục xếp logo trên tấm"}</CardTitle>
            <CardDescription>{rollCutLayout ? "Cuộn được cắt lần lượt từng đoạn như hình dưới. " : ""}Đúng như lúc lập báo giá, không đổi khi thông số tấm thay đổi sau này.</CardDescription>
          </CardHeader>
          <CardContent>
            <LayoutPanel layout={{ stock: quote.layout.stock, placements: quote.layout.placements, label: quote.layout.label, cut: quote.layout.cut, segment: rollCutLayout }} logoUrl={logoUrl} title={`${brandName} · ${quote.materialLabel} · logo ${sizeText}`} />
          </CardContent>
        </Card>
      )}

      {quote.cost ? <ParamsDetails params={quote.cost.params} /> : null}
    </div>
  );
}
