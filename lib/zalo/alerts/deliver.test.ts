import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  users: vi.fn(),
  contacts: vi.fn(),
  say: vi.fn<(chatId: string, text: string) => Promise<boolean>>(),
}));
vi.mock("@/lib/db", () => ({ db: { user: { findMany: m.users }, zaloContact: { findMany: m.contacts } } }));
vi.mock("../agent/tasks", () => ({ sayToChat: m.say }));

import { loadRecipientChannels, sendAlertText } from "./deliver";

/** Người nhận cảnh báo: mỗi người một tin, đi đường bot trước, hỏng mới sang Zalo cá nhân đang nối, dừng ở đường đầu tiên gửi được. */

const bot = (userId: string, chatId = `bot-${userId}`) => ({ chatId, userId, accountId: null, botId: "b1", account: null, bot: { name: "Bot xưởng", isActive: true } });
const acc = (userId: string, status = "CONNECTED", chatId = `p:a1:${userId}`) => ({ chatId, userId, accountId: "a1", botId: null, account: { name: "Shop A", status }, bot: null });

beforeEach(() => {
  m.users.mockReset();
  m.contacts.mockReset();
  m.say.mockReset();
  m.users.mockResolvedValue([
    { id: "u1", name: "Chị Lan" },
    { id: "u2", name: "Anh Minh" },
  ]);
});

describe("sendAlertText", () => {
  it("gửi qua bot trước và dừng, không nhắn trùng qua Zalo cá nhân", async () => {
    m.contacts.mockResolvedValue([acc("u1"), bot("u1")]);
    m.say.mockResolvedValue(true);
    const r = await sendAlertText("tin", ["u1"]);
    expect(m.say.mock.calls.map((c) => c[0])).toEqual(["bot-u1"]);
    expect(r).toEqual({ delivered: true, reports: [{ userId: "u1", name: "Chị Lan", ok: true, via: "Bot Bot xưởng", note: null }] });
  });

  it("bot gửi không được thì thử Zalo cá nhân đang nối", async () => {
    m.contacts.mockResolvedValue([bot("u1"), acc("u1")]);
    m.say.mockImplementation(async (chatId) => chatId !== "bot-u1");
    const r = await sendAlertText("tin", ["u1"]);
    expect(m.say.mock.calls.map((c) => c[0])).toEqual(["bot-u1", "p:a1:u1"]);
    expect(r.reports[0]).toMatchObject({ ok: true, via: "Zalo cá nhân Shop A" });
  });

  it("Zalo cá nhân đang mất kết nối thì không thử gửi qua nó", async () => {
    m.contacts.mockResolvedValue([acc("u1", "DISCONNECTED")]);
    const r = await sendAlertText("tin", ["u1"]);
    expect(m.say).not.toHaveBeenCalled();
    expect(r.delivered).toBe(false);
    expect(r.reports[0].note).toContain("không có đường nào dùng được");
  });

  it("người chưa ghép nối Zalo: báo rõ lý do, người khác vẫn nhận", async () => {
    m.contacts.mockResolvedValue([bot("u2")]);
    m.say.mockResolvedValue(true);
    const r = await sendAlertText("tin", ["u1", "u2"]);
    expect(r.delivered).toBe(true);
    expect(r.reports.map((x) => [x.name, x.ok])).toEqual([
      ["Chị Lan", false],
      ["Anh Minh", true],
    ]);
    expect(r.reports[0].note).toContain("chưa ghép nối Zalo");
  });

  it("mọi đường đều gửi không được thì delivered=false và nêu các đường đã thử", async () => {
    m.contacts.mockResolvedValue([bot("u1"), acc("u1")]);
    m.say.mockResolvedValue(false);
    const r = await sendAlertText("tin", ["u1"]);
    expect(r.delivered).toBe(false);
    expect(r.reports[0].note).toBe("gửi không được qua Bot Bot xưởng, Zalo cá nhân Shop A");
  });

  it("không có ai được chọn thì không gửi", async () => {
    const r = await sendAlertText("tin", []);
    expect(r).toEqual({ delivered: false, reports: [] });
    expect(m.say).not.toHaveBeenCalled();
  });

  it("tài khoản web đã bị khóa (không còn trong danh sách) bị bỏ qua", async () => {
    m.users.mockResolvedValue([{ id: "u2", name: "Anh Minh" }]);
    m.contacts.mockResolvedValue([bot("u1"), bot("u2")]);
    m.say.mockResolvedValue(true);
    const r = await sendAlertText("tin", ["u1", "u2"]);
    expect(r.reports.map((x) => x.userId)).toEqual(["u2"]);
  });

  it("cơ sở dữ liệu hỏng đúng lúc cần báo: dùng danh sách đường gửi đã đọc được lần trước", async () => {
    m.contacts.mockResolvedValue([bot("u1")]);
    await loadRecipientChannels(["u1"]); // lần trước đọc được
    m.users.mockRejectedValue(new Error("Can't reach database server"));
    m.say.mockResolvedValue(true);
    const r = await sendAlertText("tin", ["u1"]);
    expect(m.say).toHaveBeenCalledWith("bot-u1", "tin");
    expect(r.delivered).toBe(true);
  });
});
