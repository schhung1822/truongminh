import "server-only";
import type { ZaloGroup, ZaloPost } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { toJpeg } from "@/lib/imaging/webp";
import { todayKey } from "@/lib/jobs/limits";
import { shared } from "@/lib/jobs/throttle";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import { addDays } from "@/lib/stats/range";
import { getStorage } from "@/lib/storage";
import { zonedStartOfDay } from "@/lib/time";
import { approvePosts, generateCarePlan, LEARN_WINDOW_DAYS, scheduleOf, unapprovePosts, writeCarePost } from "../care";
import { scheduleModeOf } from "../care-learn";
import { settleLogoPosts } from "../care-logo";
import { approvalState, LATE_LIMIT_MS, perWeekOf } from "../care-personal";
import { syncPersonalCareGroups } from "../care-personal-load";
import { zonedDateTime } from "../care-plan";
import { loadCareStats } from "../care-stats-load";
import { getChatClient } from "../index";
import { fold, preview } from "../text";
import { MAX_PLAN_DAYS, clockOf, dayKeyOf, groupsText, matchGroups, parseClock, parseDay, planText, whenLabel, type CarePostView } from "./care-text";
import { refFor, resolveRef } from "./protocol";
import type { ToolCtx, ToolOutcome } from "./tools";

/**
 * Phần làm việc của các lệnh KỊCH BẢN CHĂM SÓC NHÓM của trợ lý Zalo (docs/DECISIONS.md D138, D180). Các lệnh này là cách ra
 * lệnh bằng lời cho đúng những việc trang Kịch bản chăm sóc trên web làm: lên kịch bản bằng AI, xem, sửa, thêm, bỏ, duyệt,
 * đăng. Dữ liệu là một: bài lên qua Zalo hiện trên web và ngược lại.
 *
 * Chỉ làm ở chỗ KHÔNG CÓ KHÁCH ĐỌC (chat riêng với bot, hoặc nhóm nội bộ của xưởng): không để lộ bản nháp. Danh sách và nội
 * dung bài do máy chủ viết.
 */

const PRIVATE_ONLY = "Việc kịch bản chăm sóc anh/chị nhắn riêng cho em hoặc nhắn trong nhóm nội bộ nhé, nhắn ở đây thì cả nhóm thấy bản nháp.";
const CARE_OFF = "Kịch bản chăm sóc đang tắt. Quản trị viên bật ở Kết nối > Zalo > Cài đặt chung > Chăm sóc nhóm rồi anh/chị nhắn lại giúp em.";

/** Điều kiện chung của mọi lệnh chăm sóc; trả câu báo nếu chưa làm được. */
function gate(ctx: ToolCtx): ToolOutcome | null {
  if (ctx.guarded ?? ctx.isGroup) return { final: PRIVATE_ONLY };
  if (!ctx.settings.enabled || !ctx.settings.care) return { final: CARE_OFF };
  return null;
}

const tz = () => getEnv().APP_TIMEZONE;

/** Các nhóm đang bật. Nhóm của bot và nhóm Zalo cá nhân trùng tên thì tên thêm đuôi để người ra lệnh chọn được. */
async function activeGroups(): Promise<ZaloGroup[]> {
  await syncPersonalCareGroups().catch((e) => console.error("Kịch bản chăm sóc: không đồng bộ được nhóm Zalo cá nhân:", e instanceof Error ? e.message : e));
  const groups = await db.zaloGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  const seen = new Map<string, number>();
  for (const g of groups) seen.set(fold(g.name), (seen.get(fold(g.name)) ?? 0) + 1);
  return groups.map((g) => (seen.get(fold(g.name))! > 1 ? { ...g, name: `${g.name} - ${g.contactId ? "Zalo cá nhân" : "bot"}` } : g));
}

async function findGroup(raw: string | undefined): Promise<{ group: ZaloGroup } | { error: string }> {
  const groups = await activeGroups();
  if (groups.length === 0) {
    return { error: 'Chưa có nhóm Zalo nào đang bật trong hệ thống. Báo người ra lệnh nhờ quản trị viên thêm nhóm ở Kết nối > Zalo > Nhóm, hoặc bật "Có khách" cho nhóm của Zalo cá nhân.' };
  }
  const names = groups.slice(0, 15).map((g) => `"${g.name}"`).join(", ");
  if (!raw?.trim()) {
    if (groups.length === 1) return { group: groups[0] };
    return { error: `Cần biết nhóm nào. Hỏi người ra lệnh chọn một trong các nhóm: ${names}.` };
  }
  const hits = matchGroups(groups, raw);
  if (hits.length === 1) return { group: hits[0] };
  if (hits.length === 0) return { error: `Không có nhóm nào tên "${raw}". Các nhóm đang có: ${names}. Hỏi lại người ra lệnh.` };
  return { error: `"${raw}" khớp ${hits.length} nhóm: ${hits.slice(0, 8).map((g) => `"${g.name}"`).join(", ")}. Hỏi người ra lệnh chọn nhóm nào.` };
}

type PostRow = ZaloPost & { asset?: { title: string } | null; image?: { id: string } | null; pin?: { title: string | null; board: { name: string } } | null };

/** Tên tư liệu đính kèm của một bài, để người ra lệnh biết bài lấy ảnh ở đâu (thư viện, mẫu Pinterest hay ảnh xưởng đã tạo). */
function mediaName(p: PostRow): string | null {
  if (p.asset) return p.asset.title;
  // bài mang logo khách (D180): pinId chỉ là mẫu làm kiểu, ảnh gửi đi là ảnh dựng logo
  if (p.sessionId) return p.imageId ? "logo của khách, dựng thử" : "logo của khách, đang dựng ảnh";
  if (p.pin) return `mẫu Pinterest ${p.pin.title?.trim() || p.pin.board.name}`;
  return p.image ? "ảnh mẫu đã tạo" : null;
}

/** Đổi một bài thành dòng hiển thị, cấp mã B cho bài còn sửa được. */
function viewOf(ctx: ToolCtx, p: PostRow, group: { name: string; requireApproval: boolean }): CarePostView {
  const editable = p.status === "PLANNED" || p.status === "FAILED";
  const approval = approvalState(p, group.requireApproval);
  return {
    code: editable ? refFor(ctx.thread.state, "B", p.id, `${whenLabel(p.scheduledAt, tz())} nhóm ${group.name}`) : null,
    scheduledAt: p.scheduledAt,
    kind: p.kind,
    text: p.text,
    status: p.status,
    media: mediaName(p),
    error: p.error,
    approval: approval === "NOT_NEEDED" ? null : approval,
  };
}

/** Các bài từ đầu hôm nay trở đi của một nhóm (không kể bài đã bỏ), theo giờ đăng. */
async function upcoming(groupId: string): Promise<PostRow[]> {
  await settleLogoPosts({ groupId }); // ảnh logo vừa dựng xong thì hiện ngay
  const from = zonedStartOfDay(todayKey(), tz()) ?? new Date();
  return db.zaloPost.findMany({
    where: { groupId, status: { not: "SKIPPED" }, scheduledAt: { gte: from } },
    orderBy: { scheduledAt: "asc" },
    take: 30,
    include: { asset: { select: { title: true } }, image: { select: { id: true } }, pin: { select: { title: true, board: { select: { name: true } } } } },
  });
}

/* ---------- Xem ---------- */

/**
 * Một hai dòng về phần tự học của nhóm (D152) để người xem kịch bản qua Zalo cũng biết lịch đang chạy thế nào: lịch tự chỉnh
 * hay cố định, lần đăng tới lúc nào, và hệ thống đã rút bài học chưa. Cùng hàm tính với trang web; lỗi thì bỏ qua dòng này.
 */
async function learningNote(groupId: string): Promise<string | null> {
  try {
    const group = await db.zaloGroup.findUnique({ where: { id: groupId }, select: { id: true, contactId: true, scheduleMode: true, fixedTimes: true, postsPerDay: true, postsPerWeek: true, learnedInsight: true } });
    if (!group) return null;
    const stats = (await loadCareStats({ groupIds: [groupId], days: LEARN_WINDOW_DAYS })).get(groupId);
    const perWeek = perWeekOf(group.postsPerWeek);
    const tomorrow = addDays(todayKey(), 1);
    const day = scheduleOf(group, stats, Array.from({ length: perWeek ? 7 : 1 }, (_, i) => addDays(tomorrow, i))).days[0];
    const times = day.times.map((t) => (t === day.trial ? `${t} (giờ đăng thử)` : t)).join(", ");
    const lessons = group.learnedInsight ? group.learnedInsight.split("\n").filter(Boolean).length : 0;
    const mode = scheduleModeOf(group.scheduleMode) === "FIXED" && group.fixedTimes ? "cố định" : "tự chỉnh theo phản hồi";
    return [
      perWeek ? `Lịch ${mode}, ${perWeek} bài mỗi tuần: ngày đăng tới là ${day.date.slice(8, 10)}/${day.date.slice(5, 7)} lúc ${times}.` : `Lịch ${mode}: ngày mai đăng lúc ${times}.`,
      lessons > 0 ? `Hệ thống đã tự rút ${lessons} bài học về nhóm này từ các bài đã đăng (xem ở web, tab Thiết lập nhóm).` : null,
    ]
      .filter(Boolean)
      .join(" ");
  } catch {
    return null;
  }
}

/** Ảnh sẽ đi kèm một bài, dạng JPEG; null = bài không có ảnh (chữ, video) hoặc ảnh chưa dựng xong. */
async function postPhoto(post: { kind: string; sessionId: string | null; asset: { path: string } | null; image: { finalPath: string | null } | null; pin: { sourceImageUrl: string } | null }): Promise<Buffer | null> {
  if (post.kind !== "IMAGE") return null;
  if (post.asset) return toJpeg(await getStorage().get(post.asset.path));
  if (post.image?.finalPath) return toJpeg(await getStorage().get(post.image.finalPath));
  if (!post.sessionId && post.pin) return fetchPinJpeg(post.pin.sourceImageUrl);
  return null;
}

/** Một bài đầy đủ: gửi ảnh vào cuộc chat rồi trả toàn bộ chữ, để người duyệt thấy đúng thứ khách sẽ thấy. */
async function showPost(ctx: ToolCtx, raw: string): Promise<ToolOutcome> {
  const l = await loadPost(ctx, raw);
  if (!("post" in l)) return l;
  await settleLogoPosts({ id: l.post.id });
  const post = await db.zaloPost.findUnique({
    where: { id: l.post.id },
    include: { group: { select: { name: true, requireApproval: true } }, asset: { select: { title: true, path: true } }, image: { select: { id: true, finalPath: true } }, pin: { select: { title: true, sourceImageUrl: true, board: { select: { name: true } } } } },
  });
  if (!post) return { final: "Bài này không còn trong hệ thống (có thể đã bị xóa trên web)." };

  let photoNote: string | null = null;
  try {
    const image = await postPhoto(post);
    const client = image ? await getChatClient(ctx.chat.chatId) : null;
    if (image && client) await shared().zaloSend(() => client.sendPhoto({ chatId: ctx.chat.chatId, image, fileName: `bai-${l.code}.jpg`, caption: `Ảnh của bài ${l.code}` }));
    else if (post.sessionId && !post.imageId) photoNote = `Ảnh logo đang được dựng, vài phút nữa anh/chị nhắn "xem ${l.code}" lại.`;
  } catch (e) {
    console.error(`Zalo agent: gửi ảnh bài ${l.code} lỗi:`, e instanceof Error ? e.message : e);
    photoNote = "Em chưa gửi được ảnh của bài này, anh/chị xem trên web giúp em.";
  }
  const approval = approvalState(post, post.group.requireApproval);
  const media = mediaName(post);
  const head = `${l.code} · nhóm "${post.group.name}" · ${whenLabel(post.scheduledAt, tz())}${approval === "WAITING" ? " (chờ duyệt)" : approval === "APPROVED" ? " (đã duyệt)" : ""}${media ? ` · ${media}` : ""}`;
  return { final: [head, "", post.text, photoNote ? `\n${photoNote}` : null, post.error ? `\nLỗi: ${post.error}` : null].filter((x) => x !== null).join("\n") };
}

export async function showCare(ctx: ToolCtx, args: { nhom?: string; bai?: string }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  if (args.bai?.trim()) return showPost(ctx, args.bai.trim());
  if (!args.nhom?.trim()) {
    const groups = await activeGroups();
    if (groups.length !== 1) {
      const rows = await db.zaloPost.findMany({ where: { status: { in: ["PLANNED", "FAILED"] }, groupId: { in: groups.map((g) => g.id) } }, select: { groupId: true, status: true, approvedAt: true } });
      return {
        final: groupsText(
          groups.map((g) => {
            const mine = rows.filter((r) => r.groupId === g.id);
            return {
              name: g.name,
              careEnabled: g.careEnabled,
              postsPerDay: g.postsPerDay,
              postsPerWeek: g.postsPerWeek,
              pending: mine.length,
              waiting: g.requireApproval ? mine.filter((r) => r.status === "PLANNED" && !r.approvedAt).length : 0,
              hasInsight: !!g.insight?.trim(),
            };
          }),
        ),
      };
    }
  }
  const g = await findGroup(args.nhom);
  if ("error" in g) return g;
  const posts = await upcoming(g.group.id);
  return {
    final: planText({
      note: await learningNote(g.group.id),
      head: posts.length > 0 ? `Kịch bản của nhóm "${g.group.name}" từ hôm nay (${posts.length} bài):` : `Nhóm "${g.group.name}" chưa có bài nào từ hôm nay. Anh/chị nhắn "lên kịch bản nhóm ${g.group.name}" để em soạn.`,
      posts: posts.map((p) => viewOf(ctx, p, g.group)),
      tz: tz(),
      autoRun: ctx.settings.careAutoRun,
    }).replace(/\n\(chưa có bài nào\)$/, ""),
  };
}

/* ---------- Lên kịch bản bằng AI ---------- */

// MAX_PLAN_DAYS nằm ở care-text.ts (file thuần) để /help đọc được con số mà không kéo theo CSDL
export { MAX_PLAN_DAYS } from "./care-text";

export async function planCare(ctx: ToolCtx, args: { nhom?: string; so_ngay?: number; tu_hom_nay?: boolean; yeu_cau?: string; anh_da_tao?: boolean }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  const g = await findGroup(args.nhom);
  if ("error" in g) return g;
  const days = args.so_ngay === undefined ? undefined : Math.min(MAX_PLAN_DAYS, Math.max(1, args.so_ngay));
  // anh_da_tao (D139): chỉ còn true khi chính người ra lệnh nhắc tới ảnh xưởng đã tạo (vòng lệnh đã bỏ cờ do AI tự bật)
  const useGenerated = args.anh_da_tao === true;
  const r = await generateCarePlan(g.group.id, { includeToday: !!args.tu_hom_nay, days, brief: args.yeu_cau?.trim() || null, useGenerated, actorId: ctx.user.id });
  if (!r.ok) return { final: `Em chưa lên được kịch bản cho nhóm "${g.group.name}": ${r.error}` };
  const posts = await upcoming(g.group.id);
  const notes: string[] = [...r.notes];
  if (perWeekOf(g.group.postsPerWeek)) notes.push(`Nhóm này đăng theo tuần (${perWeekOf(g.group.postsPerWeek)} bài) nên em lên cho 7 ngày tới.`);
  else if (args.so_ngay !== undefined && args.so_ngay > MAX_PLAN_DAYS) notes.push(`Mỗi lần em lên tối đa ${MAX_PLAN_DAYS} ngày; muốn dài hơn thì vài hôm nữa anh/chị nhắn em lên tiếp.`);
  if (useGenerated) notes.push("Lần này ảnh lấy từ ảnh xưởng đã tạo cho khách 30 ngày gần đây (theo lời anh/chị): anh/chị xem kỹ từng ảnh trên web trước khi bài lên nhóm.");
  else if (posts.some((p) => p.pin && !p.sessionId && p.status === "PLANNED")) notes.push('Ảnh trong bài em lấy từ kho mẫu Pinterest. Muốn dùng ảnh xưởng đã tạo thì nhắn rõ, ví dụ "lên kịch bản nhóm này, dùng ảnh đã tạo".');
  if (!g.group.insight?.trim()) notes.push("Nhóm này chưa có mô tả (khách là ai, quan tâm gì) nên bài còn chung chung. Anh/chị thêm mô tả ở web mục Kịch bản chăm sóc, hoặc nói rõ yêu cầu mỗi lần nhờ em lên kịch bản.");
  const kept = r.kept > 0 ? ` (giữ nguyên ${r.kept} bài đã chỉnh, đã duyệt hoặc đã đăng)` : "";
  return {
    final: planText({
      head:
        r.created > 0
          ? `Em đã lên ${r.created} bài cho nhóm "${g.group.name}"${args.yeu_cau?.trim() ? " theo yêu cầu của anh/chị" : ""}${kept}:`
          : `Em chưa lên thêm bài nào cho nhóm "${g.group.name}"${kept}. Các bài đang có:`,
      posts: posts.map((p) => viewOf(ctx, p, g.group)),
      tz: tz(),
      autoRun: ctx.settings.careAutoRun,
      note: notes.join("\n") || null,
    }),
  };
}

/* ---------- Sửa, thêm, bỏ ---------- */

type Loaded = { post: ZaloPost & { group: ZaloGroup }; code: string };

async function loadPost(ctx: ToolCtx, raw: string): Promise<Loaded | { error: string } | { final: string }> {
  const ref = resolveRef(ctx.thread.state, raw, "B");
  if ("error" in ref) return { error: `${ref.error} Mã bài (B…) lấy từ lệnh xem_kich_ban.` };
  const post = await db.zaloPost.findUnique({ where: { id: ref.id }, include: { group: true } });
  if (!post) return { final: "Bài này không còn trong hệ thống (có thể đã bị xóa trên web)." };
  return { post, code: raw.trim().toUpperCase() };
}

const NOT_EDITABLE: Record<string, string> = { SENT: "đã đăng", SENDING: "đang đăng", SKIPPED: "đã bỏ" };

/** Giờ đăng mới từ lời người ra lệnh; trả câu lỗi cho AI khi không đọc được, câu báo cho người ra lệnh khi giờ đã qua. */
function newTime(base: Date | null, ngay: string | undefined, gio: string | undefined): { at: Date } | { error: string } | { final: string } {
  const today = todayKey();
  const zone = tz();
  const day = ngay?.trim() ? parseDay(ngay, today) : base ? dayKeyOf(base, zone) : null;
  const clock = gio?.trim() ? parseClock(gio) : base ? clockOf(base, zone) : null;
  if (ngay?.trim() && !day) return { error: `Không đọc được ngày "${ngay}". Dùng "hôm nay", "mai", "thứ 6", hoặc DD/MM.` };
  if (gio?.trim() && !clock) return { error: `Không đọc được giờ "${gio}". Dùng dạng HH:MM, ví dụ 20:00.` };
  if (!day || !clock) return { error: "Thiếu ngày hoặc giờ đăng." };
  const at = zonedDateTime(day, clock, zone);
  if (!at) return { error: "Ngày giờ không hợp lệ." };
  if (at.getTime() < Date.now() + 60_000) return { final: `Giờ ${whenLabel(at, zone)} đã qua rồi ạ. Anh/chị cho em giờ khác, hoặc nhắn "đăng ngay" nếu muốn đăng luôn.` };
  if (at.getTime() > Date.now() + 60 * 86400_000) return { final: "Em chỉ xếp lịch trong 60 ngày tới thôi ạ." };
  return { at };
}

export async function editCarePost(ctx: ToolCtx, args: { bai: string; noi_dung?: string; viet_lai?: string; ngay?: string; gio?: string }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  const l = await loadPost(ctx, args.bai);
  if (!("post" in l)) return l;
  const { post, code } = l;
  if (post.status !== "PLANNED" && post.status !== "FAILED") return { final: `Bài ${code} ${NOT_EDITABLE[post.status] ?? "không còn sửa được"} nên em không sửa được nữa ạ.` };
  const verbatim = args.noi_dung?.trim();
  const rewrite = args.viet_lai?.trim();
  const retime = !!(args.ngay?.trim() || args.gio?.trim());
  if (!verbatim && !rewrite && !retime) return { error: "Chưa rõ sửa gì ở bài này. Cần ít nhất một trong: noi_dung (nguyên văn mới), viet_lai (yêu cầu sửa bằng lời), ngay, gio. Hỏi lại người ra lệnh." };

  let at = post.scheduledAt;
  if (retime) {
    const t = newTime(post.scheduledAt, args.ngay, args.gio);
    if (!("at" in t)) return t;
    at = t.at;
  }
  let text = post.text;
  if (verbatim) text = verbatim.slice(0, 4000);
  else if (rewrite) {
    const w = await writeCarePost({ groupId: post.groupId, instruction: rewrite, current: post.text });
    if (!w.ok) return { final: `Em chưa viết lại được bài ${code}: ${w.error}` };
    text = w.text;
  }
  // đổi chữ thì phải duyệt lại; chỉ dời giờ thì lời duyệt còn nguyên
  const changed = text !== post.text;
  // Sửa có điều kiện trạng thái: bài vừa được đăng (tự động) trong lúc đang sửa thì không ghi đè
  const res = await db.zaloPost.updateMany({
    where: { id: post.id, status: { in: ["PLANNED", "FAILED"] } },
    data: { text, scheduledAt: at, status: "PLANNED", error: null, editedAt: new Date(), editedByUserId: ctx.user.id, ...(changed ? { approvedAt: null, approvedByUserId: null } : {}) },
  });
  if (res.count === 0) return { final: `Bài ${code} vừa được đăng hoặc đang đăng nên em không sửa được nữa ạ.` };
  refFor(ctx.thread.state, "B", post.id, `${whenLabel(at, tz())} nhóm ${post.group.name}`);
  const what = [verbatim || rewrite ? "nội dung" : null, retime ? "giờ đăng" : null].filter(Boolean).join(" và ");
  const again = changed && post.group.requireApproval ? `\n\nBài đang chờ duyệt: xem ổn thì nhắn "duyệt ${code}".` : "";
  return { final: `Em đã sửa ${what} của ${code} (nhóm "${post.group.name}"), đăng lúc ${whenLabel(at, tz())}:\n\n${text}${again}` };
}

export async function addCarePost(ctx: ToolCtx, args: { nhom?: string; noi_dung?: string; y_tuong?: string; ngay?: string; gio?: string }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  const g = await findGroup(args.nhom);
  if ("error" in g) return g;
  const verbatim = args.noi_dung?.trim();
  const idea = args.y_tuong?.trim();
  if (!verbatim && !idea) return { error: "Thiếu nội dung bài. Cần noi_dung (nguyên văn) hoặc y_tuong (ý để AI viết). Hỏi lại người ra lệnh." };

  let at: Date;
  if (!args.ngay?.trim() && !args.gio?.trim()) {
    at = new Date(Math.ceil((Date.now() + 3600_000) / 300_000) * 300_000); // không nêu giờ: 1 tiếng nữa, làm tròn 5 phút
  } else {
    if (args.ngay?.trim() && !args.gio?.trim()) return { error: `Có ngày nhưng chưa có giờ đăng. Hỏi người ra lệnh đăng lúc mấy giờ.` };
    // chỉ nêu giờ: hôm nay, mà giờ đó đã qua thì là ngày mai
    let t = newTime(null, args.ngay?.trim() || "hôm nay", args.gio);
    if (!args.ngay?.trim() && "final" in t) t = newTime(null, "mai", args.gio);
    if (!("at" in t)) return t;
    at = t.at;
  }
  let text: string;
  if (verbatim) text = verbatim.slice(0, 4000);
  else {
    const w = await writeCarePost({ groupId: g.group.id, instruction: idea! });
    if (!w.ok) return { final: `Em chưa viết được bài: ${w.error}` };
    text = w.text;
  }
  // editedAt có giá trị để lần lên kịch bản sau không xóa mất bài thêm tay này
  const post = await db.zaloPost.create({ data: { groupId: g.group.id, scheduledAt: at, kind: "TEXT", text, aiGenerated: !verbatim, reason: "Thêm qua Zalo", editedAt: new Date(), editedByUserId: ctx.user.id } });
  const code = refFor(ctx.thread.state, "B", post.id, `${whenLabel(at, tz())} nhóm ${g.group.name}`);
  const run = g.group.requireApproval
    ? `Bài đang chờ duyệt: nhắn "duyệt ${code}" để bài được tự đăng.`
    : ctx.settings.careAutoRun
      ? "Bài sẽ tự đăng đúng giờ."
      : `Máy chủ chưa bật tự đăng: tới lúc đó anh/chị nhắn "đăng ${code}" hoặc bấm đăng trên web.`;
  return { final: `Em đã thêm bài ${code} vào nhóm "${g.group.name}", đăng lúc ${whenLabel(at, tz())}:\n\n${text}\n\n${run} Muốn đổi thì nhắn "sửa ${code} ...", muốn đăng luôn thì nhắn "đăng ${code} ngay".` };
}

export async function skipCarePosts(ctx: ToolCtx, args: { bai: string[] }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  if (args.bai.length === 0) return { error: "Thiếu mã bài cần bỏ (B…). Chưa có mã thì ra lệnh xem_kich_ban trước." };
  const done: string[] = [];
  const kept: string[] = [];
  for (const raw of args.bai) {
    const l = await loadPost(ctx, raw);
    if ("error" in l) return l;
    if ("final" in l) {
      kept.push(`${raw.toUpperCase()} (không còn trong hệ thống)`);
      continue;
    }
    const res = await db.zaloPost.updateMany({ where: { id: l.post.id, status: { in: ["PLANNED", "FAILED"] } }, data: { status: "SKIPPED" } });
    if (res.count > 0) done.push(l.code);
    else kept.push(`${l.code} (${NOT_EDITABLE[l.post.status] ?? "không đổi được"})`);
  }
  const out: string[] = [];
  if (done.length > 0) out.push(`Em đã bỏ ${done.join(", ")}, các bài này sẽ không đăng nữa.`);
  if (kept.length > 0) out.push(`Không bỏ được: ${kept.join(", ")}.`);
  return { final: out.join("\n") };
}

/* ---------- Duyệt bài (D180) ---------- */

/** Duyệt (hoặc bỏ duyệt) theo mã bài, hoặc mọi bài đang chờ của một nhóm. */
export async function approveCare(ctx: ToolCtx, args: { bai?: string[]; nhom?: string; bo_duyet?: boolean }): Promise<ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  const undo = args.bo_duyet === true;
  const codes = new Map<string, string>(); // id bài -> mã B
  if (args.bai?.length) {
    for (const raw of args.bai) {
      const l = await loadPost(ctx, raw);
      if (!("post" in l)) return l;
      codes.set(l.post.id, l.code);
    }
  } else {
    const g = await findGroup(args.nhom);
    if ("error" in g) return g;
    const posts = await db.zaloPost.findMany({
      where: { groupId: g.group.id, status: "PLANNED", scheduledAt: { gte: new Date(Date.now() - LATE_LIMIT_MS) }, approvedAt: undo ? { not: null } : null },
      orderBy: { scheduledAt: "asc" },
      take: 30,
      select: { id: true, scheduledAt: true },
    });
    if (posts.length === 0) return { final: `Nhóm "${g.group.name}" không có bài nào ${undo ? "đã duyệt mà chưa đăng" : "đang chờ duyệt"}.` };
    for (const p of posts) codes.set(p.id, refFor(ctx.thread.state, "B", p.id, `${whenLabel(p.scheduledAt, tz())} nhóm ${g.group.name}`));
  }
  const ids = [...codes.keys()];
  if (undo) {
    const n = await unapprovePosts(ids);
    return { final: n > 0 ? `Em đã bỏ duyệt ${[...codes.values()].join(", ")}, các bài này chưa đăng cho tới khi được duyệt lại.` : "Không có bài nào còn chờ đăng để bỏ duyệt ạ." };
  }
  const r = await approvePosts(ids, ctx.user.id);
  const out: string[] = [];
  if (r.approved.length > 0) {
    const rows = await db.zaloPost.findMany({ where: { id: { in: r.approved } }, orderBy: { scheduledAt: "asc" }, select: { id: true, scheduledAt: true, group: { select: { name: true } } } });
    out.push(`Em đã duyệt ${rows.length} bài:`, ...rows.map((p) => `• ${codes.get(p.id)} · ${whenLabel(p.scheduledAt, tz())} · nhóm "${p.group.name}"`));
    out.push(
      !ctx.settings.careAutoRun
        ? "Máy chủ chưa bật tự đăng đúng giờ: tới lúc đó anh/chị nhắn đăng, hoặc bấm đăng trên web."
        : rows.some((p) => p.scheduledAt.getTime() <= Date.now())
          ? "Bài đã tới giờ sẽ đăng trong khoảng 10 phút, các bài còn lại tự đăng đúng giờ."
          : "Các bài này sẽ tự đăng đúng giờ.",
    );
  }
  if (r.refused.length > 0) out.push(`Chưa duyệt được: ${r.refused.map((x) => `${codes.get(x.id)} (${x.why})`).join(", ")}.`);
  return { final: out.join("\n") };
}

/* ---------- Đăng ngay (hỏi xác nhận trước) ---------- */

/** Chuẩn bị việc đăng ngay một bài: trả về câu tả để nơi gọi lưu thành việc chờ xác nhận. Đăng vào nhóm khách là việc không rút lại được. */
export async function preparePublish(ctx: ToolCtx, args: { bai: string }): Promise<{ postId: string; groupName: string; summary: string } | ToolOutcome> {
  const blocked = gate(ctx);
  if (blocked) return blocked;
  const l = await loadPost(ctx, args.bai);
  if (!("post" in l)) return l;
  const { post, code } = l;
  if (post.status !== "PLANNED" && post.status !== "FAILED") return { final: `Bài ${code} ${NOT_EDITABLE[post.status] ?? "không đăng được"} rồi ạ.` };
  if (post.sessionId && !post.imageId) {
    await settleLogoPosts({ id: post.id });
    const ready = await db.zaloPost.findUnique({ where: { id: post.id }, select: { imageId: true } });
    if (!ready?.imageId) return { final: `Ảnh logo của bài ${code} chưa dựng xong, chờ vài phút rồi nhắn lại giúp em ạ.` };
  }
  const kind = post.kind === "TEXT" ? "" : post.sessionId ? " (kèm ảnh logo của khách)" : post.kind === "IMAGE" ? " (kèm ảnh)" : " (kèm video)";
  return { postId: post.id, groupName: post.group.name, summary: `Em sẽ đăng NGAY bài ${code}${kind} vào nhóm "${post.group.name}": ${preview(post.text, 220)}` };
}
