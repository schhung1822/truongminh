"use server";

import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { isAnthropicModel } from "@/lib/ai/anthropic-chat";
import { clearAnthropicKey, resolveAnthropicKey, saveAnthropicKey } from "@/lib/ai/anthropic-key";
import { anthropicKeySchema, cleanAnthropicKey, keyHint } from "@/lib/ai/anthropic-key-core";
import { checkAnthropicQuota, type QuotaCheck } from "@/lib/ai/anthropic-quota";
import { verifyAnthropicKey, type AnthropicKeyCheck } from "@/lib/ai/anthropic-verify";
import { noteVendorSuccess } from "@/lib/ai/vendor";
import { countChatGroups } from "@/lib/zalo/agent/converse/usage";
import { requireAdmin } from "@/lib/auth/dal";
import { getZaloSettings } from "@/lib/zalo/settings";

export type AnthropicKeyResult = { error?: string; ok?: string };

function refresh() {
  revalidatePath("/admin/connections", "layout");
}

/** Các model Claude đang được chọn trong hệ thống: kiểm khóa thì tiện hỏi luôn Anthropic có các model này không. */
async function claudeModelsInUse(): Promise<string[]> {
  const s = await getZaloSettings();
  return [s.chatModel, s.chatFallbackModel, s.requestAnalysis || (await countChatGroups()) > 0 ? s.analysisModel : ""].filter((m) => m && isAnthropicModel(m));
}

function missingNote(check: Extract<AnthropicKeyCheck, { ok: true }>): string {
  if (check.missing.length === 0) return "";
  return ` Chú ý: Anthropic báo không có model ${check.missing.join(", ")} (đang đặt ở Kết nối > Zalo > Cài đặt chung > Trợ lý AI). Kiểm tra lại tên model ở đó.`;
}

/**
 * Lưu khóa Anthropic nhập trên web (D201). Hỏi Anthropic trước (lệnh đọc, không tính tiền): khóa sai hoặc không gọi được thì KHÔNG
 * lưu, khóa đang dùng giữ nguyên. Lưu xong có hiệu lực ngay cho mọi model "claude-...". Khóa không bao giờ được gửi lại trình duyệt.
 */
export async function saveAnthropicKeyAction(raw: string): Promise<AnthropicKeyResult> {
  const admin = await requireAdmin();
  const parsed = anthropicKeySchema.safeParse(cleanAnthropicKey(typeof raw === "string" ? raw : ""));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const key = parsed.data;

  const check = await verifyAnthropicKey(key, await claudeModelsInUse());
  if (!check.ok) {
    const shape = check.code === 401 && !key.startsWith("sk-ant-") ? " Khóa của Anthropic thường bắt đầu bằng sk-ant-; hãy xem có dán nhầm khóa của dịch vụ khác không." : "";
    const kept = (await resolveAnthropicKey()).key ? ", khóa đang dùng giữ nguyên" : "";
    return { error: `Khóa chưa được lưu${kept}. ${check.error}${shape}` };
  }

  await saveAnthropicKey(key, admin.name);
  await logActivity({ actor: admin, action: "ANTHROPIC_KEY_SET", target: `Khóa kết thúc bằng ${keyHint(key)}` });
  refresh();
  return { ok: `Đã lưu khóa (kết thúc bằng ${keyHint(key)}), Anthropic nhận khóa này. Khóa có hiệu lực ngay.${missingNote(check)}` };
}

/** Hỏi Anthropic xem khóa ĐANG DÙNG (nhập trên web hoặc trong .env) còn dùng được không. Không tính tiền. */
export async function checkAnthropicKeyAction(): Promise<AnthropicKeyResult> {
  await requireAdmin();
  const state = await resolveAnthropicKey();
  if (!state.key) {
    return { error: state.broken ? "Khóa đã lưu trên web không giải mã được (khóa mã hóa của máy chủ đã đổi). Hãy dán lại khóa Anthropic rồi bấm Lưu khóa." : "Hệ thống chưa có khóa Anthropic. Dán khóa vào ô bên trên rồi bấm Lưu khóa." };
  }
  const check = await verifyAnthropicKey(state.key, await claudeModelsInUse());
  if (!check.ok) return { error: check.error };
  const where = state.source === "web" ? "nhập trên web" : "trong file .env";
  return { ok: `Kết nối được bằng khóa ${where} (kết thúc bằng ${state.hint}).${missingNote(check)}` };
}

/** Gỡ khóa nhập trên web. Còn khóa trong .env thì hệ thống quay về khóa đó; không còn thì các model "claude-..." ngừng chạy. */
export async function removeAnthropicKeyAction(): Promise<AnthropicKeyResult> {
  const admin = await requireAdmin();
  await clearAnthropicKey();
  await logActivity({ actor: admin, action: "ANTHROPIC_KEY_REMOVE" });
  refresh();
  const after = await resolveAnthropicKey();
  return {
    ok: after.key
      ? `Đã gỡ khóa nhập trên web. Hệ thống quay về dùng khóa trong file .env (kết thúc bằng ${after.hint}).`
      : "Đã gỡ khóa nhập trên web. Hệ thống không còn khóa Anthropic: các model claude-... và bước phân tích yêu cầu tạo ảnh ngừng chạy cho tới khi nhập khóa mới.",
  };
}

/** Một model Claude đang dùng và kết quả kiểm hạn mức của nó. `use` = việc đang dùng model này, viết cho người đọc. */
export type QuotaRow = QuotaCheck & { use: string };
export type QuotaResult = { error?: string; rows?: QuotaRow[]; checkedAt?: string };

/** Model rẻ nhất, dùng để kiểm tài khoản khi hệ thống chưa chọn model Claude nào. */
const QUOTA_PROBE_MODEL = "claude-haiku-5-5";

/**
 * Kiểm hạn mức Claude (D207): gửi một câu rất ngắn tới TỪNG model Claude đang dùng (mỗi model có giới hạn mỗi phút riêng) để biết
 * tài khoản còn dùng được không và giới hạn mỗi phút còn bao nhiêu. Tốn vài token mỗi model. Kiểm được thì hệ thống thôi coi
 * Anthropic là đang ngưng, lượt chat kế tiếp gọi lại Claude ngay.
 */
export async function checkAnthropicQuotaAction(): Promise<QuotaResult> {
  const admin = await requireAdmin();
  const state = await resolveAnthropicKey();
  if (!state.key) return { error: state.broken ? "Khóa đã lưu trên web không giải mã được. Hãy dán lại khóa Anthropic ở Hệ thống > Kết nối > Claude (Anthropic)." : "Hệ thống chưa có khóa Anthropic. Nhập khóa ở Hệ thống > Kết nối > Claude (Anthropic) trước." };
  const s = await getZaloSettings();
  const uses = new Map<string, string[]>();
  const add = (model: string, use: string) => {
    const m = model.trim();
    if (m && isAnthropicModel(m)) uses.set(m, [...(uses.get(m) ?? []), use]);
  };
  add(s.chatModel, "bộ não chính");
  add(s.chatFallbackModel, "bộ não dự phòng");
  if (s.requestAnalysis) add(s.analysisModel, "phân tích yêu cầu tạo ảnh");
  if ((await countChatGroups()) > 0) add(s.analysisModel, "trò chuyện trong nhóm");
  if (uses.size === 0) uses.set(QUOTA_PROBE_MODEL, ["chưa việc nào dùng Claude, kiểm bằng model rẻ nhất"]);

  const key = state.key;
  const rows = await Promise.all([...uses].map(async ([model, use]) => ({ ...(await checkAnthropicQuota(key, model)), use: use.join(", ") })));
  if (rows.some((r) => r.ok) && noteVendorSuccess("anthropic")) {
    await logActivity({ actor: admin, action: "AI_VENDOR_UP", target: "Claude (Anthropic)", detail: "Kiểm hạn mức: Claude trả lời được trở lại." });
    refresh();
  }
  return { rows, checkedAt: new Date().toISOString() };
}
