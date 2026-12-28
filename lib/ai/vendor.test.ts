import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkAnthropicQuota, quotaIssueOf, readRateLimits } from "./anthropic-quota";
import { toChatError } from "./anthropic-chat";
import { costUsd, dayKey, mergeLedgers, parseLedger, priceOf, pruneLedger, shiftDay, summarizeUsage, type UsageCell, type UsageLedger } from "./anthropic-usage-core";
import type { ChatInput, ChatProvider, ChatResult } from "./chat";
import { ChatError } from "./chat-error";
import { BreakerBoard, ChatGate, ResilientChat } from "./resilient";
import { RoutingChat } from "./routing";
import { canSwitchVendor, chatVendor, isAccountError, noteVendorFailure, noteVendorSuccess, resetVendorHolds, VENDOR_HOLD_MS, vendorHold, vendorTrouble } from "./vendor";

const messages: ChatInput["messages"] = [{ role: "user", content: [{ type: "text", text: "hi" }] }];
const ok = (text = "ok"): ChatResult => ({ text, promptTokens: 1, completionTokens: 1 });
const api = (status: number, message: string, details?: Record<string, unknown>, headers = new Headers()) =>
  Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message, ...(details ? { details } : {}) } }, message, headers);

beforeEach(() => resetVendorHolds());

describe("nhà cung cấp và loại lỗi (D207)", () => {
  it("tên bắt đầu bằng claude- là Anthropic, còn lại là kie.ai", () => {
    expect(chatVendor("claude-sonnet-5-6")).toBe("anthropic");
    expect(chatVendor(" Claude-haiku-5-5 ")).toBe("anthropic");
    expect(chatVendor("gpt-5-2")).toBe("kie");
    expect(chatVendor("")).toBe("kie");
  });

  it("lỗi tài khoản là khóa sai và hết tiền; đổi nhà cung cấp còn đỡ được thiếu quyền và sai tên model, không đỡ yêu cầu bị từ chối", () => {
    expect([401, 402].every(isAccountError)).toBe(true);
    expect([403, 404, 400, 429, 500].some(isAccountError)).toBe(false);
    expect([401, 402, 403, 404].every(canSwitchVendor)).toBe(true);
    expect([400, 422, 429, 500, 0].some(canSwitchVendor)).toBe(false);
  });
});

describe("sổ nhà cung cấp đang ngưng (D207)", () => {
  it("lỗi tài khoản thì ngưng trong VENDOR_HOLD_MS, hết hạn thì cho thử lại nhưng vẫn còn ghi là có vấn đề", () => {
    expect(noteVendorFailure("anthropic", 402, "hết tiền", 1_000)).toBe(true);
    expect(vendorHold("anthropic", 1_000 + VENDOR_HOLD_MS - 1)).toMatchObject({ code: 402, error: "hết tiền", since: 1_000 });
    expect(vendorHold("anthropic", 1_000 + VENDOR_HOLD_MS)).toBeNull();
    expect(vendorTrouble("anthropic")).toMatchObject({ code: 402, since: 1_000 });
    expect(vendorHold("kie", 1_000)).toBeNull();
  });

  it("lỗi lặp lại thì gia hạn, giữ nguyên lúc bắt đầu, và chỉ báo 'vừa bắt đầu ngưng' một lần", () => {
    expect(noteVendorFailure("anthropic", 402, "a", 0)).toBe(true);
    expect(noteVendorFailure("anthropic", 401, "b", VENDOR_HOLD_MS + 5)).toBe(false);
    expect(vendorHold("anthropic", VENDOR_HOLD_MS + 6)).toMatchObject({ since: 0, code: 401, error: "b", until: VENDOR_HOLD_MS * 2 + 5 });
  });

  it("lỗi không phải của tài khoản (quá tải, sai tên model) không làm ngưng", () => {
    expect(noteVendorFailure("anthropic", 429, "x", 0)).toBe(false);
    expect(noteVendorFailure("anthropic", 404, "x", 0)).toBe(false);
    expect(vendorTrouble("anthropic")).toBeNull();
  });

  it("gọi được là xóa; báo true đúng khi trước đó đang ngưng", () => {
    expect(noteVendorSuccess("anthropic")).toBe(false);
    noteVendorFailure("anthropic", 402, "x", 0);
    expect(noteVendorSuccess("anthropic")).toBe(true);
    expect(vendorTrouble("anthropic")).toBeNull();
  });
});

describe("RoutingChat ghi sổ tình trạng nhà cung cấp (D207)", () => {
  const kie: ChatProvider = { complete: vi.fn(async () => ok("kie")) };

  it("Claude báo hết tiền thì ghi ngưng và gọi onVendorDown đúng một lần; gọi được lại thì xóa và gọi onVendorUp", async () => {
    let fail = true;
    const claude: ChatProvider = {
      complete: vi.fn(async () => {
        if (fail) throw new ChatError("Tài khoản Anthropic hết tiền.", 402);
        return ok("claude");
      }),
    };
    const down = vi.fn();
    const up = vi.fn();
    const chat = new RoutingChat(kie, () => claude, { onVendorDown: down, onVendorUp: up });
    await expect(chat.complete({ model: "claude-sonnet-5-6", messages })).rejects.toMatchObject({ code: 402 });
    await expect(chat.complete({ model: "claude-opus-5-6", messages })).rejects.toMatchObject({ code: 402 });
    expect(down).toHaveBeenCalledTimes(1);
    expect(down.mock.calls[0][0]).toMatchObject({ vendor: "anthropic", code: 402 });
    expect(vendorTrouble("anthropic")).not.toBeNull();
    // kie.ai chạy tốt không xóa sổ của Anthropic
    await chat.complete({ model: "gpt-5-2", messages });
    expect(vendorTrouble("anthropic")).not.toBeNull();
    fail = false;
    await expect(chat.complete({ model: "claude-sonnet-5-6", messages })).resolves.toMatchObject({ text: "claude" });
    expect(up).toHaveBeenCalledExactlyOnceWith("anthropic");
    expect(vendorTrouble("anthropic")).toBeNull();
  });

  it("chưa có khóa Anthropic cũng tính là Anthropic đang ngưng (401); hàm ghi nhật ký hỏng không làm hỏng lượt chat", async () => {
    const chat = new RoutingChat(kie, () => null, {
      onVendorDown: () => {
        throw new Error("nhật ký hỏng");
      },
    });
    await expect(chat.complete({ model: "claude-haiku-5-5", messages })).rejects.toMatchObject({ code: 401 });
    expect(vendorTrouble("anthropic")).toMatchObject({ code: 401 });
  });
});

describe("ResilientChat: bộ não chính và dự phòng ở hai nhà cung cấp (D207)", () => {
  function setup(handler: (model: string) => Promise<ChatResult>, fallback: string | null, now = { t: 0 }) {
    const calls: string[] = [];
    const inner: ChatProvider = {
      complete: async (input) => {
        calls.push(input.model);
        return handler(input.model);
      },
    };
    const logs: string[] = [];
    const chat = new ResilientChat(inner, {
      fallbackModel: async () => fallback,
      gate: new ChatGate({ maxActive: 8, maxStarts: 100, windowMs: 10_000 }),
      breakers: new BreakerBoard(4, 30_000),
      sleep: async () => {},
      random: () => 0.5,
      now: () => now.t,
      log: (m) => logs.push(m),
    });
    return { chat, calls, logs, now };
  }

  it("Claude hết tiền thì chuyển NGAY sang kie.ai, không thử lại Claude", async () => {
    const s = setup(async (m) => {
      if (m.startsWith("claude-")) throw new ChatError("Tài khoản Anthropic hết tiền.", 402);
      return ok("kie");
    }, "gpt-5-2");
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).resolves.toMatchObject({ text: "kie" });
    expect(s.calls).toEqual(["claude-sonnet-5-6", "gpt-5-2"]);
    expect(s.logs[0]).toContain("Claude (Anthropic)");
  });

  it("khóa sai, thiếu quyền, sai tên model của bên chính cũng chuyển sang bên kia; chiều kie.ai chính, Claude dự phòng cũng vậy", async () => {
    for (const code of [401, 403, 404]) {
      const s = setup(async (m) => {
        if (m.startsWith("claude-")) throw new ChatError("x", code);
        return ok("kie");
      }, "gpt-5-2");
      await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages }), `mã ${code}`).resolves.toMatchObject({ text: "kie" });
    }
    const back = setup(async (m) => {
      if (!m.startsWith("claude-")) throw new ChatError("Tài khoản kie.ai hết token.", 402);
      return ok("claude");
    }, "claude-haiku-5-5");
    await expect(back.chat.complete({ model: "gpt-5-2", messages })).resolves.toMatchObject({ text: "claude" });
  });

  it("dự phòng CÙNG nhà cung cấp thì lỗi tài khoản vẫn báo thẳng như cũ (bên đó hết tiền thì model nào cũng vậy)", async () => {
    const s = setup(async () => {
      throw new ChatError("Tài khoản Anthropic hết tiền.", 402);
    }, "claude-haiku-5-5");
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).rejects.toMatchObject({ code: 402 });
    expect(s.calls).toEqual(["claude-sonnet-5-6"]);
  });

  it("yêu cầu bị từ chối (400) thì không đổi nhà cung cấp", async () => {
    const s = setup(async () => {
      throw new ChatError("Anthropic từ chối yêu cầu.", 400);
    }, "gpt-5-2");
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).rejects.toMatchObject({ code: 400 });
    expect(s.calls).toEqual(["claude-sonnet-5-6"]);
  });

  it("bên chính đang ngưng thì đi thẳng sang dự phòng, không gọi bên chính; hết hạn ngưng thì gọi thử lại", async () => {
    noteVendorFailure("anthropic", 402, "Tài khoản Anthropic hết tiền.", 0);
    const s = setup(async (m) => ok(m), "gpt-5-2", { t: 1_000 });
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).resolves.toMatchObject({ text: "gpt-5-2" });
    expect(s.calls).toEqual(["gpt-5-2"]);
    s.now.t = VENDOR_HOLD_MS + 1;
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).resolves.toMatchObject({ text: "claude-sonnet-5-6" });
    expect(s.calls).toEqual(["gpt-5-2", "claude-sonnet-5-6"]);
  });

  it("bên chính đang ngưng mà KHÔNG có dự phòng ở bên khác thì vẫn gọi bên chính (để lỗi thật hiện ra)", async () => {
    noteVendorFailure("anthropic", 402, "hết tiền", 0);
    const none = setup(async (m) => ok(m), null, { t: 1_000 });
    await none.chat.complete({ model: "claude-sonnet-5-6", messages });
    expect(none.calls).toEqual(["claude-sonnet-5-6"]);
    const same = setup(async (m) => ok(m), "claude-haiku-5-5", { t: 1_000 });
    await same.chat.complete({ model: "claude-sonnet-5-6", messages });
    expect(same.calls).toEqual(["claude-sonnet-5-6"]);
  });

  it("bên chính ngưng và dự phòng cũng lỗi thì báo lỗi của dự phòng", async () => {
    noteVendorFailure("anthropic", 402, "hết tiền", 0);
    const s = setup(
      async () => {
        throw new ChatError("kie.ai từ chối yêu cầu.", 400);
      },
      "gpt-5-2",
      { t: 1_000 },
    );
    await expect(s.chat.complete({ model: "claude-sonnet-5-6", messages })).rejects.toMatchObject({ code: 400, message: "kie.ai từ chối yêu cầu." });
  });
});

describe("toChatError: trần chi tiêu tháng (D207)", () => {
  it("429 kèm mã enforced_spend_limit_reached là hết hạn mức (402, không thử lại), không phải giới hạn tốc độ", () => {
    const e = toChatError(api(429, "This request would exceed your organization's monthly spend limit.", { error_code: "enforced_spend_limit_reached" }));
    expect(e).toMatchObject({ code: 402, retryable: false });
    expect(e.message).toContain("trần chi tiêu");
    expect(toChatError(api(429, "rate limited"))).toMatchObject({ code: 429, retryable: true });
  });
});

describe("kiểm hạn mức Claude (D207)", () => {
  const headers = (o: Record<string, string>) => new Headers(o);

  it("đọc giới hạn mỗi phút từ tiêu đề của Anthropic; không có tiêu đề nào thì null", () => {
    const l = readRateLimits(
      headers({
        "anthropic-ratelimit-requests-limit": "50",
        "anthropic-ratelimit-requests-remaining": "49",
        "anthropic-ratelimit-requests-reset": "2026-12-24T10:00:00Z",
        "anthropic-ratelimit-input-tokens-limit": "2000000",
        "anthropic-ratelimit-input-tokens-remaining": "1999000",
        "anthropic-ratelimit-output-tokens-limit": "400000",
        "anthropic-ratelimit-output-tokens-remaining": "abc",
      }),
    );
    expect(l).toEqual({
      requests: { limit: 50, remaining: 49, resetAt: "2026-12-24T10:00:00Z" },
      inputTokens: { limit: 2_000_000, remaining: 1_999_000, resetAt: null },
      outputTokens: { limit: 400_000, remaining: null, resetAt: null },
    });
    expect(readRateLimits(headers({ "content-type": "application/json" }))).toBeNull();
    expect(readRateLimits(null)).toBeNull();
  });

  it("xếp loại lý do bị từ chối", () => {
    expect(quotaIssueOf(api(400, "Your credit balance is too low to access the Anthropic API.")).issue).toBe("credit");
    expect(quotaIssueOf(api(429, "spend limit", { error_code: "enforced_spend_limit_reached" })).issue).toBe("spend_cap");
    expect(quotaIssueOf(api(401, "invalid x-api-key")).issue).toBe("key");
    expect(quotaIssueOf(api(403, "forbidden")).issue).toBe("key");
    expect(quotaIssueOf(api(404, "model: x")).issue).toBe("model");
    expect(quotaIssueOf(api(429, "rate limited")).issue).toBe("rate");
    expect(quotaIssueOf(api(529, "overloaded")).issue).toBe("other");
    expect(quotaIssueOf(new Anthropic.APIConnectionTimeoutError()).issue).toBe("other");
  });

  it("gọi được: trả giới hạn đọc từ phản hồi, gửi câu ngắn với mức suy nghĩ thấp cho họ model 5.x", async () => {
    const create = vi.fn(() => ({ withResponse: async () => ({ data: {}, response: { headers: headers({ "anthropic-ratelimit-requests-limit": "50", "anthropic-ratelimit-requests-remaining": "50" }) } }) }));
    const r = await checkAnthropicQuota("k", "claude-sonnet-5-6", { client: { messages: { create } } as never });
    expect(r).toMatchObject({ model: "claude-sonnet-5-6", ok: true, limits: { requests: { limit: 50, remaining: 50 } } });
    expect(create.mock.calls[0]).toMatchObject([{ model: "claude-sonnet-5-6", max_tokens: 16, output_config: { effort: "low" } }]);
  });

  it("bị từ chối: không ném lỗi, trả lý do và giới hạn (nếu phản hồi lỗi có kèm)", async () => {
    const limited = api(429, "rate limited", undefined, headers({ "anthropic-ratelimit-requests-limit": "50", "anthropic-ratelimit-requests-remaining": "0" }));
    const create = vi.fn(() => ({
      withResponse: async () => {
        throw limited;
      },
    }));
    const r = await checkAnthropicQuota("k", "claude-3-old", { client: { messages: { create } } as never });
    expect(r).toMatchObject({ ok: false, issue: "rate", limits: { requests: { remaining: 0 } } });
    expect(create.mock.calls[0]).not.toMatchObject([{ output_config: expect.anything() }]);
  });
});

describe("sổ mức dùng Claude (D207)", () => {
  const cell = (o: Partial<UsageCell>): UsageCell => ({ calls: 1, input: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0, ...o });

  it("khóa ngày theo múi giờ của xưởng; lùi ngày qua đầu tháng và đầu năm", () => {
    // 23:30 ngày 24 giờ UTC là 06:30 ngày 25 ở Việt Nam
    expect(dayKey(Date.UTC(2026, 11, 24, 23, 30), "Asia/Ho_Chi_Minh")).toBe("2026-12-25");
    expect(dayKey(Date.UTC(2026, 11, 24, 23, 30), "UTC")).toBe("2026-12-24");
    expect(shiftDay("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDay("2027-01-01", -6)).toBe("2026-12-26");
  });

  it("bảng giá theo họ model; model lạ thì chưa có giá", () => {
    expect(priceOf("claude-opus-5-6")).toEqual({ input: 4, output: 20, read: 0.05 });
    expect(priceOf("claude-opus-5")).toEqual({ input: 5, output: 25, read: 0.1 });
    expect(priceOf("claude-sonnet-5-6")).toEqual({ input: 2, output: 10, read: 0.05 });
    expect(priceOf("claude-haiku-5-5")).toEqual({ input: 0.1, output: 0.5, read: 0.1 });
    expect(priceOf("claude-fable-5-2")).toEqual({ input: 8, output: 40, read: 0.025 });
    expect(priceOf("claude-fable-5-1")).toEqual({ input: 10, output: 50, read: 0.025 });
    expect(priceOf("claude-moi-toanh")).toBeNull();
  });

  it("tiền: ghi đệm 5 phút gấp 1,25, ghi đệm 1 giờ gấp 2, đọc đệm rẻ theo họ model", () => {
    // Opus 5.6: 4 USD / triệu token vào, 20 USD / triệu token ra
    expect(costUsd("claude-opus-5-6", cell({ input: 1_000_000 }))).toBeCloseTo(4);
    expect(costUsd("claude-opus-5-6", cell({ cacheWrite5m: 1_000_000 }))).toBeCloseTo(5);
    expect(costUsd("claude-opus-5-6", cell({ cacheWrite1h: 1_000_000 }))).toBeCloseTo(8);
    // Opus và Sonnet 5.5, 5.6 đọc bộ đệm bằng 0,05 giá đọc thường; model khác 0,1
    expect(costUsd("claude-opus-5-6", cell({ cacheRead: 1_000_000 }))).toBeCloseTo(0.2);
    expect(costUsd("claude-sonnet-5-6", cell({ cacheRead: 1_000_000 }))).toBeCloseTo(0.1);
    expect(costUsd("claude-haiku-4-5", cell({ cacheRead: 1_000_000 }))).toBeCloseTo(0.1);
    expect(costUsd("claude-opus-5-6", cell({ output: 1_000_000 }))).toBeCloseTo(20);
    expect(costUsd("claude-la", cell({ input: 1 }))).toBeNull();
  });

  it("cộng sổ theo ngày và model, không sửa sổ gốc; bỏ ngày quá cũ", () => {
    const base: UsageLedger = { days: { "2026-12-24": { "claude-opus-5-6": cell({ calls: 2, input: 100, output: 10 }) } } };
    const merged = mergeLedgers(base, { days: { "2026-12-24": { "claude-opus-5-6": cell({ input: 5, output: 1 }), "claude-haiku-5-5": cell({ input: 7 }) }, "2026-12-25": { "claude-opus-5-6": cell({ output: 3 }) } } });
    expect(merged.days["2026-12-24"]["claude-opus-5-6"]).toMatchObject({ calls: 3, input: 105, output: 11 });
    expect(merged.days["2026-12-24"]["claude-haiku-5-5"]).toMatchObject({ calls: 1, input: 7 });
    expect(merged.days["2026-12-25"]["claude-opus-5-6"]).toMatchObject({ calls: 1, output: 3 });
    expect(base.days["2026-12-24"]["claude-opus-5-6"]).toMatchObject({ calls: 2, input: 100 });
    const pruned = pruneLedger({ days: { "2026-10-01": {}, "2026-12-23": {}, "2026-12-25": {} } }, "2026-12-25", 3);
    expect(Object.keys(pruned.days)).toEqual(["2026-12-23", "2026-12-25"]);
  });

  it("đọc sổ từ CSDL: bỏ dữ liệu lạ, không ném lỗi", () => {
    expect(parseLedger(null)).toEqual({ days: {} });
    expect(parseLedger("x")).toEqual({ days: {} });
    const l = parseLedger({ days: { "2026-12-24": { "claude-opus-5-6": { calls: 2, input: 10, output: "5", cacheRead: -3 }, hong: 7, rong: { calls: 0 } }, "khong-phai-ngay": { a: { calls: 1 } } } });
    expect(l).toEqual({ days: { "2026-12-24": { "claude-opus-5-6": { calls: 2, input: 10, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 } } } });
  });

  it("tổng kết hôm nay, 7 ngày, tháng này và theo model; model chưa có giá được đánh dấu", () => {
    const ledger: UsageLedger = {
      days: {
        "2026-11-30": { "claude-opus-5-6": cell({ input: 1_000_000 }) },
        "2026-12-01": { "claude-opus-5-6": cell({ input: 1_000_000 }) },
        "2026-12-20": { "claude-haiku-5-5": cell({ calls: 4, input: 1_000_000, output: 1_000_000 }) },
        "2026-12-24": { "claude-opus-5-6": cell({ calls: 2, input: 500_000, cacheRead: 1_000_000, output: 100_000 }), "claude-la": cell({ input: 10 }) },
        "2026-12-25": { "claude-opus-5-6": cell({ input: 9_000_000 }) },
      },
    };
    const s = summarizeUsage(ledger, "2026-12-24");
    // hôm nay: 0,5 triệu vào (2 USD) + 1 triệu đọc đệm (0,2 USD) + 0,1 triệu ra (2 USD)
    expect(s.today).toMatchObject({ calls: 3, inputTokens: 1_500_010, outputTokens: 100_000, unpriced: true });
    expect(s.today.usd).toBeCloseTo(4.2);
    // 7 ngày (18 đến 24): thêm Haiku 0,1 + 0,5 USD; ngày 25 là tương lai nên không tính
    expect(s.last7.calls).toBe(7);
    expect(s.last7.usd).toBeCloseTo(4.8);
    // tháng 12: thêm ngày 01 (4 USD), không gồm ngày 30/11
    expect(s.month.calls).toBe(8);
    expect(s.month.usd).toBeCloseTo(8.8);
    expect(s.byModel.map((m) => m.model)).toEqual(["claude-opus-5-6", "claude-haiku-5-5", "claude-la"]);
    expect(s.byModel[2]).toMatchObject({ unpriced: true, usd: 0 });
  });
});
