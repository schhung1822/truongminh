import { apiUser, isResponse, jsonError } from "@/lib/api";
import { loadThread } from "@/lib/zalo/inbox-load";
import { getZaloSettings } from "@/lib/zalo/settings";

/** Tin nhắn của một hội thoại (150 tin mới nhất, cũ → mới). Có ?read=1 thì đánh dấu đã đọc. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const s = await getZaloSettings();
  if (!s.enabled || !s.inbox) return jsonError(403, "Hộp thư Zalo đang tắt.");

  const { id } = await ctx.params;
  const thread = await loadThread(id, { markRead: new URL(req.url).searchParams.get("read") === "1", aiDraft: s.aiDraft });
  if (!thread) return jsonError(404, "Không tìm thấy hội thoại.");
  return Response.json(thread, { headers: { "Cache-Control": "no-store" } });
}
