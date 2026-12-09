import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { DailyBars } from "@/components/stats/daily-bars";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { loadIssueReport } from "@/lib/zalo/agent/issues";
import { loadZaloStats } from "@/lib/zalo/stats";
import { AssistantIssuesCard } from "../../../zalo/assistant-issues";
import { PinDeliveryRetryButton } from "../../../zalo/zalo-board";

export const metadata: Metadata = { title: "Zalo: hoạt động" };

/**
 * Kết nối > Zalo > Hoạt động (chỉ quản lý): bot đang làm gì và có trục trặc gì. Số liệu tin nhắn, sự cố của trợ lý, và nhật ký
 * gửi mẫu Pinterest, gửi ảnh mẫu vào nhóm.
 */
export default async function ZaloActivityPage() {
  await requireAdmin();
  const [stats, issues, deliveries, pinDeliveries] = await Promise.all([
    loadZaloStats(),
    // bảng nhật ký chưa có (máy chủ cập nhật mã mà chưa chạy migrate) thì chỉ ô này báo, cả trang không sập theo
    loadIssueReport().catch(() => null),
    db.zaloDelivery.findMany({
      orderBy: { updatedAt: "desc" },
      take: 30,
      include: {
        group: { select: { name: true } },
        image: { select: { session: { select: { logo: { select: { brand: { select: { name: true } } } } } } } },
      },
    }),
    // Mẫu Pinterest mới gửi vào nhóm (D127): lượt đang chờ, đã gửi, lỗi
    db.pinterestPinDelivery.findMany({
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: {
        id: true,
        status: true,
        error: true,
        updatedAt: true,
        group: { select: { name: true } },
        pin: { select: { title: true, altText: true, sourceImageUrl: true, board: { select: { name: true } } } },
      },
    }),
  ]);
  const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Thống kê Zalo</CardTitle>
          <CardDescription>Tin nhắn 7 ngày gần nhất, và lượt AI soạn/trả lời lệnh 30 ngày. Tin nhắn được lưu khi bật Hộp thư hoặc Trợ lý nhận lệnh.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Khách (chat riêng)", stats.customers],
              ["Nhóm", stats.groups],
              ["Nhân viên", stats.staff],
              ["Chờ nhân viên", stats.waiting],
              ["Bot đã trả lời (30 ngày)", stats.botReplies30],
              ["Token bot dùng (30 ngày)", stats.promptTokens30 + stats.completionTokens30],
              ["Ảnh gửi nhóm (7 ngày)", stats.imagesSent7],
            ].map(([label, value]) => (
              <li key={String(label)} className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-xl font-semibold tabular-nums">{Number(value).toLocaleString("vi-VN")}</p>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" /> Khách nhắn</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-amber-400" /> Bot trả lời</span>
            {stats.botFailed30 > 0 && <span className="text-red-600">Bot lỗi 30 ngày: {stats.botFailed30}</span>}
            {stats.imagesFailed7 > 0 && <span className="text-red-600">Gửi ảnh lỗi 7 ngày: {stats.imagesFailed7}</span>}
          </div>
          <DailyBars
            format={(n) => String(Math.round(n))}
            bars={stats.daily.map((d) => ({
              label: d.day.slice(8, 10) + "/" + d.day.slice(5, 7),
              segments: [
                { value: d.incoming, className: "bg-primary" },
                { value: d.bot, className: "bg-amber-400" },
              ],
              title: d.day + ": khách " + d.incoming + ", bot " + d.bot,
            }))}
          />
        </CardContent>
      </Card>

      <AssistantIssuesCard report={issues} />

      <Card>
        <CardHeader>
          <CardTitle>Mẫu Pinterest gửi vào nhóm (30 lượt gần nhất)</CardTitle>
          <CardDescription>Mỗi ảnh mới lưu vào board đang theo dõi được gửi vào mỗi nhóm nhận mẫu một lần. Lượt lỗi có thể bấm gửi lại.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {pinDeliveries.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Chưa gửi mẫu Pinterest nào.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Mẫu</TableHead>
                  <TableHead>Nhóm</TableHead>
                  <TableHead>Kết quả</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pinDeliveries.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="whitespace-nowrap">{fmt.format(d.updatedAt)}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <PinThumb src={d.pin.sourceImageUrl} alt="" className="size-10 shrink-0 rounded-md border object-cover" loading="lazy" />
                        <span className="min-w-0">
                          <span className="block max-w-56 truncate text-sm">{d.pin.title || d.pin.altText || "Mẫu Pinterest"}</span>
                          <span className="block text-xs text-muted-foreground">{d.pin.board.name}</span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>{d.group.name}</TableCell>
                    <TableCell>
                      {d.status === "SENT" ? (
                        <Badge>Đã gửi</Badge>
                      ) : d.status === "PENDING" ? (
                        <Badge variant="secondary">Đang chờ gửi</Badge>
                      ) : (
                        <span className="flex flex-col items-start gap-1">
                          <Badge variant="destructive">Lỗi</Badge>
                          <span className="max-w-md text-xs text-muted-foreground">{d.error}</span>
                          <PinDeliveryRetryButton id={d.id} />
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ảnh mẫu gửi vào nhóm (30 lần gần nhất)</CardTitle>
          <CardDescription>Ảnh mẫu tạo trong hệ thống (tag bot giao việc, gửi tay từ Hộp thư): ảnh nào đã gửi vào nhóm nào và lý do khi lỗi.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {deliveries.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Chưa gửi ảnh nào.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Nhóm</TableHead>
                  <TableHead>Thương hiệu</TableHead>
                  <TableHead>Kết quả</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="whitespace-nowrap">{fmt.format(d.updatedAt)}</TableCell>
                    <TableCell>{d.group.name}</TableCell>
                    <TableCell>{d.image.session.logo.brand.name}</TableCell>
                    <TableCell>
                      {d.status === "SENT" ? (
                        <Badge>Đã gửi</Badge>
                      ) : (
                        <span className="flex flex-col gap-1">
                          <Badge variant="destructive" className="self-start">
                            Lỗi
                          </Badge>
                          <span className="max-w-md text-xs text-muted-foreground">{d.error}</span>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
