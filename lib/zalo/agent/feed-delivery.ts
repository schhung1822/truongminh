import "server-only";
import { db } from "@/lib/db";
import { feedSkipReason } from "@/lib/pinterest/group-feed-plan";
import { settleFeed } from "@/lib/pinterest/group-feed-settle";
import type { ZaloSettings } from "../settings";
import { logIssue } from "./issues";
import { deliverPhotos, type DeliveryDeps } from "./photo-delivery";

/**
 * Giao ảnh của MỘT việc sinh ra từ "mẫu mới" (D172, lib/pinterest/group-feed.ts): ảnh logo của khách vẽ lại theo pin mới đi vào nhóm.
 * Khác việc do nhân viên giao ở ba điểm, vì người đọc nhóm là KHÁCH: (1) câu mở đầu ("Bên em có mẫu mới bên mình tham khảo xem ạ") đi đúng một lần
 * cho mỗi dòng (từ D192 mỗi dòng chỉ có một việc; từ D193 việc đó có thể ra nhiều ảnh, gửi chung một album; các dòng cũ có thể có nhiều việc); (2) không tag ai, không kèm link web; (3) mọi lỗi chỉ ghi vào nhật ký sự cố của
 * trợ lý, không nói gì vào nhóm. Nhóm bị tắt nhận mẫu trong lúc ảnh đang vẽ thì không gửi.
 * Đồ bên ngoài (gửi tin, bộ gửi ảnh, đọc ảnh, hàng đợi) nhận từ ngoài nên kiểm thử được; tasks.ts nối với đồ thật.
 */

export type FeedImage = { id: string; finalPath: string | null };

export type FeedTask = {
  id: string;
  chatId: string;
  feedId: string;
  brandName: string;
  /** số ảnh của bộ vẽ không ra (lỗi hoặc quá lâu): các ảnh còn lại vẫn gửi */
  missing?: number;
};

export type FeedDeliveryDeps = {
  /** gửi tin chữ vào cuộc chat; trả false nếu không gửi được */
  say: (chatId: string, text: string) => Promise<boolean>;
  /** bộ gửi của cuộc chat; null = tài khoản chưa kết nối */
  getClient: (chatId: string) => Promise<DeliveryDeps["client"] | null>;
  settings: () => Promise<Pick<ZaloSettings, "enabled" | "groupFeedText" | "sendGapMs">>;
  /** đọc ảnh đã tạo và đổi sang JPEG */
  loadJpeg: (path: string) => Promise<Buffer>;
  gate: DeliveryDeps["gate"];
  sleep: DeliveryDeps["sleep"];
  retryDelaysMs: number[];
  stopCodes: Set<number>;
};

type Finish = (status: "DONE" | "FAILED", summary: string | null, error: string | null) => Promise<unknown>;

export async function deliverFeed(task: FeedTask, rows: FeedImage[], finish: Finish, deps: FeedDeliveryDeps): Promise<void> {
  const contact = await db.zaloContact.findUnique({
    where: { chatId: task.chatId },
    select: { displayName: true, chatType: true, accountId: true, agentMode: true, sampleFeed: true, customerId: true },
  });
  const end = async (status: "DONE" | "FAILED", summary: string | null, error: string | null, report?: string) => {
    await finish(status, summary, error);
    if (report) await logIssue({ kind: "TASK_FAILED", chatId: task.chatId, isGroup: true, chatName: contact?.displayName ?? null, staffName: null, detail: report });
    await settleFeed(task.feedId, error);
  };

  if (rows.length === 0) return end("FAILED", null, "Không ra ảnh nào.", `Mẫu mới của ${task.brandName} không ra ảnh nào nên chưa gửi vào nhóm.`);
  const why = feedSkipReason(contact);
  if (why) return end("FAILED", null, `Chưa gửi vì: ${why}`);
  const settings = await deps.settings();
  if (!settings.enabled) return end("FAILED", null, "Zalo đang tắt nên chưa gửi.");
  const client = await deps.getClient(task.chatId);
  if (!client) return end("FAILED", null, "Tài khoản Zalo của nhóm chưa kết nối.", `Mẫu mới của ${task.brandName} vẽ xong nhưng tài khoản Zalo của nhóm chưa kết nối nên chưa gửi được.`);

  // câu mở đầu đi một lần cho mỗi dòng (nhiều thương hiệu = nhiều việc, việc nào xong trước nói câu này)
  const first = await db.pinterestGroupDelivery.updateMany({ where: { id: task.feedId, introSentAt: null }, data: { introSentAt: new Date() } });
  if (first.count === 1) await deps.say(task.chatId, settings.groupFeedText);

  const r = await deliverPhotos(
    rows.map((img) => ({ id: img.id, load: () => deps.loadJpeg(img.finalPath!) })),
    { client, chatId: task.chatId, gate: deps.gate, sleep: deps.sleep, gapMs: settings.sendGapMs, retryDelaysMs: deps.retryDelaysMs, stopCodes: deps.stopCodes },
  );
  const total = rows.length + (task.missing ?? 0);
  const short = r.sent < total;
  const shortWhy = r.sent < rows.length ? (r.lastError ?? "không rõ lý do") : `${task.missing} ảnh vẽ không ra`;
  await end(
    r.sent > 0 ? "DONE" : "FAILED",
    `Gửi ${r.sent}/${total} ảnh`,
    short ? shortWhy : null,
    short ? `Mẫu mới của ${task.brandName}: chỉ gửi được ${r.sent}/${total} ảnh vào nhóm (${shortWhy}).` : undefined,
  );
}
