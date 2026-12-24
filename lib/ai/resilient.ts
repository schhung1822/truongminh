import type { ChatInput, ChatProvider, ChatResult } from "./chat";
import { ChatError } from "./chat-error";
import { canSwitchVendor, chatVendor, vendorHold, VENDOR_LABEL, type ChatVendor, type VendorHold } from "./vendor";

/**
 * Lớp chịu lỗi bọc quanh lượt gọi AI chat của kie.ai (D167). Thuần (không đụng mạng, CSDL), có test.
 *
 * Trước đây mỗi lượt chat gọi kie.ai đúng một lần: nhiều nhóm ra lệnh cùng lúc thì bắn dồn tới kie.ai, bị 429 hoặc quá thời gian
 * là báo lỗi ngay, còn kie.ai sập thì mỗi lệnh phải chờ hết 60 giây mới biết. Lớp này thêm bốn thứ:
 *  1. Hàng đợi chung: tối đa vài cuộc gọi cùng lúc và vài lượt bắt đầu mỗi 10 giây trên cả hệ thống; lệnh của người đang chờ
 *     trả lời được ưu tiên hơn việc chạy nền; chờ quá lâu thì báo "đang quá tải" thay vì treo mãi.
 *  2. Thử lại có chờ (lùi dần, lệch ngẫu nhiên) khi lỗi do quá tải hoặc mất mạng, trong một ngân sách thời gian.
 *  3. Cầu dao theo từng model: vài lần lỗi liên tiếp thì ngừng gọi model đó một lúc, lệnh báo lỗi NGAY (không chờ 60 giây,
 *     không dồn thêm vào máy chủ đang sập), rồi cho một cuộc gọi thử để biết khi nào hồi.
 *  4. Model dự phòng (nếu quản trị viên đặt): model chính hết cách thì thử model kia.
 * Lỗi không do quá tải (khóa sai, hết token, yêu cầu bị từ chối) báo thẳng, không thử lại. Riêng khi model dự phòng thuộc NHÀ CUNG
 * CẤP KHÁC với model chính (một bên Claude, một bên kie.ai) thì lỗi của tài khoản bên chính (hết tiền, chạm trần chi tiêu, khóa
 * sai, thiếu quyền, sai tên model) cũng chuyển sang dự phòng, vì bên kia không dính lỗi đó (D207); và trong lúc bên chính còn
 * đang ngưng (lib/ai/vendor.ts) các lượt sau đi thẳng sang dự phòng, khỏi gọi thử bên hỏng ở mỗi lệnh.
 */

export type ChatPriority = "interactive" | "background";

/** Đang chờ lượt quá lâu: bỏ lượt gọi này (không phải lỗi của kie.ai nên không tính vào cầu dao, không thử lại). */
export class QueueTimeoutError extends ChatError {
  constructor() {
    super("Hàng đợi AI đang quá dài, yêu cầu này chờ quá lâu nên bị hủy.", 429, false);
  }
}

/** Cầu dao đang ngắt: báo lỗi ngay, chưa gọi kie.ai. Cho phép chuyển sang model dự phòng. */
export class BreakerOpenError extends ChatError {
  constructor(public readonly model: string) {
    super(`Model ${model} đang tạm ngừng vì kie.ai liên tục báo lỗi.`, 503, true);
  }
}

// ---------------------------------------------------------------------------------------------------------------- hàng đợi

export type GateOptions = {
  /** số cuộc gọi chạy cùng lúc */
  maxActive: number;
  /** số lượt bắt đầu tối đa trong một cửa sổ */
  maxStarts: number;
  windowMs: number;
};

export type RunOptions = {
  priority?: ChatPriority;
  /** chờ quá ngần này thì bỏ (QueueTimeoutError) */
  maxWaitMs?: number;
  /** gọi một lần nếu phải chờ lâu hơn `noticeAfterMs` mà chưa tới lượt */
  onQueued?: () => void;
  noticeAfterMs?: number;
};

type Waiter = {
  deadline: number;
  grant: () => void;
  fail: (e: Error) => void;
  noticeTimer: ReturnType<typeof setTimeout> | null;
};

export class ChatGate {
  private active = 0;
  private starts: number[] = [];
  private readonly queues: Record<ChatPriority, Waiter[]> = { interactive: [], background: [] };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerAt = Infinity;

  constructor(private readonly o: GateOptions) {}

  snapshot(): { active: number; queued: number } {
    return { active: this.active, queued: this.queues.interactive.length + this.queues.background.length };
  }

  async run<T>(fn: () => Promise<T>, o: RunOptions = {}): Promise<T> {
    await this.acquire(o);
    try {
      return await fn();
    } finally {
      this.active--;
      this.pump();
    }
  }

  private queued(): number {
    return this.queues.interactive.length + this.queues.background.length;
  }

  private canStart(now: number): boolean {
    this.starts = this.starts.filter((t) => now - t < this.o.windowMs);
    return this.active < this.o.maxActive && this.starts.length < this.o.maxStarts;
  }

  private take(now: number): void {
    this.active++;
    this.starts.push(now);
  }

  private acquire(o: RunOptions): Promise<void> {
    const now = Date.now();
    if (this.queued() === 0 && this.canStart(now)) {
      this.take(now);
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const w: Waiter = { deadline: now + (o.maxWaitMs ?? Infinity), grant: resolve, fail: reject, noticeTimer: null };
      if (o.onQueued) {
        const notify = o.onQueued;
        w.noticeTimer = setTimeout(() => {
          w.noticeTimer = null;
          try {
            notify();
          } catch {
            /* thông báo hỏng không được làm hỏng lượt gọi */
          }
        }, o.noticeAfterMs ?? 0);
      }
      this.queues[o.priority ?? "interactive"].push(w);
      this.pump();
    });
  }

  private pump(): void {
    const now = Date.now();
    // người chờ quá hạn thì bỏ
    for (const q of [this.queues.interactive, this.queues.background]) {
      for (let i = q.length - 1; i >= 0; i--) {
        if (q[i].deadline > now) continue;
        const [w] = q.splice(i, 1);
        if (w.noticeTimer) clearTimeout(w.noticeTimer);
        w.fail(new QueueTimeoutError());
      }
    }
    // cho chạy theo thứ tự: người đang chờ trả lời trước, việc chạy nền sau, trong cùng loại thì ai đến trước chạy trước
    while (this.queued() > 0 && this.canStart(now)) {
      const q = this.queues.interactive.length > 0 ? this.queues.interactive : this.queues.background;
      const w = q.shift()!;
      if (w.noticeTimer) clearTimeout(w.noticeTimer);
      this.take(now);
      w.grant();
    }
    if (this.queued() === 0) return;
    // hẹn giờ thức dậy: cửa sổ tốc độ mở lại, hoặc người chờ sớm nhất sắp quá hạn. Đủ chỗ chạy mà chưa tới lượt thì chờ có người xong.
    let wake = Infinity;
    for (const w of [...this.queues.interactive, ...this.queues.background]) wake = Math.min(wake, w.deadline - now);
    if (this.active < this.o.maxActive && this.starts.length >= this.o.maxStarts) wake = Math.min(wake, this.starts[0] + this.o.windowMs - now + 20);
    this.arm(wake);
  }

  private arm(delay: number): void {
    if (!Number.isFinite(delay)) return;
    const ms = Math.max(delay, 10);
    const at = Date.now() + ms;
    if (this.timer && this.timerAt <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerAt = Infinity;
      this.pump();
    }, ms);
    (this.timer as { unref?: () => void }).unref?.();
  }
}

// ---------------------------------------------------------------------------------------------------------------- cầu dao

export type BreakerState = "closed" | "open" | "half";

export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private probing = false;
  lastError: string | null = null;
  lastErrorAt: number | null = null;

  constructor(
    private readonly threshold: number,
    private readonly openMs: number,
  ) {}

  state(now: number): BreakerState {
    if (this.openedAt === null) return "closed";
    return now - this.openedAt < this.openMs ? "open" : "half";
  }

  /** Xin phép gọi: đang đóng thì được; đang ngắt thì không; hết hạn ngắt thì cho đúng MỘT cuộc gọi thử. */
  allow(now: number): boolean {
    const s = this.state(now);
    if (s === "closed") return true;
    if (s === "open" || this.probing) return false;
    this.probing = true;
    return true;
  }

  success(): void {
    this.failures = 0;
    this.openedAt = null;
    this.probing = false;
  }

  /** Lỗi do máy chủ AI (quá tải, lỗi 5xx, mất mạng). Đủ số lần liên tiếp thì ngắt; cuộc gọi thử mà lỗi thì ngắt tiếp. */
  failure(now: number, why: string): void {
    this.failures++;
    this.lastError = why;
    this.lastErrorAt = now;
    this.probing = false;
    if (this.failures >= this.threshold || this.openedAt !== null) this.openedAt = now;
  }

  /** Máy chủ AI có trả lời nhưng từ chối (khóa sai, hết token, yêu cầu sai): máy chủ vẫn sống, không tính là lỗi. */
  answered(): void {
    this.success();
  }

  /** Cuộc gọi kết thúc mà không biết gì về máy chủ AI (hết hạn chờ ở hàng đợi, lỗi lập trình): trả lại suất gọi thử. */
  release(): void {
    this.probing = false;
  }

  consecutiveFailures(): number {
    return this.failures;
  }
}

export class BreakerBoard {
  private readonly byModel = new Map<string, CircuitBreaker>();

  constructor(
    private readonly threshold: number,
    private readonly openMs: number,
  ) {}

  get(model: string): CircuitBreaker {
    let b = this.byModel.get(model);
    if (!b) {
      b = new CircuitBreaker(this.threshold, this.openMs);
      this.byModel.set(model, b);
    }
    return b;
  }

  snapshot(now: number): { model: string; state: BreakerState; failures: number; lastError: string | null; lastErrorAt: number | null }[] {
    return [...this.byModel].map(([model, b]) => ({ model, state: b.state(now), failures: b.consecutiveFailures(), lastError: b.lastError, lastErrorAt: b.lastErrorAt }));
  }
}

// ---------------------------------------------------------------------------------------------------------------- chịu lỗi

/** Kế hoạch thử cho một model: số lần tối đa và tổng thời gian (kể cả chờ giữa các lần). */
export type Plan = { maxAttempts: number; totalMs: number };
export const PRIMARY_PLAN: Plan = { maxAttempts: 3, totalMs: 75_000 };
export const FALLBACK_PLAN: Plan = { maxAttempts: 2, totalMs: 45_000 };

/** Một lượt gọi chờ tối đa ngần này (đã cố ý ngắn hơn kie.ai cho phép, vì có người đang chờ câu trả lời). */
const ATTEMPT_TIMEOUT_MS = 60_000;
/** Còn ít thời gian hơn mức này thì không bắt đầu thêm một lượt thử. */
const MIN_ATTEMPT_MS = 12_000;
const MAX_QUEUE_WAIT_MS: Record<ChatPriority, number> = { interactive: 120_000, background: 15 * 60_000 };
/** Người đang chờ ở hàng đợi quá ngần này thì được báo "đã vào hàng". */
export const QUEUE_NOTICE_AFTER_MS = 6_000;

/** Số cuộc gọi chạy cùng lúc và số lượt bắt đầu mỗi 10 giây (kie.ai giới hạn theo tài khoản, xem lib/jobs/throttle.ts), dưới mức của kie.ai để chừa chỗ cho việc tạo ảnh. */
const GATE_MAX_ACTIVE = 8;
const GATE_MAX_STARTS = 12;
const GATE_WINDOW_MS = 10_000;
/** Số lần lỗi liên tiếp thì ngắt một model, và ngắt trong bao lâu. */
const BREAKER_THRESHOLD = 4;
const BREAKER_OPEN_MS = 30_000;

/** Lùi dần: lần 1 chờ ~2,5 giây, lần 2 ~5 giây (quá giới hạn tốc độ thì gấp đôi), lệch ngẫu nhiên ±25% để các lệnh không cùng thức dậy. */
export function backoffMs(code: number, attempt: number, rnd: number): number {
  const base = code === 429 ? 5_000 : 2_500;
  return Math.round(base * 2 ** (attempt - 1) * (0.75 + rnd * 0.5));
}

function attemptSignal(user: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return user ? AbortSignal.any([user, timeout]) : timeout;
}

export type ResilientDeps = {
  /** Model dự phòng; trống hoặc lỗi = không có. */
  fallbackModel?: () => Promise<string | null>;
  gate?: ChatGate;
  breakers?: BreakerBoard;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  log?: (msg: string) => void;
  /** Nhà cung cấp đang ngưng vì lỗi tài khoản (mặc định đọc sổ chung ở vendor.ts). */
  vendorHold?: (vendor: ChatVendor, now: number) => VendorHold | null;
};

export class ResilientChat implements ChatProvider {
  private readonly gate: ChatGate;
  private readonly breakers: BreakerBoard;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;

  constructor(
    private readonly inner: ChatProvider,
    private readonly deps: ResilientDeps = {},
  ) {
    const shared = sharedChatState();
    this.gate = deps.gate ?? shared.gate;
    this.breakers = deps.breakers ?? shared.breakers;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((m) => console.error(m));
  }

  async complete(input: ChatInput): Promise<ChatResult> {
    if (input.direct) return this.inner.complete(input);
    const fb = await (this.deps.fallbackModel?.() ?? Promise.resolve(null)).catch(() => null);
    const models = fb && fb !== input.model ? [input.model, fb] : [input.model];
    // dự phòng thuộc nhà cung cấp khác (Claude ↔ kie.ai): lỗi tài khoản của bên chính cũng được đổi sang dự phòng (D207)
    const cross = models.length > 1 && chatVendor(models[0]) !== chatVendor(models[1]);
    let last: unknown;
    for (let i = 0; i < models.length; i++) {
      if (i === 0 && cross) {
        // bên chính vừa báo hết tiền hoặc sai khóa: trong lúc còn ngưng thì đi thẳng sang dự phòng, không gọi thử ở mỗi lệnh
        const hold = (this.deps.vendorHold ?? vendorHold)(chatVendor(models[0]), this.now());
        if (hold) {
          last = new ChatError(hold.error, hold.code);
          continue;
        }
      }
      try {
        return await this.callModel(models[i], input, i === 0 ? PRIMARY_PLAN : FALLBACK_PLAN);
      } catch (e) {
        last = e;
        // Đổi model khi lỗi là do quá tải hoặc mất kết nối. Khóa sai, hết token, sai tên model thì chỉ đổi khi model dự phòng ở nhà
        // cung cấp khác; yêu cầu bị từ chối thì model nào cũng vậy, báo thẳng.
        const switchable = e instanceof ChatError && (e.retryable || (i === 0 && cross && canSwitchVendor(e.code)));
        if (!switchable || input.signal?.aborted) throw e;
        if (i + 1 < models.length) {
          const why = e.retryable ? "" : ` của ${VENDOR_LABEL[chatVendor(models[i])]}`;
          this.log(`Chat AI: model ${models[i]} lỗi${why} (${e.message}), chuyển sang model dự phòng ${models[i + 1]}.`);
        }
      }
    }
    throw last;
  }

  private async callModel(model: string, input: ChatInput, plan: Plan): Promise<ChatResult> {
    const breaker = this.breakers.get(model);
    const priority = input.priority ?? "interactive";
    const deadline = this.now() + plan.totalMs;
    for (let attempt = 1; ; attempt++) {
      if (!breaker.allow(this.now())) throw new BreakerOpenError(model);
      const signal = attemptSignal(input.signal, Math.min(ATTEMPT_TIMEOUT_MS, Math.max(deadline - this.now(), 5_000)));
      try {
        const r = await this.gate.run(
          async () => {
            // trong lúc chờ lượt, cầu dao có thể vừa ngắt: khỏi gọi tiếp
            if (breaker.state(this.now()) === "open") throw new BreakerOpenError(model);
            return this.inner.complete({ ...input, model, signal });
          },
          { priority, maxWaitMs: MAX_QUEUE_WAIT_MS[priority], onQueued: input.onQueued, noticeAfterMs: QUEUE_NOTICE_AFTER_MS },
        );
        breaker.success();
        return r;
      } catch (e) {
        if (e instanceof BreakerOpenError) throw e;
        if (!(e instanceof ChatError) || e instanceof QueueTimeoutError) {
          breaker.release();
          throw e;
        }
        if (!e.retryable) {
          breaker.answered();
          throw e;
        }
        breaker.failure(this.now(), e.message);
        const delay = backoffMs(e.code, attempt, this.random());
        if (attempt >= plan.maxAttempts || this.now() + delay + MIN_ATTEMPT_MS > deadline || input.signal?.aborted || breaker.state(this.now()) !== "closed") throw e;
        await this.sleep(delay);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------- dùng chung

type Shared = { gate: ChatGate; breakers: BreakerBoard };
const g = globalThis as unknown as { __truongminhChatAi?: Shared };

/** Hàng đợi và cầu dao dùng chung cho cả hệ thống (gắn vào globalThis để các nhóm mã của Next cùng thấy một bộ). */
export function sharedChatState(): Shared {
  return (g.__truongminhChatAi ??= {
    gate: new ChatGate({ maxActive: GATE_MAX_ACTIVE, maxStarts: GATE_MAX_STARTS, windowMs: GATE_WINDOW_MS }),
    breakers: new BreakerBoard(BREAKER_THRESHOLD, BREAKER_OPEN_MS),
  });
}

/** Tình trạng AI chat hiện tại (cho trang quản trị): hàng đợi và cầu dao từng model. */
export function chatHealth(now = Date.now()) {
  const s = sharedChatState();
  return { gate: s.gate.snapshot(), models: s.breakers.snapshot(now) };
}
