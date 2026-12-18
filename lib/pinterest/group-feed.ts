import "server-only";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { normalizeRefImage } from "@/lib/imaging/ref-image";
import { createRefLogoGroupSession, createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { once } from "@/lib/jobs/throttle";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import { getChatClient } from "@/lib/zalo";
import { logIssue } from "@/lib/zalo/agent/issues";
import { startTaskWatch } from "@/lib/zalo/agent/tasks";
import { getZaloSettings, type ZaloSettings } from "@/lib/zalo/settings";
import { FEED_MAX_LOGOS_PER_GROUP, feedBudget, feedSkipReason, pickFeedLogos, staleReason } from "./group-feed-plan";
import { feedImagesLast24h, settleFeed } from "./group-feed-settle";
import { fetchPinJpeg } from "./pin-image";

/**
 * "Mẫu mới → vẽ lại logo của khách → gửi vào nhóm" (docs/DECISIONS.md D172).
 *
 * Pin mới lưu vào board bật "Làm lại logo của khách" (cùng vòng theo dõi Pinterest của zalo-feed.ts) được xếp hàng cho từng nhóm Zalo
 * cá nhân đang nhận mẫu: nhóm đang bật trợ lý "Có khách", đã có thư mục khách, chưa tắt "nhận mẫu mới". Với mỗi nhóm, hệ thống lấy
 * 3 logo mới nhất của thư mục (tính chung mọi thương hiệu), cho AI vẽ lại theo ảnh pin (đúng cách "làm logo theo mẫu" của trợ lý và trang web),
 * rồi bộ giao việc của bot (agent/tasks.ts) gửi câu "Bên em có mẫu mới bên mình tham khảo xem ạ" kèm ảnh vào nhóm. Không ai ra lệnh nên bộ giao
 * việc không tag ai và không bao giờ báo lỗi vào nhóm (khách đọc): lỗi chỉ ghi vào nhật ký sự cố của trợ lý.
 *
 * MỖI NHÓM, MỖI PIN RA ĐÚNG MỘT ẢNH (D192): thư mục chỉ có một logo thì ảnh một tấm như cũ; có từ hai logo thì các logo (tối đa 3) được vẽ
 * CHUNG một ảnh, mỗi logo một tấm, model tự xếp bố cục (createRefLogoGroupSession). Trước đó mỗi logo là một ảnh riêng, tốn gấp ba tiền AI
 * và nhóm nhận ba ảnh rời. Hạn mức 24 giờ vì vậy đếm theo ảnh, tức là theo cặp (pin, nhóm).
 */

const BATCH = 5; // số dòng nhận mỗi nhịp (15 giây)
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/* ---------- Xếp hàng ---------- */

/**
 * Xếp hàng làm lại logo cho các pin mới, tới mọi nhóm đang nhận mẫu. Mỗi cặp (pin, nhóm) chỉ có một dòng nên pin đã từng xếp cho nhóm
 * nào thì không lặp lại ở nhóm đó. Zalo tắt thì không xếp gì. Trả về số dòng vừa xếp.
 */
export async function queuePinsForGroups(pinIds: string[]): Promise<number> {
  if (pinIds.length === 0) return 0;
  if (!(await getZaloSettings()).enabled) return 0;
  const groups = await db.zaloContact.findMany({
    where: { chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", sampleFeed: true, customerId: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (groups.length === 0) return 0;
  const r = await db.pinterestGroupDelivery.createMany({
    data: pinIds.flatMap((pinId) => groups.map((g) => ({ pinId, contactId: g.id }))),
    skipDuplicates: true,
  });
  return r.count;
}

/* ---------- Làm ---------- */

type Row = { id: string; pinId: string; contactId: string };

type RunContext = {
  settings: ZaloSettings;
  /** ảnh pin đã chuẩn hóa, mỗi pin tải một lần dù làm cho nhiều nhóm */
  images: Map<string, Promise<Buffer>>;
  /** người chịu trách nhiệm của việc tự động: chủ tài khoản Pinterest (quản trị viên) */
  actors: Map<string, Promise<SessionUser | null>>;
  /** còn bao nhiêu ảnh được làm trong hạn mức 24 giờ */
  budget: number;
};

async function closeRow(row: Row, status: "SKIPPED" | "FAILED", error: string): Promise<void> {
  await db.pinterestGroupDelivery.updateMany({ where: { id: row.id, status: { in: ["PENDING", "RUNNING"] } }, data: { status, error: error.slice(0, 500), finishedAt: new Date() } });
}

/** Pin này dưới dạng ảnh mẫu chuẩn hóa (JPEG cạnh dài tối đa 2048px). */
function patternImage(ctx: RunContext, pinId: string, url: string): Promise<Buffer> {
  let p = ctx.images.get(pinId);
  if (!p) {
    p = fetchPinJpeg(url).then(async (jpeg) => (await normalizeRefImage(jpeg)).jpeg);
    ctx.images.set(pinId, p);
  }
  return p;
}

function actorOf(ctx: RunContext, userId: string): Promise<SessionUser | null> {
  let p = ctx.actors.get(userId);
  if (!p) {
    p = db.user
      .findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, role: true, mustChangePassword: true, isActive: true } })
      .then((u) => (u && u.isActive ? { id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: u.mustChangePassword } : null));
    ctx.actors.set(userId, p);
  }
  return p;
}

/**
 * Làm một dòng. Trả về số ảnh đã giao việc (0 hoặc 1, trừ vào hạn mức). Chưa làm được vì lý do tạm thời (tài khoản Zalo chưa kết nối) thì
 * để dòng ở PENDING, không tính; lý do vĩnh viễn thì đóng dòng.
 */
async function startRow(row: Row, ctx: RunContext): Promise<number> {
  const [contact, pin] = await Promise.all([
    db.zaloContact.findUnique({ where: { id: row.contactId }, select: { id: true, chatId: true, chatType: true, accountId: true, agentMode: true, sampleFeed: true, customerId: true, displayName: true } }),
    db.pinterestPin.findUnique({ where: { id: row.pinId }, select: { id: true, sourceImageUrl: true, pinterestPinId: true, board: { select: { name: true, account: { select: { connectedById: true } } } } } }),
  ]);
  const skip = feedSkipReason(contact);
  if (skip || !contact) {
    await closeRow(row, "SKIPPED", skip ?? "Nhóm không còn trong hệ thống.");
    return 0;
  }
  if (!pin) {
    await closeRow(row, "SKIPPED", "Pin không còn trong hệ thống.");
    return 0;
  }
  // tài khoản Zalo chưa kết nối: vẽ xong cũng không gửi được, chờ kết nối lại (dòng quá 24 giờ thì tự bỏ)
  if (!(await getChatClient(contact.chatId))) return 0;

  const brands = await db.brand.findMany({
    where: { customerId: contact.customerId! },
    select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, take: FEED_MAX_LOGOS_PER_GROUP, select: { id: true, createdAt: true } } },
  });
  const picked = pickFeedLogos(brands);
  if (picked.length === 0) {
    await closeRow(row, "SKIPPED", "Thư mục khách chưa có logo nào.");
    return 0;
  }

  const actor = await actorOf(ctx, pin.board.account.connectedById);
  if (!actor) {
    await closeRow(row, "FAILED", "Tài khoản quản trị đã kết nối Pinterest không còn hoạt động.");
    return 0;
  }

  // chiếm dòng (hai nhịp chồng nhau không làm hai lần)
  const claimed = await db.pinterestGroupDelivery.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "RUNNING", startedAt: new Date() } });
  if (claimed.count === 0) return 0;

  const chatName = contact.displayName;
  const fail = async (why: string) => {
    await closeRow(row, "FAILED", why);
    await logIssue({ kind: "TASK_FAILED", chatId: contact.chatId, isGroup: true, chatName, staffName: null, detail: `Mẫu mới (${pin.board.name}) chưa làm được cho nhóm này: ${why}` });
    return 0;
  };

  let sample: Buffer;
  try {
    sample = await patternImage(ctx, pin.id, pin.sourceImageUrl);
  } catch (e) {
    return fail(`Không lấy được ảnh pin: ${errText(e)}`);
  }

  // Một ảnh cho cả nhóm (D192). Phiên gắn với logo mới nhất; ảnh mẫu lưu vào kho ảnh mẫu của thương hiệu logo đó.
  const first = picked[0];
  try {
    const key = refImageKey(first.brandId);
    await getStorage().put(key, sample, { contentType: "image/jpeg" });
    const colorFrom = ctx.settings.groupFeedColorFrom;
    let sessionId: string | undefined;
    let error: string | undefined;
    if (picked.length === 1) {
      const r = await createRefLogoSessions(actor, { logoIds: [first.logoId], samplePath: key, materialIds: [], variants: 1, colorFrom, note: "" });
      sessionId = r.sessionIds?.[0];
      error = r.error;
    } else {
      // từ hai logo: vẽ chung một ảnh, mỗi logo một tấm, model tự xếp bố cục
      const r = await createRefLogoGroupSession(actor, { logoIds: picked.map((l) => l.logoId), samplePath: key, colorFrom, note: "" });
      sessionId = r.sessionId;
      error = r.error;
    }
    if (!sessionId) return fail(error ?? "Không tạo được phiên ảnh.");
    const task = await db.zaloBotTask.create({
      data: { chatId: contact.chatId, chatType: "GROUP", kind: "DESIGN", sessionId, userId: actor.id, logoId: first.logoId, feedId: row.id },
    });
    startTaskWatch(task.id);
  } catch (e) {
    return fail(errText(e));
  }
  // `logos` = số logo có trong ảnh (trang Kết nối > Pinterest hiện "N logo")
  await db.pinterestGroupDelivery.update({ where: { id: row.id }, data: { logos: picked.length } });
  return 1;
}

/** Đóng các dòng quá hạn và chốt các dòng mà mọi việc đã xong (phòng khi hai việc cuối cùng xong cùng lúc, hoặc máy chủ khởi động lại). */
async function sweep(): Promise<void> {
  const open = await db.pinterestGroupDelivery.findMany({
    where: { status: { in: ["PENDING", "RUNNING"] } },
    select: { id: true, status: true, queuedAt: true, startedAt: true, _count: { select: { tasks: true } } },
    take: 200,
  });
  for (const r of open) {
    const why = staleReason({ status: r.status, queuedAt: r.queuedAt, startedAt: r.startedAt, tasks: r._count.tasks });
    if (why) {
      await db.pinterestGroupDelivery.updateMany({ where: { id: r.id, status: r.status }, data: { status: "FAILED", error: why, finishedAt: new Date() } });
      continue;
    }
    if (r.status === "RUNNING" && r._count.tasks > 0) await settleFeed(r.id);
  }
}

async function run(settings: ZaloSettings): Promise<{ started: number }> {
  await sweep();
  const used = await feedImagesLast24h();
  const ctx: RunContext = { settings, images: new Map(), actors: new Map(), budget: feedBudget(settings.groupFeedDailyMax, used) };
  if (ctx.budget <= 0) return { started: 0 };
  const rows = await db.pinterestGroupDelivery.findMany({ where: { status: "PENDING" }, orderBy: [{ queuedAt: "asc" }, { id: "asc" }], take: BATCH, select: { id: true, pinId: true, contactId: true } });
  let started = 0;
  for (const row of rows) {
    if (ctx.budget <= 0) break;
    const made = await startRow(row, ctx);
    ctx.budget -= made;
    started += made;
  }
  return { started };
}

/** Nhận các dòng đang chờ và giao việc vẽ lại (tối đa 5 dòng mỗi nhịp). Gọi nhiều nơi cùng lúc thì dùng chung một lượt. Không ném lỗi. */
export function runGroupFeed(settings: ZaloSettings): Promise<{ started: number }> {
  return once("group-feed-run", () =>
    run(settings).catch((e) => {
      console.error("[group-feed]", errText(e));
      return { started: 0 };
    }),
  );
}
