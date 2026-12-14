import "server-only";
import type { API, GroupEvent } from "zca-js";
import { GroupEventType } from "zca-js";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { personalChatId } from "./classify";
import { FOLDER_NAME_MAX, folderNameOf, isPlaceholderGroupName, sameFolderName } from "./folder-name";

/**
 * THƯ MỤC KHÁCH của nhóm Zalo (D171). Nhóm của tài khoản Zalo cá nhân được bật cho trợ lý thì có một khách hàng mang đúng tên
 * nhóm (cột zalo_contacts.customerId); mọi lệnh trong nhóm chỉ làm trong thư mục đó. Nhóm đổi tên thì tên thư mục đổi theo.
 *
 * Tên nhóm được cập nhật theo hai đường, cái nào tới trước thì dùng: sự kiện nhóm của Zalo (group_event, cấu trúc suy ra từ
 * mã thư viện, chưa thấy tin thật), và đối chiếu lại với Zalo mỗi vài giờ khi nhóm có tin (không phụ thuộc cấu trúc sự kiện).
 */

export type GroupFolder = { customerId: string; name: string; created: boolean };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/**
 * Bảo đảm nhóm có thư mục khách; trả về thư mục, hoặc null nếu chưa lập được (không phải nhóm của tài khoản cá nhân, hoặc nhóm chưa có
 * tên thật). Đã có thì dùng lại. Chưa có thì tìm khách có sẵn mang đúng tên nhóm (chỉ nhận khi có ĐÚNG MỘT, tránh nhận nhầm); không
 * có thì tạo khách mới, người phụ trách là `actor` (quản trị viên bật nhóm, hoặc nhân viên ra lệnh đầu tiên).
 */
export async function ensureGroupFolder(contactId: string, actor: { id: string }): Promise<GroupFolder | null> {
  const c = await db.zaloContact.findUnique({
    where: { id: contactId },
    select: { id: true, chatType: true, accountId: true, displayName: true, customer: { select: { id: true, name: true } } },
  });
  if (!c || c.chatType !== "GROUP" || !c.accountId) return null;
  if (c.customer) return { customerId: c.customer.id, name: c.customer.name, created: false };
  const name = folderNameOf(c.displayName);
  if (!name) return null;

  // tìm sẵn theo tên (CSDL so sánh không phân biệt hoa thường và dấu, nên lọc lại cho đúng từng chữ)
  const same = (await db.customer.findMany({ where: { name }, select: { id: true, name: true }, take: 20 })).filter((x) => sameFolderName(x.name, name));
  let customer: { id: string; name: string };
  let created = false;
  if (same.length === 1) customer = same[0];
  else {
    customer = await db.customer.create({ data: { name, ownerId: actor.id, createdById: actor.id }, select: { id: true, name: true } });
    created = true;
  }

  // gắn nhóm vào thư mục, chỉ khi nhóm vẫn chưa có thư mục (hai lệnh chạy cùng lúc thì một bên thắng, bên kia dọn phần mình tạo thừa)
  const linked = await db.zaloContact.updateMany({ where: { id: contactId, customerId: null }, data: { customerId: customer.id } });
  if (linked.count === 0) {
    if (created) await db.customer.delete({ where: { id: customer.id } }).catch(() => {});
    const now = await db.zaloContact.findUnique({ where: { id: contactId }, select: { customer: { select: { id: true, name: true } } } });
    return now?.customer ? { customerId: now.customer.id, name: now.customer.name, created: false } : null;
  }
  return { customerId: customer.id, name: customer.name, created };
}

/**
 * Nhóm đã được đặt tên `rawName`: ghi lại tên của hội thoại và, nếu tên THẬT SỰ đổi so với lần trước, đổi tên thư mục theo.
 * Thư mục chỉ đổi theo khi nhóm đổi tên (không đè lại mỗi lần đối chiếu), để tên người bán sửa tay trên web không bị trả về liên tục.
 */
export async function syncGroupName(contactId: string, rawName: string): Promise<{ changed: boolean; folderRenamed: boolean }> {
  const clean = rawName.replace(/\s+/g, " ").trim().slice(0, FOLDER_NAME_MAX);
  const c = await db.zaloContact.findUnique({ where: { id: contactId }, select: { displayName: true, customerId: true, customer: { select: { name: true } } } });
  if (!c) return { changed: false, folderRenamed: false };
  if (!clean || isPlaceholderGroupName(clean)) {
    await db.zaloContact.update({ where: { id: contactId }, data: { nameCheckedAt: new Date() } });
    return { changed: false, folderRenamed: false };
  }
  const changed = c.displayName !== clean;
  await db.zaloContact.update({ where: { id: contactId }, data: { nameCheckedAt: new Date(), ...(changed ? { displayName: clean } : {}) } });
  let folderRenamed = false;
  const folderName = folderNameOf(clean);
  // tên cũ là tên tạm thì đây là lần có tên thật đầu tiên, thư mục (nếu có) cũng lấy theo
  if (changed && c.customerId && folderName && c.customer && c.customer.name !== folderName) {
    await db.customer.update({ where: { id: c.customerId }, data: { name: folderName } });
    folderRenamed = true;
  }
  return { changed, folderRenamed };
}

const NAME_CHECK_MS = 6 * 3600_000;
const NAME_CHECK_PLACEHOLDER_MS = 10 * 60_000;

/** Tra tên nhóm hiện tại trên Zalo; null nếu không tra được. */
async function fetchGroupName(api: Pick<API, "getGroupInfo">, threadId: string): Promise<string | null> {
  try {
    const name = (await api.getGroupInfo(threadId)).gridInfoMap?.[threadId]?.name;
    return typeof name === "string" && name.trim() ? name : null;
  } catch {
    return null;
  }
}

/**
 * Nhóm vừa có tin: nếu lần đối chiếu tên gần nhất đã lâu (hoặc tên đang là tên tạm) thì tra lại tên trên Zalo. Không bao giờ ném lỗi
 * (chỉ là chuyện đồng bộ tên, không được làm hỏng việc lưu tin).
 */
export async function refreshGroupNameIfStale(
  api: Pick<API, "getGroupInfo">,
  c: { id: string; chatType: string; threadId: string | null; displayName: string; nameCheckedAt: Date | null },
  now = Date.now(),
): Promise<void> {
  try {
    if (c.chatType !== "GROUP" || !c.threadId) return;
    const wait = isPlaceholderGroupName(c.displayName) ? NAME_CHECK_PLACEHOLDER_MS : NAME_CHECK_MS;
    if (c.nameCheckedAt && now - c.nameCheckedAt.getTime() < wait) return;
    const name = await fetchGroupName(api, c.threadId);
    if (name) await syncGroupName(c.id, name);
    else await db.zaloContact.update({ where: { id: c.id }, data: { nameCheckedAt: new Date(now) } }); // không tra được: thử lại sau, không dồn dập
  } catch (e) {
    console.error("Zalo cá nhân: không đồng bộ được tên nhóm:", errText(e));
  }
}

/**
 * Sự kiện nhóm của Zalo (thêm người, đổi tên, đổi ảnh...): nhóm đã có trong hệ thống mà sự kiện mang tên nhóm thì đồng bộ tên;
 * tài khoản vừa được thêm vào một nhóm chưa có thì ghi nhóm vào danh sách (quản trị viên thấy ngay để bật trợ lý). Không ném lỗi.
 */
export async function handleGroupEvent(accountId: string, api: Pick<API, "getOwnId">, ev: GroupEvent): Promise<void> {
  try {
    const threadId = String(ev.threadId ?? "");
    if (!threadId) return;
    const data = ev.data as { groupName?: unknown; avt?: unknown; updateMembers?: { id?: unknown }[] };
    const name = typeof data.groupName === "string" ? data.groupName.replace(/\s+/g, " ").trim() : "";
    if (!name) return;
    const chatId = personalChatId(accountId, threadId);
    const existing = await db.zaloContact.findUnique({ where: { chatId }, select: { id: true } });
    if (existing) {
      await syncGroupName(existing.id, name);
      return;
    }
    // chưa có nhóm này: chỉ ghi khi chính tài khoản này vừa được thêm vào
    if (ev.type !== GroupEventType.JOIN || isPlaceholderGroupName(name)) return;
    const own = String(api.getOwnId());
    if (!Array.isArray(data.updateMembers) || !data.updateMembers.some((m) => String(m?.id) === own)) return;
    await db.zaloContact
      .create({
        data: { chatId, chatType: "GROUP", displayName: name.slice(0, FOLDER_NAME_MAX), accountId, threadId, avatarUrl: typeof data.avt === "string" && data.avt ? data.avt.slice(0, 500) : null, nameCheckedAt: new Date() },
      })
      .catch((e) => {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e; // trùng = đã có (tin đến cùng lúc)
      });
  } catch (e) {
    console.error(`Zalo cá nhân ${accountId}: lỗi xử lý sự kiện nhóm:`, errText(e));
  }
}
