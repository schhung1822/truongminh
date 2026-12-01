import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { listMachineTimeLogs } from "@/lib/quoting/store";
import { COMPLEXITY_LABEL, isComplexityLevel, isMeasureSource, isProcess, isSizeClass, MEASURE_SOURCE_LABEL, PROCESS_LABEL, SIZE_CLASS_LABEL } from "@/lib/quoting/types";
import { formatDateTime, groupDigits, mmToCm } from "../format";
import { DeleteLogButton } from "./delete-log-button";
import { QuoteTimeCard, SampleForm } from "./time-form";

export const metadata: Metadata = { title: "Thời gian máy thực tế" };

const sec = (n: number | null) => (n === null ? "—" : groupDigits(n, 3));

export default async function QuotingTimesPage() {
  await requireAdmin();
  const logs = await listMachineTimeLogs({ limit: 200 });
  const userIds = [...new Set(logs.map((l) => l.createdById))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Mỗi dòng là một lần đo của một công đoạn: đo nhanh ở Hàng chờ đo, đo từ file thiết kế, hoặc thời gian chạy thật khi sản xuất. Giây mỗi cái thật được dùng làm giá chốt cho báo giá, làm lịch sử cho lần khách đặt lại đúng cỡ, và để hiệu chỉnh bảng mức phức tạp.
      </p>
      <QuoteTimeCard />
      <SampleForm />

      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">Các lần đã ghi</h2>
          <p className="text-sm text-muted-foreground">{logs.length >= 200 ? "200 bản ghi mới nhất." : `${logs.length} bản ghi.`} Xóa một dòng nhập nhầm không làm đổi lại giá của báo giá đã tính theo dòng đó.</p>
        </div>

        {logs.length === 0 ? (
          <div className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">Chưa có bản ghi nào.</div>
        ) : (
          <Card>
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Thời gian ghi</TableHead>
                    <TableHead>Mô tả</TableHead>
                    <TableHead>Công đoạn</TableHead>
                    <TableHead>Cỡ logo</TableHead>
                    <TableHead>Mức đã chọn</TableHead>
                    <TableHead className="text-right">Giây/cái lúc báo</TableHead>
                    <TableHead className="text-right">Tổng giây</TableHead>
                    <TableHead className="text-right">Số cái</TableHead>
                    <TableHead className="text-right">Giây/cái thật</TableHead>
                    <TableHead>Nguồn</TableHead>
                    <TableHead>Người ghi</TableHead>
                    <TableHead className="pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((l) => {
                    const legacy = l.process === null;
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="pl-4 text-xs text-muted-foreground">{formatDateTime(l.createdAt)}</TableCell>
                        <TableCell className="max-w-56 whitespace-normal">
                          {l.description}
                          {l.quoteId && (
                            <Link href={`/quote/${l.quoteId}`} className="block text-xs text-primary underline-offset-4 hover:underline">
                              Xem báo giá
                            </Link>
                          )}
                        </TableCell>
                        {legacy ? (
                          <TableCell colSpan={7} className="text-xs whitespace-normal text-muted-foreground">
                            Ghi theo cách cũ (theo đơn): cắt {groupDigits(l.totalCutMm, 1)} mm, khắc {groupDigits(l.engraveAreaMm2, 1)} mm2, {groupDigits(l.sheets)} tấm, {groupDigits(l.actualMinutes, 2)} phút.
                          </TableCell>
                        ) : (
                          <>
                            <TableCell>{isProcess(l.process) ? PROCESS_LABEL[l.process] : l.process}</TableCell>
                            <TableCell className="tabular-nums">
                              {l.logoWidthMm !== null && l.logoHeightMm !== null ? `${groupDigits(mmToCm(l.logoWidthMm), 2)} x ${groupDigits(mmToCm(l.logoHeightMm), 2)} cm` : "—"}
                              {isSizeClass(l.sizeClass) && <span className="block text-xs text-muted-foreground">{SIZE_CLASS_LABEL[l.sizeClass]}</span>}
                            </TableCell>
                            <TableCell>{isComplexityLevel(l.complexity) ? COMPLEXITY_LABEL[l.complexity] : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{sec(l.quotedSecPerPiece)}</TableCell>
                            <TableCell className="text-right tabular-nums">{sec(l.totalSeconds)}</TableCell>
                            <TableCell className="text-right tabular-nums">{l.pieces === null ? "—" : groupDigits(l.pieces)}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{sec(l.secPerPiece)}</TableCell>
                          </>
                        )}
                        <TableCell>{isMeasureSource(l.source) ? MEASURE_SOURCE_LABEL[l.source] : "—"}</TableCell>
                        <TableCell>{names.get(l.createdById) ?? "(đã xóa)"}</TableCell>
                        <TableCell className="pr-4 text-right">
                          <DeleteLogButton id={l.id} description={l.description} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
