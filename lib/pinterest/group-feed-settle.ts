import "server-only";
import { db } from "@/lib/db";
import { feedOutcome, type FeedTaskState } from "./group-feed-plan";

/** Số ảnh đã giao việc vẽ lại cho "mẫu mới" trong 24 giờ qua (mỗi việc một ảnh): tính hạn mức ngày và hiện ở trang quản trị. */
export function feedImagesLast24h(): Promise<number> {
  return db.zaloBotTask.count({ where: { feedId: { not: null }, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
}

/**
 * Chốt kết quả một dòng "mẫu mới của nhóm" (D172) từ các việc của bot sinh ra từ nó: còn việc chạy hoặc đang gửi thì chưa chốt; xong hết
 * thì SENT (có ít nhất một việc gửi được ảnh) hoặc FAILED. Tách riêng khỏi group-feed.ts vì agent/tasks.ts (bên giao ảnh) gọi hàm này
 * mà group-feed.ts lại gọi tasks.ts (bên theo dõi việc): để hai file không phải nhập lẫn nhau. Không bao giờ ném lỗi.
 */
export async function settleFeed(feedId: string, fallbackError?: string | null): Promise<void> {
  try {
    const tasks = await db.zaloBotTask.findMany({ where: { feedId }, select: { status: true, error: true } });
    const outcome = feedOutcome(tasks.map((t) => t.status as FeedTaskState));
    if (outcome === "OPEN") return;
    const lastError = fallbackError ?? [...tasks].reverse().find((t) => t.error)?.error ?? null;
    // chỉ chốt dòng đang chạy: dòng đã đóng (quá hạn, nhóm bị tắt) không bị ghi đè
    await db.pinterestGroupDelivery.updateMany({
      where: { id: feedId, status: "RUNNING" },
      data: outcome === "SENT" ? { status: "SENT", error: null, finishedAt: new Date() } : { status: "FAILED", error: (lastError ?? "Không gửi được ảnh nào vào nhóm.").slice(0, 500), finishedAt: new Date() },
    });
  } catch (e) {
    console.error("Mẫu mới của nhóm: không chốt được kết quả:", e instanceof Error ? e.message : e);
  }
}
