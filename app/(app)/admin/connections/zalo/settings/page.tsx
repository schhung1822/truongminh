import type { Metadata } from "next";
import Link from "next/link";
import { anthropicReady } from "@/lib/ai/chat";
import { vendorTrouble } from "@/lib/ai/vendor";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { isZaloConfigured } from "@/lib/zalo";
import { IMAGE_MANIFEST } from "@/lib/zalo/agent/mcp/manifest";
import { loadAlertOverview } from "@/lib/zalo/alerts/overview";
import { purgeState } from "@/lib/zalo/message-purge";
import { unkeptStats } from "@/lib/zalo/personal/purge";
import { getZaloSettings } from "@/lib/zalo/settings";
import { cn } from "@/lib/utils";
import { AlertSettings } from "../../../zalo/alert-settings";
import { BotSettings, type AiStatus } from "../../../zalo/bot-settings";
import { CareSettings } from "../../../zalo/care-settings";
import { GroupsSettings } from "../../../zalo/groups-settings";
import { CleanupCard, FeatureBoard, MasterSwitchInline, type FeatureGroup } from "../../../zalo/overview-cards";
import { StaffSettings } from "../../../zalo/staff-settings";

export const metadata: Metadata = { title: "Zalo: cài đặt chung" };

/** Các chức năng theo nhóm việc, mỗi chức năng một công tắc ngay tại chỗ và đường sang mục cấu hình chi tiết. */
const FEATURES: FeatureGroup[] = [
  {
    title: "Gửi ảnh và mẫu vào nhóm",
    icon: "send",
    items: [
      { key: "groupSend", title: "Gửi ảnh vào nhóm", desc: "Bot gửi ảnh mẫu đã tạo vào nhóm khách khi nhân viên bảo.", href: "/admin/connections/zalo/settings?muc=gui-anh", tab: "Gửi ảnh vào nhóm" },
      { key: "pinFeed", title: "Mẫu Pinterest mới vào nhóm", desc: "Lưu ảnh mới vào board đã chọn là bot tự gửi vào các nhóm nhận mẫu.", href: "/admin/connections/zalo/settings?muc=gui-anh", tab: "Gửi ảnh vào nhóm" },
    ],
  },
  {
    title: "Trợ lý AI",
    icon: "bot",
    items: [
      { key: "agent", title: "Trợ lý nhận lệnh", desc: "Nhân viên tag bot hoặc nhắn riêng để tạo ảnh, tính giá, tra cứu.", href: "/admin/connections/zalo/settings?muc=tro-ly", tab: "Trợ lý AI" },
      { key: "inbox", title: "Hộp thư Zalo", desc: "Xem tin khách nhắn bot ngay trên web.", href: "/admin/connections/zalo/settings?muc=tro-ly", tab: "Trợ lý AI" },
      { key: "aiDraft", title: "Nút “AI soạn” trong Hộp thư", desc: "AI viết sẵn câu trả lời để nhân viên sửa rồi gửi.", href: "/admin/connections/zalo/settings?muc=tro-ly", tab: "Trợ lý AI" },
    ],
  },
  {
    title: "Nhân viên",
    icon: "users",
    items: [
      { key: "pairing", title: "Ghép nối nhân viên", desc: "Nhân viên nhắn mã để bot nhận ra tài khoản web của mình.", href: "/admin/connections/zalo/settings?muc=lenh", tab: "Ghép nối và lệnh gõ" },
      { key: "commands", title: "Lệnh gõ nhanh", desc: "Các lệnh bắt đầu bằng dấu / khi nhắn riêng cho bot.", href: "/admin/connections/zalo/settings?muc=lenh", tab: "Ghép nối và lệnh gõ" },
    ],
  },
  {
    title: "Chăm sóc nhóm",
    icon: "heart",
    items: [
      { key: "care", title: "Kịch bản chăm sóc nhóm", desc: "AI lên lịch đăng bài cho từng nhóm, người duyệt rồi đăng.", href: "/admin/connections/zalo/settings?muc=cham-soc", tab: "Chăm sóc nhóm" },
      { key: "careAutoRun", title: "Tự đăng đúng giờ", desc: "Máy chủ tự lên kịch bản và đăng khi tới giờ (cần cài lịch chạy trên VPS).", href: "/admin/connections/zalo/settings?muc=cham-soc", tab: "Chăm sóc nhóm" },
    ],
  },
];

/** Nhà cung cấp AI chat đang ngưng vì hết hạn mức hay sai khóa (D207), giờ bắt đầu đã đổi sang giờ của xưởng. */
function aiTrouble(): AiStatus["trouble"] {
  const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: getEnv().APP_TIMEZONE });
  const out: AiStatus["trouble"] = {};
  for (const vendor of ["anthropic", "kie"] as const) {
    const t = vendorTrouble(vendor);
    if (t) out[vendor] = { error: t.error, since: fmt.format(t.since) };
  }
  return out;
}

/** Số liệu lần hiện đầu của thẻ Dọn dữ liệu (các lần sau thẻ tự hỏi lại qua cleanupStatusAction). */
async function loadCleanupStatus() {
  const [messages, unkept] = await Promise.all([db.zaloMessage.count(), unkeptStats()]);
  return { messages, unkept, purge: purgeState() };
}

const SECTIONS = [
  { key: "chuc-nang", label: "Bật / tắt chức năng" },
  { key: "tro-ly", label: "Trợ lý AI" },
  { key: "gui-anh", label: "Gửi ảnh vào nhóm" },
  { key: "lenh", label: "Ghép nối và lệnh gõ" },
  { key: "cham-soc", label: "Chăm sóc nhóm" },
  { key: "canh-bao", label: "Cảnh báo quản lý" },
  { key: "don-dep", label: "Dọn dữ liệu" },
] as const;
type SectionKey = (typeof SECTIONS)[number]["key"];

/**
 * Kết nối > Zalo > Cài đặt chung (chỉ quản lý, D150): những cài đặt áp dụng cho MỌI bot của xưởng. Công tắc tổng luôn ở đầu
 * trang; bên dưới mỗi lần chỉ hiện một mục (chọn bằng ?muc=) để trang không dài lê thê. Cài đặt của riêng từng bot (tên, vai
 * trò, nhóm) nằm ở trang của bot đó.
 */
export default async function ZaloSettingsPage({ searchParams }: { searchParams: Promise<{ muc?: string }> }) {
  await requireAdmin();
  const { muc } = await searchParams;
  const section: SectionKey = SECTIONS.find((s) => s.key === muc)?.key ?? "chuc-nang";
  const [settings, configured] = await Promise.all([getZaloSettings(), isZaloConfigured()]);

  return (
    <div className="flex flex-col gap-6">
      <MasterSwitchInline enabled={settings.enabled} tokenSet={configured} />

      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Các mục cài đặt chung" className="flex gap-1 overflow-x-auto lg:flex-col">
          {SECTIONS.map((s) => (
            <Link
              key={s.key}
              href={`/admin/connections/zalo/settings?muc=${s.key}`}
              aria-current={s.key === section ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors",
                s.key === section ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {s.label}
            </Link>
          ))}
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          {section === "chuc-nang" && (
            <FeatureBoard groups={FEATURES} initial={Object.fromEntries(FEATURES.flatMap((g) => g.items.map((i) => [i.key, settings[i.key]])))} masterOn={settings.enabled} />
          )}
          {section === "tro-ly" && (
            <BotSettings
              initial={settings}
              tokenSet={configured}
              ai={{ keyReady: await anthropicReady(), trouble: aiTrouble() }}
              abilities={IMAGE_MANIFEST.map((t) => ({ name: t.name, title: t.title, group: t._meta.nhom, cost: t._meta.ton_luot }))}
            />
          )}
          {section === "gui-anh" && <GroupsSettings initial={settings} tokenSet={configured} />}
          {section === "lenh" && <StaffSettings initial={settings} />}
          {section === "cham-soc" && <CareSettings initial={settings} tokenSet={configured} />}
          {section === "canh-bao" && <AlertSettings initial={settings} tokenSet={configured} overview={await loadAlertOverview()} />}
          {section === "don-dep" && <CleanupCard initial={await loadCleanupStatus()} />}
        </div>
      </div>
    </div>
  );
}
