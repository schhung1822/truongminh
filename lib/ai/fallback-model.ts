import "server-only";
import { db } from "@/lib/db";

/**
 * Model chat dự phòng (D167), do quản trị viên điền ở Kết nối > Zalo > Cài đặt chung > Model AI (khóa "zalo.chatFallbackModel"
 * trong bảng settings). Trống = không có. Đọc thẳng bảng settings (không qua lib/zalo/settings.ts) để lớp gọi AI không kéo theo
 * cả module Zalo; nhớ 30 giây để mỗi lượt chat không phải hỏi CSDL. Bộ nhớ đó gắn vào globalThis (trang quản trị và phần nghe
 * Zalo là hai nhóm mã riêng của Next), nên lưu cài đặt xong gọi forgetFallbackModel() là lượt chat kế tiếp dùng model mới ngay:
 * cần cho nút "Đổi chỗ chính và dự phòng" khi một bên hết hạn mức (D207).
 */
const KEY = "zalo.chatFallbackModel";
const TTL_MS = 30_000;

type Cache = { at: number; value: string | null };
const g = globalThis as unknown as { __truongminhFallbackModel?: Cache | null };

/** Bỏ kết quả đang nhớ (sau khi lưu cài đặt Zalo). */
export function forgetFallbackModel(): void {
  g.__truongminhFallbackModel = null;
}

export async function readFallbackModel(now = Date.now()): Promise<string | null> {
  const hit = g.__truongminhFallbackModel;
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const row = await db.setting.findUnique({ where: { key: KEY } }).catch(() => null);
  const raw = typeof row?.value === "string" ? row.value.trim() : "";
  g.__truongminhFallbackModel = { at: now, value: raw || null };
  return raw || null;
}
