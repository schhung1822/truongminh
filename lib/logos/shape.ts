import "server-only";
import { getChatProvider, text } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { ensureLogoUrl } from "@/lib/jobs/references";
import { getZaloSettings } from "@/lib/zalo/settings";
import { buildBadgeMessages, parseBadgeResponse } from "./badge";

/** Chờ AI tối đa ngần này cho một lượt hỏi; quá thì tạo ảnh theo giá trị đang có, lần sau hỏi lại. */
const SHAPE_TIMEOUT_MS = 45_000;
/** AI trả lời không đọc được thì hỏi lại thêm một lần (D121). */
const MAX_ATTEMPTS = 2;

/**
 * Chốt hình dạng của logo trước khi tạo ảnh (D191): trả về giá trị `isBadge` nên dùng cho lượt tạo ảnh này.
 *
 * Logo đã đánh dấu dạng nhãn, hoặc đã có người hay AI xét (`badgeCheckedAt`), thì trả luôn giá trị đang lưu, không tốn gì.
 * Logo chưa ai xét (logo trợ lý Zalo lưu từ ảnh trong nhóm, logo tải lên web không tick ô, logo có từ trước D191) thì hỏi AI
 * MỘT lần bằng chính ảnh logo rồi ghi kết quả vào logo. AI hỏng hay trả lời không đọc được thì giữ nguyên giá trị đang lưu và
 * KHÔNG ghi mốc đã xét, để lần tạo ảnh sau hỏi lại; việc tạo ảnh không bao giờ bị chặn vì bước này.
 */
export function ensureLogoShape(logoId: string): Promise<boolean> {
  // nhiều ảnh của một phiên được "Tạo lại" cùng lúc: chỉ hỏi AI một lần cho mỗi logo
  let running = inFlight.get(logoId);
  if (!running) {
    running = decideShape(logoId).finally(() => inFlight.delete(logoId));
    inFlight.set(logoId, running);
  }
  return running;
}

const inFlight = new Map<string, Promise<boolean>>();

async function decideShape(logoId: string): Promise<boolean> {
  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { id: true, isBadge: true, badgeCheckedAt: true, normalizedPath: true, kieUrl: true, kieExpiresAt: true } });
  if (!logo) return false;
  if (logo.isBadge || logo.badgeCheckedAt) return logo.isBadge;

  const startedAt = Date.now();
  try {
    const [zalo, logoUrl] = await Promise.all([getZaloSettings(), ensureLogoUrl(logo)]);
    const { system, user } = buildBadgeMessages();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const r = await getChatProvider().complete({
        model: zalo.chatModel,
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), { type: "image_url", image_url: { url: logoUrl } }] },
        ],
        signal: AbortSignal.timeout(SHAPE_TIMEOUT_MS),
      });
      const answer = parseBadgeResponse(r.text);
      if (!answer) {
        console.error(`AI xét hình dạng logo ${logoId} (model ${zalo.chatModel}, lần ${attempt}/${MAX_ATTEMPTS}): không đọc được câu trả lời:`, r.text.slice(0, 1000));
        continue;
      }
      // chỉ ghi khi chưa ai chốt: người dùng có thể vừa tick / bỏ tick trong lúc AI đang xem
      const saved = await db.logo.updateMany({ where: { id: logoId, badgeCheckedAt: null }, data: { isBadge: answer.isBadge, badgeCheckedAt: new Date() } });
      if (saved.count === 0) return (await db.logo.findUnique({ where: { id: logoId }, select: { isBadge: true } }))?.isBadge ?? answer.isBadge;
      console.log(`AI xét hình dạng logo ${logoId}: ${answer.isBadge ? "dạng nhãn / huy hiệu" : "logo thường"} (${answer.reason || "không nêu lý do"})`);
      return answer.isBadge;
    }
  } catch (e) {
    console.error(`AI xét hình dạng logo ${logoId} lỗi sau ${Math.round((Date.now() - startedAt) / 1000)} giây:`, e);
  }
  return logo.isBadge;
}
