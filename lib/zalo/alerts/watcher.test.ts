import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  settings: vi.fn(),
  loadState: vi.fn(),
  saveState: vi.fn(),
  readHeartbeat: vi.fn(),
  writeHeartbeat: vi.fn(),
  send: vi.fn(),
  creditsProbe: vi.fn(),
  accountsProbe: vi.fn(),
  kieProbe: vi.fn(),
  systemProbe: vi.fn(),
  chatGroups: vi.fn(async () => 0),
}));

vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_TIMEZONE: "Asia/Ho_Chi_Minh" }) }));
vi.mock("../settings", () => ({ getZaloSettings: m.settings }));
vi.mock("../agent/converse/usage", () => ({ countChatGroups: m.chatGroups }));
vi.mock("./store", () => ({ ALERT_LOG_MAX: 40, loadState: m.loadState, saveState: m.saveState, readHeartbeat: m.readHeartbeat, writeHeartbeat: m.writeHeartbeat }));
vi.mock("./deliver", () => ({ sendAlertText: m.send }));
vi.mock("./probes", () => ({ creditsProbe: m.creditsProbe, accountsProbe: m.accountsProbe, kieProbe: m.kieProbe, systemProbe: m.systemProbe }));

import { startAlertWatcher } from "./watcher";
import { ALERT_DEFAULTS, evaluateCredits, type AlertConfig } from "./rules";

const MIN = 60_000;
const CFG: AlertConfig & { enabled: boolean; chatModel: string; chatFallbackModel: string; requestAnalysis: boolean } = {
  enabled: true,
  chatModel: "gpt-5-2",
  chatFallbackModel: "",
  requestAnalysis: false,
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

const g = globalThis as unknown as { __alertWatcher?: unknown };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T03:00:00Z"));
  g.__alertWatcher = undefined;
  for (const f of Object.values(m)) f.mockReset();
  m.settings.mockResolvedValue(CFG);
  m.loadState.mockResolvedValue({ slots: {}, log: [] });
  m.saveState.mockResolvedValue(undefined);
  m.readHeartbeat.mockResolvedValue(null);
  m.writeHeartbeat.mockResolvedValue(undefined);
  m.send.mockResolvedValue({ delivered: true, reports: [] });
  m.creditsProbe.mockReturnValue(async () => ({ checks: [evaluateCredits(120, CFG)], complete: true }));
  m.accountsProbe.mockReturnValue(async () => ({ checks: [], complete: true }));
  m.kieProbe.mockReturnValue(async () => ({ checks: [], complete: true }));
  m.systemProbe.mockReturnValue(async () => ({ checks: [], complete: false }));
});
afterEach(() => {
  vi.useRealTimers();
  g.__alertWatcher = undefined;
});

/** Chạy tới hết lượt đo đầu tiên (sau 45 giây) và các việc bất đồng bộ của nó. */
async function firstTick() {
  startAlertWatcher();
  await vi.advanceTimersByTimeAsync(45_000);
}

describe("vòng theo dõi cảnh báo", () => {
  it("cảnh báo đang tắt: không đo, không gửi, nhưng vẫn ghi nhịp tim", async () => {
    m.settings.mockResolvedValue({ ...CFG, alertEnabled: false });
    await firstTick();
    expect(m.creditsProbe).not.toHaveBeenCalled();
    expect(m.systemProbe).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
    expect(m.writeHeartbeat).toHaveBeenCalled();
  });

  it("tắt cảnh báo thì xóa trạng thái cũ, để lần bật sau tính từ đầu", async () => {
    m.settings.mockResolvedValue({ ...CFG, alertEnabled: false });
    m.loadState.mockResolvedValue({ slots: { credits: { group: "credits", title: "t", detail: "d", since: 1, alertedAt: 1, sentAt: 1, failedAt: null, repeats: 0 } }, log: [] });
    await firstTick();
    expect(m.saveState).toHaveBeenCalledWith({ slots: {}, log: [] });
  });

  it("công tắc tổng Zalo tắt thì cũng không đo, không gửi", async () => {
    m.settings.mockResolvedValue({ ...CFG, enabled: false });
    await firstTick();
    expect(m.creditsProbe).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it("token thấp: gửi một tin tới đúng người nhận đã chọn và lưu trạng thái đã báo", async () => {
    await firstTick();
    expect(m.send).toHaveBeenCalledTimes(1);
    const [text, userIds] = m.send.mock.calls[0];
    expect(text).toContain("[CẢNH BÁO] Token kie.ai sắp hết");
    expect(text).toContain("120");
    expect(userIds).toEqual(["u1"]);
    const saved = m.saveState.mock.calls.at(-1)![0];
    expect(saved.slots.credits).toMatchObject({ alertedAt: expect.any(Number), failedAt: null });
    expect(saved.log).toHaveLength(1);
  });

  it("lượt đầu đo hết; số dư kie.ai chỉ hỏi lại mỗi 10 phút, lỗi kie.ai mỗi 5 phút, Zalo cá nhân và máy chủ mỗi phút", async () => {
    // phép đo hạn mức chạy mỗi phút (chuyện Claude hết hạn mức đọc từ bộ nhớ, D207), nhưng chỉ HỎI SỐ DƯ kie.ai ở lượt 1, 10, 20...
    const balanceAsks = () => m.creditsProbe.mock.calls.filter((c) => c[1].withBalance).length;
    await firstTick();
    expect(m.creditsProbe).toHaveBeenCalledTimes(1);
    expect(m.creditsProbe.mock.calls[0][1]).toEqual({ withBalance: true, claudeInUse: false });
    expect(m.kieProbe).toHaveBeenCalledTimes(1);
    expect(m.accountsProbe).toHaveBeenCalledTimes(1);
    expect(m.systemProbe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * MIN); // lượt 2 đến 5
    expect(m.accountsProbe).toHaveBeenCalledTimes(5);
    expect(m.kieProbe).toHaveBeenCalledTimes(2); // lượt 1 và lượt 5
    expect(m.creditsProbe).toHaveBeenCalledTimes(5);
    expect(balanceAsks()).toBe(1);
    await vi.advanceTimersByTimeAsync(5 * MIN); // tới lượt 10
    expect(balanceAsks()).toBe(2);
  });

  it("có việc đang dùng Claude (bộ não, dự phòng hoặc bước nhìn ảnh) thì mới xét hạn mức của Claude (D207)", async () => {
    m.settings.mockResolvedValue({ ...CFG, chatFallbackModel: "claude-haiku-5-5" });
    await firstTick();
    expect(m.creditsProbe.mock.calls[0][1]).toMatchObject({ claudeInUse: true });
  });

  it("chỉ có nhóm bật trò chuyện dùng Claude thì cũng xét hạn mức của Claude (D215)", async () => {
    m.chatGroups.mockResolvedValueOnce(2);
    await firstTick();
    expect(m.creditsProbe.mock.calls[0][1]).toMatchObject({ claudeInUse: true });
  });

  it("web vừa chạy lại sau khi ngừng lâu: truyền cho phép đo máy chủ lần cuối còn sống", async () => {
    const now = Date.now();
    m.readHeartbeat.mockResolvedValue({ at: now - 20 * MIN, boots: [] });
    await firstTick();
    const arg = m.systemProbe.mock.calls[0][0];
    expect(arg.restart).toEqual({ downAt: now - 20 * MIN, upAt: now });
    expect(arg.boots).toEqual([now]);
  });

  it("khởi động lại nhanh (nhịp tim còn mới) thì không coi là ngừng; các lần khởi động gần đây được cộng dồn", async () => {
    const now = Date.now();
    m.readHeartbeat.mockResolvedValue({ at: now - 30_000, boots: [now - 3 * MIN, now - 40 * MIN] });
    await firstTick();
    const arg = m.systemProbe.mock.calls[0][0];
    expect(arg.restart).toBeNull();
    expect(arg.boots).toEqual([now - 3 * MIN, now]); // lần cách 40 phút đã bị bỏ
  });

  it("cơ sở dữ liệu không đọc được cấu hình: vẫn đo tiếp bằng cấu hình đã biết lần trước", async () => {
    await firstTick();
    m.settings.mockRejectedValue(new Error("Can't reach database server"));
    m.accountsProbe.mockClear();
    await vi.advanceTimersByTimeAsync(MIN);
    expect(m.accountsProbe).toHaveBeenCalledTimes(1);
  });

  it("chưa từng đọc được cấu hình thì bỏ lượt, không ném lỗi", async () => {
    m.settings.mockRejectedValue(new Error("Can't reach database server"));
    await firstTick();
    expect(m.accountsProbe).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it("chỉ chạy một vòng cho mỗi tiến trình dù gọi nhiều lần", async () => {
    startAlertWatcher();
    startAlertWatcher();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(m.accountsProbe).toHaveBeenCalledTimes(1);
  });
});
