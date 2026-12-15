"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getStorage } from "@/lib/storage";
import { approvePosts, generateCarePlan, loadMediaOptions, publishPost, refreshGroupLearning, runDuePosts, unapprovePosts, type ApproveResult, type DueSummary } from "@/lib/zalo/care";
import { fixedTimesProblem, parseFixedTimes, scheduleModeOf } from "@/lib/zalo/care-learn";
import { editNeedsReapproval, LATE_LIMIT_MS, MAX_POSTS_PER_WEEK } from "@/lib/zalo/care-personal";
import { zonedDateTime } from "@/lib/zalo/care-plan";
import { measureDuePosts } from "@/lib/zalo/care-stats-load";
import { getZaloSettings } from "@/lib/zalo/settings";

type Result = { error?: string; ok?: string };

async function requireCare() {
  const user = await requireUser();
  const s = await getZaloSettings();
  if (!s.enabled || !s.care) throw new Error("Kịch bản chăm sóc đang tắt.");
  return { user, settings: s };
}

function fail(e: unknown): Result {
  return { error: e instanceof Error ? e.message : "Có lỗi không xác định." };
}

const revalidate = () => revalidatePath("/zalo/care");

/**
 * Lưu mô tả (insight) và cài đặt chăm sóc của một nhóm. `schedule` (D152): cách xếp lịch đăng. Tự chỉnh (AUTO) thì hệ thống
 * tự chọn số bài mỗi ngày (không quá postsPerDay) và giờ đăng theo phản hồi của nhóm; cố định (FIXED) thì đăng đúng các giờ
 * người dùng nhập, số bài mỗi ngày bằng số giờ đó. Bỏ trống `schedule` = không đổi cách xếp lịch (công tắc bật/tắt chăm sóc).
 * `plan` (D180): số bài mỗi tuần (null = theo ngày), duyệt trước khi đăng, bài mang logo khách (chỉ nhóm Zalo cá nhân).
 */
export async function saveGroupCareAction(
  groupId: string,
  input: { insight: string; careEnabled: boolean; postsPerDay: number; schedule?: { mode: string; fixedTimes: string }; plan?: { postsPerWeek: number | null; requireApproval: boolean; logoPosts: boolean } },
): Promise<Result> {
  try {
    await requireCare();
    const p = z
      .object({
        insight: z.string().trim().max(3000),
        careEnabled: z.boolean(),
        postsPerDay: z.number().int().min(1).max(3),
        plan: z.object({ postsPerWeek: z.number().int().min(1).max(MAX_POSTS_PER_WEEK).nullable(), requireApproval: z.boolean(), logoPosts: z.boolean() }).optional(),
      })
      .safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const data: { insight: string | null; careEnabled: boolean; postsPerDay: number; scheduleMode?: string; fixedTimes?: string | null; postsPerWeek?: number | null; requireApproval?: boolean; logoPosts?: boolean } = {
      insight: p.data.insight || null,
      careEnabled: p.data.careEnabled,
      postsPerDay: p.data.postsPerDay,
    };
    if (p.data.plan) {
      const group = await db.zaloGroup.findUnique({ where: { id: groupId }, select: { contactId: true } });
      if (!group) return { error: "Không tìm thấy nhóm." };
      data.postsPerWeek = p.data.plan.postsPerWeek;
      data.requireApproval = p.data.plan.requireApproval;
      data.logoPosts = !!group.contactId && p.data.plan.logoPosts;
    }
    if (input.schedule) {
      const mode = scheduleModeOf(input.schedule.mode);
      data.scheduleMode = mode;
      if (mode === "FIXED") {
        const problem = fixedTimesProblem(String(input.schedule.fixedTimes ?? ""));
        if (problem) return { error: problem };
        const times = parseFixedTimes(input.schedule.fixedTimes);
        data.fixedTimes = times.join(",");
        data.postsPerDay = times.length;
      }
    }
    await db.zaloGroup.update({ where: { id: groupId }, data });
    revalidate();
    return { ok: "Đã lưu nhóm." };
  } catch (e) {
    return fail(e);
  }
}

/** Rút lại ngay "bài học của nhóm" từ kết quả các bài đã đăng (một lượt hỏi AI), không chờ đủ bài mới. */
export async function relearnGroupAction(groupId: string): Promise<Result> {
  try {
    await requireCare();
    await measureDuePosts([groupId]);
    const r = await refreshGroupLearning(groupId, { force: true });
    if (!r.ok) return { error: r.error };
    revalidate();
    return r.updated ? { ok: r.note } : { error: r.note };
  } catch (e) {
    return fail(e);
  }
}

/** Xóa bài học hệ thống đã rút cho nhóm (khi thấy nó sai). Hệ thống sẽ tự rút lại khi có đủ bài mới. */
export async function clearLearnedAction(groupId: string): Promise<Result> {
  try {
    await requireCare();
    // giữ learnedPosts: bài học mới chỉ được rút lại khi có thêm bài, không phải ngay lần lên kịch bản kế tiếp từ đúng số liệu cũ
    await db.zaloGroup.update({ where: { id: groupId }, data: { learnedInsight: null, learnedAt: null } });
    revalidate();
    return { ok: "Đã xóa bài học của nhóm." };
  } catch (e) {
    return fail(e);
  }
}

/** Nhờ AI lên kịch bản cho một nhóm. `useGenerated` = lần này lấy ảnh xưởng đã tạo thay cho mẫu Pinterest (D139). */
export async function generatePlanAction(groupId: string, includeToday: boolean, useGenerated = false): Promise<Result> {
  try {
    const { user } = await requireCare();
    const r = await generateCarePlan(groupId, { includeToday, useGenerated: useGenerated === true, actorId: user.id });
    if (!r.ok) return { error: r.error };
    revalidate();
    return { ok: [`Đã lên ${r.created} bài${r.kept > 0 ? `, giữ nguyên ${r.kept} bài đã chỉnh, đã duyệt hoặc đã đăng` : ""}.`, ...r.notes].join(" ") };
  } catch (e) {
    return fail(e);
  }
}

/** Lên kịch bản cho mọi nhóm đang bật chăm sóc. */
export async function generateAllPlansAction(includeToday: boolean, useGenerated = false): Promise<Result> {
  try {
    const { user } = await requireCare();
    const groups = await db.zaloGroup.findMany({ where: { isActive: true, careEnabled: true }, orderBy: { name: "asc" } });
    if (groups.length === 0) return { error: "Chưa có nhóm nào bật chăm sóc. Bật \"Chăm sóc\" ở nhóm trước." };
    let created = 0;
    const errors: string[] = [];
    for (const g of groups) {
      const r = await generateCarePlan(g.id, { includeToday, useGenerated: useGenerated === true, actorId: user.id });
      if (r.ok) created += r.created;
      else errors.push(`${g.name}: ${r.error}`);
    }
    revalidate();
    if (errors.length > 0 && created === 0) return { error: errors.join(" | ") };
    return { ok: `Đã lên ${created} bài cho ${groups.length - errors.length} nhóm.${errors.length ? ` Lỗi: ${errors.join(" | ")}` : ""}` };
  } catch (e) {
    return fail(e);
  }
}

const editSchema = z.object({
  text: z.string().trim().min(1, "Nội dung không được để trống.").max(4000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ."),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Giờ không hợp lệ."),
  /** "asset:<id>" | "pin:<id>" | "image:<id>" | null (chỉ chữ) | "keep" (không đổi tư liệu) */
  media: z.string().max(200).nullable(),
});

/** Sửa nội dung, giờ và tư liệu của một bài chưa đăng. */
export async function updatePostAction(postId: string, input: z.input<typeof editSchema>): Promise<Result> {
  try {
    const { user } = await requireCare();
    const p = editSchema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const at = zonedDateTime(p.data.date, p.data.time, getEnv().APP_TIMEZONE);
    if (!at) return { error: "Ngày giờ không hợp lệ." };

    const current = await db.zaloPost.findUnique({ where: { id: postId }, select: { text: true, assetId: true, imageId: true, pinId: true } });
    if (!current) return { error: "Không tìm thấy bài." };
    const keepMedia = p.data.media === "keep";
    let assetId: string | null = null;
    let imageId: string | null = null;
    let pinId: string | null = null;
    let kind: "TEXT" | "IMAGE" | "VIDEO" = "TEXT";
    if (p.data.media && !keepMedia) {
      const [type, id] = p.data.media.split(":");
      if (type === "asset") {
        const a = await db.zaloAsset.findUnique({ where: { id } });
        if (!a) return { error: "Không tìm thấy tư liệu đã chọn." };
        assetId = a.id;
        kind = a.kind;
      } else if (type === "pin") {
        const pin = await db.pinterestPin.findUnique({ where: { id }, select: { id: true } });
        if (!pin) return { error: "Không tìm thấy mẫu Pinterest đã chọn (có thể đã bị gỡ khỏi board)." };
        pinId = pin.id;
        kind = "IMAGE";
      } else if (type === "image") {
        const img = await db.generatedImage.findUnique({ where: { id }, select: { id: true, status: true } });
        if (!img || img.status !== "SUCCESS") return { error: "Không tìm thấy ảnh đã chọn." };
        imageId = img.id;
        kind = "IMAGE";
      } else return { error: "Tư liệu không hợp lệ." };
    }

    // đổi chữ hay đổi tư liệu thì phải duyệt lại; chỉ dời giờ thì lời duyệt còn nguyên
    const changed = editNeedsReapproval(current, { ...(keepMedia ? current : { assetId, imageId, pinId }), text: p.data.text });
    const res = await db.zaloPost.updateMany({
      where: { id: postId, status: { in: ["PLANNED", "FAILED"] } },
      data: {
        text: p.data.text,
        scheduledAt: at,
        // chọn tư liệu khác thì bài thôi là bài "dựng logo khách"
        ...(keepMedia ? {} : { kind, assetId, imageId, pinId, sessionId: null }),
        ...(changed ? { approvedAt: null, approvedByUserId: null } : {}),
        status: "PLANNED",
        error: null,
        editedAt: new Date(),
        editedByUserId: user.id,
      },
    });
    if (res.count === 0) return { error: "Bài này đã đăng hoặc đang đăng nên không sửa được." };
    revalidate();
    return { ok: "Đã lưu bài." };
  } catch (e) {
    return fail(e);
  }
}

/** Thêm một bài viết tay vào nhóm (giờ mặc định: 1 tiếng nữa). */
/** Thêm một bài trống (1 giờ nữa) cho nhóm; trả `id` để trang mở ngay hộp sửa bài đó. */
export async function addPostAction(groupId: string): Promise<Result & { id?: string }> {
  try {
    const { user } = await requireCare();
    const row = await db.zaloPost.create({
      data: { groupId, scheduledAt: new Date(Date.now() + 3600_000), kind: "TEXT", text: "Nội dung bài đăng...", aiGenerated: false, editedAt: new Date(), editedByUserId: user.id },
      select: { id: true },
    });
    revalidate();
    return { ok: "Đã thêm bài mới, hãy sửa nội dung và giờ.", id: row.id };
  } catch (e) {
    return fail(e);
  }
}

/** Đăng một bài vào nhóm ngay bây giờ. */
export async function publishPostAction(postId: string): Promise<Result> {
  try {
    await requireCare();
    const r = await publishPost(postId);
    revalidate();
    return r.ok ? { ok: "Đã đăng vào nhóm Zalo." } : { error: r.error };
  } catch (e) {
    return fail(e);
  }
}

const refusedText = (r: ApproveResult) => (r.refused.length > 0 ? ` Chưa duyệt được ${r.refused.length} bài: ${[...new Set(r.refused.map((x) => x.why))].join("; ")}.` : "");

/** Duyệt hoặc bỏ duyệt một bài (D180). */
export async function approvePostAction(postId: string, approve: boolean): Promise<Result> {
  try {
    const { user } = await requireCare();
    if (!approve) {
      const n = await unapprovePosts([postId]);
      revalidate();
      return n > 0 ? { ok: "Đã bỏ duyệt." } : { error: "Bài này không còn chờ đăng." };
    }
    const r = await approvePosts([postId], user.id);
    revalidate();
    return r.approved.length > 0 ? { ok: "Đã duyệt bài." } : { error: refusedText(r).trim() || "Không duyệt được bài này." };
  } catch (e) {
    return fail(e);
  }
}

/** Duyệt mọi bài đang chờ của một nhóm. */
export async function approveGroupAction(groupId: string): Promise<Result> {
  try {
    const { user } = await requireCare();
    const posts = await db.zaloPost.findMany({ where: { groupId, status: "PLANNED", approvedAt: null, scheduledAt: { gte: new Date(Date.now() - LATE_LIMIT_MS) } }, select: { id: true } });
    if (posts.length === 0) return { error: "Không có bài nào đang chờ duyệt." };
    const r = await approvePosts(posts.map((p) => p.id), user.id);
    revalidate();
    return r.approved.length > 0 ? { ok: `Đã duyệt ${r.approved.length} bài.${refusedText(r)}` } : { error: refusedText(r).trim() };
  } catch (e) {
    return fail(e);
  }
}

/** Đăng mọi bài đã tới giờ. */
export async function runDueAction(): Promise<Result & { summary?: DueSummary }> {
  try {
    await requireCare();
    const sum = await runDuePosts();
    revalidate();
    const rest = `${sum.waiting > 0 ? ` ${sum.waiting} bài tới giờ còn chờ (chưa duyệt, đang dựng ảnh hoặc chờ lượt sau).` : ""}${sum.expired > 0 ? ` Bỏ ${sum.expired} bài đã quá giờ lâu.` : ""}`;
    if (sum.total === 0) return { ok: rest ? rest.trim() : "Chưa có bài nào tới giờ." };
    return sum.failed > 0
      ? { error: `Đăng ${sum.sent}/${sum.total} bài. Lỗi: ${sum.errors.join(" | ")}.${rest}`, summary: sum }
      : { ok: `Đã đăng ${sum.sent} bài.${rest}`, summary: sum };
  } catch (e) {
    return fail(e);
  }
}

export async function skipPostAction(postId: string, skip: boolean): Promise<Result> {
  try {
    await requireCare();
    const res = await db.zaloPost.updateMany({
      where: skip ? { id: postId, status: { in: ["PLANNED", "FAILED"] } } : { id: postId, status: "SKIPPED" },
      data: { status: skip ? "SKIPPED" : "PLANNED" },
    });
    if (res.count === 0) return { error: "Không đổi được trạng thái bài này." };
    revalidate();
    return { ok: skip ? "Đã bỏ qua bài này." : "Đã khôi phục bài." };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePostAction(postId: string): Promise<Result> {
  try {
    await requireCare();
    const res = await db.zaloPost.deleteMany({ where: { id: postId, status: { in: ["PLANNED", "FAILED", "SKIPPED"] } } });
    if (res.count === 0) return { error: "Bài đã đăng hoặc đang đăng nên không xóa được." };
    revalidate();
    return { ok: "Đã xóa bài." };
  } catch (e) {
    return fail(e);
  }
}

export type MediaPick = { value: string; kind: "IMAGE" | "VIDEO"; label: string; url: string | null };

/**
 * Tư liệu để người dùng tự chọn đính kèm cho bài: thư viện + ảnh đã tạo gần đây (`value` bắt đầu bằng "asset:" / "image:").
 * Mẫu Pinterest không nằm ở đây: ô chọn duyệt kho mẫu theo board bằng các action của trang thiết kế (pinterest-actions.ts).
 */
export async function listMediaPicksAction(): Promise<{ picks: MediaPick[]; error?: string }> {
  try {
    await requireCare();
    const options = await loadMediaOptions({ generated: true });
    const assets = await db.zaloAsset.findMany({ where: { id: { in: options.map((o) => o.assetId).filter((x): x is string => !!x) } } });
    const images = await db.generatedImage.findMany({ where: { id: { in: options.map((o) => o.imageId).filter((x): x is string => !!x) } }, select: { id: true, finalPath: true } });
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const imageMap = new Map(images.map((i) => [i.id, i]));
    const url = (p: string | null | undefined) => (p ? `/api/files/${p.split("/").map(encodeURIComponent).join("/")}` : null);
    return {
      picks: options.map((o) =>
        o.assetId
          ? { value: `asset:${o.assetId}`, kind: o.kind, label: o.label, url: o.kind === "IMAGE" ? url(assetMap.get(o.assetId)?.path) : null }
          : { value: `image:${o.imageId}`, kind: o.kind, label: o.label, url: url(imageMap.get(o.imageId!)?.finalPath) },
      ),
    };
  } catch (e) {
    return { picks: [], ...fail(e) };
  }
}

/** Xóa tư liệu khỏi thư viện (các bài đang dùng nó sẽ thiếu đính kèm và cần chọn lại). */
export async function deleteAssetAction(assetId: string): Promise<Result> {
  try {
    const { user } = await requireCare();
    const a = await db.zaloAsset.findUnique({ where: { id: assetId } });
    if (!a) return {};
    if (user.role !== "ADMIN" && a.createdById !== user.id) return { error: "Chỉ người tải lên hoặc quản trị viên mới xóa được." };
    await db.zaloAsset.delete({ where: { id: assetId } });
    await getStorage().delete(a.path).catch(() => {});
    revalidate();
    return { ok: "Đã xóa khỏi thư viện." };
  } catch (e) {
    return fail(e);
  }
}
