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
