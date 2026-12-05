import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DailyBars } from "@/components/stats/daily-bars";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { isZaloConfigured } from "@/lib/zalo";
import { getZaloSettings } from "@/lib/zalo/settings";
import { loadIssueReport } from "@/lib/zalo/agent/issues";
import { loadZaloStats } from "@/lib/zalo/stats";
import { AssistantIssuesCard } from "./assistant-issues";
import { CleanupCard, FeatureBoard, SetupChecklist, type FeatureGroup, type SetupStep } from "./overview-cards";

export const metadata: Metadata = { title: "Cài đặt Zalo" };

/** Các chức năng theo nhóm việc, hiện ở trang Tổng quan với công tắc ngay tại chỗ. */
const FEATURES: FeatureGroup[] = [
  {
    title: "Gửi ảnh và mẫu vào nhóm",
    icon: "send",
    items: [
      { key: "groupSend", title: "Gửi ảnh vào nhóm", desc: "Bot gửi ảnh mẫu đã tạo vào nhóm khách khi nhân viên bảo.", href: "/admin/zalo/groups", tab: "Nhóm và gửi ảnh" },
      { key: "pinFeed", title: "Mẫu Pinterest mới vào nhóm", desc: "Lưu ảnh mới vào board đã chọn là bot tự gửi vào các nhóm nhận mẫu.", href: "/admin/zalo/groups", tab: "Nhóm và gửi ảnh" },
    ],
  },
  {
    title: "Trợ lý AI",
    icon: "bot",
    items: [
      { key: "agent", title: "Trợ lý nhận lệnh", desc: "Nhân viên tag bot hoặc nhắn riêng để tạo ảnh, tính giá, tra cứu.", href: "/admin/zalo/bot", tab: "Trợ lý AI" },
      { key: "inbox", title: "Hộp thư Zalo", desc: "Xem tin khách nhắn bot ngay trên web.", href: "/admin/zalo/bot", tab: "Trợ lý AI" },
      { key: "aiDraft", title: "Nút “AI soạn” trong Hộp thư", desc: "AI viết sẵn câu trả lời để nhân viên sửa rồi gửi.", href: "/admin/zalo/bot", tab: "Trợ lý AI" },
    ],
  },
  {
    title: "Nhân viên",
    icon: "users",
    items: [
      { key: "pairing", title: "Ghép nối nhân viên", desc: "Nhân viên nhắn mã để bot nhận ra tài khoản web của mình.", href: "/admin/zalo/staff", tab: "Nhân viên và quyền" },
      { key: "commands", title: "Lệnh gõ nhanh", desc: "Các lệnh bắt đầu bằng dấu / khi nhắn riêng cho bot.", href: "/admin/zalo/staff", tab: "Nhân viên và quyền" },
    ],
  },
  {
    title: "Chăm sóc nhóm",
    icon: "heart",
    items: [
      { key: "care", title: "Kịch bản chăm sóc nhóm", desc: "AI lên lịch đăng bài cho từng nhóm, người duyệt rồi đăng.", href: "/admin/zalo/care", tab: "Chăm sóc nhóm" },
      { key: "careAutoRun", title: "Tự đăng đúng giờ", desc: "Máy chủ tự lên kịch bản và đăng khi tới giờ (cần cài lịch chạy trên VPS).", href: "/admin/zalo/care", tab: "Chăm sóc nhóm" },
    ],
  },
];

export default async function ZaloAdminPage() {
  await requireAdmin();
  const [settings, stats, issues, messages, configured, namedGroups, staff, careGroups] = await Promise.all([
    getZaloSettings(),
    loadZaloStats(),
    // bảng nhật ký chưa có (máy chủ cập nhật mã mà chưa chạy migrate) thì chỉ ô này báo, cả trang không sập theo
    loadIssueReport().catch(() => null),
    db.zaloMessage.count(),
    isZaloConfigured(),
    // nhóm bot tự nhận ra có tên tạm "Nhóm mới (...)": chưa đặt tên coi như chưa thiết lập
    db.zaloGroup.count({ where: { isActive: true, NOT: { name: { startsWith: "Nhóm mới (" } } } }),
    db.zaloContact.count({ where: { role: "STAFF", chatType: "PRIVATE" } }),
    db.zaloGroup.count({ where: { isActive: true, careEnabled: true } }),
  ]);

  const steps: SetupStep[] = [
    { title: "Kết nối bot Zalo", desc: "Tạo bot trên Zalo bằng điện thoại, rồi dán token vào Hệ thống > Kết nối > Zalo.", done: configured, href: "/admin/connections/zalo", action: "Kết nối bot" },
    { title: "Bật Zalo", desc: "Gạt công tắc tổng ở ngay phía trên.", done: settings.enabled },
    { title: "Thêm bot vào nhóm khách và đặt tên nhóm", desc: "Thêm bot vào nhóm Zalo, có người tag bot một lần để bot nhận ra nhóm, rồi đặt tên nhóm.", done: namedGroups > 0, href: "/admin/zalo/groups", action: "Mở danh sách nhóm" },
    { title: "Ghép nối nhân viên", desc: "Mỗi nhân viên nhắn mã ghép nối cho bot để ra lệnh được.", done: staff > 0, href: "/admin/zalo/staff", action: "Xem mã ghép nối" },
    { title: "Bật chăm sóc cho ít nhất một nhóm", desc: "Điền mô tả nhóm và bật chăm sóc để AI lên kịch bản đăng bài.", done: settings.care && careGroups > 0, href: "/zalo/care", action: "Mở kịch bản chăm sóc" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SetupChecklist steps={steps} enabled={settings.enabled} tokenSet={configured} />

      <FeatureBoard groups={FEATURES} initial={Object.fromEntries(FEATURES.flatMap((g) => g.items.map((i) => [i.key, settings[i.key]])))} masterOn={settings.enabled} />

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

      <CleanupCard messages={messages} />
    </div>
  );
}
