import { describe, expect, it, vi } from "vitest";
import { runAlertCycle, type EngineDeps, type Probe } from "./engine";
import { ALERT_DEFAULTS, evaluateAccounts, evaluateCredits, type AlertCheck, type AlertConfig, type AlertSlots } from "./rules";

const CFG: AlertConfig = {
  alertEnabled: true,
  alertUserIds: ["u1"],
  alertRepeatHours: ALERT_DEFAULTS.repeatHours,
  alertCredits: true,
  alertCreditsBelow: 300,
  alertAccounts: true,
  alertAccountGraceMin: 3,
  alertKie: true,
  alertKieErrors: 5,
  alertKieWindowMin: 30,
  alertKieRatePct: 50,
  alertSystem: true,
};
const MIN = 60_000;
const HOUR = 3600_000;

function deps(over: Partial<EngineDeps> & { send?: EngineDeps["send"] } = {}): EngineDeps & { sent: string[] } {
  const sent: string[] = [];
  return {
    now: 0,
    config: CFG,
    slots: {},
    probes: {},
    send: async (t) => {
      sent.push(t);
      return true;
    },
    ctx: { host: "vps-1", fmt: (ms) => `t${ms / MIN}` },
    ...over,
    sent,
  };
}

const credits = (balance: number): Probe => async () => ({ checks: [evaluateCredits(balance, CFG)], complete: true });
const accounts = (rows: { id: string; name: string; status: string }[]): Probe => async () => ({ checks: evaluateAccounts(rows.map((r) => ({ ...r, lastError: null })), CFG), complete: true });

/** Chạy liên tiếp nhiều vòng, nối trạng thái giữa các vòng như watcher thật. */
async function run(rounds: { now: number; probes: EngineDeps["probes"]; config?: AlertConfig }[], send?: EngineDeps["send"]) {
  let slots: AlertSlots = {};
  const sent: string[] = [];
  const log: { now: number; action: string; key: string; delivered: boolean }[] = [];
  for (const r of rounds) {
    const out = await runAlertCycle({
      now: r.now,
      config: r.config ?? CFG,
      slots,
      probes: r.probes,
      send:
        send ??
        (async (t) => {
          sent.push(t);
          return true;
        }),
      ctx: { host: "vps-1", fmt: (ms) => `t${ms / MIN}` },
    });
    slots = out.slots;
    for (const e of out.log) log.push({ now: r.now, action: e.action, key: e.key, delivered: e.delivered });
  }
  return { slots, sent, log };
}

describe("runAlertCycle", () => {
  it("token thấp: báo ngay một tin có số dư; vòng sau không báo lại", async () => {
    const r = await run([
      { now: 0, probes: { credits: credits(245) } },
      { now: 10 * MIN, probes: { credits: credits(240) } },
    ]);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]).toContain("[CẢNH BÁO] Token kie.ai sắp hết");
    expect(r.sent[0]).toContain("245");
    expect(r.log.map((l) => l.action)).toEqual(["alert"]);
  });

  it("nạp token xong thì báo đã ổn một lần", async () => {
    const r = await run([
      { now: 0, probes: { credits: credits(100) } },
      { now: 10 * MIN, probes: { credits: credits(100) } },
      { now: 20 * MIN, probes: { credits: credits(2500) } },
      { now: 30 * MIN, probes: { credits: credits(2400) } },
    ]);
    expect(r.log.map((l) => l.action)).toEqual(["alert", "recovered"]);
    expect(r.sent[1]).toContain("[ĐÃ ỔN]");
    expect(r.sent[1]).toContain("2.500");
    expect(r.slots).toEqual({});
  });

  it("nhắc lại đúng chu kỳ cấu hình", async () => {
    const cfg = { ...CFG, alertRepeatHours: 2 };
    const probe: Probe = async () => ({ checks: [evaluateCredits(100, cfg)], complete: true });
    const r = await run([
      { now: 0, probes: { credits: probe }, config: cfg },
      { now: 1 * HOUR, probes: { credits: probe }, config: cfg },
      { now: 2 * HOUR, probes: { credits: probe }, config: cfg },
      { now: 3 * HOUR, probes: { credits: probe }, config: cfg },
      { now: 4 * HOUR, probes: { credits: probe }, config: cfg },
    ]);
    expect(r.log.map((l) => [l.now / HOUR, l.action])).toEqual([
      [0, "alert"],
      [2, "repeat"],
      [4, "repeat"],
    ]);
  });

  it("Zalo cá nhân rớt: chờ hết thời gian chờ mới báo; nối lại trong thời gian chờ thì không báo gì", async () => {
    const down = accounts([{ id: "a", name: "Shop A", status: "DISCONNECTED" }]);
    const up = accounts([{ id: "a", name: "Shop A", status: "CONNECTED" }]);
    const quick = await run([
      { now: 0, probes: { accounts: down } },
      { now: 1 * MIN, probes: { accounts: down } },
      { now: 2 * MIN, probes: { accounts: up } },
    ]);
    expect(quick.sent).toEqual([]);
    expect(quick.slots).toEqual({});

    const slow = await run([
      { now: 0, probes: { accounts: down } },
      { now: 2 * MIN, probes: { accounts: down } },
      { now: 3 * MIN, probes: { accounts: down } },
      { now: 10 * MIN, probes: { accounts: up } },
    ]);
    expect(slow.log.map((l) => [l.now / MIN, l.action])).toEqual([
      [3, "alert"],
      [10, "recovered"],
    ]);
    expect(slow.sent[0]).toContain('Zalo cá nhân "Shop A" mất kết nối');
    expect(slow.sent[1]).toContain("đã kết nối lại");
  });

  it("nhiều tài khoản rớt cùng lúc: gộp thành MỘT tin", async () => {
    const down = accounts([
      { id: "a", name: "Shop A", status: "DISCONNECTED" },
      { id: "b", name: "Shop B", status: "LOGGED_OUT" },
    ]);
    const r = await run([
      { now: 0, probes: { accounts: down } },
      { now: 3 * MIN, probes: { accounts: down } },
    ]);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]).toContain("Shop A");
    expect(r.sent[0]).toContain("Shop B");
    expect(r.log).toHaveLength(2);
  });

  it("tài khoản bị xóa (không còn trong danh sách đầy đủ) thì bỏ trạng thái, không báo ổn", async () => {
    const r = await run([
      { now: 0, probes: { accounts: accounts([{ id: "a", name: "Shop A", status: "DISCONNECTED" }]) } },
      { now: 3 * MIN, probes: { accounts: accounts([{ id: "a", name: "Shop A", status: "DISCONNECTED" }]) } },
      { now: 4 * MIN, probes: { accounts: accounts([]) } },
    ]);
    expect(r.log.map((l) => l.action)).toEqual(["alert"]);
    expect(r.slots).toEqual({});
  });

  it("không đo được (probe trả null hoặc ném lỗi): giữ nguyên trạng thái, không báo 'đã ổn'", async () => {
    const r = await run([
      { now: 0, probes: { credits: credits(100) } },
      { now: 10 * MIN, probes: { credits: async () => null } },
      {
        now: 20 * MIN,
        probes: {
          credits: async () => {
            throw new Error("kie.ai không trả lời");
          },
        },
      },
    ]);
    expect(r.log.map((l) => l.action)).toEqual(["alert"]);
    expect(Object.keys(r.slots)).toEqual(["credits"]);
  });

  it("danh sách chưa đầy đủ (complete=false) thì không xóa trạng thái của khóa vắng mặt", async () => {
    const sys = (checks: AlertCheck[]): Probe => async () => ({ checks, complete: false });
    const storageDown: AlertCheck = { key: "sys:storage", group: "system", active: true, title: "Kho ảnh không phản hồi", detail: "x", advice: "y", okText: "z", policy: { graceMs: 0, repeatMs: null, recover: true } };
    const r = await run([
      { now: 0, probes: { system: sys([storageDown]) } },
      { now: MIN, probes: { system: sys([]) } },
    ]);
    expect(Object.keys(r.slots)).toEqual(["sys:storage"]);
  });

  it("tắt một nhóm thì bỏ trạng thái của nhóm đó và không đo nữa", async () => {
    const probe = vi.fn(credits(100));
    const r = await run([
      { now: 0, probes: { credits: probe } },
      { now: MIN, probes: { credits: probe }, config: { ...CFG, alertCredits: false } },
    ]);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(r.slots).toEqual({});
  });

  it("gửi không được: ghi nhận chưa gửi, thử lại sau 5 phút, lần sau gửi được thì thôi", async () => {
    let attempts = 0;
    const r = await run(
      [
        { now: 0, probes: { credits: credits(100) } },
        { now: 1 * MIN, probes: { credits: credits(100) } },
        { now: 5 * MIN, probes: { credits: credits(100) } },
        { now: 6 * MIN, probes: { credits: credits(100) } },
        { now: 11 * MIN, probes: { credits: credits(100) } },
      ],
      async () => ++attempts >= 2, // lần gửi đầu hỏng, từ lần thứ hai được
    );
    expect(r.log.map((l) => [l.now / MIN, l.action, l.delivered])).toEqual([
      [0, "alert", false],
      [5, "alert", true],
    ]);
    expect(r.slots.credits.alertedAt).toBe(5 * MIN);
  });

  it("hàm gửi ném lỗi thì không làm hỏng cả vòng", async () => {
    const out = await runAlertCycle(
      deps({
        probes: { credits: credits(100) },
        send: async () => {
          throw new Error("Zalo đứt");
        },
      }),
    );
    expect(out.log).toEqual([{ at: 0, action: "alert", key: "credits", title: "Token kie.ai sắp hết", delivered: false }]);
    expect(out.slots.credits.failedAt).toBe(0);
  });

  it("thứ tự trong tin gộp: báo trước, nhắc lại, rồi báo ổn", async () => {
    // vòng 1: cả hai sự cố được báo; vòng 2: credits ổn lại, accounts tới kỳ nhắc
    const cfg = { ...CFG, alertRepeatHours: 1 };
    const down = async () => ({ checks: evaluateAccounts([{ id: "a", name: "Shop A", status: "DISCONNECTED", lastError: null }], cfg), complete: true });
    const r = await run([
      { now: 0, probes: { credits: credits(100), accounts: down }, config: cfg },
      { now: 3 * MIN, probes: { credits: credits(100), accounts: down }, config: cfg },
      { now: 3 * MIN + 1 * HOUR, probes: { credits: credits(5000), accounts: down }, config: cfg },
    ]);
    const last = r.sent[r.sent.length - 1];
    expect(last.indexOf("[NHẮC LẠI]")).toBeGreaterThanOrEqual(0);
    expect(last.indexOf("[NHẮC LẠI]")).toBeLessThan(last.indexOf("[ĐÃ ỔN]"));
  });
});
