import { describe, expect, it } from "vitest";
import { weekdayOf } from "./care-learn";
import {
  approvalState,
  dueAction,
  editNeedsReapproval,
  frequencyLabel,
  groupSchedule,
  LATE_LIMIT_MS,
  perWeekOf,
  pickLogoPostIndex,
  planDayKeys,
  shiftClock,
  slotOffsetMinutes,
  staffIdsOf,
  weeklyWeekdays,
  type DueInput,
  type ScheduleGroup,
} from "./care-personal";

// 2026-12-16 là thứ Tư
const START = "2026-12-16";
const group = (over: Partial<ScheduleGroup> = {}): ScheduleGroup => ({ id: "g1", personal: false, postsPerDay: 2, postsPerWeek: null, scheduleMode: "AUTO", fixedTimes: null, ...over });

describe("đăng theo tuần", () => {
  it("số bài mỗi tuần: ngoài khoảng thì gò lại, trống là theo ngày", () => {
    expect(perWeekOf(null)).toBeNull();
    expect(perWeekOf(undefined)).toBeNull();
    expect(perWeekOf(0)).toBeNull();
    expect(perWeekOf(2)).toBe(2);
    expect(perWeekOf(99)).toBe(6);
  });

  it("chọn đúng số ngày, không trùng, cùng một nhóm lần nào cũng ra như nhau", () => {
    for (let n = 1; n <= 6; n++) {
      const days = weeklyWeekdays(n, "nhom-a");
      expect(days, String(n)).toHaveLength(n);
      expect(new Set(days).size).toBe(n);
      expect(weeklyWeekdays(n, "nhom-a")).toEqual(days);
    }
  });

  it("các nhóm khác nhau được chia sang các bộ ngày khác nhau", () => {
    const sets = new Set(Array.from({ length: 30 }, (_, i) => weeklyWeekdays(2, `nhom-${i}`).join()));
    expect(sets.size).toBeGreaterThan(1);
  });

  it("theo tuần: lấy các ngày đăng trong 7 ngày tới, không theo số ngày lên trước", () => {
    const days = planDayKeys({ id: "g1", postsPerWeek: 2 }, START, 1);
    expect(days).toHaveLength(2);
    expect(days.map(weekdayOf).sort()).toEqual([...weeklyWeekdays(2, "g1")].sort());
    for (const d of days) expect(d >= START && d <= "2026-12-22").toBe(true);
  });

  it("theo ngày: các ngày liền nhau như cũ", () => {
    expect(planDayKeys({ id: "g1", postsPerWeek: null }, "2026-12-31", 3)).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("chữ tần suất", () => {
    expect(frequencyLabel({ postsPerWeek: 2, postsPerDay: 3 })).toBe("2 bài/tuần");
    expect(frequencyLabel({ postsPerWeek: null, postsPerDay: 3 })).toBe("tối đa 3 bài/ngày");
  });
});

describe("lịch của một nhóm", () => {
  const nextWeek = planDayKeys({ id: "x", postsPerWeek: null }, START, 7);

  it("theo tuần: chỉ các ngày được chọn, mỗi ngày một bài, có nói rõ vì sao", () => {
    const plan = groupSchedule(group({ postsPerWeek: 2 }), [], nextWeek);
    expect(plan.days).toHaveLength(2);
    expect(plan.days.every((d) => d.times.length === 1)).toBe(true);
    expect(plan.why.join(" ")).toContain("2 bài mỗi tuần");
    expect(plan.why.join(" ")).not.toContain("bài mỗi ngày theo mức");
  });

  it("theo tuần với giờ cố định: chỉ lấy giờ đầu, giữ đúng giờ người dùng đặt cả ở nhóm cá nhân", () => {
    const plan = groupSchedule(group({ postsPerWeek: 2, personal: true, scheduleMode: "FIXED", fixedTimes: "20:00,08:00" }), [], nextWeek);
    expect(plan.days.map((d) => d.times)).toEqual([["08:00"], ["08:00"]]);
  });

  it("nhóm cá nhân: giờ lùi đúng độ lệch của nhóm; nhóm bot giữ nguyên giờ", () => {
    const bot = groupSchedule(group({ id: "lech" }), [], nextWeek);
    const personal = groupSchedule(group({ id: "lech", personal: true }), [], nextWeek);
    const by = slotOffsetMinutes("lech");
    expect(personal.days.map((d) => d.times)).toEqual(bot.days.map((d) => d.times.map((t) => shiftClock(t, by))));
  });

  it("độ lệch giờ: bội của 5, dưới 40 phút, không trôi sang ngày sau", () => {
    for (let i = 0; i < 40; i++) {
      const by = slotOffsetMinutes(`g${i}`);
      expect(by % 5).toBe(0);
      expect(by).toBeGreaterThanOrEqual(0);
      expect(by).toBeLessThan(40);
    }
    expect(shiftClock("08:40", 25)).toBe("09:05");
    expect(shiftClock("23:50", 30)).toBe("23:59");
  });
});

describe("bài tới giờ thì làm gì", () => {
  const now = Date.parse("2026-12-16T05:00:00Z");
  const post = (over: Partial<DueInput> = {}): DueInput => ({ scheduledAt: new Date(now - 60_000), approvedAt: null, sessionId: null, imageId: null, requireApproval: false, personal: false, ...over });

  it("nhóm bot không bật duyệt: đăng như cũ, kể cả trễ nhiều ngày", () => {
    expect(dueAction(post(), now)).toEqual({ act: "send" });
    expect(dueAction(post({ scheduledAt: new Date(now - 5 * 86400_000) }), now)).toEqual({ act: "send" });
  });

  it("cần duyệt mà chưa duyệt thì chờ; duyệt rồi thì đăng", () => {
    expect(dueAction(post({ requireApproval: true }), now)).toEqual({ act: "wait", why: "approval" });
    expect(dueAction(post({ requireApproval: true, approvedAt: new Date(now) }), now)).toEqual({ act: "send" });
  });

  it("bài mang logo: ảnh chưa dựng xong thì chờ, không đăng", () => {
    expect(dueAction(post({ sessionId: "s", approvedAt: new Date(now), requireApproval: true }), now)).toEqual({ act: "wait", why: "image" });
    expect(dueAction(post({ sessionId: "s" }), now)).toEqual({ act: "wait", why: "image" });
    expect(dueAction(post({ sessionId: "s", imageId: "i" }), now)).toEqual({ act: "send" });
  });

  it("trễ quá 6 tiếng: bỏ, không đăng bù bài cũ (nhóm cá nhân, nhóm cần duyệt)", () => {
    const late = new Date(now - LATE_LIMIT_MS - 60_000);
    const unapproved = dueAction(post({ scheduledAt: late, requireApproval: true }), now);
    expect(unapproved.act).toBe("expire");
    expect(unapproved.act === "expire" && unapproved.reason).toContain("chưa được duyệt");
    expect(dueAction(post({ scheduledAt: late, personal: true }), now).act).toBe("expire");
    expect(dueAction(post({ scheduledAt: late, requireApproval: true, approvedAt: late }), now).act).toBe("expire");
  });
});

describe("tình trạng duyệt", () => {
  it("chỉ có ở nhóm cần duyệt và bài chưa đăng", () => {
    expect(approvalState({ status: "PLANNED", approvedAt: null }, false)).toBe("NOT_NEEDED");
    expect(approvalState({ status: "PLANNED", approvedAt: null }, true)).toBe("WAITING");
    expect(approvalState({ status: "PLANNED", approvedAt: new Date() }, true)).toBe("APPROVED");
    expect(approvalState({ status: "FAILED", approvedAt: null }, true)).toBe("NOT_NEEDED");
    expect(approvalState({ status: "SENT", approvedAt: null }, true)).toBe("NOT_NEEDED");
  });
});

describe("sửa bài có phải duyệt lại không", () => {
  const before = { text: "Chào cả nhà", assetId: null, imageId: "i1", pinId: "p1" };
  it("chỉ dời giờ (chữ, tư liệu như cũ) thì lời duyệt còn nguyên, kể cả bài chỉ có chữ", () => {
    expect(editNeedsReapproval(before, { ...before, text: "Chào cả nhà  " })).toBe(false);
    const textOnly = { text: "Chào", assetId: null, imageId: null, pinId: null };
    expect(editNeedsReapproval(textOnly, { ...textOnly })).toBe(false);
  });

  it("đổi chữ hay đổi ảnh thì phải duyệt lại", () => {
    expect(editNeedsReapproval(before, { ...before, text: "Chào anh chị" })).toBe(true);
    expect(editNeedsReapproval(before, { ...before, imageId: "i2" })).toBe(true);
    expect(editNeedsReapproval(before, { ...before, imageId: null, pinId: null })).toBe(true);
  });
});

describe("chọn bài đổi thành bài mang logo", () => {
  it("dịp lễ trước, rồi mẫu mới, rồi bài có ảnh, rồi bài đầu", () => {
    const text = { kind: "TEXT", topic: "MEO" };
    const image = { kind: "IMAGE", topic: "MEO" };
    const fresh = { kind: "TEXT", topic: "MAU_MOI" };
    const holiday = { kind: "TEXT", topic: "DIP_LE" };
    expect(pickLogoPostIndex([text, image, fresh, holiday])).toBe(3);
    expect(pickLogoPostIndex([text, image, fresh])).toBe(2);
    expect(pickLogoPostIndex([text, image])).toBe(1);
    expect(pickLogoPostIndex([text])).toBe(0);
    expect(pickLogoPostIndex([])).toBe(-1);
  });
});

describe("ai là nhân viên khi đo phản hồi", () => {
  it("tài khoản cá nhân: tin trong nhóm mang mã người (threadId), không phải chatId hội thoại riêng", () => {
    const ids = staffIdsOf([
      { chatId: "bot-user-1", threadId: null, accountId: null },
      { chatId: "p:acc:555", threadId: "555", accountId: "acc" },
    ]);
    expect(ids.has("bot-user-1")).toBe(true);
    expect(ids.has("555")).toBe(true);
    expect(ids.has("999")).toBe(false);
  });
});
