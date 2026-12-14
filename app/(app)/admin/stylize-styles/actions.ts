"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { learnStylesFromBoard, type LearnResult } from "@/lib/jobs/stylize-learn";
import { addSeedStyles } from "@/lib/jobs/stylize-seed";

export type GuResult = { error?: string; ok?: string };

function refresh() {
  revalidatePath("/admin/stylize-styles");
}

/** Cho AI xem vài ảnh tiếp theo của một bảng. `avoid` = ảnh vừa xem hỏng trong lượt bấm này. */
export async function learnStylesAction(boardId: string, avoid: string[]): Promise<LearnResult> {
  await requireAdmin();
  const skip = Array.isArray(avoid) ? avoid.filter((v): v is string => typeof v === "string").slice(0, 100) : [];
  const result = await learnStylesFromBoard(String(boardId), skip);
  refresh();
  return result;
}

export async function setGuActiveAction(id: string, isActive: boolean): Promise<GuResult> {
  await requireAdmin();
  const { count } = await db.stylizeStyle.updateMany({ where: { id: String(id), usable: true }, data: { isActive: isActive === true } });
  if (count === 0) return { error: "Không tìm thấy gu này." };
  refresh();
  return { ok: isActive ? "Đã bật gu." : "Đã tắt gu." };
}

/** Bỏ hẳn một gu. Giữ lại dòng (đánh dấu không dùng) để lần học sau không học lại đúng ảnh đó. */
export async function removeGuAction(id: string): Promise<GuResult> {
  await requireAdmin();
  const { count } = await db.stylizeStyle.updateMany({ where: { id: String(id), usable: true }, data: { usable: false, isActive: false } });
  if (count === 0) return { error: "Không tìm thấy gu này." };
  refresh();
  return { ok: "Đã bỏ gu." };
}

/** Thêm các gu dựng sẵn của xưởng còn thiếu (D178). Không tốn credit AI, không đụng gu đã có, đã tắt hay đã bỏ. */
export async function addSeedStylesAction(): Promise<GuResult> {
  await requireAdmin();
  const { added, total } = await addSeedStyles();
  refresh();
  return added > 0 ? { ok: `Đã thêm ${added} gu dựng sẵn (bộ có ${total} gu).` } : { ok: "Đã có đủ gu dựng sẵn, không thêm gì." };
}
