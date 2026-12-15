import "server-only";
import { db } from "@/lib/db";
import { PERSONAL_POSTS_PER_WEEK } from "./care-personal";

/**
 * Đưa nhóm của tài khoản Zalo cá nhân vào kịch bản chăm sóc (D180): mỗi nhóm đang bật trợ lý "Có khách" có một dòng ở bảng
 * nhóm (zalo_groups.contactId), để dùng chung lịch đăng, đo phản hồi, bài học và trang web với nhóm của bot. Dòng mới chưa
 * bật chăm sóc: người dùng bật từng nhóm. Nhóm bị tắt hoặc đổi sang "Nội bộ" thì dòng tắt theo (bài và số liệu vẫn giữ).
 */
export async function syncPersonalCareGroups(contactId?: string): Promise<void> {
  const [wanted, rows] = await Promise.all([
    db.zaloContact.findMany({
      where: { chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", ...(contactId ? { id: contactId } : {}) },
      select: { id: true, chatId: true, displayName: true },
    }),
    db.zaloGroup.findMany({ where: { contactId: contactId ?? { not: null } }, select: { id: true, contactId: true, name: true, isActive: true } }),
  ]);
  const rowOf = new Map(rows.map((r) => [r.contactId!, r]));
  const wantedIds = new Set(wanted.map((c) => c.id));

  for (const c of wanted) {
    const name = c.displayName.slice(0, 100);
    const row = rowOf.get(c.id);
    if (!row) {
      // upsert theo chatId: hai lượt đồng bộ chạy cùng lúc không tạo trùng
      await db.zaloGroup.upsert({
        where: { chatId: c.chatId },
        create: { chatId: c.chatId, contactId: c.id, name, postsPerWeek: PERSONAL_POSTS_PER_WEEK, requireApproval: true },
        update: { contactId: c.id, name, isActive: true },
      });
    } else if (!row.isActive || row.name !== name) {
      await db.zaloGroup.update({ where: { id: row.id }, data: { isActive: true, name } });
    }
  }

  const off = rows.filter((r) => r.isActive && !wantedIds.has(r.contactId!)).map((r) => r.id);
  if (off.length > 0) await db.zaloGroup.updateMany({ where: { id: { in: off } }, data: { isActive: false } });
}
