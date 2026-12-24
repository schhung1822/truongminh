import { describe, expect, it } from "vitest";
import {
  ALERT_DEFAULTS,
  ALERT_RETRY_MS,
  alertText,
  channelsOf,
  countRecentBoots,
  evaluateAccounts,
  evaluateClaude,
  evaluateCredits,
  evaluateKieErrors,
  evaluateSystem,
  fmtDuration,
  settleSlot,
  stepSlot,
  type AlertCheck,
  type AlertConfig,
  type AlertSlot,
  type ContactRow,
} from "./rules";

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
const fmt = (ms: number) => `t${ms / MIN}`;

describe("định dạng thời gian", () => {
  it("phút, giờ, ngày", () => {
    expect(fmtDuration(10_000)).toBe("dưới 1 phút");
    expect(fmtDuration(5 * MIN)).toBe("5 phút");
    expect(fmtDuration(2 * HOUR)).toBe("2 giờ");
    expect(fmtDuration(2 * HOUR + 10 * MIN)).toBe("2 giờ 10 phút");
    expect(fmtDuration(26 * HOUR)).toBe("1 ngày 2 giờ");
    expect(fmtDuration(48 * HOUR)).toBe("2 ngày");
  });
});

describe("token kie.ai", () => {
  it("dưới ngưỡng thì báo, bằng ngưỡng thì chưa", () => {
    expect(evaluateCredits(299, CFG).active).toBe(true);
    expect(evaluateCredits(300, CFG).active).toBe(false);
    expect(evaluateCredits(1200, CFG).active).toBe(false);
  });
  it("câu chữ nêu số dư và ngưỡng, hết hẳn thì nói hết", () => {
    const low = evaluateCredits(245.5, CFG);
    expect(low.title).toBe("Token kie.ai sắp hết");
    expect(low.detail).toContain("245,5");
    expect(low.detail).toContain("300");
    expect(evaluateCredits(0, CFG).title).toBe("Token kie.ai đã hết");
  });
  it("Claude hết hạn mức hoặc sai khóa (D207): có vấn đề thì báo ngay kèm lý do, chạy lại thì báo đã ổn", () => {
    const out = evaluateClaude({ code: 402, error: "Tài khoản Anthropic hết tiền." }, CFG);
    expect(out).toMatchObject({ key: "claude", group: "credits", active: true, title: "Claude (Anthropic) hết hạn mức" });
    expect(out.detail).toContain("Tài khoản Anthropic hết tiền.");
    expect(out.advice).toContain("Kiểm tra hạn mức");
    expect(out.policy).toMatchObject({ graceMs: 0, recover: true });
    expect(evaluateClaude({ code: 401, error: "x" }, CFG).title).toBe("Khóa Claude (Anthropic) không dùng được");
    expect(evaluateClaude(null, CFG)).toMatchObject({ key: "claude", active: false });
  });
  it("ngưỡng tùy chỉnh được", () => {
    expect(evaluateCredits(500, { ...CFG, alertCreditsBelow: 1000 }).active).toBe(true);
    expect(evaluateCredits(50, { ...CFG, alertCreditsBelow: 0 }).active).toBe(false);
  });
});

describe("Zalo cá nhân mất kết nối", () => {
  const rows = [
    { id: "a", name: "Shop A", status: "CONNECTED", lastError: null },
    { id: "b", name: "Shop B", status: "DISCONNECTED", lastError: "Tài khoản đang được mở ở nơi khác." },
    { id: "c", name: "Shop C", status: "LOGGED_OUT", lastError: null },
  ];
  it("mỗi tài khoản một phép kiểm, chỉ tài khoản chưa kết nối là có vấn đề", () => {
    const checks = evaluateAccounts(rows, CFG);
    expect(checks.map((c) => [c.key, c.active])).toEqual([
      ["account:a", false],
      ["account:b", true],
      ["account:c", true],
    ]);
  });
  it("chờ đúng số phút cấu hình rồi mới báo, và nêu lý do", () => {
    const b = evaluateAccounts(rows, { ...CFG, alertAccountGraceMin: 7 })[1];
    expect(b.policy.graceMs).toBe(7 * MIN);
    expect(b.detail).toContain("mở ở nơi khác");
    expect(b.title).toContain("Shop B");
  });
  it("bị đăng xuất thì dặn quét lại QR, bị ngắt thì dặn kết nối lại", () => {
    const [, b, c] = evaluateAccounts(rows, CFG);
    expect(c.advice).toContain("quét lại mã QR");
    expect(b.advice).toContain("Kết nối lại");
  });
});

describe("kie.ai báo lỗi quá nhiều", () => {
  const err = (m: string, n: number) => Array.from({ length: n }, () => m);
  it("đủ số ảnh lỗi và đủ tỉ lệ thì báo", () => {
    const c = evaluateKieErrors({ ok: 4, failedMessages: err("Không kết nối được kie.ai: fetch failed", 6) }, CFG);
    expect(c.active).toBe(true);
    expect(c.detail).toContain("6 trên 10 ảnh lỗi");
    expect(c.detail).toContain("60%");
    expect(c.detail).toContain("Mất kết nối tới kie.ai: 6 ảnh");
  });
  it("nhiều ảnh lỗi nhưng tỉ lệ thấp (hệ thống đang chạy nhiều ảnh tốt) thì chưa báo", () => {
    expect(evaluateKieErrors({ ok: 100, failedMessages: err("Không kết nối được kie.ai", 6) }, CFG).active).toBe(false);
  });
  it("tỉ lệ cao nhưng ít ảnh lỗi thì chưa báo", () => {
    expect(evaluateKieErrors({ ok: 0, failedMessages: err("Không kết nối được kie.ai", 4) }, CFG).active).toBe(false);
  });
  it("lỗi do logo/dữ liệu người dùng không tính là lỗi kie.ai", () => {
    const user = err("Content policy violation: flagged", 10);
    const c = evaluateKieErrors({ ok: 0, failedMessages: user }, CFG);
    expect(c.active).toBe(false);
    expect(c.detail).toContain("0 trên 10");
  });
  it("trộn: chỉ đếm lỗi phía kie.ai", () => {
    const c = evaluateKieErrors({ ok: 0, failedMessages: [...err("kie.ai từ chối yêu cầu (mã 429)", 5), ...err("Content policy violation", 5)] }, CFG);
    expect(c.active).toBe(true);
    expect(c.detail).toContain("5 trên 10");
  });
  it("không có ảnh nào thì không chia cho 0", () => {
    const c = evaluateKieErrors({ ok: 0, failedMessages: [] }, CFG);
    expect(c.active).toBe(false);
    expect(c.detail).toContain("0 trên 0");
  });
  it("ngưỡng tùy chỉnh", () => {
    expect(evaluateKieErrors({ ok: 0, failedMessages: err("fetch failed", 2) }, { ...CFG, alertKieErrors: 2, alertKieRatePct: 10 }).active).toBe(true);
  });
});

describe("máy chủ có vấn đề", () => {
  const GB = 1024 ** 3;
  const MB = 1024 ** 2;
  const get = (checks: AlertCheck[], key: string) => checks.find((c) => c.key === key)!;
  const ok = {
    db: { ok: true },
    disk: { freeBytes: 30 * GB, totalBytes: 60 * GB },
    mem: { availBytes: 1500 * MB, totalBytes: 4096 * MB, rssBytes: 600 * MB },
    storage: { ok: true },
    boots: [0],
    restart: null,
  };
  const now = 100 * MIN;

  it("mọi thứ khỏe thì không phép kiểm nào có vấn đề", () => {
    expect(evaluateSystem(ok, now, fmt).filter((c) => c.active)).toEqual([]);
  });
  it("mục nào không đo (undefined) thì không có phép kiểm đó, để giữ trạng thái cũ", () => {
    const keys = evaluateSystem({ db: { ok: true } }, now, fmt).map((c) => c.key);
    expect(keys).toEqual(["sys:db"]);
  });
  it("cơ sở dữ liệu hỏng", () => {
    const c = get(evaluateSystem({ ...ok, db: { ok: false, error: "Can't reach database server" } }, now, fmt), "sys:db");
    expect(c.active).toBe(true);
    expect(c.detail).toContain("Can't reach database server");
  });
  it("kho ảnh không phản hồi", () => {
    expect(get(evaluateSystem({ ...ok, storage: { ok: false, error: "ETIMEDOUT" } }, now, fmt), "sys:storage").active).toBe(true);
  });
  it("ổ đĩa: dưới 2 GB, hoặc dưới 10% mà cũng dưới 10 GB thì báo; ổ lớn còn nhiều GB thì không báo oan", () => {
    const low = get(evaluateSystem({ ...ok, disk: { freeBytes: 5 * GB, totalBytes: 60 * GB } }, now, fmt), "sys:disk");
    expect(low.active).toBe(true);
    expect(low.detail).toContain("5 GB trên tổng 60 GB (8,3%)");
    expect(get(evaluateSystem({ ...ok, disk: { freeBytes: 1.5 * GB, totalBytes: 10 * GB } }, now, fmt), "sys:disk").active).toBe(true);
    expect(get(evaluateSystem({ ...ok, disk: { freeBytes: 6.5 * GB, totalBytes: 60 * GB } }, now, fmt), "sys:disk").active).toBe(false);
    // ổ 476 GB còn 27 GB (5,8%): đủ rộng, không báo (đúng ca đã gặp khi chạy thử trên máy phát triển)
    expect(get(evaluateSystem({ ...ok, disk: { freeBytes: 27.4 * GB, totalBytes: 475.9 * GB } }, now, fmt), "sys:disk").active).toBe(false);
    expect(get(evaluateSystem({ ...ok, disk: { freeBytes: 9 * GB, totalBytes: 475.9 * GB } }, now, fmt), "sys:disk").active).toBe(true);
  });
  it("RAM: còn dùng được dưới 250 MB thì báo", () => {
    expect(get(evaluateSystem({ ...ok, mem: { availBytes: 200 * MB, totalBytes: 4096 * MB, rssBytes: 900 * MB } }, now, fmt), "sys:mem").active).toBe(true);
    expect(get(evaluateSystem({ ...ok, mem: { availBytes: 300 * MB, totalBytes: 8192 * MB, rssBytes: 900 * MB } }, now, fmt), "sys:mem").active).toBe(false);
    expect(get(evaluateSystem({ ...ok, mem: { availBytes: 600 * MB, totalBytes: 4096 * MB, rssBytes: 900 * MB } }, now, fmt), "sys:mem").active).toBe(false);
  });
  it("khởi động lại 3 lần trong 10 phút là chạy lại liên tục", () => {
    const t = 50 * MIN;
    expect(countRecentBoots([t - 12 * MIN, t - 5 * MIN, t - 2 * MIN, t], t)).toBe(3);
    expect(get(evaluateSystem({ boots: [t - 5 * MIN, t - 2 * MIN, t] }, t, fmt), "sys:boots").active).toBe(true);
    expect(get(evaluateSystem({ boots: [t - 12 * MIN, t - 2 * MIN, t] }, t, fmt), "sys:boots").active).toBe(false);
  });
  it("vừa chạy lại sau khi ngừng: báo trong 15 phút đầu, nêu ngừng bao lâu, báo một lần rồi thôi", () => {
    const restart = { downAt: 10 * MIN, upAt: 40 * MIN };
    const c = get(evaluateSystem({ restart }, 45 * MIN, fmt), "sys:restart");
    expect(c.active).toBe(true);
    expect(c.title).toContain("30 phút");
    expect(c.policy).toEqual({ graceMs: 0, repeatMs: null, recover: false });
    expect(get(evaluateSystem({ restart }, 56 * MIN, fmt), "sys:restart").active).toBe(false);
    expect(get(evaluateSystem({ restart: null }, 45 * MIN, fmt), "sys:restart").active).toBe(false);
  });
});

describe("báo một lần, nhắc lại, báo đã ổn", () => {
  const check = (active: boolean, over: Partial<AlertCheck> = {}): AlertCheck => ({
    key: "k",
    group: "credits",
    active,
    title: "Tiêu đề",
    detail: "Chi tiết",
    advice: "Lời dặn",
    okText: "Đã ổn rồi",
    policy: { graceMs: 3 * MIN, repeatMs: 6 * HOUR, recover: true },
    ...over,
  });

  it("chưa có vấn đề thì không có gì", () => {
    expect(stepSlot(undefined, check(false), 0)).toEqual({ slot: null, action: null });
  });
  it("mới thấy vấn đề: ghi nhận, chưa báo vì còn trong thời gian chờ", () => {
    const r = stepSlot(undefined, check(true), 10 * MIN);
    expect(r.action).toBeNull();
    expect(r.slot).toMatchObject({ since: 10 * MIN, alertedAt: null });
  });
  it("qua thời gian chờ thì báo, và chỉ báo khi vẫn còn vấn đề", () => {
    const first = stepSlot(undefined, check(true), 0).slot!;
    expect(stepSlot(first, check(true), 2 * MIN).action).toBeNull();
    expect(stepSlot(first, check(true), 3 * MIN).action).toBe("alert");
  });
  it("trục trặc thoáng qua (hết trước thời gian chờ) thì im lặng, không báo cả 'đã ổn'", () => {
    const first = stepSlot(undefined, check(true), 0).slot!;
    expect(stepSlot(first, check(false), 2 * MIN)).toEqual({ slot: null, action: null });
  });
  it("báo xong thì không báo lại cho tới kỳ nhắc, tới kỳ thì nhắc", () => {
    let slot = stepSlot(undefined, check(true), 0).slot!;
    slot = settleSlot(slot, "alert", true, 3 * MIN);
    expect(slot).toMatchObject({ alertedAt: 3 * MIN, sentAt: 3 * MIN, failedAt: null });
    expect(stepSlot(slot, check(true), 5 * HOUR).action).toBeNull();
    const due = stepSlot(slot, check(true), 3 * MIN + 6 * HOUR);
    expect(due.action).toBe("repeat");
    const after = settleSlot(due.slot!, "repeat", true, 3 * MIN + 6 * HOUR);
    expect(after.repeats).toBe(1);
    expect(stepSlot(after, check(true), 3 * MIN + 11 * HOUR).action).toBeNull();
    expect(stepSlot(after, check(true), 3 * MIN + 12 * HOUR).action).toBe("repeat");
  });
  it("không có kỳ nhắc (repeatMs null) thì báo một lần duy nhất", () => {
    const c = check(true, { policy: { graceMs: 0, repeatMs: null, recover: false } });
    let slot = stepSlot(undefined, c, 0).slot!;
    slot = settleSlot(slot, "alert", true, 0);
    expect(stepSlot(slot, c, 1000 * HOUR).action).toBeNull();
  });
  it("hết vấn đề sau khi đã báo thì báo 'đã ổn' một lần", () => {
    let slot = stepSlot(undefined, check(true), 0).slot!;
    slot = settleSlot(slot, "alert", true, 3 * MIN);
    const r = stepSlot(slot, check(false), 30 * MIN);
    expect(r.action).toBe("recovered");
    expect(r.slot?.since).toBe(0);
  });
  it("phép kiểm không báo ổn (recover=false) thì hết vấn đề là im lặng", () => {
    const c = check(true, { policy: { graceMs: 0, repeatMs: null, recover: false } });
    let slot = stepSlot(undefined, c, 0).slot!;
    slot = settleSlot(slot, "alert", true, 0);
    expect(stepSlot(slot, { ...c, active: false }, MIN)).toEqual({ slot: null, action: null });
  });
  it("gửi không được: chưa tính là đã báo, chờ rồi thử lại", () => {
    let slot = stepSlot(undefined, check(true), 0).slot!;
    const tried = stepSlot(slot, check(true), 3 * MIN);
    expect(tried.action).toBe("alert");
    slot = settleSlot(tried.slot!, "alert", false, 3 * MIN);
    expect(slot).toMatchObject({ alertedAt: null, failedAt: 3 * MIN });
    expect(stepSlot(slot, check(true), 3 * MIN + ALERT_RETRY_MS - 1).action).toBeNull();
    expect(stepSlot(slot, check(true), 3 * MIN + ALERT_RETRY_MS).action).toBe("alert");
  });
  it("nhắc lại gửi không được thì vẫn giữ là đã báo, thử lại sau", () => {
    let slot = stepSlot(undefined, check(true), 0).slot!;
    slot = settleSlot(slot, "alert", true, 3 * MIN);
    const due = stepSlot(slot, check(true), 3 * MIN + 6 * HOUR);
    const failed = settleSlot(due.slot!, "repeat", false, 3 * MIN + 6 * HOUR);
    expect(failed.alertedAt).toBe(3 * MIN);
    expect(failed.repeats).toBe(0);
    expect(stepSlot(failed, check(true), 3 * MIN + 6 * HOUR + MIN).action).toBeNull();
    expect(stepSlot(failed, check(true), 3 * MIN + 6 * HOUR + ALERT_RETRY_MS).action).toBe("repeat");
  });
  it("hết vấn đề khi chưa báo được thì không báo 'đã ổn' (người nhận chưa hề biết có sự cố)", () => {
    let slot = stepSlot(undefined, check(true), 0).slot!;
    slot = settleSlot(slot, "alert", false, 3 * MIN);
    expect(stepSlot(slot, check(false), 10 * MIN)).toEqual({ slot: null, action: null });
  });
});

describe("câu chữ tin báo", () => {
  const check: AlertCheck = {
    key: "credits",
    group: "credits",
    active: true,
    title: "Token kie.ai sắp hết",
    detail: "Số dư kie.ai còn 245 token, thấp hơn mức cảnh báo 300 token.",
    advice: "Nạp thêm token ở kie.ai.",
    okText: "Số dư kie.ai đã lên 1.200 token.",
    policy: { graceMs: 0, repeatMs: 6 * HOUR, recover: true },
  };
  const slot: AlertSlot = { group: "credits", title: check.title, detail: check.detail, since: 5 * MIN, alertedAt: 5 * MIN, sentAt: 5 * MIN, failedAt: null, repeats: 0 };
  const ctx = { now: 125 * MIN, host: "vps-1", fmt };

  it("cảnh báo: tiêu đề, số liệu, lời dặn, thời điểm và máy chủ", () => {
    const t = alertText("alert", slot, check, ctx);
    expect(t.split("\n")).toEqual(["[CẢNH BÁO] Token kie.ai sắp hết", check.detail, check.advice, "Phát hiện lúc t5 · máy chủ vps-1"]);
  });
  it("nhắc lại: nói đã kéo dài bao lâu", () => {
    const t = alertText("repeat", slot, check, ctx);
    expect(t).toContain("[NHẮC LẠI] Token kie.ai sắp hết");
    expect(t).toContain("Đã kéo dài 2 giờ mà chưa hết.");
  });
  it("đã ổn: nói thời gian sự cố kéo dài", () => {
    const t = alertText("recovered", slot, { ...check, active: false }, ctx);
    expect(t.split("\n")).toEqual(["[ĐÃ ỔN] Token kie.ai sắp hết", "Số dư kie.ai đã lên 1.200 token.", "Sự cố kéo dài 2 giờ."]);
  });
});

describe("đường gửi tới người nhận", () => {
  const bot = (over: Partial<ContactRow> = {}): ContactRow => ({ chatId: "bot-chat", accountId: null, accountName: null, accountStatus: null, botId: "b1", botName: "Bot xưởng", botActive: true, ...over });
  const acc = (over: Partial<ContactRow> = {}): ContactRow => ({ chatId: "p:a1:t", accountId: "a1", accountName: "Shop A", accountStatus: "CONNECTED", botId: null, botName: null, botActive: null, ...over });

  it("bot trước, Zalo cá nhân sau", () => {
    expect(channelsOf([acc(), bot()]).map((c) => c.chatId)).toEqual(["bot-chat", "p:a1:t"]);
  });
  it("Zalo cá nhân mất kết nối bị đẩy xuống cuối và đánh dấu không dùng được; tin báo đi đường bot", () => {
    const list = channelsOf([acc({ accountStatus: "DISCONNECTED" }), bot()]);
    expect(list.map((c) => [c.via, c.usable])).toEqual([
      ["Bot Bot xưởng", true],
      ["Zalo cá nhân Shop A", false],
    ]);
    expect(list[1].why).toContain("mất kết nối");
  });
  it("bot đã tắt hoặc đã gỡ thì không dùng được", () => {
    expect(channelsOf([bot({ botActive: false })])[0].usable).toBe(false);
    expect(channelsOf([bot({ botActive: null })])[0].usable).toBe(false);
  });
  it("hội thoại với bot trong .env (botId trống) dùng được", () => {
    expect(channelsOf([bot({ botId: null, botName: null, botActive: null })])[0]).toMatchObject({ usable: true, via: "Bot trong .env" });
  });
  it("không có đường nào thì danh sách rỗng", () => {
    expect(channelsOf([])).toEqual([]);
  });
});
