import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./feature-actions", () => ({ saveZaloSettingsAction: vi.fn(), toggleZaloFeatureAction: vi.fn() }));
vi.mock("./alert-actions", () => ({ sendTestAlertAction: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/zalo", () => ({ isZaloConfigured: async () => true }));

import type { AlertOverview } from "@/lib/zalo/alerts/overview";
import { ZALO_SETTING_DEFAULTS, type ZaloSettings } from "@/lib/zalo/settings";
import { AlertSettings } from "./alert-settings";

/** Dựng thử mục "Cảnh báo quản lý" ở phía máy chủ (không mở được trình duyệt có đăng nhập): không được vỡ, và hiện đúng số liệu. */

const overview: AlertOverview = {
  recipients: [
    { userId: "u1", name: "Chị Lan", role: "ADMIN", channels: [{ chatId: "c1", via: "Bot Bot xưởng", usable: true, why: null }, { chatId: "c2", via: "Zalo cá nhân Shop A", usable: false, why: "Zalo cá nhân này đang mất kết nối" }] },
    { userId: "u2", name: "Anh Minh", role: "SALE", channels: [] },
  ],
  active: [{ key: "credits", group: "credits", title: "Token kie.ai sắp hết", detail: "Số dư kie.ai còn 245 token.", sinceText: "10:00 16/12", alerted: true, repeats: 2 }],
  log: [{ at: 1, action: "alert", key: "credits", title: "Token kie.ai sắp hết", delivered: false, atText: "10:00 16/12" }],
  kieProvider: true,
  balance: 1234.5,
};

const render = (settings: Partial<ZaloSettings> = {}, ov: AlertOverview = overview) =>
  renderToStaticMarkup(createElement(AlertSettings, { initial: { ...ZALO_SETTING_DEFAULTS, ...settings }, tokenSet: true, overview: ov }));

describe("mục Cảnh báo quản lý", () => {
  it("dựng được và hiện ngưỡng mặc định, số dư kie.ai, người nhận cùng đường gửi", () => {
    const html = render();
    expect(html).toContain("Cảnh báo cho quản lý qua Zalo");
    expect(html).toContain('value="300"'); // ngưỡng token mặc định
    expect(html).toContain("1.234,5 token");
    expect(html).toContain("Chị Lan");
    expect(html).toContain("Bot Bot xưởng; Zalo cá nhân Shop A (Zalo cá nhân này đang mất kết nối)");
    expect(html).toContain("hiện chưa có đường nào dùng được"); // Anh Minh không có đường nào
  });

  it("đang theo dõi và nhật ký hiện đúng", () => {
    const html = render();
    expect(html).toContain("Số dư kie.ai còn 245 token.");
    expect(html).toContain("đã báo quản lý, nhắc lại 2 lần");
    expect(html).toContain("chưa gửi được cho ai");
  });

  it("bật cảnh báo mà chưa chọn người nhận thì có dải nhắc", () => {
    expect(render({ alertEnabled: true, alertUserIds: [] })).toContain("chưa chọn người nhận");
    expect(render({ alertEnabled: true, alertUserIds: ["u1"] })).not.toContain("chưa chọn người nhận");
    expect(render({ alertEnabled: false })).not.toContain("chưa chọn người nhận");
  });

  it("ngưỡng đã lưu được hiện lại", () => {
    const html = render({ alertCreditsBelow: 750, alertKieErrors: 9, alertKieWindowMin: 45, alertKieRatePct: 70, alertAccountGraceMin: 8, alertRepeatHours: 12 });
    for (const v of ["750", "9", "45", "70", "8", "12"]) expect(html).toContain(`value="${v}"`);
  });

  it("máy chủ dùng ảnh giả thì nói rõ không có số dư để kiểm tra; chưa có người nhận nào thì chỉ cách ghép nối", () => {
    const html = render({}, { ...overview, kieProvider: false, balance: null, recipients: [], active: [], log: [] });
    expect(html).toContain("đang dùng ảnh giả");
    expect(html).toContain("Chưa có tài khoản web nào ghép nối Zalo");
    expect(html).toContain("Hiện không có sự cố nào đang theo dõi.");
    expect(html).toContain("Chưa có tin cảnh báo nào.");
  });
});
