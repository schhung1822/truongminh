import "server-only";
import { db } from "@/lib/db";

/**
 * Model chat dự phòng (D167), do quản trị viên điền ở Kết nối > Zalo > Cài đặt chung > Model AI (khóa "zalo.chatFallbackModel"
 * trong bảng settings). Trống = không có. Đọc thẳng bảng settings (không qua lib/zalo/settings.ts) để lớp gọi AI không kéo theo
 * cả module Zalo; nhớ 30 giây để mỗi lượt chat không phải hỏi CSDL.
 */
const KEY = "zalo.chatFallbackModel";
const TTL_MS = 30_000;

let cached: { at: number; value: string | null } | null = null;

export async function readFallbackModel(now = Date.now()): Promise<string | null> {
  if (cached && now - cached.at < TTL_MS) return cached.value;
  const row = await db.setting.findUnique({ where: { key: KEY } }).catch(() => null);
  const raw = typeof row?.value === "string" ? row.value.trim() : "";
  cached = { at: now, value: raw || null };
  return cached.value;
}
