import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, DownloadIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { countOpenMeasureRequests, getQuoteConfig, listMeasureRequests } from "@/lib/quoting/store";
import { COMPLEXITY_LABEL, PROCESS_LABEL, QUOTE_DEFAULTS } from "@/lib/quoting/types";
import { fileUrl } from "@/lib/storage";
import { fmtCm, fmtInt } from "../format";
import { MeasureForm } from "../measure-form";
import { QuoteStatusBadge } from "../status-badge";
import { DueBadge } from "./due-badge";

export const metadata: Metadata = { title: "Hàng chờ đo" };

const dateFmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Hàng chờ đo (mục 5.3): các báo giá cần đo thời gian máy. Ai đăng nhập và vào được mục Báo giá đều xử lý được (xưởng chưa có
 * vai riêng cho thợ). Thợ mở file logo khách gửi, chỉnh đúng kích thước, nhân 10 cái, nạp vào phần mềm máy rồi nhập tổng giây.
 */
export default async function MeasureQueuePage() {
  await requireUser();
  const [open, done, state, counts] = await Promise.all([listMeasureRequests({ status: "OPEN" }), listMeasureRequests({ status: "DONE", limit: 20 }), getQuoteConfig(), countOpenMeasureRequests()]);
  const overdue = counts.overdue;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/quote" className={buttonVariants({ variant: "ghost", size: "sm", className: "self-start" })}>
        <ArrowLeftIcon /> Về công cụ báo giá
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">Hàng chờ đo</h1>
        <p className="max-w-3xl text-muted-foreground">
          {open.length === 0 ? "Không có yêu cầu nào đang chờ." : `${open.length} yêu cầu đang chờ${overdue > 0 ? `, ${overdue} đã quá hạn` : ""}.`} Hạn xử lý {state.config.measureDeadlineMinutes} phút trong giờ làm.
        </p>
      </div>

      <div className="max-w-3xl rounded-xl border bg-muted/40 p-4 text-sm">
        <p className="font-semibold">Cách đo nhanh</p>
        <ol className="mt-1 flex list-decimal flex-col gap-0.5 pl-5">
          <li>Tải file logo khách gửi (không cần chờ file thiết kế), chỉnh đúng kích thước ghi trong yêu cầu.</li>
          <li>Nhân {QUOTE_DEFAULTS.measureSamplePieces} cái, nạp vào phần mềm máy laser, xem thời gian dự kiến của từng công đoạn (không có thì bấm giờ khi chạy thử).</li>
          <li>Nhập tổng số giây và số cái. Hệ thống tự tính giây mỗi cái và tính lại giá của báo giá.</li>
        </ol>
      </div>

      {open.length === 0 ? (
        <div className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">Chưa có báo giá nào cần đo.</div>
      ) : (
        <ul className="flex flex-col gap-4">
          {open.map((r) => {
            const logoUrl = fileUrl(r.logoPath);
            const originalUrl = fileUrl(r.logoOriginalPath);
            const targets = r.quoted.filter((p) => r.processes.includes(p.process));
            return (
              <li key={r.id}>
                <Card>
                  <CardContent className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-start gap-4">
                      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                        {logoUrl ? <img src={logoUrl} alt={`Logo ${r.brandName}`} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Không có ảnh</span>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {r.brandName}
                          <QuoteStatusBadge status={r.quoteStatus} />
                          <DueBadge dueAt={r.dueAt.toISOString()} dueLabel={dateFmt.format(r.dueAt)} />
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {r.customerName} · {r.materialLabel}
                        </p>
                        <p className="mt-1 text-sm">
                          Kích thước <b className="tabular-nums">{fmtCm(r.logoWidthMm)} x {fmtCm(r.logoHeightMm)} cm</b> · đơn tới <b className="tabular-nums">{fmtInt(r.quantity)}</b> cái · cần đo: <b>{r.processes.map((p) => PROCESS_LABEL[p]).join(", ")}</b>
                          {r.complexity ? ` · sale chọn mức ${COMPLEXITY_LABEL[r.complexity].toLowerCase()}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {r.auto ? "Hệ thống tự tạo" : "Sale yêu cầu"} lúc {dateFmt.format(r.createdAt)} · người lập: {r.requestedByName}
                          {r.reason ? ` · ${r.reason}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {originalUrl && (
                          <a href={originalUrl} target="_blank" rel="noreferrer" download className={buttonVariants({ variant: "outline", size: "sm" })}>
                            <DownloadIcon /> File logo khách gửi
                          </a>
                        )}
                        <Link href={`/quote/${r.quoteId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                          Xem báo giá
                        </Link>
                      </div>
                    </div>
                    <MeasureForm requestId={r.id} processes={targets.map((p) => ({ process: p.process, quotedSec: p.secPerPiece }))} idPrefix={`q-${r.id}`} />
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {done.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Đã đo gần đây</h2>
          <Card>
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Xong lúc</TableHead>
                    <TableHead>Khách, chất liệu</TableHead>
                    <TableHead>Kích thước</TableHead>
                    <TableHead>Giây mỗi cái sau đo</TableHead>
                    <TableHead>Người đo</TableHead>
                    <TableHead>Đúng hạn</TableHead>
                    <TableHead className="pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {done.map((r) => {
                    const late = r.doneAt !== null && r.doneAt.getTime() > r.dueAt.getTime();
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="pl-4 text-xs text-muted-foreground">{r.doneAt ? dateFmt.format(r.doneAt) : "—"}</TableCell>
                        <TableCell className="max-w-64 whitespace-normal">
                          <span className="font-medium">{r.brandName}</span>
                          <span className="block text-xs text-muted-foreground">{r.materialLabel}</span>
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {fmtCm(r.logoWidthMm)} x {fmtCm(r.logoHeightMm)} cm
                        </TableCell>
                        <TableCell className="whitespace-normal tabular-nums">
                          {r.quoted.map((p) => `${PROCESS_LABEL[p.process]}: ${p.secPerPiece === null ? "chưa có" : String(p.secPerPiece).replace(".", ",")}`).join(" · ")}
                        </TableCell>
                        <TableCell>{r.handledByName ?? "—"}</TableCell>
                        <TableCell className={late ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}>{late ? "Trễ hạn" : "Đúng hạn"}</TableCell>
                        <TableCell className="pr-4 text-right">
                          <Link href={`/quote/${r.quoteId}`} className="text-sm text-primary underline-offset-4 hover:underline">
                            Xem báo giá
                          </Link>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
