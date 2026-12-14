import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatInput, ChatProvider, ChatResult } from "./chat";
import { ChatError } from "./chat-error";
import { backoffMs, BreakerBoard, BreakerOpenError, ChatGate, CircuitBreaker, QueueTimeoutError, ResilientChat, type ResilientDeps } from "./resilient";

const messages: ChatInput["messages"] = [{ role: "user", content: [{ type: "text", text: "hi" }] }];
const ok = (text = "ok"): ChatResult => ({ text, promptTokens: 1, completionTokens: 1 });
const busy = (code = 503) => new ChatError(`kie.ai báo lỗi (mã ${code}).`, code, true);

describe("ChatGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Việc giữ chỗ cho tới khi gọi release(). */
  function hold(gate: ChatGate, name: string, started: string[], o: Parameters<ChatGate["run"]>[1] = {}) {
    let release: () => void = () => {};
    const done = gate.run(async () => {
      started.push(name);
      await new Promise<void>((r) => (release = r));
    }, o);
    return { done, release: () => release() };
  }

  it("chỉ chạy tối đa maxActive việc cùng lúc, việc sau chờ tới lượt theo thứ tự đến", async () => {
    const gate = new ChatGate({ maxActive: 2, maxStarts: 100, windowMs: 10_000 });
    const started: string[] = [];
    const a = hold(gate, "a", started);
    const b = hold(gate, "b", started);
    const c = hold(gate, "c", started);
    const d = hold(gate, "d", started);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "b"]);
    expect(gate.snapshot()).toEqual({ active: 2, queued: 2 });
    a.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "b", "c"]);
    b.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "b", "c", "d"]);
    c.release();
    d.release();
    await Promise.all([a.done, b.done, c.done, d.done]);
    expect(gate.snapshot()).toEqual({ active: 0, queued: 0 });
  });

  it("lệnh của người (interactive) được chạy trước việc nền dù đến sau", async () => {
    const gate = new ChatGate({ maxActive: 1, maxStarts: 100, windowMs: 10_000 });
    const started: string[] = [];
    const a = hold(gate, "a", started);
    const bg = hold(gate, "nền", started, { priority: "background" });
    const hi = hold(gate, "người", started, { priority: "interactive" });
    await vi.advanceTimersByTimeAsync(0);
    a.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "người"]);
    hi.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "người", "nền"]);
    bg.release();
    await Promise.all([a.done, bg.done, hi.done]);
  });

  it("giới hạn số lượt bắt đầu trong một cửa sổ thời gian", async () => {
    const gate = new ChatGate({ maxActive: 10, maxStarts: 2, windowMs: 1000 });
    const started: string[] = [];
    const quick = (name: string) =>
      gate.run(async () => {
        started.push(name);
      });
    const all = Promise.all([quick("1"), quick("2"), quick("3")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["1", "2"]);
    await vi.advanceTimersByTimeAsync(500);
    expect(started).toEqual(["1", "2"]);
    await vi.advanceTimersByTimeAsync(600);
    expect(started).toEqual(["1", "2", "3"]);
    await all;
  });

  it("chờ quá hạn thì bị bỏ với QueueTimeoutError, việc đang chạy không bị ảnh hưởng", async () => {
    const gate = new ChatGate({ maxActive: 1, maxStarts: 100, windowMs: 10_000 });
    const started: string[] = [];
    const a = hold(gate, "a", started);
    const waiting = gate.run(async () => "không bao giờ chạy", { maxWaitMs: 500 }).then(
      () => "ok",
      (e: unknown) => e,
    );
    await vi.advanceTimersByTimeAsync(499);
    expect(gate.snapshot().queued).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    const err = await waiting;
    expect(err).toBeInstanceOf(QueueTimeoutError);
    expect((err as ChatError).retryable).toBe(false);
    expect(gate.snapshot()).toEqual({ active: 1, queued: 0 });
    a.release();
    await a.done;
  });

  it("onQueued chỉ gọi khi phải chờ quá noticeAfterMs mà chưa tới lượt", async () => {
    const gate = new ChatGate({ maxActive: 1, maxStarts: 100, windowMs: 10_000 });
    const started: string[] = [];
    const notices: string[] = [];
    // chạy ngay: không báo
    const first = hold(gate, "a", started, { onQueued: () => notices.push("a"), noticeAfterMs: 6000 });
    // phải chờ lâu: báo đúng một lần
    const second = hold(gate, "b", started, { onQueued: () => notices.push("b"), noticeAfterMs: 6000 });
    await vi.advanceTimersByTimeAsync(5999);
    expect(notices).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(notices).toEqual(["b"]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(notices).toEqual(["b"]);
    first.release();
    await vi.advanceTimersByTimeAsync(0);
    second.release();
    await Promise.all([first.done, second.done]);
  });

  it("tới lượt trước hạn báo thì không báo", async () => {
    const gate = new ChatGate({ maxActive: 1, maxStarts: 100, windowMs: 10_000 });
    const started: string[] = [];
    const notices: string[] = [];
    const first = hold(gate, "a", started);
    const second = hold(gate, "b", started, { onQueued: () => notices.push("b"), noticeAfterMs: 6000 });
    await vi.advanceTimersByTimeAsync(1000);
    first.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(notices).toEqual([]);
    second.release();
    await Promise.all([first.done, second.done]);
  });
});

describe("CircuitBreaker", () => {
  it("đủ số lần lỗi liên tiếp thì ngắt, hết hạn thì cho đúng một cuộc gọi thử", () => {
    const b = new CircuitBreaker(3, 30_000);
    b.failure(0, "x");
    b.failure(0, "x");
    expect(b.state(0)).toBe("closed");
    b.failure(1000, "x");
    expect(b.state(1000)).toBe("open");
    expect(b.allow(1000)).toBe(false);
    expect(b.allow(30_999)).toBe(false);
    expect(b.state(31_000)).toBe("half");
    expect(b.allow(31_000)).toBe(true); // cuộc gọi thử
    expect(b.allow(31_001)).toBe(false); // đang thử rồi, người khác chưa được
  });

  it("cuộc gọi thử thành công thì đóng lại, thất bại thì ngắt tiếp", () => {
    const b = new CircuitBreaker(2, 10_000);
    b.failure(0, "x");
    b.failure(0, "x");
    expect(b.allow(10_000)).toBe(true);
    b.success();
    expect(b.state(10_001)).toBe("closed");
    expect(b.consecutiveFailures()).toBe(0);

    b.failure(20_000, "x");
    b.failure(20_000, "x");
    expect(b.allow(30_000)).toBe(true);
    b.failure(30_000, "vẫn lỗi");
    expect(b.state(30_001)).toBe("open");
    expect(b.allow(30_001)).toBe(false);
    expect(b.lastError).toBe("vẫn lỗi");
  });

  it("lỗi xen kẽ thành công thì không ngắt", () => {
    const b = new CircuitBreaker(3, 10_000);
    for (let i = 0; i < 10; i++) {
      b.failure(i, "x");
      b.failure(i, "x");
      b.success();
    }
    expect(b.state(100)).toBe("closed");
  });

  it("máy chủ có trả lời (answered) thì coi là còn sống; release chỉ trả lại suất thử", () => {
    const b = new CircuitBreaker(1, 10_000);
    b.failure(0, "x");
    expect(b.allow(10_000)).toBe(true);
    b.release();
    expect(b.allow(10_001)).toBe(true); // suất thử được trả lại
    b.answered();
    expect(b.state(10_002)).toBe("closed");
  });
});

describe("backoffMs", () => {
  it("lùi dần, quá giới hạn tốc độ (429) chờ gấp đôi, lệch ngẫu nhiên ±25%", () => {
    expect(backoffMs(503, 1, 0.5)).toBe(2500);
    expect(backoffMs(503, 2, 0.5)).toBe(5000);
    expect(backoffMs(429, 1, 0.5)).toBe(5000);
    expect(backoffMs(429, 2, 0.5)).toBe(10_000);
    expect(backoffMs(503, 1, 0)).toBe(1875);
    expect(backoffMs(503, 1, 1)).toBe(3125);
  });
});

describe("ResilientChat", () => {
  /** Nhà cung cấp giả: mỗi lượt gọi lấy bước kế tiếp của kịch bản (kết quả hoặc lỗi), ghi lại model đã gọi. */
  function scripted(steps: (ChatResult | Error | ((model: string) => ChatResult | Error))[]) {
    const calls: string[] = [];
    const inputs: ChatInput[] = [];
    let i = 0;
    const provider: ChatProvider = {
      async complete(input) {
        calls.push(input.model);
        inputs.push(input);
        const raw = steps[Math.min(i++, steps.length - 1)];
        const step = typeof raw === "function" ? raw(input.model) : raw;
        if (step instanceof Error) throw step;
        return step;
      },
    };
    return { provider, calls, inputs };
  }

  function make(provider: ChatProvider, extra: ResilientDeps & { clock?: { t: number } } = {}) {
    const slept: number[] = [];
    const clock = extra.clock ?? { t: 1_000_000 };
    const chat = new ResilientChat(provider, {
      gate: new ChatGate({ maxActive: 100, maxStarts: 1000, windowMs: 10_000 }),
      breakers: new BreakerBoard(4, 30_000),
      sleep: async (ms) => {
        slept.push(ms);
      },
      random: () => 0.5,
      now: () => clock.t,
      log: () => {},
      ...extra,
    });
    return { chat, slept, clock };
  }

  it("trả thẳng kết quả khi gọi được ngay, đúng model", async () => {
    const { provider, calls } = scripted([ok("xin chào")]);
    const { chat, slept } = make(provider);
    const r = await chat.complete({ model: "m1", messages });
    expect(r.text).toBe("xin chào");
    expect(calls).toEqual(["m1"]);
    expect(slept).toEqual([]);
  });

  it("lỗi quá tải thì chờ rồi thử lại, được thì trả kết quả", async () => {
    const { provider, calls } = scripted([busy(429), busy(503), ok("được rồi")]);
    const { chat, slept } = make(provider);
    const r = await chat.complete({ model: "m1", messages });
    expect(r.text).toBe("được rồi");
    expect(calls).toEqual(["m1", "m1", "m1"]);
    expect(slept).toEqual([5000, 5000]); // lần 1 lỗi 429 chờ 5s; lần 2 lỗi 503 chờ 2,5s x 2 = 5s
  });

  it("hết số lần thử thì báo lỗi cuối", async () => {
    const { provider, calls } = scripted([busy(503)]);
    const { chat } = make(provider);
    await expect(chat.complete({ model: "m1", messages })).rejects.toMatchObject({ code: 503 });
    expect(calls).toHaveLength(3);
  });

  it("lỗi không do quá tải (hết token, sai khóa) thì báo ngay, không thử lại, không đổi model", async () => {
    const { provider, calls } = scripted([new ChatError("hết token", 402, false)]);
    const { chat, slept } = make(provider, { fallbackModel: async () => "m2" });
    await expect(chat.complete({ model: "m1", messages })).rejects.toMatchObject({ code: 402 });
    expect(calls).toEqual(["m1"]);
    expect(slept).toEqual([]);
  });

  it("model chính hết cách thì thử model dự phòng", async () => {
    const { provider, calls } = scripted([(m) => (m === "m1" ? busy(503) : ok("từ dự phòng"))]);
    const { chat } = make(provider, { fallbackModel: async () => "m2" });
    const r = await chat.complete({ model: "m1", messages });
    expect(r.text).toBe("từ dự phòng");
    expect(calls).toEqual(["m1", "m1", "m1", "m2"]);
  });

  it("model dự phòng trùng model chính hoặc trống thì bỏ qua", async () => {
    for (const fb of ["m1", null, ""]) {
      const { provider, calls } = scripted([busy(503)]);
      const { chat } = make(provider, { fallbackModel: async () => fb });
      await expect(chat.complete({ model: "m1", messages })).rejects.toBeInstanceOf(ChatError);
      expect(calls).toEqual(["m1", "m1", "m1"]);
    }
  });

  it("đọc model dự phòng bị lỗi thì vẫn chạy như không có", async () => {
    const { provider, calls } = scripted([ok()]);
    const { chat } = make(provider, {
      fallbackModel: async () => {
        throw new Error("CSDL lỗi");
      },
    });
    await chat.complete({ model: "m1", messages });
    expect(calls).toEqual(["m1"]);
  });

  it("cả hai model đều lỗi thì báo lỗi của model dự phòng", async () => {
    const { provider } = scripted([(m) => (m === "m1" ? busy(503) : busy(429))]);
    const { chat } = make(provider, { fallbackModel: async () => "m2" });
    await expect(chat.complete({ model: "m1", messages })).rejects.toMatchObject({ code: 429 });
  });

  it("lỗi liên tiếp làm cầu dao ngắt: lệnh sau báo lỗi NGAY, không gọi kie.ai nữa", async () => {
    const { provider, calls } = scripted([busy(503)]);
    const { chat, clock } = make(provider, { breakers: new BreakerBoard(2, 30_000) });
    // lệnh đầu: lần 1 và 2 lỗi → ngắt, dừng ở lần thứ hai thay vì thử tới lần ba
    await expect(chat.complete({ model: "m1", messages })).rejects.toMatchObject({ code: 503 });
    expect(calls).toHaveLength(2);
    // lệnh sau: báo ngay
    await expect(chat.complete({ model: "m1", messages })).rejects.toBeInstanceOf(BreakerOpenError);
    expect(calls).toHaveLength(2);
    expect(clock.t).toBeGreaterThan(0);
  });

  it("cầu dao: hết hạn ngắt thì cuộc gọi thử thành công sẽ đóng lại", async () => {
    let healthy = false;
    const calls: string[] = [];
    const provider: ChatProvider = {
      async complete(input) {
        calls.push(input.model);
        if (!healthy) throw busy(503);
        return ok("hồi rồi");
      },
    };
    const { chat, clock } = make(provider, { breakers: new BreakerBoard(2, 30_000) });
    await expect(chat.complete({ model: "m1", messages })).rejects.toBeInstanceOf(ChatError);
    await expect(chat.complete({ model: "m1", messages })).rejects.toBeInstanceOf(BreakerOpenError);
    const before = calls.length;
    healthy = true;
    clock.t += 31_000;
    const r = await chat.complete({ model: "m1", messages });
    expect(r.text).toBe("hồi rồi");
    expect(calls.length).toBe(before + 1);
    // đã đóng: các lệnh sau gọi bình thường
    await chat.complete({ model: "m1", messages });
    expect(calls.length).toBe(before + 2);
  });

  it("model chính đang bị ngắt thì đi thẳng sang model dự phòng", async () => {
    const calls: string[] = [];
    const provider: ChatProvider = {
      async complete(input) {
        calls.push(input.model);
        if (input.model === "m1") throw busy(503);
        return ok("dự phòng");
      },
    };
    const { chat } = make(provider, { breakers: new BreakerBoard(2, 30_000), fallbackModel: async () => "m2" });
    await chat.complete({ model: "m1", messages }); // m1 lỗi 2 lần rồi ngắt, m2 trả lời
    calls.length = 0;
    const r = await chat.complete({ model: "m1", messages });
    expect(r.text).toBe("dự phòng");
    expect(calls).toEqual(["m2"]); // không gọi m1 nữa
  });

  it("còn ít thời gian thì không bắt đầu thêm lượt thử", async () => {
    const clock = { t: 0 };
    let n = 0;
    const provider: ChatProvider = {
      async complete() {
        n++;
        clock.t += 70_000; // lượt đầu ăn gần hết ngân sách 75 giây
        throw busy(503);
      },
    };
    const { chat, slept } = make(provider, { clock });
    await expect(chat.complete({ model: "m1", messages })).rejects.toMatchObject({ code: 503 });
    expect(n).toBe(1);
    expect(slept).toEqual([]);
  });

  it("người gọi đã hủy (signal) thì không thử lại", async () => {
    const { provider, calls } = scripted([busy(0)]);
    const ctl = new AbortController();
    ctl.abort();
    const { chat } = make(provider, { fallbackModel: async () => "m2" });
    await expect(chat.complete({ model: "m1", messages, signal: ctl.signal })).rejects.toBeInstanceOf(ChatError);
    expect(calls).toEqual(["m1"]);
  });

  it("hết hạn chờ ở hàng đợi: báo lỗi luôn, không thử lại, không tính là kie.ai lỗi", async () => {
    const { provider, calls } = scripted([ok()]);
    const breakers = new BreakerBoard(1, 30_000);
    const gate = {
      run: async () => {
        throw new QueueTimeoutError();
      },
      snapshot: () => ({ active: 0, queued: 0 }),
    } as unknown as ChatGate;
    const { chat } = make(provider, { gate, breakers, fallbackModel: async () => "m2" });
    await expect(chat.complete({ model: "m1", messages })).rejects.toBeInstanceOf(QueueTimeoutError);
    expect(calls).toEqual([]);
    expect(breakers.get("m1").state(Date.now())).toBe("closed");
  });

  it("direct: gọi thẳng đúng model, không thử lại, không đổi model, không xếp hàng", async () => {
    const { provider, calls } = scripted([busy(503)]);
    const gate = {
      run: async () => {
        throw new Error("không được đi qua hàng đợi");
      },
      snapshot: () => ({ active: 0, queued: 0 }),
    } as unknown as ChatGate;
    const { chat, slept } = make(provider, { gate, fallbackModel: async () => "m2" });
    await expect(chat.complete({ model: "m1", messages, direct: true })).rejects.toMatchObject({ code: 503 });
    expect(calls).toEqual(["m1"]);
    expect(slept).toEqual([]);
  });

  it("chuyển priority và onQueued xuống nhà cung cấp, kèm signal riêng của từng lượt", async () => {
    const { provider, inputs } = scripted([ok()]);
    const { chat } = make(provider);
    const onQueued = () => {};
    await chat.complete({ model: "m1", messages, priority: "background", onQueued });
    expect(inputs[0].priority).toBe("background");
    expect(inputs[0].onQueued).toBe(onQueued);
    expect(inputs[0].signal).toBeInstanceOf(AbortSignal);
  });
});
