import "server-only";
import { chatErrorNotice, getChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { buildLearnPrompt, learningDue, planSchedule, readLearned, scheduleModeOf, type SchedulePlan } from "./care-learn";
import { performanceNotes } from "./care-stats";
import { loadCareStats, measureDuePosts, type GroupStats } from "./care-stats-load";
import { CARE_BOARD } from "@/lib/pinterest/board-use";
import { getEnv } from "@/lib/env";
import { todayKey } from "@/lib/jobs/limits";
import { shared } from "@/lib/jobs/throttle";
import { getKnowledgeForAI, getMaterialsText, recordKnowledgeUse } from "@/lib/knowledge";
import { addDays } from "@/lib/stats/range";
import { getStorage } from "@/lib/storage";
import { zonedStartOfDay } from "@/lib/time";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import {
  buildPlanPrompt,
  buildPostPrompt,
  MAX_PIN_CHOICES,
  mixPinsAcrossBoards,
  parsePlan,
  pinLabel,
  PINS_PER_BOARD,
  readPostText,
  summarizeWeather,
  upcomingHolidays,
  zonedDateTime,
  type MediaChoice,
  type MediaSource,
  type WeatherDay,
} from "./care-plan";
import { ZaloError } from "./client";
import { getBotClient, NO_BOT_MESSAGE } from "./index";
import { getZaloSettings } from "./settings";
import { splitMessage, stripMarkdown } from "./text";
import { toJpeg } from "@/lib/imaging/webp";

/** Kịch bản chăm sóc nhóm Zalo: AI lên kịch bản, người dùng chỉnh, bấm đăng (hoặc máy chủ tự đăng khi bật chạy tự động). */

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/* ---------- Tư liệu để đính kèm ---------- */

export type MediaOption = { code: string; kind: "IMAGE" | "VIDEO"; label: string; source: MediaSource; assetId?: string; imageId?: string; pinId?: string };

/**
 * Nguồn tư liệu cần lấy (D139). Thư viện tải lên luôn có. `pins`: mẫu trong kho Pinterest đã đồng bộ, kèm `groupId` để bỏ
 * các mẫu nhóm đó đã nhận. `generated`: ảnh xưởng đã tạo cho khách trong 30 ngày, CHỈ bật khi người dùng bảo dùng (ảnh đó là
 * mẫu làm riêng cho từng khách, không tự đem đăng vào nhóm khác).
 */
export type MediaScope = { pins?: boolean; groupId?: string | null; generated?: boolean };

/** Mẫu Pinterest để AI chọn: mỗi board vài mẫu mới nhất mà nhóm này chưa nhận, trộn đều giữa các board. */
async function loadPinOptions(groupId: string | null | undefined) {
  // chỉ board quản trị viên để "Dùng cho kịch bản Zalo" và không bị ẩn (Hệ thống > Kết nối > Pinterest)
  const boards = await db.pinterestBoard.findMany({ where: { ...CARE_BOARD, pins: { some: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  if (boards.length === 0) return [];
  // chưa nằm trong bài nào còn hiệu lực của nhóm, và chưa được gửi vào nhóm qua "Nhận mẫu Pinterest" (D127)
  const unused = groupId ? { carePosts: { none: { groupId, status: { not: "SKIPPED" as const } } }, zaloDeliveries: { none: { groupId, status: "SENT" as const } } } : {};
  const [tagOptions, perBoard] = await Promise.all([
    db.materialOption.findMany({ where: { type: "STYLE_TAG" }, select: { value: true, label: true } }),
    Promise.all(
      boards.map((b) =>
        db.pinterestPin.findMany({
          where: { boardId: b.id, ...unused },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: PINS_PER_BOARD,
          select: { id: true, title: true, description: true, altText: true, styleTags: { select: { value: true } } },
        }),
      ),
    ),
  ]);
  const tagLabel = new Map(tagOptions.map((t) => [t.value, t.label]));
  const byBoard = perBoard.map((pins, i) => pins.map((p) => ({ ...p, boardName: boards[i].name })));
  // số ngày tính từ mốc 1970: mỗi ngày bắt đầu trộn từ một board khác
  return mixPinsAcrossBoards(byBoard, MAX_PIN_CHOICES, Math.floor(Date.now() / 86400_000)).map((p) => ({
    id: p.id,
    label: pinLabel({ boardName: p.boardName, title: p.title, description: p.description, altText: p.altText, tags: p.styleTags.map((t) => tagLabel.get(t.value) ?? t.value) }),
  }));
}

/**
 * Tư liệu để đính kèm bài: ảnh/video trong thư viện (mã A), mẫu Pinterest đã đồng bộ (mã M) và, chỉ khi được bảo, ảnh xưởng
 * đã tạo trong 30 ngày gần đây (mã I).
 */
export async function loadMediaOptions(scope: MediaScope = {}): Promise<MediaOption[]> {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [assets, pins, images] = await Promise.all([
    db.zaloAsset.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    scope.pins ? loadPinOptions(scope.groupId) : [],
    scope.generated
      ? db.generatedImage.findMany({
          where: { status: "SUCCESS", retries: { none: {} }, finalPath: { not: null }, createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: { id: true, kind: true, layoutSnapshot: true, session: { select: { logo: { select: { brand: { select: { name: true } } } } } } },
        })
      : [],
  ]);
  const out: MediaOption[] = [];
  assets.forEach((a, i) => {
    out.push({ code: `A${i + 1}`, kind: a.kind === "VIDEO" ? "VIDEO" : "IMAGE", label: `${a.title}${a.description ? ` - ${a.description.slice(0, 120)}` : ""}`, source: "LIBRARY", assetId: a.id });
  });
  pins.forEach((p, i) => {
    out.push({ code: `M${i + 1}`, kind: "IMAGE", label: p.label, source: "PIN", pinId: p.id });
  });
  images.forEach((img, i) => {
    const snap = img.layoutSnapshot as { title?: string; imageNumber?: number; design?: { styleName?: string } } | null;
    const what = img.kind === "DESIGN" ? `thiết kế ${snap?.design?.styleName ?? ""}`.trim() : `catalog${snap?.imageNumber ? ` ảnh ${snap.imageNumber}` : ""}`;
    out.push({ code: `I${i + 1}`, kind: "IMAGE", label: `Mẫu của ${img.session.logo.brand.name} (${what})`, source: "GENERATED", imageId: img.id });
  });
  return out;
}

/* ---------- Thời tiết ---------- */

async function fetchWeather(lat: number, lon: number, tz: string): Promise<WeatherDay[]> {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=${encodeURIComponent(tz)}&forecast_days=5`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    return summarizeWeather(((await res.json()) as { daily?: Parameters<typeof summarizeWeather>[0] }).daily);
  } catch {
    return []; // không lấy được thời tiết thì AI dựa vào mùa
  }
}

/* ---------- Lên kịch bản ---------- */

export type PlanResult = { ok: true; created: number; kept: number } | { ok: false; error: string };

function nowLabel(tz: string): string {
  return new Intl.DateTimeFormat("vi-VN", { timeZone: tz, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
}

/**
 * Nhờ AI lên kịch bản cho một nhóm. Bài đã lên sẵn mà người dùng chưa chỉnh và chưa đăng thì được thay mới;
 * bài người dùng đã chỉnh hoặc đã đăng thì giữ nguyên.
 *
 * Ảnh cho bài lấy từ kho mẫu Pinterest đã đồng bộ (D139). `useGenerated` = người ra lệnh bảo dùng ảnh xưởng đã tạo: lần đó
 * AI chọn trong ảnh đã tạo thay cho mẫu Pinterest. Lượt tự động của máy chủ không bao giờ bật cờ này.
 */
export async function generateCarePlan(groupId: string, opts?: { includeToday?: boolean; days?: number; brief?: string | null; useGenerated?: boolean }): Promise<PlanResult> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.care) return { ok: false, error: "Kịch bản chăm sóc đang tắt (Quản trị > Zalo)." };
  const group = await db.zaloGroup.findUnique({ where: { id: groupId } });
  if (!group) return { ok: false, error: "Không tìm thấy nhóm." };

  const env = getEnv();
  const tz = env.APP_TIMEZONE;
  const today = todayKey();
  const horizon = Math.min(3, Math.max(1, opts?.days ?? s.careHorizonDays));
  const start = opts?.includeToday ? today : addDays(today, 1);
  const days = Array.from({ length: horizon }, (_, i) => addDays(start, i));
  const postsPerDay = Math.min(3, Math.max(1, group.postsPerDay));

  // Tự học (D152): ghi kết quả các bài đã đủ 24 giờ, rồi rút lại bài học của nhóm nếu đã có đủ bài mới. Cả hai bước hỏng thì
  // vẫn lên kịch bản như thường (chỉ là chưa có số liệu mới), nên lỗi ở đây không được làm dừng việc chính.
  await measureDuePosts([groupId]).catch((e) => console.error("Kịch bản chăm sóc: không ghi được kết quả đo:", errText(e)));
  const learning = await refreshGroupLearning(groupId).catch(() => null);
  const learned = learning?.ok ? learning.learned : group.learnedInsight;

  const [knowledge, media, recent, weather, materials, groupChat, stats] = await Promise.all([
    getKnowledgeForAI({ role: "CARE_PLANNER", question: group.insight ?? "" }),
    loadMediaOptions(opts?.useGenerated ? { generated: true } : { pins: true, groupId }),
    db.zaloPost.findMany({ where: { groupId, status: { in: ["SENT", "PLANNED"] } }, orderBy: { createdAt: "desc" }, take: 12, select: { text: true } }),
    s.careWeather ? fetchWeather(s.careLatitude, s.careLongitude, tz) : Promise.resolve([]),
    getMaterialsText("CARE_PLANNER", group.insight ?? ""),
    db.zaloContact.findUnique({ where: { chatId: group.chatId }, select: { id: true } }),
    // hiệu quả bài đã đăng 60 ngày gần đây, để AI viết theo kiểu bài nhóm này hay phản hồi; lỗi thì bỏ qua, vẫn lên kịch bản
    loadCareStats({ groupIds: [groupId], days: 60 })
      .then((m) => m.get(groupId) ?? null)
      .catch(() => null),
  ]);
  const groupMessages = groupChat
    ? await db.zaloMessage.findMany({ where: { contactId: groupChat.id, direction: "IN", kind: "TEXT" }, orderBy: { createdAt: "desc" }, take: 15, select: { text: true } })
    : [];

  // Lịch của từng ngày (D152): giờ cố định người dùng đặt, hoặc hệ thống tự chọn số bài và giờ theo phản hồi của nhóm.
  // Giờ đã qua của hôm nay thì bỏ (lên kịch bản "tính cả hôm nay" lúc giữa ngày).
  const schedule = planSchedule({ mode: scheduleModeOf(group.scheduleMode), fixedTimes: group.fixedTimes, max: postsPerDay, posts: stats?.measured ?? [], days });
  const earliest = Date.now() + 5 * 60_000;
  const slotList = schedule.days
    .map((d) => ({ date: d.date, times: d.times.filter((t) => (zonedDateTime(d.date, t, tz)?.getTime() ?? 0) >= earliest) }))
    .filter((d) => d.times.length > 0);
  if (slotList.length === 0) return { ok: false, error: "Các giờ đăng của những ngày này đều đã qua. Hãy lên kịch bản cho ngày mai, hoặc đổi giờ đăng của nhóm." };
  const slots = new Map(slotList.map((d) => [d.date, d.times]));

  const choices: MediaChoice[] = media.map((m) => ({ code: m.code, kind: m.kind, label: m.label, source: m.source }));
  const { system, user } = buildPlanPrompt({
    now: nowLabel(tz),
    days,
    postsPerDay,
    groupName: group.name,
    insight: group.insight ?? "",
    workshopName: knowledge.workshopName,
    location: s.careLocationName,
    weather: weather.filter((w) => days.includes(w.date)),
    holidays: upcomingHolidays(today, horizon + 4),
    recentPosts: recent.map((r) => r.text),
    recentGroupMessages: groupMessages.map((m) => m.text ?? "").filter(Boolean),
    materials,
    media: choices,
    knowledge: knowledge.text,
    brief: opts?.brief ?? null,
    performance: stats ? performanceNotes(stats.summary, stats.best) : "",
    slots: slotList,
    learned,
  });
  void recordKnowledgeUse({ role: "CARE_PLANNER", question: `Kịch bản chăm sóc nhóm ${group.name}`, usedIds: knowledge.usedIds, droppedIds: knowledge.droppedIds, unknown: false });

  const ask = async () =>
    (
      await getChatProvider().complete({
        model: s.chatModel,
        messages: [
          { role: "system", content: [{ type: "text", text: system }] },
          { role: "user", content: [{ type: "text", text: user }] },
        ],
        signal: AbortSignal.timeout(90_000),
      })
    ).text;
  const singleUseCodes = new Set(media.filter((m) => m.source === "PIN").map((m) => m.code));
  const read = (raw: string) => parsePlan(raw, { days, postsPerDay, mediaCodes: new Map(media.map((m) => [m.code, m.kind])), now: new Date(), tz, singleUseCodes, slots });

  // Model thỉnh thoảng trả về khối không đọc được (D121): hỏi lại một lần rồi mới báo lỗi, để người dùng khỏi phải bấm lại
  let planned: ReturnType<typeof parsePlan> | undefined;
  let parseError = "";
  try {
    for (let attempt = 0; attempt < 2 && !planned; attempt++) {
      const raw = await ask();
      try {
        planned = read(raw);
      } catch (e) {
        parseError = errText(e);
        console.error("Kịch bản chăm sóc: AI trả về khối không đọc được:", raw.slice(0, 500));
      }
    }
  } catch (e) {
    console.error("Kịch bản chăm sóc: không gọi được AI:", errText(e));
    return { ok: false, error: chatErrorNotice(e) };
  }
  if (!planned) return { ok: false, error: `AI trả về kịch bản không đọc được, hãy thử lại. (${parseError})` };
  if (planned.length === 0) return { ok: false, error: "AI chưa tạo được bài hợp lệ nào (sai giờ hoặc sai ngày), hãy thử lại." };

  const rangeStart = zonedStartOfDay(days[0], tz)!;
  const rangeEnd = zonedStartOfDay(addDays(days[days.length - 1], 1), tz)!;
  const byCode = new Map(media.map((m) => [m.code, m]));

  const kept = await db.zaloPost.count({ where: { groupId, scheduledAt: { gte: rangeStart, lt: rangeEnd }, OR: [{ editedAt: { not: null } }, { status: { not: "PLANNED" } }] } });
  await db.$transaction([
    db.zaloPost.deleteMany({ where: { groupId, status: "PLANNED", editedAt: null, scheduledAt: { gte: rangeStart, lt: rangeEnd } } }),
    db.zaloPost.createMany({
      data: planned.map((p) => {
        const m = p.mediaCode ? byCode.get(p.mediaCode) : undefined;
        return { groupId, scheduledAt: p.scheduledAt, kind: p.kind, text: p.text, assetId: m?.assetId ?? null, imageId: m?.imageId ?? null, pinId: m?.pinId ?? null, reason: p.reason, topic: p.topic };
      }),
    }),
  ]);
  return { ok: true, created: planned.length, kept };
}

/* ---------- Tự học: lịch đang áp dụng và bài học của nhóm (D152) ---------- */

/** Số ngày số liệu dùng để tính lịch và rút bài học: đủ dài để có bài, đủ ngắn để theo kịp thay đổi của nhóm. */
export const LEARN_WINDOW_DAYS = 60;

/**
 * Lịch hệ thống sẽ dùng cho một nhóm vào các ngày cho trước, kèm lý do, để trang Kịch bản chăm sóc và trợ lý Zalo cho người
 * dùng thấy. Cùng một hàm tính (planSchedule) với lúc lên kịch bản thật nên điều hiện ra đúng là điều sẽ chạy.
 */
export function scheduleOf(group: { scheduleMode: string; fixedTimes: string | null; postsPerDay: number }, stats: GroupStats | null | undefined, days: string[]): SchedulePlan {
  return planSchedule({ mode: scheduleModeOf(group.scheduleMode), fixedTimes: group.fixedTimes, max: Math.min(3, Math.max(1, group.postsPerDay)), posts: stats?.measured ?? [], days });
}

export type LearnResult = { ok: true; learned: string | null; updated: boolean; note: string } | { ok: false; error: string };

/**
 * Rút (lại) "bài học của nhóm" từ kết quả các bài đã đăng: một lượt hỏi AI, lưu vào zalo_groups.learnedInsight. Không `force`
 * thì chỉ chạy khi đã có đủ bài mới kể từ lần học trước (learningDue), nên gọi trước mỗi lần lên kịch bản cũng không tốn thêm
 * token ngoài những lần thật sự có cái mới để học. AI trả lời không đọc được thì giữ nguyên bài học cũ.
 */
export async function refreshGroupLearning(groupId: string, opts: { force?: boolean } = {}): Promise<LearnResult> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.care) return { ok: false, error: "Kịch bản chăm sóc đang tắt." };
  const group = await db.zaloGroup.findUnique({ where: { id: groupId }, select: { name: true, insight: true, learnedInsight: true, learnedPosts: true } });
  if (!group) return { ok: false, error: "Không tìm thấy nhóm." };

  const stats = (await loadCareStats({ groupIds: [groupId], days: LEARN_WINDOW_DAYS })).get(groupId);
  const measured = stats?.measured.length ?? 0;
  const due = learningDue({ measured, learnedPosts: group.learnedPosts, hasLearned: !!group.learnedInsight });
  if (!stats || (!due && !opts.force)) return { ok: true, learned: group.learnedInsight, updated: false, note: "Chưa có đủ bài mới để học lại." };
  if (measured < 3) return { ok: true, learned: group.learnedInsight, updated: false, note: `Nhóm mới có ${measured} bài đã đăng trong ${LEARN_WINDOW_DAYS} ngày qua, chưa đủ để rút bài học.` };

  const knowledge = await getKnowledgeForAI({ role: "CARE_PLANNER", question: group.insight ?? "" });
  const { system, user } = buildLearnPrompt({
    workshopName: knowledge.workshopName,
    groupName: group.name,
    insight: group.insight ?? "",
    performance: performanceNotes(stats.summary, stats.best),
    hours: scheduleOf({ scheduleMode: "AUTO", fixedTimes: null, postsPerDay: 3 }, stats, []).hours,
    best: stats.best,
    silent: stats.silent,
    customerReplies: stats.replyTexts,
    previous: group.learnedInsight,
  });
  const ask = async () =>
    readLearned(
      (
        await getChatProvider().complete({
          model: s.chatModel,
          messages: [
            { role: "system", content: [{ type: "text", text: system }] },
            { role: "user", content: [{ type: "text", text: user }] },
          ],
          signal: AbortSignal.timeout(60_000),
        })
      ).text,
    );
  let learned: string | null;
  try {
    learned = (await ask()) ?? (await ask()); // không đọc được thì hỏi lại một lần (D121)
  } catch (e) {
    console.error("Bài học của nhóm: không gọi được AI:", errText(e));
    return { ok: false, error: chatErrorNotice(e) };
  }
  if (!learned) return { ok: false, error: "AI chưa rút được bài học đọc được, hệ thống giữ bài học cũ. Hãy thử lại sau." };
  await db.zaloGroup.update({ where: { id: groupId }, data: { learnedInsight: learned, learnedAt: new Date(), learnedPosts: measured } });
  return { ok: true, learned, updated: true, note: `Đã rút bài học từ ${measured} bài đã đăng.` };
}

/* ---------- Viết hoặc viết lại một bài theo yêu cầu ---------- */

export type WriteResult = { ok: true; text: string } | { ok: false; error: string };

/**
 * Nhờ AI viết MỘT bài mới theo ý tưởng, hoặc viết lại bài đang có theo yêu cầu (trợ lý Zalo: "sửa B2 ngắn gọn hơn",
 * "thêm bài chúc cuối tuần"). Dùng cùng kho kiến thức công khai với việc lên kịch bản; không lưu gì, nơi gọi tự lưu.
 */
export async function writeCarePost(input: { groupId: string; instruction: string; current?: string | null }): Promise<WriteResult> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.care) return { ok: false, error: "Kịch bản chăm sóc đang tắt (Quản trị > Zalo)." };
  const group = await db.zaloGroup.findUnique({ where: { id: input.groupId }, select: { name: true, insight: true } });
  if (!group) return { ok: false, error: "Không tìm thấy nhóm." };
  const knowledge = await getKnowledgeForAI({ role: "CARE_PLANNER", question: `${input.instruction} ${group.insight ?? ""}` });
  const { system, user } = buildPostPrompt({ workshopName: knowledge.workshopName, groupName: group.name, insight: group.insight ?? "", knowledge: knowledge.text, instruction: input.instruction, current: input.current });
  const ask = async () =>
    readPostText(
      (
        await getChatProvider().complete({
          model: s.chatModel,
          messages: [
            { role: "system", content: [{ type: "text", text: system }] },
            { role: "user", content: [{ type: "text", text: user }] },
          ],
          signal: AbortSignal.timeout(60_000),
        })
      ).text,
    );
  try {
    const text = (await ask()) ?? (await ask()); // không đọc được thì hỏi lại một lần
    return text ? { ok: true, text } : { ok: false, error: "AI chưa viết được bài, hãy thử lại." };
  } catch (e) {
    console.error("Viết bài chăm sóc: không gọi được AI:", errText(e));
    return { ok: false, error: chatErrorNotice(e) };
  }
}

/* ---------- Đăng ---------- */

export type PublishResult = { ok: true } | { ok: false; error: string };

/** Đăng một bài vào nhóm ngay. Bài đã đăng hoặc đang đăng thì từ chối (không đăng trùng). */
export async function publishPost(postId: string): Promise<PublishResult> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.care) return { ok: false, error: "Zalo hoặc kịch bản chăm sóc đang tắt." };

  const claimed = await db.zaloPost.updateMany({ where: { id: postId, status: { in: ["PLANNED", "FAILED"] } }, data: { status: "SENDING", error: null } });
  if (claimed.count === 0) return { ok: false, error: "Bài này đã đăng, đang đăng hoặc đã bị bỏ qua." };

  const post = await db.zaloPost.findUnique({ where: { id: postId }, include: { group: true, asset: true, image: true, pin: { select: { pinterestPinId: true, sourceImageUrl: true } } } });
  if (!post) return { ok: false, error: "Không tìm thấy bài." };

  const fail = async (error: string): Promise<PublishResult> => {
    await db.zaloPost.update({ where: { id: postId }, data: { status: "FAILED", error } });
    return { ok: false, error };
  };
  if (!post.group.isActive) return fail("Nhóm đang tắt.");
  const client = await getBotClient(post.group.botId); // đăng bằng đúng bot đang ở trong nhóm
  if (!client) return fail(NO_BOT_MESSAGE);

  try {
    await shared().zaloSend(async () => {
      const storage = getStorage();
      const chatId = post.group.chatId;
      const text = stripMarkdown(post.text);
      if (post.kind === "TEXT") {
        for (const chunk of splitMessage(text)) {
          await client.sendMessage(chatId, chunk);
        }
        return;
      }
      // Mẫu Pinterest (D139): tải ảnh gốc từ CDN của Pinterest lúc đăng, đổi sang JPEG, giống lúc bot gửi mẫu mới vào nhóm (D127)
      if (post.kind === "IMAGE" && post.pin && !post.asset && !post.image) {
        const image = await fetchPinJpeg(post.pin.sourceImageUrl);
        await client.sendPhoto({ chatId, image, fileName: `pinterest-${post.pin.pinterestPinId}.jpg`, caption: text.slice(0, 2000) });
        if (text.length > 2000) for (const chunk of splitMessage(text.slice(2000))) await client.sendMessage(chatId, chunk);
        return;
      }
      const path = post.asset?.path ?? post.image?.finalPath;
      if (!path) throw new Error("Bài này thiếu ảnh/video đính kèm. Chọn lại tư liệu rồi đăng.");
      const raw = await storage.get(path);
      // ảnh mẫu đã tạo lưu dạng WebP: gửi Zalo bằng JPEG. Ảnh/video do người dùng tải lên giữ nguyên.
      const fromGenerated = !post.asset && !!post.image;
      const data = fromGenerated && post.kind === "IMAGE" ? await toJpeg(raw) : raw;
      if (post.kind === "IMAGE") {
        const fileName = fromGenerated ? `${post.image!.id}.jpg` : (path.split("/").pop() ?? "anh.jpg");
        await client.sendPhoto({ chatId, image: data, fileName, caption: text.slice(0, 2000) });
      } else {
        if (data.length > MAX_VIDEO_BYTES) throw new Error("Video quá lớn (trên 50MB).");
        await client.sendFile({ chatId, data, fileName: post.asset?.title ? `${post.asset.title}.${path.split(".").pop()}` : (path.split("/").pop() ?? "video.mp4"), caption: text.slice(0, 2000) });
      }
      if (text.length > 2000) for (const chunk of splitMessage(text.slice(2000))) await client.sendMessage(chatId, chunk);
    });
  } catch (e) {
    return fail(e instanceof ZaloError ? e.message : errText(e));
  }
  await db.zaloPost.update({ where: { id: postId }, data: { status: "SENT", sentAt: new Date(), error: null } });
  return { ok: true };
}

export type DueSummary = { total: number; sent: number; failed: number; errors: string[] };

/** Đăng mọi bài PLANNED đã tới giờ (của các nhóm đang bật), theo thứ tự giờ. */
export async function runDuePosts(): Promise<DueSummary> {
  const due = await db.zaloPost.findMany({
    where: { status: "PLANNED", scheduledAt: { lte: new Date() }, group: { isActive: true } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true },
    take: 50,
  });
  const sum: DueSummary = { total: due.length, sent: 0, failed: 0, errors: [] };
  for (const d of due) {
    const r = await publishPost(d.id);
    if (r.ok) sum.sent++;
    else {
      sum.failed++;
      if (sum.errors.length < 3) sum.errors.push(r.error);
    }
  }
  return sum;
}

/**
 * Một vòng chạy tự động (máy chủ gọi định kỳ): nhóm nào chưa có kịch bản cho ngày mai thì lên kịch bản, rồi đăng các bài đến giờ.
 * Chỉ chạy khi bật "Tự động" trong cài đặt.
 */
export async function runCareCycle(): Promise<{ skipped?: string; planned: number; due?: DueSummary; errors: string[] }> {
  const s = await getZaloSettings();
  if (!s.enabled || !s.care || !s.careAutoRun) return { skipped: "Chạy tự động đang tắt.", planned: 0, errors: [] };

  const tz = getEnv().APP_TIMEZONE;
  const tomorrow = addDays(todayKey(), 1);
  const from = zonedStartOfDay(tomorrow, tz)!;
  const to = zonedStartOfDay(addDays(tomorrow, 1), tz)!;
  const groups = await db.zaloGroup.findMany({ where: { isActive: true, careEnabled: true }, select: { id: true, name: true } });

  // Tự đo (D152): ghi kết quả các bài đã đủ 24 giờ của MỌI nhóm, kể cả nhóm hôm nay không cần lên kịch bản mới
  await measureDuePosts().catch((e) => console.error("Kịch bản chăm sóc: không ghi được kết quả đo:", errText(e)));

  let planned = 0;
  const errors: string[] = [];
  for (const g of groups) {
    const has = await db.zaloPost.count({ where: { groupId: g.id, scheduledAt: { gte: from, lt: to }, status: { not: "SKIPPED" } } });
    if (has > 0) continue;
    const r = await generateCarePlan(g.id);
    if (r.ok) planned += r.created;
    else errors.push(`${g.name}: ${r.error}`);
  }
  const due = await runDuePosts();
  return { planned, due, errors };
}
