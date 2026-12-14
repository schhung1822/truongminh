"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { syncPinterestAccount, watchBoard } from "@/lib/pinterest/sync";

export type PinterestActionResult = { error?: string; ok?: string };

export async function syncPinterestAction(): Promise<PinterestActionResult> {
  await requireAdmin();
  const account = await db.pinterestAccount.findFirst({ select: { id: true } });
  if (!account) return { error: "Chưa kết nối tài khoản Pinterest nào." };
  try {
    const r = await syncPinterestAccount(account.id);
    revalidatePath("/admin/connections", "layout");
    return { ok: `Đã đồng bộ ${r.boards} board, ${r.pins} pin.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Đồng bộ thất bại." };
  }
}

/**
 * Ngắt kết nối: xóa tài khoản + board + pin đã đồng bộ (CASCADE). Ảnh thiết kế đã tạo xong trước đó không bị ảnh hưởng
 * (ảnh đã lưu rồi); phiên đang chờ tạo mà có chọn ảnh phong cách sẽ tự bỏ qua ảnh đó, vẫn ra ảnh bình thường.
 */
export async function disconnectPinterestAction(): Promise<PinterestActionResult> {
  const admin = await requireAdmin();
  const account = await db.pinterestAccount.findFirst({ select: { id: true, username: true } });
  if (!account) return { error: "Chưa kết nối tài khoản Pinterest nào." };
  await db.pinterestAccount.delete({ where: { id: account.id } });
  await logActivity({ actor: admin, action: "PINTEREST_DISCONNECT", target: `@${account.username}` });
  revalidatePath("/admin/connections", "layout");
  return { ok: "Đã ngắt kết nối Pinterest." };
}

/**
 * Gắn board với một "technique" (MaterialOption loại TECHNIQUE) mà board đó đại diện, để picker ảnh phong cách
 * khi thiết kế tự gợi ý đúng board theo công nghệ chất liệu khách đã chọn. value rỗng = bỏ liên kết.
 */
export async function setBoardTechniqueHintAction(boardId: string, value: string): Promise<PinterestActionResult> {
  await requireAdmin();
  const board = await db.pinterestBoard.findUnique({ where: { id: boardId }, select: { id: true } });
  if (!board) return { error: "Không tìm thấy board." };
  const clean = value.trim();
  if (clean) {
    const option = await db.materialOption.findFirst({ where: { type: "TECHNIQUE", value: clean }, select: { id: true } });
    if (!option) return { error: "Không tìm thấy công nghệ này." };
  }
  await db.pinterestBoard.update({ where: { id: boardId }, data: { techniqueHint: clean || null } });
  revalidatePath("/admin/connections", "layout");
  return { ok: "Đã cập nhật gợi ý board." };
}

/**
 * Bật/tắt "gửi pin mới vào nhóm Zalo" cho một board (docs/DECISIONS.md D127). Lúc bật, hệ thống tải đủ pin hiện có của
 * board trước (không gửi), nên chỉ pin lưu SAU lúc bật mới được bot gửi vào nhóm.
 */
export async function setBoardZaloFeedAction(boardId: string, on: boolean): Promise<PinterestActionResult> {
  await requireAdmin();
  const board = await db.pinterestBoard.findUnique({ where: { id: boardId }, select: { id: true, name: true } });
  if (!board) return { error: "Không tìm thấy board." };
  if (on) {
    try {
      await watchBoard(board.id);
    } catch (e) {
      return { error: `Chưa bật được vì không tải được pin của board: ${e instanceof Error ? e.message : "lỗi không xác định"}` };
    }
  } else {
    await db.pinterestBoard.update({ where: { id: board.id }, data: { zaloFeed: false } });
  }
  revalidatePath("/admin/connections", "layout");
  return { ok: on ? `Đã bật. Pin lưu vào "${board.name}" từ bây giờ sẽ được bot gửi vào các nhóm Zalo nhận mẫu.` : `Đã tắt gửi pin mới của "${board.name}".` };
}

/**
 * Bật/tắt "Làm lại logo của khách theo mẫu mới" cho một board (docs/DECISIONS.md D172). Cũng như gửi pin mới vào Zalo: lúc bật, hệ thống
 * tải đủ pin hiện có của board trước (không làm gì với chúng), nên chỉ pin lưu SAU lúc bật mới được AI vẽ lại logo của khách.
 */
export async function setBoardGroupFeedAction(boardId: string, on: boolean): Promise<PinterestActionResult> {
  const admin = await requireAdmin();
  const board = await db.pinterestBoard.findUnique({ where: { id: boardId }, select: { id: true, name: true } });
  if (!board) return { error: "Không tìm thấy board." };
  if (on) {
    try {
      await watchBoard(board.id, "groupFeed");
    } catch (e) {
      return { error: `Chưa bật được vì không tải được pin của board: ${e instanceof Error ? e.message : "lỗi không xác định"}` };
    }
  } else {
    await db.pinterestBoard.update({ where: { id: board.id }, data: { groupFeed: false } });
  }
  await logActivity({ actor: admin, action: "PINTEREST_BOARD_SETTINGS", target: board.name, detail: on ? "Bật làm lại logo của khách theo mẫu mới" : "Tắt làm lại logo của khách theo mẫu mới" });
  revalidatePath("/admin/connections", "layout");
  return {
    ok: on
      ? `Đã bật. Pin lưu vào "${board.name}" từ bây giờ sẽ được AI vẽ lại các logo trong thư mục khách của những nhóm Zalo đang nhận mẫu, rồi gửi vào nhóm (tốn lượt tạo ảnh).`
      : `Đã tắt làm lại logo theo mẫu mới của "${board.name}".`,
  };
}

/**
 * Bật/tắt "Đồng bộ tự động": tắt thì máy chủ không tự gọi Pinterest nữa (cron và vòng theo dõi pin mới gửi Zalo đều bỏ qua),
 * nút "Đồng bộ ngay" vẫn dùng được. Bật lại thì xóa mốc "lần xem gần nhất" của các board đang gửi Zalo, để lần hỏi kế tiếp
 * chỉ nhập pin: pin lưu trong lúc tắt không bị dội cả loạt vào nhóm.
 */
export async function setPinterestAutoSyncAction(on: boolean): Promise<PinterestActionResult> {
  const admin = await requireAdmin();
  const account = await db.pinterestAccount.findFirst({ select: { id: true, username: true } });
  if (!account) return { error: "Chưa kết nối tài khoản Pinterest nào." };
  await db.$transaction([
    db.pinterestAccount.update({ where: { id: account.id }, data: { autoSync: on } }),
    ...(on ? [db.pinterestBoard.updateMany({ where: { accountId: account.id, OR: [{ zaloFeed: true }, { groupFeed: true }] }, data: { feedCheckedAt: null } })] : []),
  ]);
  await logActivity({ actor: admin, action: "PINTEREST_AUTO_SYNC", target: `@${account.username}`, detail: on ? "Bật" : "Tắt" });
  revalidatePath("/admin/connections", "layout");
  return { ok: on ? "Đã bật đồng bộ tự động." : "Đã tắt đồng bộ tự động. Muốn lấy pin mới thì bấm \"Đồng bộ ngay\"." };
}

const BOARD_FLAGS = {
  isHidden: { on: "Đã ẩn board", off: "Đã hiện lại board" },
  useForDesign: { on: "Board được dùng khi tạo ảnh", off: "Board không còn dùng khi tạo ảnh" },
  useForCare: { on: "Board được dùng cho kịch bản Zalo", off: "Board không còn dùng cho kịch bản Zalo" },
} as const;
export type BoardFlag = keyof typeof BOARD_FLAGS;

/**
 * Đổi một cờ của board: ẩn/hiện (isHidden), dùng khi tạo ảnh (useForDesign), dùng cho kịch bản chăm sóc nhóm Zalo (useForCare).
 * Board bị ẩn thì không tải pin, không hiện ở thư viện, không dùng cho việc gì; lúc ẩn cũng xóa mốc theo dõi để khi hiện lại,
 * pin lưu trong lúc ẩn không bị gửi vào nhóm Zalo.
 */
export async function setBoardFlagAction(boardId: string, flag: BoardFlag, value: boolean): Promise<PinterestActionResult> {
  const admin = await requireAdmin();
  if (!Object.hasOwn(BOARD_FLAGS, flag)) return { error: "Thiết lập không hợp lệ." };
  const board = await db.pinterestBoard.findUnique({ where: { id: boardId }, select: { id: true, name: true } });
  if (!board) return { error: "Không tìm thấy board." };
  await db.pinterestBoard.update({
    where: { id: board.id },
    data: { [flag]: value, ...(flag === "isHidden" && value ? { feedCheckedAt: null } : {}) },
  });
  const text = BOARD_FLAGS[flag][value ? "on" : "off"];
  await logActivity({ actor: admin, action: "PINTEREST_BOARD_SETTINGS", target: board.name, detail: text });
  revalidatePath("/admin/connections", "layout");
  revalidatePath("/pinterest");
  return { ok: `${text} "${board.name}".${flag === "isHidden" && !value ? ' Bấm "Đồng bộ ngay" để tải pin mới nhất của board.' : ""}` };
}
