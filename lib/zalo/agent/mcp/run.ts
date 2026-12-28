import "server-only";
import sharp from "sharp";
import type { ChatProvider } from "@/lib/ai/chat";
import { getEnv } from "@/lib/env";
import { getStorage } from "@/lib/storage";
import { lostBesideImages } from "../image-batch";
import { IMAGE_FRESH_MS } from "../image-note";
import type { ThreadMsg } from "../protocol";
import { chatImagesForAnalysis, type ToolCtx } from "../tools";
import { ANALYSIS_IMAGES_MAX, analysisImageCount, analystMessages, readDecision, withSendOrder, type BriefImage, type BriefInput, type Decision } from "./analysis";
import { toAnalystTools, type McpTool } from "./manifest";

/**
 * Chạy bước PHÂN TÍCH YÊU CẦU TẠO ẢNH (docs/DECISIONS.md D200): gom các ảnh mà lệnh có thể lấy, dựng bản tóm tắt hội thoại, gửi
 * model của Claude kèm bản khai năng lực dưới dạng công cụ kiểu chuẩn, rồi đọc quyết định. Không chạy lệnh nào ở đây: quyết định
 * được trả về cho vòng lệnh (loop.ts), nơi mọi lệnh vẫn đi qua runTool với đủ chốt chặn.
 *
 * Không bao giờ ném lỗi: hỏng ở đâu (không tải được ảnh, Anthropic lỗi hay từ chối, AI không gọi công cụ, quyết định viết hỏng) cũng
 * trả `ok: false` kèm lý do, và vòng lệnh làm tiếp theo luồng cũ như chưa hề có bước này.
 */

/** Tới 8 ảnh và một lời gọi có thể liệt kê nhiều logo (D202): cho đủ thời gian, vì hết giờ là luồng cũ làm thay và chỉ lấy một ảnh. */
const ANALYSIS_TIMEOUT_MS = 120_000;
/** Cạnh dài nhất của ảnh gửi cho AI nhìn: đủ để đọc chữ trên logo, nhỏ để gửi nhanh và ít token. */
const IMAGE_SIDE = 1024;

type ImageCtx = Pick<ToolCtx, "chat" | "staff" | "pinnedImage" | "messageId">;

export type AnalysisUsage = { promptTokens: number; completionTokens: number; cachedTokens: number };
export type AnalysisResult =
  /**
   * `imageIds` = mã tin của các ảnh đã đưa cho AI nhìn, theo thứ tự Ảnh 1, Ảnh 2... `lostInBatch` = có ảnh gửi cùng đợt với các ảnh
   * đó bị tải hỏng (D208): `count` ảnh, gửi lúc `sentAt` (đã viết cho người đọc; `at` = cùng giờ đó tính bằng mili giây); nơi gọi báo
   * cho người ra lệnh biết.
   */
  | { ok: true; decision: Decision; imageIds: string[]; lostInBatch: { count: number; sentAt: string; at: number } | null; usage: AnalysisUsage }
  | { ok: false; detail: string; usage: AnalysisUsage };

/** Ảnh Zalo nằm ở kho riêng tư: thu nhỏ, đặt lên nền trắng, rồi gửi thẳng cho Anthropic dưới dạng data URL (không qua kho tạm nào). */
async function toDataUrl(mediaPath: string): Promise<string> {
  const jpeg = await sharp(await getStorage().get(mediaPath))
    .rotate()
    .resize({ width: IMAGE_SIDE, height: IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Các ảnh của cuộc chat mà các lệnh có thể lấy, theo đúng thứ tự chúng lấy, kèm nhãn cho AI. Chưa tải ảnh nào (xem imageDataUrls). */
export type GatheredImages = {
  /** mã tin của từng ảnh: Ảnh 1, Ảnh 2... */
  ids: string[];
  paths: string[];
  labelled: BriefImage[];
  freshMinutes: number;
  /** ảnh mới nhất tải hỏng và không còn ảnh nào dùng được (D158) */
  lostImage: boolean;
  /** ảnh hỏng gửi cùng đợt với các ảnh trên (D208); `newest` = mới hơn mọi ảnh tải được: các lệnh chỉ lấy một ảnh sẽ từ chối */
  lost: { count: number; sentAt: string; at: number; newest: boolean } | null;
};

export async function gatherImages(ctx: ImageCtx): Promise<GatheredImages> {
  const found = await chatImagesForAnalysis(ctx, ANALYSIS_IMAGES_MAX);
  const images = found.images.slice(0, analysisImageCount(found.images.map((m) => m.createdAt.getTime())));
  const now = Date.now();
  const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, hour: "2-digit", minute: "2-digit" });
  const freshMinutes = Math.round(IMAGE_FRESH_MS / 60_000);
  const labelled = withSendOrder(
    images.map((m) => ({ pinned: m.id === ctx.pinnedImage?.id, withCommand: m.id === ctx.messageId, sentAt: clock.format(m.createdAt), minutesAgo: Math.max(0, (now - m.createdAt.getTime()) / 60_000) })),
    freshMinutes,
  );
  // ảnh hỏng gửi cùng đợt với các ảnh đang đưa cho AI (D208): AI được báo là thiếu ảnh, người ra lệnh được báo ở câu trả lời
  const lostRows = lostBesideImages(images, found.lost);
  const lost =
    lostRows.length > 0
      ? {
          count: lostRows.length,
          sentAt: clock.format(lostRows[0].createdAt),
          at: lostRows[0].createdAt.getTime(),
          // ảnh hỏng mới hơn mọi ảnh tải được (và không có ảnh được reply): các lệnh chỉ lấy một ảnh sẽ từ chối, AI cần biết để không gọi chúng
          newest: !ctx.pinnedImage?.id && !images.some((m) => m.createdAt.getTime() > lostRows[0].createdAt.getTime()),
        }
      : null;
  return { ids: images.map((m) => m.id), paths: images.map((m) => m.mediaPath!), labelled, freshMinutes, lostImage: images.length === 0 && !!found.lostAt, lost };
}

/** Tải và thu nhỏ các ảnh đã gom, theo đúng thứ tự. Một ảnh không đọc được thì ném lỗi: số thứ tự ảnh phải khớp với ảnh lệnh sẽ lấy. */
export const imageDataUrls = (g: Pick<GatheredImages, "paths">): Promise<string[]> => Promise.all(g.paths.map(toDataUrl));

/** Phần nói về ảnh của bản tóm tắt hội thoại. */
export function imageFacts(g: GatheredImages): Pick<BriefInput, "images" | "freshMinutes" | "lostImage" | "lostInBatch"> {
  return { images: g.labelled, freshMinutes: g.freshMinutes, lostImage: g.lostImage, ...(g.lost ? { lostInBatch: { count: g.lost.count, sentAt: g.lost.sentAt, newest: g.lost.newest } } : {}) };
}

export async function analyzeImageRequest(input: {
  chat: ChatProvider;
  /** model của Claude làm bước phân tích */
  model: string;
  ctx: ImageCtx;
  workshopName: string;
  /** các mục của bản khai đưa cho AI ở lượt này (manifestFor) */
  offered: readonly McpTool[];
  facts: BriefInput["facts"];
  history: ThreadMsg[];
  /** để viết giờ của lời đã cũ trong mạch (D214) */
  old?: BriefInput["old"];
  command: string;
}): Promise<AnalysisResult> {
  const usage: AnalysisUsage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0 };
  try {
    const g = await gatherImages(input.ctx);
    // một ảnh không đọc được thì bỏ cả bước phân tích: "Ảnh 1", "Ảnh 2" phải khớp đúng các ảnh mà lệnh sẽ lấy
    const urls = await imageDataUrls(g);
    const brief: BriefInput = {
      facts: input.facts,
      history: input.history,
      ...(input.old ? { old: input.old } : {}),
      command: input.command,
      ...imageFacts(g),
    };

    const r = await input.chat.complete({
      model: input.model,
      messages: analystMessages(input.workshopName, brief, urls),
      tools: toAnalystTools(input.offered),
      // Lời dặn và bản khai (phần nặng nhất của yêu cầu) giống hệt nhau ở mọi lượt: lưu đệm 1 giờ, vì các lệnh trong nhóm thường
      // cách nhau vài phút tới vài chục phút (chờ ảnh, chờ khách chọn), quá mức 5 phút mặc định.
      cacheSystem: "1h",
      // Gọi thẳng đúng model này, một lần: không xếp hàng chung với kie.ai, không đổi sang model dự phòng (model khác không nhận công
      // cụ kiểu chuẩn và không nên nhận ảnh kiểu này). Hỏng thì luồng cũ làm tiếp, đó chính là đường dự phòng.
      direct: true,
      signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS),
    });
    usage.promptTokens = r.promptTokens;
    usage.completionTokens = r.completionTokens;
    usage.cachedTokens = r.cachedTokens ?? 0;
    const decision = readDecision(r.toolCalls ?? [], new Set(input.offered.map((t) => t.name)));
    if ("error" in decision) return { ok: false, detail: `${decision.error}${r.text ? ` AI viết: ${r.text.slice(0, 500)}` : ""}`, usage };
    return { ok: true, decision, imageIds: g.ids, lostInBatch: g.lost, usage };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e), usage };
  }
}
