import "server-only";
import { SIZED_MODEL } from "@/lib/jobs/snapshot";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { dayKey, zonedStartOfDay } from "@/lib/time";

/**
 * Số lượt tạo ảnh HÔM NAY của một nhóm do người chưa ghép nối ra lệnh (D199): đếm ảnh của các phiên sinh ra từ việc mang cờ
 * `askerGuest` trong nhóm đó. Ảnh lỗi không tính, giống cách đếm hạn mức ngày của tài khoản (D119).
 */
export async function guestImagesToday(chatId: string, now = new Date()): Promise<number> {
  const tz = getEnv().APP_TIMEZONE;
  const since = zonedStartOfDay(dayKey(now, tz), tz) ?? new Date(now.getTime() - 24 * 3600_000);
  return db.generatedImage.count({
    // ảnh đúng cỡ kiểu cũ (máy chủ tự ghép, trước D227) không tốn lượt nên không đếm
    where: { status: { not: "FAILED" }, model: { not: SIZED_MODEL }, session: { zaloBotTasks: { some: { chatId, askerGuest: true, createdAt: { gte: since } } } } },
  });
}
