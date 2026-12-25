import "server-only";
import { db } from "@/lib/db";
import { normalizeRefImage } from "@/lib/imaging/ref-image";
import { hintForError } from "@/lib/jobs/error-hint";
import { syncSession } from "@/lib/jobs/process";
import { createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { once } from "@/lib/jobs/throttle";
import { pickFeedLogos } from "@/lib/pinterest/group-feed-plan";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import { LOGO_GAP_MS, LOGO_WAIT_MAX_MS, pickLogoPostIndex } from "./care-personal";

/**
 * Bài mang LOGO CỦA CHÍNH KHÁCH trong kịch bản chăm sóc (D180): một bài trong lượt lên kịch bản được đổi thành bài kèm ảnh
 * dựng thử logo mới nhất trong thư mục khách của nhóm, theo kiểu của một mẫu Pinterest (cùng cách "logo theo mẫu" của D146 và
 * D172, khác D172 ở chỗ không phải chờ có pin mới). Ảnh dựng lúc lên kịch bản để người duyệt xem được trước khi đăng.
 */

export const LOGO_POST_REASON = "Dựng thử logo của khách theo mẫu mới";
export const LOGO_POST_FALLBACK = "Bên em dựng thử logo của mình theo kiểu mới, anh/chị xem có ưng không ạ? Muốn chỉnh chỗ nào cứ nhắn bên em.";

const WATCH_MS = 20 * 60_000;
const WATCH_INTERVAL_MS = 6_000;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

const instruction = (draft: string) =>
  [
    "Viết lời đăng kèm ẢNH DỰNG THỬ LOGO CỦA CHÍNH KHÁCH TRONG NHÓM NÀY, xưởng làm theo một kiểu mẫu mới.",
    "Ý chính: bên em dựng thử logo của anh/chị theo kiểu này, mời xem và góp ý. Đây là bản dựng thử, không nói là đã sản xuất, không hứa giá hay thời gian làm.",
    "2 đến 4 câu. Nếu hợp thì gắn với dịp lễ hoặc mùa trong bài dự định dưới đây (chỉ lấy ý về dịp và giọng văn):",
    draft,
  ].join("\n");

export type LogoPostDraft = { id: string; kind: string; topic: string | null; pinId: string | null; scheduledAt: Date; text: string };

export type LogoPostInput = {
  groupId: string;
  customerId: string | null;
  /** các bài vừa lên trong lượt này */
  posts: LogoPostDraft[];
  /** người ra lệnh; trống (lượt tự động) thì ghi tên người đã kết nối Pinterest, giống "mẫu mới" (D172) */
  actorId?: string | null;
  colorFrom: string;
  /** làm theo thiết kế của mẫu: sắp xếp lại logo theo bố cục của mẫu (D205, cài đặt `groupFeedRestyle`) */
  restyle?: boolean;
  /** số ảnh logo tối đa trong 24 giờ cho mọi nhóm */
  dailyMax: number;
  /** AI viết lời cho bài; null = không viết được (dùng câu soạn sẵn) */
  write: (instruction: string) => Promise<string | null>;
  /** mẫu Pinterest còn mới với nhóm này, dùng làm kiểu khi bài được chọn chưa có mẫu */
  freshPinId: () => Promise<string | null>;
};

/**
 * Đổi một bài trong lượt thành bài mang logo khách. Trả câu báo cho người ra lệnh (đang dựng ảnh, hoặc vì sao chưa làm được);
 * null khi không có gì cần nói (nhóm đã có bài mang logo trong tuần). Không làm được thì bài giữ nguyên.
 */
export async function attachLogoPost(input: LogoPostInput): Promise<string | null> {
  if (!input.customerId) return "Nhóm chưa có thư mục khách nên chưa có bài mang logo của khách.";
  if (input.posts.length === 0) return null;
  // chỉ xét các bài cách mọi bài mang logo khác của nhóm đủ xa (mỗi tuần tối đa một ảnh logo)
  const times = input.posts.map((p) => p.scheduledAt.getTime());
  const others = await db.zaloPost.findMany({
    where: { groupId: input.groupId, sessionId: { not: null }, status: { notIn: ["SKIPPED", "FAILED"] }, scheduledAt: { gt: new Date(Math.min(...times) - LOGO_GAP_MS), lt: new Date(Math.max(...times) + LOGO_GAP_MS) } },
    select: { scheduledAt: true },
  });
  const free = input.posts.filter((p) => others.every((o) => Math.abs(o.scheduledAt.getTime() - p.scheduledAt.getTime()) >= LOGO_GAP_MS));
  const index = pickLogoPostIndex(free);
  if (index < 0) return null;
  const post = free[index];

  const used = await db.zaloPost.count({ where: { sessionId: { not: null }, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (used >= input.dailyMax) return `Đã hết hạn mức ${input.dailyMax} ảnh logo cho kịch bản trong 24 giờ nên lần này chưa có bài mang logo của khách.`;

  // mọi logo của thư mục: logo gốc của thương hiệu được ưu tiên dù đã cũ (D211)
  const brands = await db.brand.findMany({
    where: { customerId: input.customerId },
    select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, originalOfBrand: true } } },
  });
  const logo = pickFeedLogos(brands, 1)[0];
  if (!logo) return "Thư mục khách chưa có logo nào nên chưa có bài mang logo của khách.";

  const pinId = post.pinId ?? (await input.freshPinId());
  const pin = pinId ? await db.pinterestPin.findUnique({ where: { id: pinId }, select: { id: true, sourceImageUrl: true, board: { select: { account: { select: { connectedById: true } } } } } }) : null;
  if (!pin) return "Chưa có mẫu Pinterest để dựng thử logo nên chưa có bài mang logo của khách.";

  const user = await db.user.findUnique({ where: { id: input.actorId ?? pin.board.account.connectedById }, select: { id: true, email: true, name: true, role: true, mustChangePassword: true, isActive: true } });
  if (!user?.isActive) return "Không có tài khoản còn hoạt động để tạo ảnh nên chưa có bài mang logo của khách.";

  let sessionId: string;
  try {
    const sample = (await normalizeRefImage(await fetchPinJpeg(pin.sourceImageUrl))).jpeg;
    const samplePath = refImageKey(logo.brandId);
    await getStorage().put(samplePath, sample, { contentType: "image/jpeg" });
    const actor = { id: user.id, email: user.email, name: user.name, role: user.role, mustChangePassword: user.mustChangePassword };
    const made = await createRefLogoSessions(actor, { logoIds: [logo.logoId], samplePath, materialIds: [], variants: 1, colorFrom: input.colorFrom, note: "", restyle: input.restyle });
    if (!made.sessionIds?.[0]) return `Chưa dựng được ảnh logo: ${made.error ?? "không tạo được phiên ảnh."}`;
    sessionId = made.sessionIds[0];
  } catch (e) {
    console.error("Bài mang logo: không tạo được phiên ảnh:", errText(e));
    return "Chưa dựng được ảnh logo (không lấy được ảnh mẫu), lần này bài giữ nguyên.";
  }

  const text = (await input.write(instruction(post.text))) ?? LOGO_POST_FALLBACK;
  await db.zaloPost.update({
    where: { id: post.id },
    data: { kind: "IMAGE", text, assetId: null, imageId: null, pinId: pin.id, sessionId, topic: "MAU_MOI", reason: LOGO_POST_REASON },
  });
  watchLogoPost(post.id);
  return `Một bài mang logo của khách (${logo.brandName}) đang được dựng ảnh, vài phút nữa xem được.`;
}

/* ---------- Gắn ảnh vào bài khi dựng xong ---------- */

async function settleOne(post: { id: string; sessionId: string; createdAt: Date }): Promise<void> {
  await syncSession(post.sessionId).catch((e) => console.error(`Bài mang logo: syncSession ${post.sessionId} lỗi:`, errText(e)));
  const images = await db.generatedImage.findMany({
    where: { sessionId: post.sessionId, retries: { none: {} } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, finalPath: true, errorMessage: true },
  });
  const done = images.find((i) => i.status === "SUCCESS" && i.finalPath);
  if (done) {
    await db.zaloPost.updateMany({ where: { id: post.id, sessionId: post.sessionId, imageId: null }, data: { imageId: done.id } });
    return;
  }
  const running = images.some((i) => i.status === "PENDING" || i.status === "PROCESSING");
  if (running && Date.now() - post.createdAt.getTime() < LOGO_WAIT_MAX_MS) return;
  const raw = images.find((i) => i.errorMessage)?.errorMessage;
  const why = raw ? hintForError(raw, "zalo").message : images.length === 0 ? "Phiên ảnh không còn." : "Ảnh tạo quá lâu.";
  await db.zaloPost.updateMany({
    where: { id: post.id, sessionId: post.sessionId, imageId: null, status: "PLANNED" },
    data: { status: "FAILED", error: `Không dựng được ảnh logo. ${why} Chọn ảnh khác cho bài hoặc bỏ bài.` },
  });
}

/** Với các bài đang chờ ảnh logo: đẩy việc tạo ảnh đi tiếp, ảnh xong thì gắn vào bài, hỏng thì đánh dấu lỗi. Không ném lỗi. */
export async function settleLogoPosts(where: { id?: string; groupId?: string } = {}): Promise<void> {
  try {
    const posts = await db.zaloPost.findMany({
      where: { ...where, sessionId: { not: null }, imageId: null, status: "PLANNED" },
      orderBy: { scheduledAt: "asc" },
      take: 20,
      select: { id: true, sessionId: true, createdAt: true },
    });
    for (const p of posts) {
      await once(`care-logo:${p.id}`, () => settleOne({ id: p.id, sessionId: p.sessionId!, createdAt: p.createdAt }));
    }
  } catch (e) {
    console.error("Bài mang logo: không chốt được ảnh:", errText(e));
  }
}

const g = globalThis as unknown as { __careLogoWatching?: Set<string> };

/** Theo dõi ảnh của một bài trong nền tới khi xong (máy chủ khởi động lại thì lượt chạy tự động hoặc lần mở trang làm tiếp). */
export function watchLogoPost(postId: string): void {
  const set = (g.__careLogoWatching ??= new Set());
  if (set.has(postId)) return;
  set.add(postId);
  void (async () => {
    const end = Date.now() + WATCH_MS;
    for (;;) {
      await settleLogoPosts({ id: postId });
      const waiting = await db.zaloPost.count({ where: { id: postId, status: "PLANNED", sessionId: { not: null }, imageId: null } });
      if (waiting === 0 || Date.now() > end) break;
      await new Promise((r) => setTimeout(r, WATCH_INTERVAL_MS));
    }
  })()
    .catch((e) => console.error(`Bài mang logo: theo dõi bài ${postId} lỗi:`, errText(e)))
    .finally(() => set.delete(postId));
}
