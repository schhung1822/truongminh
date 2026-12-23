import "server-only";
import type { User } from "@/generated/prisma/client";
import type { ZaloBotAccess } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import type { AskerContact } from "../agent/tools";
import { personalChatId } from "./classify";
import { decideCommander, speakerName } from "./commander";

/**
 * Xác định NGƯỜI RA LỆNH của một tin @tag trong nhóm đã bật của tài khoản Zalo cá nhân (D199, quy tắc ở commander.ts).
 * Trả null = không phải lệnh, trợ lý im lặng.
 */

export type Commander = {
  /** mã Zalo thật của người ra lệnh */
  uid: string;
  /** tên đã làm sạch, ghi vào mạch việc chung và dùng để gắn @ khi báo việc xong */
  name: string;
  /** người CHƯA ghép nối: lệnh chạy dưới tài khoản của người phụ trách nhóm, hạn mức tạo ảnh tính riêng cho nhóm */
  guest: boolean;
  /** hội thoại của người ra lệnh; người chưa ghép nối không có dòng thật nên là bản dựng tạm (đủ các cột lệnh dùng tới) */
  staff: AskerContact;
  /** tài khoản web chịu trách nhiệm; null = nhân viên đã ghép nối nhưng chưa gắn tài khoản web (nơi nhận sẽ nhắc cách gắn) */
  user: User | null;
  access: ZaloBotAccess;
};

/**
 * Người phụ trách nhóm: sale phụ trách thư mục khách của nhóm (D171) nếu tài khoản còn hoạt động; nhóm nội bộ, nhóm chưa có thư mục
 * hoặc người phụ trách đã nghỉ thì lấy quản trị viên còn hoạt động lâu năm nhất.
 */
async function responsibleUser(customerId: string | null): Promise<User | null> {
  if (customerId) {
    const owner = (await db.customer.findUnique({ where: { id: customerId }, select: { owner: true } }))?.owner;
    if (owner?.isActive) return owner;
  }
  return db.user.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
}

export async function resolveCommander(input: {
  accountId: string;
  group: { customerId: string | null };
  senderUid: string;
  /** tên hiện trên Zalo của người gửi (nằm ngay trong tin) */
  senderName: string | null | undefined;
  guestAccess: ZaloBotAccess;
}): Promise<Commander | null> {
  const { accountId, senderUid } = input;
  if (!senderUid) return null;
  const [sender, ownAccount] = await Promise.all([
    db.zaloContact.findFirst({ where: { accountId, threadId: senderUid, chatType: "PRIVATE" }, include: { user: true } }),
    // một tài khoản Zalo khác của xưởng (cũng có thể đang chạy trợ lý): hai bên không bao giờ ra lệnh cho nhau
    db.zaloAccount.findFirst({ where: { uid: senderUid }, select: { id: true } }),
  ]);
  const paired = sender?.role === "STAFF" && !!sender.user;
  const mayBeGuest = !paired && !ownAccount && sender?.role !== "BLOCKED" && input.guestAccess !== "NONE";
  const responsible = mayBeGuest ? await responsibleUser(input.group.customerId) : null;
  const decision = decideCommander({
    sender: sender ? { blocked: sender.role === "BLOCKED", staff: sender.role === "STAFF", hasUser: !!sender.user } : null,
    ownAccount: !!ownAccount,
    guestAccess: input.guestAccess,
    hasResponsible: !!responsible,
  });
  if (decision.kind === "ignore") return null;
  if (decision.kind === "staff" && sender) {
    return { uid: senderUid, name: speakerName(input.senderName || sender.displayName), guest: false, staff: sender, user: sender.user, access: sender.user?.zaloBotAccess ?? "NONE" };
  }
  if (!responsible) return null;
  const name = speakerName(input.senderName);
  return {
    uid: senderUid,
    name,
    guest: true,
    staff: { id: `guest:${senderUid}`, chatId: personalChatId(accountId, senderUid), accountId, threadId: senderUid, displayName: name },
    user: responsible,
    access: input.guestAccess,
  };
}
