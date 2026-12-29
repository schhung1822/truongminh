import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangleIcon, ExternalLinkIcon, ImageOffIcon, ImagesIcon, PlugZapIcon, SendIcon, TrendingUpIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { feedBudget, nextSlotAt } from "@/lib/pinterest/group-feed-plan";
import { feedImagesLast24h } from "@/lib/pinterest/group-feed-settle";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv, getPinterestConfig } from "@/lib/env";
import { fmtAgo, fmtDateTime } from "@/lib/fb/format";
import { cn } from "@/lib/utils";
import { getZaloSettings } from "@/lib/zalo/settings";
import { AutoSyncSwitch, BoardFlagSwitch, BoardGroupFeedSwitch, BoardTechniqueSelect, BoardZaloFeedSwitch, DisconnectButton, SyncButton } from "./pinterest-client";

export const metadata: Metadata = { title: "Kết nối: Pinterest" };

type Params = { connected?: string; error?: string };

/** "45 giây", "2 phút", "1,5 phút". */
function fmtEvery(sec: number): string {
  return sec < 60 ? `${sec} giây` : `${(Math.round(sec / 6) / 10).toLocaleString("vi-VN")} phút`;
}

/** Giờ gửi "mẫu mới" kế tiếp (D197); null = không đặt giờ nào. */
function upcomingSlot(slots: string[], timeZone: string): number | null {
  return nextSlotAt(slots, Date.now(), timeZone);
}

export default async function AdminPinterestPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const configured = !!getPinterestConfig();

  const [account, techniqueOptions, zalo, feedGroups, sampleGroups, sampleUsed, sampleWaiting, sampleRecent] = await Promise.all([
    db.pinterestAccount.findFirst({
      include: {
        connectedBy: { select: { name: true } },
        boards: { orderBy: { name: "asc" }, include: { _count: { select: { pins: true } } } },
      },
    }),
    db.materialOption.findMany({ where: { type: "TECHNIQUE", isActive: true }, orderBy: { sortOrder: "asc" }, select: { value: true, label: true } }),
    getZaloSettings(),
    db.zaloGroup.findMany({ where: { isActive: true, pinFeed: true }, orderBy: { createdAt: "asc" }, select: { name: true } }),
    // "Làm lại logo theo mẫu mới" (D172): nhóm Zalo cá nhân đang nhận, số ảnh đã làm trong 24 giờ, và các lượt gần đây
    db.zaloContact.findMany({
      where: { chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", sampleFeed: true, customerId: { not: null } },
      orderBy: { displayName: "asc" },
      select: { displayName: true },
    }),
    feedImagesLast24h(),
    db.pinterestGroupDelivery.count({ where: { status: "READY" } }),
    db.pinterestGroupDelivery.findMany({
      orderBy: [{ queuedAt: "desc" }, { id: "desc" }],
      take: 8,
      select: { id: true, status: true, error: true, logos: true, rawPin: true, queuedAt: true, contact: { select: { displayName: true } }, pin: { select: { title: true, altText: true, board: { select: { name: true } } } } },
    }),
  ]);

  // Gửi pin mới vào nhóm Zalo (D127): board nào đang theo dõi, đã đủ điều kiện chạy chưa, lần hỏi Pinterest gần nhất.
  const watchedBoards = account?.boards.filter((b) => b.zaloFeed && !b.isHidden) ?? [];
  const feedOn = zalo.enabled && zalo.pinFeed && !!account?.autoSync;
  const feedLabel = !feedOn ? "Đang tắt" : watchedBoards.length === 0 ? "Chưa chọn board" : feedGroups.length === 0 ? "Chưa có nhóm nhận" : "Đang chạy";
  const sampleBoards = account?.boards.filter((b) => b.groupFeed && !b.isHidden) ?? [];
  const sampleOn = zalo.enabled && !!account?.autoSync;
  const sampleLabel = !sampleOn ? "Đang tắt" : sampleBoards.length === 0 ? "Chưa chọn board" : sampleGroups.length === 0 ? "Chưa có nhóm nhận" : "Đang chạy";
  const sampleLeft = feedBudget(zalo.groupFeedDailyMax, sampleUsed);
  // Giờ gửi vào nhóm (D197): ảnh vẽ xong nằm chờ tới khung giờ kế tiếp rồi đi chung một album
  const tz = getEnv().APP_TIMEZONE;
  const slotFmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  const nextSlot = upcomingSlot(zalo.groupFeedSlots, tz);
  const feedLastCheck = watchedBoards.reduce<Date | null>((latest, b) => (b.feedCheckedAt && (!latest || b.feedCheckedAt > latest) ? b.feedCheckedAt : latest), null);

  // Pin dùng làm ảnh phong cách tham khảo nhiều nhất (docs/DECISIONS.md D99), để chủ xưởng biết phong cách nào khách đang ưng.
  const topRefCounts = await db.generatedImageStyleRefPin.groupBy({
    by: ["pinId"],
    _count: { _all: true },
    orderBy: { _count: { pinId: "desc" } },
    take: 20,
  });
  const topRefPinsById = new Map(
    topRefCounts.length
      ? (
          await db.pinterestPin.findMany({
            where: { id: { in: topRefCounts.map((r) => r.pinId) } },
            select: { id: true, title: true, altText: true, sourceImageUrl: true, board: { select: { name: true } } },
          })
        ).map((p) => [p.id, p])
      : [],
  );
  const topRefPins = topRefCounts
    .map((r) => ({ count: r._count._all, pin: topRefPinsById.get(r.pinId) }))
    .filter((r): r is { count: number; pin: NonNullable<typeof r.pin> } => !!r.pin);

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Kết nối một tài khoản Pinterest của xưởng để dùng board/pin đã lưu làm ảnh mẫu gửi khách và ảnh phong cách tham khảo khi AI thiết kế (ở Bước 2). Chỉ quản trị viên kết nối được, mọi người đều xem và chọn được pin.
      </p>

      {params.error && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertDescription>{params.error}</AlertDescription>
        </Alert>
      )}
      {params.connected && !params.error && (
        <Alert>
          <AlertDescription>Đã kết nối Pinterest thành công. Bấm &quot;Đồng bộ ngay&quot; để tải board và pin về.</AlertDescription>
        </Alert>
      )}

      {!configured ? (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertDescription>
            Chưa cấu hình <code className="rounded bg-muted px-1 py-0.5">PINTEREST_CLIENT_ID</code> và{" "}
            <code className="rounded bg-muted px-1 py-0.5">PINTEREST_CLIENT_SECRET</code> trong file .env. Xem hướng dẫn trong{" "}
            <code className="rounded bg-muted px-1 py-0.5">.env.example</code>.
          </AlertDescription>
        </Alert>
      ) : !account ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <PlugZapIcon className="size-8 text-muted-foreground" />
            <p className="text-muted-foreground">Chưa kết nối tài khoản Pinterest nào.</p>
            <a href="/api/pinterest/oauth/start" className={buttonVariants()}>
              <PlugZapIcon /> Kết nối Pinterest
            </a>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                @{account.username}
                <Badge variant="secondary">Đã kết nối</Badge>
              </CardTitle>
              <CardDescription>
                Kết nối bởi {account.connectedBy.name} · {account.boards.length} board · Đồng bộ lần cuối:{" "}
                {account.lastSyncedAt ? fmtDateTime(account.lastSyncedAt) : "chưa đồng bộ"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-1.5">
              <AutoSyncSwitch key={String(account.autoSync)} checked={account.autoSync} />
              <p className="text-xs text-muted-foreground">
                {account.autoSync
                  ? "Máy chủ tự lấy board/pin mới từ Pinterest (đồng bộ định kỳ và theo dõi pin mới để gửi Zalo)."
                  : "Máy chủ không tự gọi Pinterest: không đồng bộ định kỳ, không theo dõi pin mới để gửi Zalo. Bấm \"Đồng bộ ngay\" khi cần lấy pin mới."}
              </p>
            </CardContent>
            <CardContent className="flex flex-wrap items-center gap-2">
              <SyncButton />
              <DisconnectButton />
              <Link href="/pinterest" className={buttonVariants({ variant: "outline" })}>
                <ImagesIcon /> Xem thư viện pin
              </Link>
              <a href={`https://www.pinterest.com/${account.username}/`} target="_blank" rel="noreferrer noopener" className={cn(buttonVariants({ variant: "ghost" }), "ml-auto")}>
                Mở trang Pinterest <ExternalLinkIcon />
              </a>
            </CardContent>
            {account.lastSyncError && (
              <CardContent>
                <Alert variant="destructive">
                  <AlertTriangleIcon />
                  <AlertDescription>Lần đồng bộ gần nhất lỗi: {account.lastSyncError}</AlertDescription>
                </Alert>
              </CardContent>
            )}
          </Card>

          {topRefPins.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUpIcon className="size-5" /> Pin dùng tham khảo nhiều nhất
                </CardTitle>
                <CardDescription>Pin được chọn làm ảnh phong cách khi thiết kế, nhiều lượt nhất trước — gợi ý phong cách khách đang ưng.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {topRefPins.map(({ count, pin }) => (
                    <li key={pin.id} className="flex items-center gap-3 rounded-lg border p-2">
                      <PinThumb src={pin.sourceImageUrl} alt={pin.title ?? pin.altText ?? "Pin"} className="size-12 shrink-0 rounded-md border object-cover" loading="lazy" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{pin.title || pin.altText || "Mẫu Pinterest"}</p>
                        <p className="text-xs text-muted-foreground">{pin.board.name}</p>
                      </div>
                      <Badge variant="secondary" className="shrink-0">
                        {count} lượt
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <SendIcon className="size-5" /> Gửi pin mới vào nhóm Zalo
                <Badge variant={feedLabel === "Đang chạy" ? "default" : "secondary"}>{feedLabel}</Badge>
              </CardTitle>
              <CardDescription>
                Bật công tắc &quot;Gửi pin mới vào Zalo&quot; ở board bên dưới. Từ lúc đó, mỗi khi bạn lưu thêm ảnh vào board ấy trên Pinterest, bot Zalo gửi ảnh vào
                các nhóm đã bật &quot;Nhận mẫu Pinterest&quot;, thường trong vòng {fmtEvery(zalo.pinFeedIntervalSec)} sau khi lưu. Pin có sẵn trong board lúc bật không bị
                gửi lại.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <ul className="grid gap-2 sm:grid-cols-3">
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Board đang theo dõi</p>
                  <p className="font-medium">{watchedBoards.length === 0 ? "Chưa có" : watchedBoards.map((b) => b.name).join(", ")}</p>
                </li>
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Nhóm Zalo nhận mẫu</p>
                  <p className="font-medium">{feedGroups.length === 0 ? "Chưa có" : feedGroups.map((g) => g.name).join(", ")}</p>
                </li>
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Hỏi Pinterest mỗi {fmtEvery(zalo.pinFeedIntervalSec)}</p>
                  <p className="font-medium">{watchedBoards.length === 0 ? "Chưa chạy" : feedLastCheck ? `Lần gần nhất: ${fmtAgo(feedLastCheck)}` : "Chưa hỏi được lần nào"}</p>
                </li>
              </ul>
              {!feedOn && (
                <p className="text-muted-foreground">
                  {!account.autoSync
                    ? "Đồng bộ tự động đang tắt (ở khung tài khoản phía trên)."
                    : zalo.enabled
                      ? "Công tắc \"Gửi mẫu Pinterest mới vào nhóm\" đang tắt."
                      : "Zalo đang tắt (công tắc tổng ở Kết nối > Zalo > Cài đặt chung)."}{" "}
                  Bật lại thì việc theo dõi bắt
                  đầu từ lúc bật; pin lưu trong lúc tắt không được gửi.
                </p>
              )}
              {account.feedError && (
                <Alert variant="destructive">
                  <AlertTriangleIcon />
                  <AlertDescription>Lần hỏi Pinterest gần nhất lỗi: {account.feedError}</AlertDescription>
                </Alert>
              )}
              <div>
                <Link href="/admin/connections/zalo/groups" className={buttonVariants({ variant: "outline" })}>
                  Chọn nhóm nhận, chữ đi kèm, lịch sử gửi
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <ImagesIcon className="size-5" /> Vẽ lại logo của khách theo mẫu mới
                <Badge variant={sampleLabel === "Đang chạy" ? "default" : "secondary"}>{sampleLabel}</Badge>
              </CardTitle>
              <CardDescription>
                Bật công tắc &quot;Vẽ lại logo khách theo mẫu mới&quot; ở board bên dưới. Từ lúc đó, mỗi khi bạn lưu thêm ảnh mẫu vào board ấy, AI vẽ lại logo trong thư mục khách của
                từng nhóm Zalo cá nhân đang nhận mẫu theo đúng kiểu của ảnh mẫu.{" "}
                {zalo.groupFeedSlots.length > 0
                  ? `Ảnh vẽ xong nằm chờ; tới giờ gửi (${zalo.groupFeedSlots.join(", ")}) tài khoản Zalo gửi vào mỗi nhóm một album gồm mọi mẫu lưu trước giờ đó, kèm câu "${zalo.groupFeedText}".`
                  : `Ảnh vẽ xong là tài khoản Zalo gửi ngay vào nhóm kèm câu "${zalo.groupFeedText}" (chưa đặt giờ gửi).`}{" "}
                Mỗi lượt vẽ tốn lượt tạo ảnh
                (tính cho tài khoản quản trị đã kết nối Pinterest), và ảnh được gửi thẳng vào nhóm khách, không qua bước duyệt. Nhóm mà thư mục khách chưa có logo nào thì nhận
                nguyên ảnh mẫu, cũng kèm câu mở đầu và theo giờ gửi đó, không tốn lượt vẽ. Pin có sẵn trong board lúc bật không bị làm.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Board đang theo dõi</p>
                  <p className="font-medium">{sampleBoards.length === 0 ? "Chưa có" : sampleBoards.map((b) => b.name).join(", ")}</p>
                </li>
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Nhóm Zalo nhận mẫu mới</p>
                  <p className="font-medium">{sampleGroups.length === 0 ? "Chưa có" : sampleGroups.map((g) => g.displayName).join(", ")}</p>
                </li>
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Ảnh tự vẽ trong 24 giờ qua</p>
                  <p className="font-medium">
                    {sampleUsed} / {zalo.groupFeedDailyMax} <span className="text-xs font-normal text-muted-foreground">(còn {sampleLeft})</span>
                  </p>
                </li>
                <li className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Giờ gửi vào nhóm</p>
                  <p className="font-medium">
                    {zalo.groupFeedSlots.length === 0 ? "Vẽ xong gửi ngay" : zalo.groupFeedSlots.join(", ")}
                    {nextSlot !== null && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        (kế tiếp {slotFmt.format(nextSlot)}
                        {sampleWaiting > 0 ? `, ${sampleWaiting} lượt đang chờ` : ""})
                      </span>
                    )}
                  </p>
                </li>
              </ul>
              {!sampleOn && (
                <p className="text-muted-foreground">
                  {!account.autoSync ? "Đồng bộ tự động đang tắt (ở khung tài khoản phía trên)." : "Zalo đang tắt (công tắc tổng ở Kết nối > Zalo > Cài đặt chung)."} Việc theo dõi chỉ chạy khi cả hai đang bật.
                </p>
              )}
              {sampleRecent.length > 0 && (
                <ul className="flex flex-col divide-y rounded-lg border">
                  {sampleRecent.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                      <Badge variant={r.status === "SENT" ? "default" : r.status === "FAILED" ? "destructive" : r.status === "READY" ? "outline" : "secondary"} className="shrink-0">
                        {r.status === "SENT"
                          ? "Đã gửi"
                          : r.status === "FAILED"
                            ? "Lỗi"
                            : r.status === "SKIPPED"
                              ? "Bỏ qua"
                              : r.status === "RUNNING"
                                ? "Đang vẽ"
                                : r.status === "READY"
                                  ? "Chờ giờ gửi"
                                  : r.status === "SENDING"
                                    ? "Đang gửi"
                                    : "Đang chờ"}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate">
                        {r.contact.displayName} · {r.pin.title || r.pin.altText || r.pin.board.name}
                        {r.rawPin ? " · gửi nguyên ảnh mẫu" : r.logos > 0 ? " · " + r.logos + " logo" : ""}
                      </span>
                      <span className="text-xs text-muted-foreground">{fmtAgo(r.queuedAt)}</span>
                      {r.error && <span className="w-full text-xs text-muted-foreground">{r.error}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                Nhóm nhận: nhóm đang bật trợ lý &quot;Có khách&quot;, đã có thư mục khách và chưa tắt &quot;Nhận mẫu mới&quot; (bật tắt từng nhóm ở Kết nối &gt; Zalo &gt; Tài khoản). Mỗi nhóm, mỗi
                pin một mẫu: logo của khách được làm theo thiết kế của mẫu, mỗi logo một ảnh (tối đa 3 logo mới nhất trong thư mục khách), gửi chung một album; thư mục chưa có logo thì nhóm nhận nguyên ảnh mẫu, không tính vào hạn mức ảnh; chọn giữ nguyên logo trong cài đặt thì các logo vẽ chung một ảnh. Pin chụp đúng 2 mẫu ra một ảnh, mỗi logo đủ 2 mẫu; từ 3 mẫu thì mỗi logo một ảnh gồm 3 mẫu, gửi thành một album. Câu mở đầu, giờ gửi vào nhóm, hạn mức ảnh mỗi ngày, nguồn màu và cách đặt logo lên mẫu chỉnh ở Kết nối &gt; Zalo &gt; Cài đặt chung &gt; Gửi ảnh vào nhóm.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Board đã đồng bộ ({account.boards.length})</CardTitle>
              <CardDescription>
                Chọn board nào dùng cho việc gì. <b>Hiện trong thư viện</b>: tắt là ẩn board khỏi thư viện Mẫu Pinterest, không tải pin và không dùng cho việc gì.{" "}
                <b>Dùng khi tạo ảnh</b>: pin của board được chọn làm ảnh phong cách khi thiết kế (Bước 2, thiết kế theo mẫu, trợ lý Zalo).{" "}
                <b>Dùng cho kịch bản Zalo</b>: AI được lấy pin của board làm ảnh đính kèm khi lên kịch bản chăm sóc nhóm. <b>Gửi pin mới vào Zalo</b>: pin lưu thêm vào
                board được bot gửi vào nhóm.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {account.boards.length === 0 ? (
                <p className="text-sm text-muted-foreground">Chưa có board nào. Bấm &quot;Đồng bộ ngay&quot; ở trên.</p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {account.boards.map((b) => (
                    <li key={b.id} className={cn("flex items-start gap-3 rounded-lg border p-3", b.isHidden && "border-dashed bg-muted/40")}>
                      <span className={cn("flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted", b.isHidden && "opacity-50")}>
                        {b.coverImageUrl ? (
                          <img src={b.coverImageUrl} alt={b.name} className="size-full object-cover" loading="lazy" />
                        ) : (
                          <ImageOffIcon className="size-5 text-muted-foreground" />
                        )}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div>
                          <p className={cn("truncate font-medium", b.isHidden && "text-muted-foreground")}>{b.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {b._count.pins} pin{b.privacy !== "PUBLIC" && ` · ${b.privacy === "SECRET" ? "Bí mật" : "Hạn chế"}`}
                            {b.isHidden && " · Đang ẩn"}
                          </p>
                        </div>
                        {/* key theo giá trị đã lưu: sau khi máy chủ cập nhật thì công tắc nhận lại đúng trạng thái */}
                        <div className="flex flex-col gap-1.5">
                          <BoardFlagSwitch key={`h:${b.isHidden}`} boardId={b.id} boardName={b.name} flag="isHidden" value={b.isHidden} inverted label="Hiện trong thư viện" />
                          <BoardFlagSwitch
                            key={`d:${b.useForDesign}`}
                            boardId={b.id}
                            boardName={b.name}
                            flag="useForDesign"
                            value={b.useForDesign}
                            label="Dùng khi tạo ảnh"
                            disabled={b.isHidden}
                          />
                          <BoardFlagSwitch
                            key={`c:${b.useForCare}`}
                            boardId={b.id}
                            boardName={b.name}
                            flag="useForCare"
                            value={b.useForCare}
                            label="Dùng cho kịch bản Zalo"
                            disabled={b.isHidden}
                          />
                          <BoardZaloFeedSwitch key={`${b.id}:${b.zaloFeed}`} boardId={b.id} boardName={b.name} checked={b.zaloFeed} disabled={b.isHidden} />
                          <BoardGroupFeedSwitch key={`g:${b.id}:${b.groupFeed}`} boardId={b.id} boardName={b.name} checked={b.groupFeed} disabled={b.isHidden} />
                        </div>
                        {!b.isHidden && b.useForDesign && <BoardTechniqueSelect boardId={b.id} value={b.techniqueHint ?? ""} options={techniqueOptions} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
