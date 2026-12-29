import "server-only";
import { db } from "@/lib/db";
import { compareSessionImages } from "@/lib/jobs/order";
import { albumRowsDue, FEED_READY_MAX_MS, FEED_SENDING_MAX_MS, feedSkipReason, SLOT_OPEN_MS } from "@/lib/pinterest/group-feed-plan";
import type { FeedDeliveryDeps } from "./feed-delivery";
import { logIssue } from "./issues";
import { deliverPhotos } from "./photo-delivery";

/**
 * Gửi "mẫu mới" theo KHUNG GIỜ (D197). Khi có đặt giờ gửi, ảnh logo vẽ lại theo pin mới không vào nhóm ngay: feed-delivery.ts chuyển dòng
 * sang READY rồi dừng. Hàm ở đây chạy mỗi nhịp của vòng theo dõi (group-feed.ts): tới giờ, với TỪNG NHÓM, gom mọi dòng đang chờ thành
 * một lượt gửi gồm đúng một câu mở đầu và một album ảnh (quá 10 ảnh thì Zalo buộc phải chia thành vài album liền nhau). Nhóm đọc là
 * KHÁCH nên giữ nguyên luật của feed-delivery.ts: không tag ai, không báo lỗi vào nhóm, lỗi chỉ ghi vào nhật ký sự cố.
 *
 * Trạng thái của dòng: RUNNING (đang vẽ) → READY (vẽ xong, chờ giờ) → SENDING (đang gửi) → SENT / FAILED / SKIPPED. Bước SENDING để máy
 * chủ tắt giữa lúc gửi thì khi bật lại KHÔNG gửi lần hai vào nhóm khách (không biết đã gửi tới đâu): dòng kẹt ở SENDING được đóng là lỗi.
 * Quy tắc chọn dòng tới lượt ở `albumRowsDue` (group-feed-plan.ts). Đồ bên ngoài nhận qua `deps` nên kiểm thử được; tasks.ts nối đồ thật.
 *
 * DÒNG GỬI NGUYÊN ẢNH PIN (D230, `rawPin`): thư mục khách của nhóm chưa có logo nên không có gì để vẽ lại; dòng không có phiên ảnh hay
 * việc của bot, ảnh của nó chính là ảnh pin, tải từ Pinterest lúc gửi. Nó đi chung album, chung câu mở đầu và chung giờ gửi với các
 * dòng khác của nhóm.
 */

export type AlbumRun = { albums: number; images: number };

const READY_BATCH = 500;
const ROW = { id: true, contactId: true, status: true, queuedAt: true, finishedAt: true } as const;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

export async function sendDueAlbums(deps: FeedDeliveryDeps, opts: { timeZone: string; now?: number }): Promise<AlbumRun> {
  const now = opts.now ?? Date.now();
  const out: AlbumRun = { albums: 0, images: 0 };

  await db.pinterestGroupDelivery.updateMany({
    where: { status: "READY", queuedAt: { lt: new Date(now - FEED_READY_MAX_MS) } },
    data: { status: "FAILED", error: "Ảnh đã sẵn sàng nhưng chờ quá 48 giờ chưa gửi được nên bỏ.", finishedAt: new Date(now) },
  });
  await db.pinterestGroupDelivery.updateMany({
    where: { status: "SENDING", updatedAt: { lt: new Date(now - FEED_SENDING_MAX_MS) } },
    data: { status: "FAILED", error: "Máy chủ khởi động lại lúc đang gửi ảnh vào nhóm nên không gửi lại.", finishedAt: new Date(now) },
  });

  const ready = await db.pinterestGroupDelivery.findMany({ where: { status: "READY" }, orderBy: [{ queuedAt: "asc" }, { id: "asc" }], take: READY_BATCH, select: ROW });
  if (ready.length === 0) return out;
  const settings = await deps.settings();
  if (!settings.enabled) return out;

  const contactIds = [...new Set(ready.map((r) => r.contactId))];
  // dòng còn đang vẽ (để chờ cho đủ album) và dòng vừa gửi (mỗi khung giờ một album cho mỗi nhóm)
  const around = await db.pinterestGroupDelivery.findMany({
    where: { contactId: { in: contactIds }, OR: [{ status: "RUNNING" }, { status: "SENT", finishedAt: { gte: new Date(now - SLOT_OPEN_MS) } }] },
    select: ROW,
  });

  for (const contactId of contactIds) {
    const rows = [...ready, ...around].filter((r) => r.contactId === contactId);
    const due = albumRowsDue(rows, settings.groupFeedSlots, now, opts.timeZone);
    if (due.length === 0) continue;
    try {
      const sent = await sendAlbum(contactId, due, settings, deps);
      if (sent > 0) {
        out.albums++;
        out.images += sent;
      }
    } catch (e) {
      console.error("[group-feed] gửi album theo giờ lỗi:", errText(e));
    }
  }
  return out;
}

type AlbumSettings = Awaited<ReturnType<FeedDeliveryDeps["settings"]>>;

/** Gửi một album cho một nhóm từ các dòng `ids` (đã xếp theo thứ tự pin được lưu). Trả về số ảnh đã vào nhóm. */
async function sendAlbum(contactId: string, ids: string[], settings: AlbumSettings, deps: FeedDeliveryDeps): Promise<number> {
  const contact = await db.zaloContact.findUnique({
    where: { id: contactId },
    select: { chatId: true, displayName: true, chatType: true, accountId: true, agentMode: true, sampleFeed: true, customerId: true },
  });
  const close = (rows: string[], status: "SENT" | "FAILED" | "SKIPPED", error: string | null) =>
    db.pinterestGroupDelivery.updateMany({ where: { id: { in: rows }, status: { in: ["READY", "SENDING"] } }, data: { status, error: error?.slice(0, 500) ?? null, finishedAt: new Date() } });

  // nhóm bị tắt nhận mẫu, đổi chế độ hoặc mất thư mục khách trong lúc ảnh nằm chờ: không gửi
  const why = feedSkipReason(contact);
  if (why || !contact) {
    await close(ids, "SKIPPED", why ?? "Nhóm không còn trong hệ thống.");
    return 0;
  }
  // tài khoản Zalo của nhóm chưa kết nối: để nguyên, nhịp sau thử lại; hết khung giờ thì dồn sang khung kế tiếp
  const client = await deps.getClient(contact.chatId);
  if (!client) return 0;

  // chiếm các dòng (hai nhịp chồng nhau, hoặc máy chủ tắt giữa chừng, không gửi hai lần)
  const claimed = await db.pinterestGroupDelivery.updateMany({ where: { id: { in: ids }, status: "READY" }, data: { status: "SENDING" } });
  if (claimed.count === 0) return 0;

  // Dòng gửi nguyên ảnh pin (D230): tải ảnh pin TRƯỚC khi nói câu mở đầu, để không có chuyện mời xong mà không ảnh nào theo sau.
  // Pin nào không tải được thì đóng riêng dòng đó là lỗi (như lúc vẽ không lấy được ảnh pin), các dòng còn lại vẫn đi.
  const rawRows = await db.pinterestGroupDelivery.findMany({ where: { id: { in: ids }, rawPin: true }, select: { id: true, pin: { select: { pinterestPinId: true, sourceImageUrl: true } } } });
  const pinPhotos = new Map<string, { name: string; jpeg: Buffer }>();
  const lost: string[] = [];
  let lostWhy = "";
  for (const row of rawRows) {
    try {
      pinPhotos.set(row.id, { name: `pin-${row.pin.pinterestPinId}`, jpeg: await deps.loadPin(row.pin.sourceImageUrl) });
    } catch (e) {
      lost.push(row.id);
      lostWhy = errText(e);
    }
  }
  if (lost.length > 0) {
    await close(lost, "FAILED", `Không lấy được ảnh pin: ${lostWhy}`);
    await logIssue({ kind: "TASK_FAILED", chatId: contact.chatId, isGroup: true, chatName: contact.displayName, staffName: null, detail: `Mẫu mới theo giờ: ${lost.length} ảnh pin không tải được nên chưa gửi vào nhóm (${lostWhy}).` });
  }
  const live = ids.filter((id) => !lost.includes(id));
  if (live.length === 0) return 0;

  const tasks = await db.zaloBotTask.findMany({ where: { feedId: { in: live } }, select: { feedId: true, sessionId: true } });
  const images =
    tasks.length === 0
      ? []
      : await db.generatedImage.findMany({
          where: { sessionId: { in: tasks.map((t) => t.sessionId) }, status: "SUCCESS", retries: { none: {} }, finalPath: { not: null } },
          select: { id: true, sessionId: true, finalPath: true, materialId: true, variantIndex: true, createdAt: true, sheet: { select: { sortOrder: true } } },
        });
  // pin lưu trước đi trước; trong một pin thì theo thứ tự ảnh của phiên
  const rank = new Map(tasks.map((t) => [t.sessionId, live.indexOf(t.feedId ?? "")]));
  images.sort((a, b) => (rank.get(a.sessionId) ?? 0) - (rank.get(b.sessionId) ?? 0) || compareSessionImages(a, b));
  const photos = [
    ...images.map((img) => ({ at: rank.get(img.sessionId) ?? 0, id: img.id, load: () => deps.loadJpeg(img.finalPath!) })),
    ...[...pinPhotos].map(([rowId, pin]) => ({ at: live.indexOf(rowId), id: pin.name, load: async () => pin.jpeg })),
  ].sort((a, b) => a.at - b.at); // sắp xếp ổn định: ảnh của cùng một dòng giữ nguyên thứ tự
  if (photos.length === 0) {
    await close(live, "FAILED", "Không còn ảnh nào để gửi.");
    return 0;
  }

  // một câu mở đầu cho cả album
  await db.pinterestGroupDelivery.updateMany({ where: { id: { in: live } }, data: { introSentAt: new Date() } });
  await deps.say(contact.chatId, settings.groupFeedText);

  const r = await deliverPhotos(
    photos.map(({ id, load }) => ({ id, load })),
    { client, chatId: contact.chatId, gate: deps.gate, sleep: deps.sleep, gapMs: settings.sendGapMs, retryDelaysMs: deps.retryDelaysMs, stopCodes: deps.stopCodes },
  );
  const short = r.sent < photos.length;
  const shortWhy = r.lastError ?? "không rõ lý do";
  await close(live, r.sent > 0 ? "SENT" : "FAILED", short ? `Gửi ${r.sent}/${photos.length} ảnh: ${shortWhy}` : null);
  if (short) {
    await logIssue({ kind: "TASK_FAILED", chatId: contact.chatId, isGroup: true, chatName: contact.displayName, staffName: null, detail: `Mẫu mới theo giờ: chỉ gửi được ${r.sent}/${photos.length} ảnh vào nhóm (${shortWhy}).` });
  }
  return r.sent;
}
