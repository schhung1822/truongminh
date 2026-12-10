import "server-only";
import { aiNotice } from "@/lib/ai/notice";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { compareSessionImages } from "@/lib/jobs/order";
import { readAiState } from "@/lib/jobs/ai-state";
import { hintForError } from "@/lib/jobs/error-hint";
import { readSessionMode } from "@/lib/jobs/session-mode";
import { stylesLine } from "@/lib/design/stylize";
import { syncSession } from "@/lib/jobs/process";
import { shared } from "@/lib/jobs/throttle";
import { getStorage } from "@/lib/storage";
import { publicSessionUrl } from "../caption";
import { ZaloError } from "../client";
import { getChatClient } from "../index";
import { deliverImage } from "../send";
import { getZaloSettings, groupSendEnabled } from "../settings";
import { splitMessage, stripMarkdown } from "../text";
import { toJpeg } from "@/lib/imaging/webp";
import { logIssue } from "./issues";

const NL = "\n";

/**
 * Giao kết quả của việc nhân viên giao cho bot: theo dõi phiên ảnh đã tạo, khi xong thì gửi ảnh lại đúng cuộc chat đã ra lệnh.
 * Việc ra lệnh ở chat riêng nhưng nhờ gửi vào một nhóm (D151, cột notifyChatId): ảnh vào nhóm đó, còn lời báo "đã gửi", "gửi
 * thiếu", "chưa tạo được" thì về chat riêng đã ra lệnh, vì nhóm có thể có khách đọc.
 * Việc theo dõi chạy trong tiến trình máy chủ; máy chủ khởi động lại thì `resumeBotTasks` (instrumentation.ts) nhặt lại các việc còn dang dở.
 */

const WATCH_INTERVAL_MS = 6_000;
const WATCH_MAX_MS = 25 * 60_000;
const RESUME_MAX_AGE_MS = 40 * 60_000;
const RETRY_DELAYS_MS = [3_000, 8_000];
const STOP_CODES = new Set([401, 410, 422, 429]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const g = globalThis as unknown as { __zaloTaskWatching?: Set<string> };

/**
 * Gửi tin chữ vào một cuộc chat và lưu vào hội thoại (nếu cuộc chat đã có trong Hộp thư). Không bao giờ ném lỗi.
 * `usage`: số token AI đã dùng để ra được tin này, ghi vào đoạn đầu để trang thống kê Zalo cộng được.
 */
export async function sayToChat(chatId: string, text: string, usage?: { promptTokens: number; completionTokens: number }): Promise<boolean> {
  const client = await getChatClient(chatId);
  const contact = await db.zaloContact.findUnique({ where: { chatId }, select: { id: true, chatType: true, displayName: true } }).catch(() => null);
  // tin không tới được người ra lệnh: ghi vào nhật ký sự cố (D130), vì ngoài nhật ký máy chủ không còn dấu vết nào khác
  const lost = (why: string, unsent: string) =>
    logIssue({ kind: "SEND_FAILED", chatId, isGroup: contact?.chatType === "GROUP", staffName: contact?.chatType === "GROUP" ? null : contact?.displayName, detail: `${why} | Tin chưa gửi được: ${unsent.slice(0, 400)}` });
  if (!client) {
    await lost("Chưa kết nối bot Zalo hoặc bot của cuộc chat này đang tắt.", text);
    return false;
  }
  const chunks = splitMessage(stripMarkdown(text));
  for (const [i, chunk] of chunks.entries()) {
    let error: string | null = null;
    let zaloId: string | undefined;
    try {
      zaloId = (await client.sendMessage(chatId, chunk))?.message_id;
    } catch (e) {
      error = e instanceof ZaloError ? e.message : errText(e);
      console.error("Zalo agent: gửi tin lỗi:", error);
      await lost(error, chunk);
    }
    if (contact) {
      await db.zaloMessage
        .create({
          data: {
            contactId: contact.id,
            direction: "OUT",
            author: "BOT",
            kind: "TEXT",
            text: chunk,
            zaloMessageId: zaloId ?? null,
            failed: !!error,
            error,
            ...(i === 0 && usage && usage.promptTokens + usage.completionTokens > 0 ? { promptTokens: usage.promptTokens, completionTokens: usage.completionTokens } : {}),
          },
        })
        .catch(() => {});
    }
    if (error) return false;
    await sleep(300);
  }
  return true;
}

/** Bắt đầu theo dõi một việc (chạy nền, không chờ). Một việc chỉ có một bộ theo dõi dù gọi nhiều lần. */
export function startTaskWatch(taskId: string): void {
  const set = (g.__zaloTaskWatching ??= new Set());
  if (set.has(taskId)) return;
  set.add(taskId);
  void watch(taskId)
    .catch((e) => console.error(`Zalo agent: theo dõi việc ${taskId} lỗi:`, errText(e)))
    .finally(() => set.delete(taskId));
}

async function watch(taskId: string): Promise<void> {
  const task = await db.zaloBotTask.findUnique({ where: { id: taskId } });
  if (!task || task.status !== "RUNNING") return;
  const deadline = task.createdAt.getTime() + WATCH_MAX_MS;

  let open = 0;
  for (;;) {
    try {
      await syncSession(task.sessionId); // gửi các ảnh đang chờ và hỏi kết quả các ảnh đang xử lý
    } catch (e) {
      console.error(`Zalo agent: syncSession ${task.sessionId} lỗi:`, errText(e));
    }
    open = await db.generatedImage.count({ where: { sessionId: task.sessionId, retries: { none: {} }, status: { in: ["PENDING", "PROCESSING"] } } });
    // Phiên do AI chọn chất liệu (D115, D125) chưa có ảnh nào trong lúc AI còn đọc logo: vẫn phải chờ, chưa phải "xong mà không có ảnh"
    const analysing = open === 0 && readAiState((await db.consultSession.findUnique({ where: { id: task.sessionId }, select: { aiAnalysis: true } }))?.aiAnalysis).kind === "analyzing";
    if ((open === 0 && !analysing) || Date.now() > deadline) break;
    await sleep(WATCH_INTERVAL_MS);
  }

  // chiếm quyền giao kết quả (tránh hai bộ theo dõi cùng gửi)
  const claimed = await db.zaloBotTask.updateMany({ where: { id: taskId, status: "RUNNING" }, data: { status: "DELIVERING" } });
  if (claimed.count === 0) return;
  await deliver(taskId, open);
}

type ImgRow = {
  id: string;
  finalPath: string | null;
  layoutSnapshot: unknown;
  materialId: string | null;
  variantIndex: number;
  createdAt: Date;
  sheet: { sortOrder: number } | null;
};

async function deliver(taskId: string, stillOpen: number): Promise<void> {
  const task = await db.zaloBotTask.findUniqueOrThrow({
    where: { id: taskId },
    include: {
      user: { select: { name: true } },
      session: { include: { logo: { include: { brand: { include: { customer: true } } } } } },
    },
  });
  const finish = (status: "DONE" | "FAILED", summary: string | null, error: string | null) =>
    db.zaloBotTask.update({ where: { id: taskId }, data: { status, summary, error, finishedAt: new Date() } });

  const rows = (await db.generatedImage.findMany({
    where: { sessionId: task.sessionId, status: "SUCCESS", retries: { none: {} }, finalPath: { not: null } },
    select: { id: true, finalPath: true, layoutSnapshot: true, materialId: true, variantIndex: true, createdAt: true, sheet: { select: { sortOrder: true } } },
  })) as ImgRow[];
  rows.sort(compareSessionImages);
  const failedRows = await db.generatedImage.findMany({
    where: { sessionId: task.sessionId, status: "FAILED", retries: { none: {} } },
    select: { errorMessage: true },
  });

  const brand = task.session.logo.brand;
  const url = publicSessionUrl(getEnv().APP_URL, task.sessionId);
  /** link chỉ đưa vào chat riêng: nhóm Zalo không hiện link web (D158) */
  const urlFor = (inGroup: boolean) => (inGroup ? undefined : url);
  // hai kiểu phiên của D146 cũng là việc "DESIGN" nhưng có tên gọi riêng để người ra lệnh biết đang nhận ảnh gì
  const mode = readSessionMode(task.session.aiAnalysis)?.kind ?? null;
  const what = task.kind === "CATALOG" ? "catalog chất liệu" : mode === "refLogo" ? "ảnh logo theo mẫu" : mode === "onProduct" ? "ảnh gắn logo lên sản phẩm" : mode === "stylize" ? "ảnh cách điệu logo" : "ảnh thiết kế";
  /** việc không ra ảnh, hoặc ảnh không tới được cuộc chat: ghi vào nhật ký sự cố của trợ lý (D130) */
  const failed = (detail: string) =>
    logIssue({ kind: "TASK_FAILED", chatId: task.chatId, isGroup: task.chatType === "GROUP", staffName: task.user.name, detail: `${detail}${url ? ` | Phiên: ${url}` : ""}` });
  // nơi nói chuyện với NGƯỜI RA LỆNH: chat riêng đã ra lệnh nếu kết quả được nhờ gửi sang nhóm (D151), còn lại là chính cuộc chat nhận ảnh
  const backChat = task.notifyChatId ?? task.chatId;
  const toGroup = task.notifyChatId ? ((await db.zaloGroup.findUnique({ where: { chatId: task.chatId }, select: { name: true } }))?.name ?? "Zalo") : null;

  if (rows.length === 0) {
    // phiên AI chọn chất liệu hỏng ngay từ bước phân tích thì không có ảnh nào: lấy lý do AI đã ghi vào phiên
    const ai = readAiState(task.session.aiAnalysis);
    const raw = failedRows.find((f) => f.errorMessage)?.errorMessage ?? null;
    // `why` là lý do gốc (ghi vào việc và nhật ký sự cố cho quản trị viên); `reason` là câu lịch sự gửi vào cuộc chat
    const why = raw ?? (ai.kind === "failed" ? ai.error : stillOpen > 0 ? "ảnh tạo quá lâu" : "không rõ lý do");
    const reason = raw ? hintForError(raw, "zalo").message : ai.kind === "failed" ? ai.error : aiNotice(stillOpen > 0 ? "busy" : "system", "zalo");
    // backChat là chat riêng khi lệnh ra từ chat riêng; còn lại là chính cuộc chat nhận ảnh, có thể là nhóm
    const link = urlFor(!task.notifyChatId && task.chatType === "GROUP");
    await sayToChat(backChat, `Dạ rất tiếc, ${what} của ${brand.name} chưa tạo được ạ${toGroup ? ` nên em chưa gửi gì vào nhóm "${toGroup}"` : ""}. ${reason}
${task.user.name} có thể mở web để xem và bấm "Tạo lại"${link ? `: ${link}` : "."}`);
    await finish("FAILED", null, why.slice(0, 500));
    await failed(`${what[0].toUpperCase()}${what.slice(1)} của ${brand.name} không ra ảnh nào: ${why}`);
    return;
  }

  // phiên "ý tưởng sản phẩm" (D153): mỗi ảnh một sản phẩm khác nhau, nói rõ ảnh nào là món nào (số ảnh in ngay trên ảnh)
  const products = rows.map((r) => {
    const snap = r.layoutSnapshot as { imageNumber?: number; design?: { productType?: string } } | null;
    return { n: snap?.imageNumber ?? 0, product: snap?.design?.productType?.trim() ?? "" };
  });
  const ideaLines = new Set(products.map((x) => x.product)).size > 1 && products.every((x) => x.product && x.n > 0) ? `\n${products.map((x) => `Ảnh ${x.n}: ${x.product}`).join("; ")}.` : "";

  // phiên cách điệu (D154): mỗi ảnh gồm vài kiểu khắc / cắt đánh số ngay trên ảnh, nói rõ số nào là kiểu gì
  const styleLines =
    mode === "stylize"
      ? rows.flatMap((r) => {
          const snap = r.layoutSnapshot as { imageNumber?: number; cells?: { code?: string; name?: string }[]; design?: { stylize?: { ideas?: { name: string }[]; first?: number } } } | null;
          const ideas = snap?.design?.stylize?.ideas ?? [];
          const m = snap?.cells?.[0];
          // ảnh không còn ghi "Ảnh N" ở đầu (D156): gọi theo chất liệu, dòng "Chất liệu: ..." in ngay dưới ảnh đó
          return ideas.length > 0 ? [`${m?.code ? `${m.code}${m.name ? ` - ${m.name}` : ""}` : `Ảnh ${snap?.imageNumber ?? "?"}`}: ${stylesLine(ideas, snap?.design?.stylize?.first)}`] : [];
        })
      : [];
  // mẫu đánh số liên tục cả phiên (D160) nên chỉ cần đọc số; phiên cũ mỗi ảnh đánh số lại từ 1 thì phải kèm mã chất liệu
  const numbered = rows.every((r) => !!(r.layoutSnapshot as { design?: { stylize?: { first?: number } } } | null)?.design?.stylize?.first);
  const askPick = numbered || styleLines.length <= 1 ? "Anh/chị ưng mẫu nào thì nhắn số mẫu giúp em." : "Anh/chị ưng mẫu nào thì nhắn mã chất liệu kèm số mẫu giúp em.";
  const styleNote = styleLines.length > 0 ? ["", ...styleLines, askPick].join(NL) : "";

  // catalog đánh số mẫu liên tục qua mọi ảnh (D155): ảnh chỉ in số, nên dặn luôn cách chọn mẫu
  let catalogNote = "";
  if (task.kind === "CATALOG") {
    const snaps = rows.map((r) => r.layoutSnapshot as { firstNumber?: number; cells?: unknown[] } | null);
    if (snaps.length > 0 && snaps.every((x) => !!x?.firstNumber)) {
      const from = Math.min(...snaps.map((x) => x!.firstNumber!));
      const to = Math.max(...snaps.map((x) => x!.firstNumber! + (x!.cells?.length ?? 1) - 1));
      catalogNote = `${NL}Các mẫu đánh số từ ${from} đến ${to}. Ưng mẫu nào anh/chị chỉ cần nhắn số, ví dụ "số ${Math.min(to, from + 2)}" để em cách điệu, hoặc "tính giá số ${Math.min(to, from + 2)}, logo rộng 5 cm".`;
    }
  }

  const doneLink = urlFor(task.chatType === "GROUP");
  const notes: string[] = [];
  if (failedRows.length > 0) notes.push(`${failedRows.length} ảnh bị lỗi`);
  if (stillOpen > 0) notes.push(`${stillOpen} ảnh chưa xong`);
  await sayToChat(
    task.chatId,
    `Xong rồi ạ. ${what[0].toUpperCase()}${what.slice(1)} của ${brand.name} (${brand.customer.name}): ${rows.length} ảnh${notes.length ? `, ${notes.join(", ")} (xem và tạo lại trên web)` : ""}. Em gửi ngay đây.${ideaLines}${styleNote}${catalogNote}${doneLink ? `\nXem trên web: ${doneLink}` : ""}`,
  );

  const settings = await getZaloSettings();
  const group = task.chatType === "GROUP" ? await db.zaloGroup.findUnique({ where: { chatId: task.chatId }, select: { id: true, chatId: true, botId: true } }) : null;
  const viaGroup = !!group && (await groupSendEnabled());
  const client = await getChatClient(task.chatId);

  let sent = 0;
  let lastError: string | null = null;
  for (const img of rows) {
    if (viaGroup && group) {
      // đi qua đường gửi nhóm chung: có ghi nhận, ảnh đã gửi vào nhóm này rồi thì bỏ qua, không gửi trùng
      const r = await deliverImage(img.id, group, { force: task.resend, bare: true }); // "gửi lại ảnh": gửi cả ảnh đã từng vào nhóm này
      if (r.outcome === "failed") {
        lastError = r.error;
        if (r.stop) break;
      } else sent++;
      continue;
    }
    if (!client) {
      lastError = "Chưa kết nối bot Zalo hoặc bot của cuộc chat này đang tắt.";
      break;
    }
    const r = await shared().zaloSend(async () => {
      let error: Error | undefined;
      try {
        const image = await toJpeg(await getStorage().get(img.finalPath!)); // ảnh lưu là WebP; gửi Zalo bằng JPEG
        for (let attempt = 0; ; attempt++) {
          try {
            await client.sendPhoto({ chatId: task.chatId, image, fileName: `${img.id}.jpg` }); // chỉ ảnh, không kèm chữ: thông tin đã nằm trong tin "Xong rồi"
            error = undefined;
            break;
          } catch (e) {
            error = e instanceof Error ? e : new Error(String(e));
            if (!(e instanceof ZaloError && e.retryable) || attempt >= RETRY_DELAYS_MS.length) break;
            await sleep(RETRY_DELAYS_MS[attempt]);
          }
        }
      } catch (e) {
        error = e instanceof Error ? e : new Error(String(e));
      }
      await sleep(settings.sendGapMs);
      return error;
    });
    if (r) {
      lastError = errText(r);
      if (r instanceof ZaloError && STOP_CODES.has(r.code)) break;
    } else sent++;
  }

  if (task.kind === "CATALOG" && sent > 0) {
    await sayToChat(task.chatId, 'Muốn xem thiết kế, anh/chị tag em và nói theo số trên ảnh, ví dụ: "ảnh 1 số 3 và 5 làm móc khóa".');
  }
  if (mode === "refLogo" && sent > 0 && !task.resend) {
    await sayToChat(task.chatId, 'Muốn xem logo trên sản phẩm, anh/chị gửi ảnh sản phẩm rồi tag em và nói "gắn logo lên sản phẩm này" (hoặc "gắn ảnh 2 lên sản phẩm này").');
  }
  if (sent < rows.length) await sayToChat(backChat, `Em gửi được ${sent}/${rows.length} ảnh${toGroup ? ` vào nhóm "${toGroup}"` : ""}${lastError ? ` (${lastError.slice(0, 200)})` : ""}.${url ? ` Xem đủ ảnh tại ${url}` : ""}`);
  else if (toGroup) await sayToChat(backChat, `Em đã gửi ${what} của ${brand.name} vào nhóm "${toGroup}" rồi ạ: ${sent} ảnh.${url ? ` Xem trên web: ${url}` : ""}`);
  await finish(sent > 0 ? "DONE" : "FAILED", `Gửi ${sent}/${rows.length} ảnh`, sent < rows.length ? lastError : null);
  if (sent < rows.length) await failed(`Chỉ gửi được ${sent}/${rows.length} ảnh của ${brand.name} vào cuộc chat: ${lastError ?? "không rõ lý do"}`);
}

/** Khi máy chủ khởi động: theo dõi tiếp các việc còn dang dở, việc quá cũ thì đóng lại. Không chờ, không ném lỗi. */
export async function resumeBotTasks(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - RESUME_MAX_AGE_MS);
    await db.zaloBotTask.updateMany({
      where: { status: { in: ["RUNNING", "DELIVERING"] }, createdAt: { lt: cutoff } },
      data: { status: "FAILED", error: "Máy chủ khởi động lại khi việc đang chạy.", finishedAt: new Date() },
    });
    // đang gửi dở lúc máy chủ tắt: không biết đã gửi tới đâu, đóng lại để khỏi gửi trùng
    await db.zaloBotTask.updateMany({
      where: { status: "DELIVERING" },
      data: { status: "FAILED", error: "Máy chủ khởi động lại lúc đang gửi ảnh.", finishedAt: new Date() },
    });
    const running = await db.zaloBotTask.findMany({ where: { status: "RUNNING" }, select: { id: true } });
    for (const t of running) startTaskWatch(t.id);
  } catch (e) {
    console.error("Zalo agent: không nhặt lại được các việc dang dở:", errText(e));
  }
}
