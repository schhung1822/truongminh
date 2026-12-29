import "server-only";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { normalizeRefImage } from "@/lib/imaging/ref-image";
import { PIECES_PICK_MAX, pickStylesPerLogo } from "@/lib/design/pieces";
import { detectPieces, saveCrops, type SamplePieces } from "@/lib/jobs/pieces";
import { createRefLogoGroupSession, createRefLogoMixSession, createRefLogoRestyleSetSession, createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { once } from "@/lib/jobs/throttle";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import { getChatClient } from "@/lib/zalo";
import { logIssue } from "@/lib/zalo/agent/issues";
import { runFeedAlbums, startTaskWatch } from "@/lib/zalo/agent/tasks";
import { getZaloSettings, type ZaloSettings } from "@/lib/zalo/settings";
import { feedBudget, feedSkipReason, pickFeedLogos, staleReason } from "./group-feed-plan";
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
 * PIN MỘT MẪU (D192): một ảnh. Thư mục chỉ có một logo thì ảnh một tấm như cũ; có từ hai logo thì các logo (tối đa 3) được vẽ
 * CHUNG một ảnh, mỗi logo một tấm, model tự xếp bố cục (createRefLogoGroupSession).
 *
 * PIN LÀ BẢNG NHIỀU MẪU (D193): AI khoanh từng thiết kế trong ảnh, cắt riêng rồi vẽ logo của khách theo các mẫu đó.
 * - đúng 2 mẫu: MỘT ảnh, mỗi logo đủ cả 2 mẫu (tối đa 6 tấm);
 * - từ 3 mẫu: MỖI LOGO MỘT ẢNH gồm 3 mẫu hợp logo đó; các ảnh cùng một phiên, một việc nên vào nhóm thành một album.
 * Không tách được mẫu (AI hỏng) thì KHÔNG gửi gì: gửi ảnh vẽ từ cả bảng cho khách đọc là rủi ro, lỗi ghi vào nhật ký sự cố.
 * Hạn mức 24 giờ đếm theo ảnh; còn ít lượt hơn số ảnh của bộ thì dòng chờ cho đủ (quá 24 giờ thì bỏ).
 *
 * LÀM THEO THIẾT KẾ CỦA MẪU (D205, cài đặt `groupFeedRestyle`, mặc định bật): với pin MỘT mẫu, logo của khách được sắp xếp lại theo bố
 * cục của mẫu (lời dặn một logo của D204) thay vì giữ nguyên. Thư mục có từ hai logo thì MỖI LOGO MỘT ẢNH trong cùng một phiên (một
 * album) thay cho ảnh gộp: thử model thật, vẽ chung nhiều tấm biến tấu trong một ảnh thì 3/6 lượt còn dính biểu tượng của thương hiệu
 * trong mẫu. Pin là bảng nhiều mẫu vẫn dùng lời dặn ghép nhiều kiểu của D193 (logo giữ nguyên, đặt vào bố cục từng mẫu).
 *
 * GỬI THEO KHUNG GIỜ (D197): ảnh vẫn được VẼ ngay khi pin mới về như trên, nhưng khi có đặt giờ gửi (mặc định 9h, 15h, 20h) thì ảnh vẽ
 * xong nằm chờ (dòng READY). Tới giờ, mọi ảnh đang chờ của một nhóm vào nhóm chung một album kèm một câu mở đầu
 * (lib/zalo/agent/feed-album.ts), để nhóm khách không bị nhắn lắt nhắt. Không đặt giờ nào thì vẽ xong gửi ngay như trước.
 *
 * THƯ MỤC KHÁCH CHƯA CÓ LOGO (D230): không có gì để vẽ lại nên nhóm nhận NGUYÊN ẢNH PIN, vẫn kèm câu mở đầu và vẫn theo giờ gửi như
 * các nhóm khác. Dòng đi thẳng PENDING -> READY với `rawPin` (không có phiên ảnh, không có việc của bot); feed-album.ts tải ảnh pin lúc
 * gửi. Không tốn lượt vẽ nên không tính vào hạn mức 24 giờ và không phải chờ hạn mức.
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
  /** ảnh pin AI không tách được trong nhịp này: nhóm sau không hỏi lại */
  unreadable: Set<string>;
};

async function closeRow(row: Row, status: "SKIPPED" | "FAILED", error: string): Promise<void> {
  await db.pinterestGroupDelivery.updateMany({ where: { id: row.id, status: { in: ["PENDING", "RUNNING"] } }, data: { status, error: error.slice(0, 500), finishedAt: new Date() } });
}

/** Kết quả tách mẫu theo ảnh pin: nhiều nhóm cùng nhận một pin, qua nhiều nhịp, chỉ hỏi AI một lần. Mất khi khởi động lại là được. */
const piecesOfPin = new Map<string, SamplePieces>();
const PIECES_CACHE_MAX = 200;

async function pinPieces(imageUrl: string, sampleKey: string): Promise<SamplePieces | null> {
  const known = piecesOfPin.get(imageUrl);
  if (known) return known;
  const found = await detectPieces(sampleKey);
  if (found) {
    if (piecesOfPin.size >= PIECES_CACHE_MAX) piecesOfPin.clear();
    piecesOfPin.set(imageUrl, found);
  }
  return found;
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

/** Dòng gửi nguyên ảnh pin (D230): không vẽ gì nên sang thẳng READY, chờ giờ gửi (không đặt giờ thì nhịp này gửi luôn). */
const RAW_PIN_HOLD = () => ({ status: "READY", rawPin: true, startedAt: new Date(), error: null });

/**
 * Chuyển MỌI dòng đang chờ của các nhóm mà thư mục khách chưa có logo nào sang "gửi nguyên ảnh pin" (D230), trong một câu lệnh. Chạy
 * trước và tách khỏi lượt vẽ: các dòng này không tốn lượt vẽ nên không được kẹt sau hạn mức 24 giờ, cũng không kẹt sau các dòng cần vẽ
 * đang chờ hạn mức. Nhóm phải còn đủ điều kiện nhận mẫu (như `feedSkipReason`); nhóm chưa có thư mục khách không khớp điều kiện này.
 * Trả về số dòng vừa chuyển.
 */
async function holdRawPins(): Promise<number> {
  const r = await db.pinterestGroupDelivery.updateMany({
    where: {
      status: "PENDING",
      contact: { chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", sampleFeed: true, customer: { brands: { none: { logos: { some: {} } } } } },
    },
    data: RAW_PIN_HOLD(),
  });
  return r.count;
}

/**
 * Làm một dòng. Trả về số ảnh đã giao việc (trừ vào hạn mức). Chưa làm được vì lý do tạm thời (tài khoản Zalo chưa kết nối, không
 * đủ lượt cho cả bộ ảnh) thì để dòng ở PENDING, không tính; lý do vĩnh viễn thì đóng dòng. Thư mục khách chưa có logo thì dòng chuyển
 * sang gửi nguyên ảnh pin (D230), không tính lượt nào.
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

  // mọi logo của thư mục (không chỉ vài logo mới nhất): logo gốc của thương hiệu được ưu tiên dù đã cũ (D211)
  const brands = await db.brand.findMany({
    where: { customerId: contact.customerId! },
    select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, width: true, height: true, originalOfBrand: true } } },
  });
  const picked = pickFeedLogos(brands);
  if (picked.length === 0) {
    // thư mục chưa có logo: không có gì để vẽ lại, nhóm nhận nguyên ảnh pin (D230)
    await db.pinterestGroupDelivery.updateMany({ where: { id: row.id, status: "PENDING" }, data: RAW_PIN_HOLD() });
    return 0;
  }

  const actor = await actorOf(ctx, pin.board.account.connectedById);
  if (!actor) {
    await closeRow(row, "FAILED", "Tài khoản quản trị đã kết nối Pinterest không còn hoạt động.");
    return 0;
  }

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

  // Phiên gắn với logo mới nhất; ảnh mẫu lưu vào kho ảnh mẫu của thương hiệu logo đó.
  const first = picked[0];
  let stored: string | null = null;
  const sampleKey = async () => {
    if (!stored) {
      const key = refImageKey(first.brandId);
      await getStorage().put(key, sample, { contentType: "image/jpeg" });
      stored = key;
    }
    return stored;
  };

  try {
    // xem ảnh pin có mấy mẫu TRƯỚC khi nhận dòng: số ảnh của bộ tùy vào đó
    let sheet = piecesOfPin.get(pin.sourceImageUrl) ?? null;
    if (!sheet && !ctx.unreadable.has(pin.sourceImageUrl)) sheet = await pinPieces(pin.sourceImageUrl, await sampleKey());
    if (!sheet) {
      ctx.unreadable.add(pin.sourceImageUrl);
      return fail("AI chưa đọc được các mẫu trong ảnh pin nên chưa gửi gì cho nhóm. Làm bằng tay ở trang Logo theo mẫu nếu cần.");
    }
    const count = sheet.pieces.length;
    const restyle = ctx.settings.groupFeedRestyle;
    // số ảnh của bộ: bảng từ 3 mẫu, hoặc pin một mẫu làm theo thiết kế của mẫu (D205), thì mỗi logo một ảnh; còn lại một ảnh
    const needed = count >= PIECES_PICK_MAX || (count < 2 && restyle) ? picked.length : 1;
    if (needed > ctx.budget) return 0;

    // chiếm dòng (hai nhịp chồng nhau không làm hai lần)
    const claimed = await db.pinterestGroupDelivery.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "RUNNING", startedAt: new Date() } });
    if (claimed.count === 0) return 0;

    const key = await sampleKey();
    const colorFrom = ctx.settings.groupFeedColorFrom;
    const logoIds = picked.map((l) => l.logoId);
    let sessionId: string | undefined;
    let error: string | undefined;
    if (count >= 2) {
      const sizes = new Map(brands.flatMap((b) => b.logos.map((l) => [l.id, l] as const)));
      const chosen = count >= PIECES_PICK_MAX ? pickStylesPerLogo(sheet.pieces, sheet, logoIds.map((id) => sizes.get(id)!)) : [[0, 1]];
      const wanted = [...new Set(chosen.flat())];
      const paths = await saveCrops(key, first.brandId, wanted.map((i) => sheet.pieces[i].box));
      const images =
        count >= PIECES_PICK_MAX
          ? logoIds.map((id, n) => ({ logoIds: [id], stylePaths: chosen[n].map((i) => paths[wanted.indexOf(i)]) }))
          : [{ logoIds, stylePaths: paths }];
      const r = await createRefLogoMixSession(actor, { images, samplePath: key, variants: 1, colorFrom, extraText: "", note: "" });
      sessionId = r.sessionId;
      error = r.error;
    } else if (picked.length === 1) {
      const r = await createRefLogoSessions(actor, { logoIds, samplePath: key, materialIds: [], variants: 1, colorFrom, note: "", restyle });
      sessionId = r.sessionIds?.[0];
      error = r.error;
    } else if (restyle) {
      // từ hai logo, làm theo thiết kế của mẫu: mỗi logo một ảnh, cùng một phiên nên vào nhóm thành một album
      const r = await createRefLogoRestyleSetSession(actor, { logoIds, samplePath: key, colorFrom });
      sessionId = r.sessionId;
      error = r.error;
    } else {
      // từ hai logo: vẽ chung một ảnh, mỗi logo một tấm, model tự xếp bố cục
      const r = await createRefLogoGroupSession(actor, { logoIds, samplePath: key, colorFrom, note: "" });
      sessionId = r.sessionId;
      error = r.error;
    }
    if (!sessionId) return fail(error ?? "Không tạo được phiên ảnh.");
    const task = await db.zaloBotTask.create({
      data: { chatId: contact.chatId, chatType: "GROUP", kind: "DESIGN", sessionId, userId: actor.id, logoId: first.logoId, feedId: row.id },
    });
    startTaskWatch(task.id);
    // `logos` = số logo đã làm (trang Kết nối > Pinterest hiện "N logo")
    await db.pinterestGroupDelivery.update({ where: { id: row.id }, data: { logos: picked.length } });
    return needed;
  } catch (e) {
    return fail(errText(e));
  }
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
  // nhóm mà thư mục khách chưa có logo: nhận nguyên ảnh pin (D230). Làm trước bước gửi để khi không đặt giờ thì ảnh đi ngay nhịp này.
  await holdRawPins().catch((e) => console.error("[group-feed] gửi nguyên ảnh pin:", errText(e)));
  // ảnh đã vẽ xong đang chờ giờ gửi (D197): tới giờ thì gom thành album cho từng nhóm. Lỗi ở đây không chặn việc vẽ các dòng mới.
  await runFeedAlbums().catch((e) => console.error("[group-feed] album theo giờ:", errText(e)));
  const used = await feedImagesLast24h();
  const ctx: RunContext = { settings, images: new Map(), actors: new Map(), budget: feedBudget(settings.groupFeedDailyMax, used), unreadable: new Set() };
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
