import type { AnthropicUsage } from "./anthropic-chat";

/**
 * Sổ mức dùng Claude do CHÍNH HỆ THỐNG ghi (D207). Thuần, có test.
 *
 * Anthropic không cho hỏi số dư hay số tiền đã tiêu bằng khóa API thường (phải khóa quản trị riêng), nên hệ thống tự cộng số token
 * của mỗi lượt gọi Claude theo ngày và theo model, rồi nhân với bảng giá niêm yết để ước tính tiền. Đây là ƯỚC TÍNH: chỉ gồm các
 * lượt gọi từ hệ thống này bằng khóa này, không gồm việc khác dùng chung tài khoản; số đúng nằm ở trang Usage / Billing của Anthropic.
 */

export type UsageCell = AnthropicUsage & { calls: number };
/** ngày (YYYY-MM-DD theo múi giờ của xưởng) → model → số đã dùng */
export type UsageLedger = { days: Record<string, Record<string, UsageCell>> };

/** Giữ sổ trong chừng này ngày (đủ cho "tháng này" và "tháng trước"). */
export const USAGE_KEEP_DAYS = 62;

const EMPTY: UsageCell = { calls: 0, input: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 };
const FIELDS = ["calls", "input", "cacheWrite5m", "cacheWrite1h", "cacheRead", "output"] as const;

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function addCells(a: UsageCell | undefined, b: UsageCell): UsageCell {
  const out = { ...EMPTY };
  for (const f of FIELDS) out[f] = (a?.[f] ?? 0) + b[f];
  return out;
}

/** Đọc sổ từ CSDL: dữ liệu lạ thì bỏ, không ném lỗi. */
export function parseLedger(raw: unknown): UsageLedger {
  const days: UsageLedger["days"] = {};
  const src = raw && typeof raw === "object" ? (raw as { days?: unknown }).days : null;
  if (!src || typeof src !== "object") return { days };
  for (const [day, models] of Object.entries(src as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !models || typeof models !== "object") continue;
    const row: Record<string, UsageCell> = {};
    for (const [model, cell] of Object.entries(models as Record<string, unknown>)) {
      if (!cell || typeof cell !== "object") continue;
      const c = cell as Record<string, unknown>;
      const parsed = { ...EMPTY };
      for (const f of FIELDS) parsed[f] = num(c[f]);
      if (parsed.calls > 0) row[model.slice(0, 100)] = parsed;
    }
    if (Object.keys(row).length > 0) days[day] = row;
  }
  return { days };
}

/** Cộng `add` vào `base` (không sửa hai sổ gốc). */
export function mergeLedgers(base: UsageLedger, add: UsageLedger): UsageLedger {
  const days: UsageLedger["days"] = {};
  for (const [day, models] of Object.entries(base.days)) days[day] = { ...models };
  for (const [day, models] of Object.entries(add.days)) {
    const row = (days[day] ??= {});
    for (const [model, cell] of Object.entries(models)) row[model] = addCells(row[model], cell);
  }
  return { days };
}

/** Bỏ các ngày cũ hơn USAGE_KEEP_DAYS so với `today` (YYYY-MM-DD). */
export function pruneLedger(ledger: UsageLedger, today: string, keepDays = USAGE_KEEP_DAYS): UsageLedger {
  const floor = shiftDay(today, -(keepDays - 1));
  return { days: Object.fromEntries(Object.entries(ledger.days).filter(([day]) => day >= floor)) };
}

/** Ngày theo lịch (YYYY-MM-DD) của một thời điểm ở múi giờ cho trước. */
export function dayKey(at: number | Date, timeZone: string): string {
  // en-CA cho đúng dạng YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Lùi hoặc tiến một số ngày trên khóa ngày (tính theo lịch, không dính múi giờ). */
export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/* ---------- Bảng giá ---------- */

/** USD cho một triệu token đọc vào / trả ra, theo bảng giá niêm yết của Anthropic (tháng 12/2026). Model lạ thì chưa có giá. */
const PRICES: { re: RegExp; input: number; output: number; /** đọc từ bộ đệm bằng mấy phần giá đọc thường; bỏ trống = 0,1 */ read?: number }[] = [
  { re: /^claude-(fable|mythos)-5-2/, input: 8, output: 40, read: 0.025 },
  { re: /^claude-(fable|mythos)-5-1/, input: 10, output: 50, read: 0.025 },
  { re: /^claude-(fable|mythos)-5/, input: 10, output: 50 },
  { re: /^claude-opus-5-[56]/, input: 4, output: 20, read: 0.05 },
  { re: /^claude-opus-(5|4-[678])/, input: 5, output: 25 },
  { re: /^claude-sonnet-5-[56]/, input: 2, output: 10, read: 0.05 },
  { re: /^claude-sonnet-5/, input: 2, output: 10 },
  { re: /^claude-sonnet-4-6/, input: 3, output: 15 },
  { re: /^claude-haiku-5-5/, input: 0.1, output: 0.5 },
  { re: /^claude-haiku-4-5/, input: 1, output: 5 },
];

export function priceOf(model: string): { input: number; output: number; read: number } | null {
  const m = model.trim().toLowerCase();
  const hit = PRICES.find((p) => p.re.test(m));
  return hit ? { input: hit.input, output: hit.output, read: hit.read ?? 0.1 } : null;
}

/**
 * Tiền ước tính (USD) của một ô. Ghi vào bộ đệm đắt hơn đọc thường (loại giữ 5 phút gấp 1,25 lần, loại 1 giờ gấp 2 lần), đọc từ bộ
 * đệm bằng 0,1 lần (Opus và Sonnet 5.5, 5.6: 0,05 lần). null = model chưa có trong bảng giá.
 */
export function costUsd(model: string, c: UsageCell): number | null {
  const p = priceOf(model);
  if (!p) return null;
  const inTokens = c.input + c.cacheWrite5m * 1.25 + c.cacheWrite1h * 2 + c.cacheRead * p.read;
  return (inTokens * p.input + c.output * p.output) / 1_000_000;
}

/* ---------- Tổng kết cho giao diện ---------- */

export type UsageTotal = {
  calls: number;
  /** mọi token đầu vào (đọc thường, ghi đệm, đọc đệm) */
  inputTokens: number;
  outputTokens: number;
  /** tiền ước tính của các model CÓ giá */
  usd: number;
  /** có model chưa có trong bảng giá nên tiền bị thiếu */
  unpriced: boolean;
};

export type UsageSummary = {
  today: UsageTotal;
  last7: UsageTotal;
  /** từ ngày 1 của tháng hiện tại */
  month: UsageTotal;
  /** theo model, trong tháng hiện tại, nhiều tiền nhất trước */
  byModel: (UsageTotal & { model: string })[];
};

const zero = (): UsageTotal => ({ calls: 0, inputTokens: 0, outputTokens: 0, usd: 0, unpriced: false });

function addTo(t: UsageTotal, model: string, c: UsageCell): void {
  t.calls += c.calls;
  t.inputTokens += c.input + c.cacheWrite5m + c.cacheWrite1h + c.cacheRead;
  t.outputTokens += c.output;
  const usd = costUsd(model, c);
  if (usd === null) t.unpriced = true;
  else t.usd += usd;
}

export function summarizeUsage(ledger: UsageLedger, today: string): UsageSummary {
  const out: UsageSummary = { today: zero(), last7: zero(), month: zero(), byModel: [] };
  const from7 = shiftDay(today, -6);
  const monthStart = `${today.slice(0, 8)}01`;
  const models = new Map<string, UsageTotal>();
  for (const [day, row] of Object.entries(ledger.days)) {
    if (day > today) continue;
    for (const [model, cell] of Object.entries(row)) {
      if (day === today) addTo(out.today, model, cell);
      if (day >= from7) addTo(out.last7, model, cell);
      if (day >= monthStart) {
        addTo(out.month, model, cell);
        let m = models.get(model);
        if (!m) models.set(model, (m = zero()));
        addTo(m, model, cell);
      }
    }
  }
  out.byModel = [...models].map(([model, t]) => ({ model, ...t })).sort((a, b) => b.usd - a.usd || b.calls - a.calls);
  return out;
}
