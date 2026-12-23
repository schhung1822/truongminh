import { describe, expect, it, vi } from "vitest";

const settingRows = vi.hoisted(() => ({ rows: [] as { key: string; value: unknown }[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: { setting: { findMany: async () => settingRows.rows } } }));
vi.mock("./index", () => ({ isZaloConfigured: async () => true }));

import { DEFAULT_GROUP_FEED_TEXT, LEGACY_GROUP_FEED_TEXT } from "@/lib/pinterest/group-feed-plan";
import { getZaloSettings, ZALO_SETTING_DEFAULTS, zaloSettingsSchema } from "./settings";

describe("câu mở đầu gửi mẫu mới vào nhóm (D189)", () => {
  it("chưa lưu gì thì dùng câu trung tính", async () => {
    settingRows.rows = [];
    expect((await getZaloSettings()).groupFeedText).toBe(DEFAULT_GROUP_FEED_TEXT);
  });

  it("máy đã lưu câu mặc định cũ (gọi anh) thì đọc ra câu mới, không cần migration", async () => {
    settingRows.rows = [{ key: "zalo.groupFeedText", value: LEGACY_GROUP_FEED_TEXT }];
    expect((await getZaloSettings()).groupFeedText).toBe(DEFAULT_GROUP_FEED_TEXT);
  });

  it("câu do người dùng tự viết thì giữ nguyên", async () => {
    settingRows.rows = [{ key: "zalo.groupFeedText", value: "Dạ chị Lan, bên em có mẫu mới ạ" }];
    expect((await getZaloSettings()).groupFeedText).toBe("Dạ chị Lan, bên em có mẫu mới ạ");
  });
});

describe("giờ gửi mẫu mới vào nhóm (D197)", () => {
  it("chưa lưu gì thì gửi lúc 9h, 15h và 20h", async () => {
    settingRows.rows = [];
    expect((await getZaloSettings()).groupFeedSlots).toEqual(["09:00", "15:00", "20:00"]);
  });

  it("giờ đã lưu được dùng nguyên; lưu danh sách rỗng nghĩa là vẽ xong gửi ngay", async () => {
    settingRows.rows = [{ key: "zalo.groupFeedSlots", value: ["08:30", "17:00"] }];
    expect((await getZaloSettings()).groupFeedSlots).toEqual(["08:30", "17:00"]);
    settingRows.rows = [{ key: "zalo.groupFeedSlots", value: [] }];
    expect((await getZaloSettings()).groupFeedSlots).toEqual([]);
  });

  it("giá trị hỏng trong CSDL thì quay về mặc định", async () => {
    settingRows.rows = [{ key: "zalo.groupFeedSlots", value: ["9 giờ sáng"] }];
    expect((await getZaloSettings()).groupFeedSlots).toEqual(["09:00", "15:00", "20:00"]);
  });

  it("khi lưu: xếp lại từ sớm tới muộn, bỏ giờ trùng; giờ sai dạng hoặc quá 8 giờ thì từ chối", () => {
    const parse = (groupFeedSlots: unknown) => zaloSettingsSchema.safeParse({ ...ZALO_SETTING_DEFAULTS, groupFeedSlots });
    const ok = parse(["20:00", "09:00", "20:00", "15:00"]);
    expect(ok.success && ok.data.groupFeedSlots).toEqual(["09:00", "15:00", "20:00"]);
    expect(parse([]).success).toBe(true);
    expect(parse(["9:00"]).success).toBe(false);
    expect(parse(["25:00"]).success).toBe(false);
    expect(parse([""]).success).toBe(false);
    expect(parse(["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00", "09:00"]).success).toBe(false);
  });
});

describe("cài đặt cảnh báo quản lý", () => {
  it("bộ mặc định hợp lệ: cảnh báo tắt, không ai nhận, ngưỡng token 300", () => {
    expect(zaloSettingsSchema.safeParse(ZALO_SETTING_DEFAULTS).success).toBe(true);
    expect(ZALO_SETTING_DEFAULTS).toMatchObject({ alertEnabled: false, alertUserIds: [], alertCreditsBelow: 300, alertRepeatHours: 6 });
  });

  const parse = (patch: Record<string, unknown>) => zaloSettingsSchema.safeParse({ ...ZALO_SETTING_DEFAULTS, ...patch });

  it("ngưỡng token chỉnh được, nhận cả chuỗi số từ ô nhập, không nhận số âm", () => {
    expect(parse({ alertCreditsBelow: "1500" })).toMatchObject({ success: true, data: { alertCreditsBelow: 1500 } });
    expect(parse({ alertCreditsBelow: 0 }).success).toBe(true);
    expect(parse({ alertCreditsBelow: -1 }).success).toBe(false);
  });

  it("các ngưỡng khác có giới hạn rõ ràng", () => {
    expect(parse({ alertKieErrors: 1 }).success).toBe(false);
    expect(parse({ alertKieWindowMin: 4 }).success).toBe(false);
    expect(parse({ alertKieRatePct: 101 }).success).toBe(false);
    expect(parse({ alertAccountGraceMin: 0 }).success).toBe(false);
    expect(parse({ alertRepeatHours: 73 }).success).toBe(false);
    expect(parse({ alertRepeatHours: 1.5 }).success).toBe(false);
  });

  it("danh sách người nhận: tối đa 20 người, không nhận mã rỗng", () => {
    expect(parse({ alertUserIds: ["a", "b"] }).success).toBe(true);
    expect(parse({ alertUserIds: [""] }).success).toBe(false);
    expect(parse({ alertUserIds: Array.from({ length: 21 }, (_, i) => `u${i}`) }).success).toBe(false);
  });
});
