import { apiUser, isResponse, jsonError } from "@/lib/api";
import { FB_LEAD_ENABLED } from "@/lib/fb/feature";
import { getFbLeadNewCount } from "@/lib/fb/lead-filters";

/** Số lead mới cho chấm đỏ trên menu (tải lại định kỳ ở app-shell.tsx). */
export async function GET() {
  if (!FB_LEAD_ENABLED) return jsonError(404, "Chức năng Lead Facebook đang tạm đóng.");
  const user = await apiUser();
  if (isResponse(user)) return user;
  return Response.json({ count: await getFbLeadNewCount(user) }, { headers: { "Cache-Control": "private, no-store" } });
}
