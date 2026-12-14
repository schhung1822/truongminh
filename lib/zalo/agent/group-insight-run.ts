import "server-only";
import { getChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { insightLines, insightPrompt, parseInsight, shouldLearn, INSIGHT_SAMPLE_MESSAGES } from "./group-insight";

/**
 * Rút "bài học" về một nhóm khách (D171, xem group-insight.ts). Gọi sau khi nhóm vừa có một lệnh: đủ tin mới và đã qua đủ lâu kể từ
 * lần học trước thì nhờ AI đọc tin gần đây, tóm tắt vài câu rồi lưu. Chạy nền (ưu tiên thấp, nhường chỗ lệnh của người), mỗi nhóm
 * một lượt tại một lúc, không bao giờ ném lỗi và không bao giờ chặn việc của người dùng.
 *
 * Riêng tư: nội dung tin của nhóm (lời của khách) được gửi sang kie.ai để tóm tắt, giống lúc đưa vài tin gần đây cho AI hiểu lệnh (D168).
 */

const ASK_TIMEOUT_MS = 90_000;
const g = globalThis as unknown as { __zaloInsightRunning?: Set<string> };
const running = () => (g.__zaloInsightRunning ??= new Set());

export async function maybeLearnGroupInsight(contactId: string, model: string): Promise<void> {
  const busy = running();
  if (busy.has(contactId)) return;
  busy.add(contactId);
  try {
    const c = await db.zaloContact.findUnique({
      where: { id: contactId },
      select: { agentMode: true, learnedAt: true, learnedMsgs: true, learnedInsight: true, displayName: true, customer: { select: { name: true } } },
    });
    if (!c || c.agentMode !== "CUSTOMER") return;
    const total = await db.zaloMessage.count({ where: { contactId } });
    if (!shouldLearn({ total, learnedMsgs: c.learnedMsgs, learnedAt: c.learnedAt, now: Date.now() })) return;

    const rows = await db.zaloMessage.findMany({
      where: { contactId, kind: { in: ["TEXT", "IMAGE"] } },
      orderBy: { createdAt: "desc" },
      take: INSIGHT_SAMPLE_MESSAGES,
      select: { direction: true, author: true, kind: true, text: true, senderName: true },
    });
    const { lines, images } = insightLines(rows);
    let insight: string | null = null;
    if (lines.length >= 5) {
      const { system, user } = insightPrompt({ folderName: c.customer?.name ?? c.displayName, previous: c.learnedInsight, lines, images });
      const r = await getChatProvider().complete({
        model,
        messages: [
          { role: "system", content: [{ type: "text", text: system }] },
          { role: "user", content: [{ type: "text", text: user }] },
        ],
        priority: "background",
        signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      });
      insight = parseInsight(r.text);
    }
    // ghi mốc kể cả khi AI chưa rút được gì: lần sau đủ tin mới và đủ lâu mới thử lại, không thử liên tục
    await db.zaloContact.update({ where: { id: contactId }, data: { learnedAt: new Date(), learnedMsgs: total, ...(insight ? { learnedInsight: insight } : {}) } });
  } catch (e) {
    console.error("Zalo agent: không rút được bài học về nhóm:", e instanceof Error ? e.message : e);
  } finally {
    busy.delete(contactId);
  }
}
