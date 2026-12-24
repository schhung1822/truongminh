import Anthropic from "@anthropic-ai/sdk";
import { supportsEffort, toChatError } from "./anthropic-chat";

/**
 * Kiểm tra hạn mức của khóa Anthropic đang dùng (D207). Anthropic không có lệnh hỏi số dư cho khóa API thường, nên cách biết chắc
 * là gửi một câu thật, rất ngắn, tới đúng model đang dùng rồi đọc:
 *  - trả lời được: tài khoản còn tiền và chưa chạm trần chi tiêu; kèm theo là các tiêu đề "anthropic-ratelimit-..." cho biết giới
 *    hạn mỗi phút của model đó (số lượt gọi, token vào, token ra) và còn lại bao nhiêu;
 *  - bị từ chối: xếp loại lý do (hết tiền, chạm trần chi tiêu tháng, khóa sai, sai tên model, đang bị giới hạn tốc độ).
 * Mỗi lần kiểm tốn vài token của model đó (dưới một xu). Không ném lỗi.
 */

export type RateWindow = { limit: number | null; remaining: number | null; resetAt: string | null };
export type RateLimits = { requests: RateWindow; inputTokens: RateWindow; outputTokens: RateWindow };

export type QuotaIssue =
  /** hết tiền trong tài khoản */
  | "credit"
  /** chạm trần chi tiêu tháng của tài khoản */
  | "spend_cap"
  /** khóa sai, bị thu hồi, hoặc không có quyền dùng model */
  | "key"
  /** Anthropic không có model tên này */
  | "model"
  /** đang vượt giới hạn mỗi phút */
  | "rate"
  /** Anthropic quá tải, mất mạng, lỗi khác */
  | "other";

export type QuotaCheck = { model: string; limits: RateLimits | null } & ({ ok: true } | { ok: false; issue: QuotaIssue; error: string });

const int = (v: string | null): number | null => {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function windowOf(h: Headers, name: string): RateWindow {
  const p = `anthropic-ratelimit-${name}`;
  return { limit: int(h.get(`${p}-limit`)), remaining: int(h.get(`${p}-remaining`)), resetAt: h.get(`${p}-reset`) };
}

/** Đọc các tiêu đề giới hạn tốc độ của Anthropic. null khi phản hồi không có tiêu đề nào (ví dụ bị từ chối trước khi tính hạn mức). */
export function readRateLimits(h: Headers | null | undefined): RateLimits | null {
  if (!h) return null;
  const limits: RateLimits = { requests: windowOf(h, "requests"), inputTokens: windowOf(h, "input-tokens"), outputTokens: windowOf(h, "output-tokens") };
  const any = [limits.requests, limits.inputTokens, limits.outputTokens].some((w) => w.limit !== null || w.remaining !== null);
  return any ? limits : null;
}

/** Xếp loại một lỗi của Anthropic thành lý do về hạn mức. */
export function quotaIssueOf(e: unknown): { issue: QuotaIssue; error: string } {
  const err = toChatError(e);
  const spendCap = e instanceof Anthropic.APIError && e.errorCode === "enforced_spend_limit_reached";
  const issue: QuotaIssue = spendCap ? "spend_cap" : err.code === 402 ? "credit" : err.code === 401 || err.code === 403 ? "key" : err.code === 404 ? "model" : err.code === 429 ? "rate" : "other";
  return { issue, error: err.message };
}

type MessagesClient = { messages: Pick<Anthropic["messages"], "create"> };

/** Gửi một câu rất ngắn tới `model` bằng `key` rồi đọc hạn mức. */
export async function checkAnthropicQuota(key: string, model: string, opts: { client?: MessagesClient } = {}): Promise<QuotaCheck> {
  const client: MessagesClient = opts.client ?? new Anthropic({ apiKey: key, maxRetries: 0, timeout: 30_000 });
  try {
    const { response } = await client.messages
      .create({
        model,
        // đủ để model mở đầu câu trả lời; dừng vì chạm trần này vẫn là "gọi được"
        max_tokens: 16,
        messages: [{ role: "user", content: "Trả lời đúng một từ: OK" }],
        ...(supportsEffort(model) ? { output_config: { effort: "low" as const } } : {}),
      })
      .withResponse();
    return { model, ok: true, limits: readRateLimits(response.headers) };
  } catch (e) {
    const headers = e instanceof Anthropic.APIError ? (e.headers as Headers | undefined) : undefined;
    return { model, ok: false, limits: readRateLimits(headers), ...quotaIssueOf(e) };
  }
}
