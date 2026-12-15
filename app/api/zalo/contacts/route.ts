import { apiUser, isResponse, jsonError } from "@/lib/api";
import { loadAccounts, loadContacts } from "@/lib/zalo/inbox-load";
import type { ListFilter } from "@/lib/zalo/inbox-view";
import { getZaloSettings } from "@/lib/zalo/settings";

const FILTERS: readonly string[] = ["all", "unread", "waiting", "blocked"];

/** Danh sách hội thoại của Hộp thư Zalo (mới nhất trước). Dùng cho trang Hộp thư, tự làm mới vài giây một lần. */
export async function GET(req: Request) {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const s = await getZaloSettings();
  if (!s.enabled || !s.inbox) return jsonError(403, "Hộp thư Zalo đang tắt.");

  const sp = new URL(req.url).searchParams;
  const filter = sp.get("filter") ?? "all";
  const [contacts, accounts] = await Promise.all([
    loadContacts({ q: (sp.get("q") ?? "").trim().slice(0, 100), filter: FILTERS.includes(filter) ? (filter as ListFilter) : "all", account: (sp.get("account") ?? "").trim() }),
    loadAccounts(),
  ]);
  return Response.json({ contacts, ...accounts }, { headers: { "Cache-Control": "no-store" } });
}
