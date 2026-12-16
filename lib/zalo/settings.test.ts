import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("./index", () => ({ isZaloConfigured: async () => true }));

import { ZALO_SETTING_DEFAULTS, zaloSettingsSchema } from "./settings";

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
