import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { isZaloConfigured } from "@/lib/zalo";
import { getZaloSettings } from "@/lib/zalo/settings";
import { MasterOffNotice } from "../../../zalo/settings-kit";
import { GroupsBoard, type BotOption } from "../../../zalo/zalo-board";

export const metadata: Metadata = { title: "Zalo: nhóm" };

/**
 * Kết nối > Zalo > Nhóm (chỉ quản lý): mọi nhóm của mọi bot ở một bảng, để đổi bot cho nhóm hoặc bật nhận mẫu Pinterest hàng
 * loạt. Chủ bot quản lý nhóm của bot mình ở trang riêng của bot đó.
 */

export default async function ZaloGroupsPage() {
  await requireAdmin();
  const env = getEnv();
  const [settings, configured, bots, groups] = await Promise.all([
    getZaloSettings(),
    isZaloConfigured(),
    db.zaloBot.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, isActive: true, owner: { select: { name: true } } } }),
    // chỉ nhóm của bot: nhóm Zalo cá nhân quản lý ở trang Zalo cá nhân (D180)
    db.zaloGroup.findMany({ where: { contactId: null }, orderBy: { createdAt: "asc" } }),
  ]);
  const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" });
  // Lựa chọn bot cho từng nhóm: dòng đầu (rỗng) là bot trong .env, hoặc "tự chọn" khi .env không có token.
  const botOptions: BotOption[] = [
    { value: "", label: env.ZALO_BOT_TOKEN ? "Bot trong file .env" : "Tự chọn (bot kết nối sớm nhất)" },
    ...bots.map((b) => ({ value: b.id, label: `${b.name}${b.owner ? ` · ${b.owner.name}` : ""}${b.isActive ? "" : " (đang tắt)"}` })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={settings.enabled} tokenSet={configured} />

      <Card>
        <CardHeader>
          <CardTitle>Nhóm Zalo của mọi bot</CardTitle>
          <CardDescription>
            Nhóm hiện ở đây khi bot nhận được tin từ nhóm (có người trả lời tin của bot hoặc gõ @tên bot, cần bật webhook), hoặc khi bạn
            thêm bằng tay. Đặt tên nhóm ở đây để bot lấy làm tên khách khi nhân viên tag bot ra lệnh. Ảnh mẫu chỉ vào nhóm khi nhân viên tag bot giao việc hoặc khi gửi tay từ Hộp thư.
            Bật cột &quot;Nhận mẫu Pinterest&quot; cho nhóm nào thì nhóm đó nhận ảnh mới lưu vào các board Pinterest đang theo dõi.
            Bật &quot;Nhóm nội bộ&quot; cho nhóm chỉ có nhân viên: ở đó bot trả lời đầy đủ như chat riêng (liệt kê khách gần giống tên, báo giá kèm chi tiết) và không lấy tên nhóm làm tên khách.
            {botOptions.length > 1 && " Khi có nhiều bot, cột Bot cho biết tin vào nhóm đi qua bot nào: nhóm tự nhận đã gắn sẵn đúng bot, nhóm thêm tay thì chọn bot đang ở trong nhóm."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GroupsBoard
            tokenSet={configured}
            bots={botOptions}
            groups={groups.map((g) => ({
              id: g.id,
              chatId: g.chatId,
              name: g.name,
              isActive: g.isActive,
              lastSeen: g.lastSeenAt ? fmt.format(g.lastSeenAt) : null,
              botId: g.botId ?? "",
              pinFeed: g.pinFeed,
              isInternal: g.isInternal,
            }))}
          />
        </CardContent>
      </Card>

    </div>
  );
}
