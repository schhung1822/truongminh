import { describe, expect, it } from "vitest";
import { chatAdvice, filterGroups, keepOrder, sortGroups, summarizeGroups, type GroupCare, type PersonalGroup } from "./overview-stats";

const care = (over: Partial<GroupCare> = {}): GroupCare => ({ id: "c", careEnabled: false, postsPerWeek: 2, postsPerDay: 2, requireApproval: true, logoPosts: false, insight: "", pending: 0, waiting: 0, sent30d: 0, nextAt: null, ...over });
const group = (id: string, over: Partial<PersonalGroup> = {}): PersonalGroup => ({
  id,
  name: `Nhóm ${id}`,
  avatarUrl: null,
  mode: null,
  lastMessageAt: null,
  lastMessageText: null,
  messages7d: 0,
  sampleFeed: true,
  chatOn: false,
  chat30d: { turns: 0, usd: 0, avgSec: 0, failed: 0, blocked: 0, today: 0 },
  folder: null,
  portrait: [],
  care: null,
  ...over,
});

const groups = [
  group("gio", { name: "Cà phê Gió", mode: "CUSTOMER", care: care({ careEnabled: true, waiting: 2 }), folder: { name: "Quán Gió Đà Nẵng", logos: 1, logoId: "l" } }),
  group("may", { name: "Shop Mây", mode: "CUSTOMER", care: care() }),
  group("xuong", { name: "Xưởng nội bộ", mode: "INTERNAL", chatOn: true }),
  // đã tắt: dòng chăm sóc cũ còn đó nhưng không được tính là đang chăm sóc hay chờ duyệt
  group("tat", { name: "Đối tác cũ", chatOn: true, care: care({ careEnabled: true, waiting: 5 }) }),
];

describe("tổng quan nhóm của một tài khoản", () => {
  it("đếm nhóm theo từng loại, và số bài chờ duyệt của các nhóm đang bật", () => {
    expect(summarizeGroups(groups)).toEqual({ all: 4, on: 3, customer: 2, internal: 1, off: 1, chat: 1, care: 1, waiting: 1, waitingPosts: 2 });
  });
});

describe("lọc và tìm nhóm", () => {
  const ids = (xs: PersonalGroup[]) => xs.map((g) => g.id);
  it("theo bộ lọc", () => {
    expect(ids(filterGroups(groups, "off", ""))).toEqual(["tat"]);
    expect(ids(filterGroups(groups, "waiting", ""))).toEqual(["gio"]);
    expect(ids(filterGroups(groups, "care", ""))).toEqual(["gio"]);
    // nhóm đã tắt trợ lý mà công tắc trò chuyện còn bật thì không tính
    expect(ids(filterGroups(groups, "chat", ""))).toEqual(["xuong"]);
  });

  it("tìm không cần dấu, theo tên nhóm hoặc tên thư mục khách", () => {
    expect(ids(filterGroups(groups, "all", "may"))).toEqual(["may"]);
    expect(ids(filterGroups(groups, "all", "da nang"))).toEqual(["gio"]);
    expect(ids(filterGroups(groups, "all", "DOI TAC"))).toEqual(["tat"]);
    expect(ids(filterGroups(groups, "internal", "gió"))).toEqual([]);
  });
});

describe("có nên bật trò chuyện cho nhóm khách chưa (D216)", () => {
  it("chưa thử, thử ít, hay lỗi nhiều thì khuyên chờ", () => {
    expect(chatAdvice({ turns: 0, failed: 0 })).toMatchObject({ ready: false, text: expect.stringContaining("Chưa thử") });
    expect(chatAdvice({ turns: 8, failed: 0 })).toMatchObject({ ready: false, text: expect.stringContaining("Còn ít") });
    expect(chatAdvice({ turns: 100, failed: 15 })).toMatchObject({ ready: false, text: expect.stringContaining("15 lần Claude lỗi") });
  });
  it("thử đủ và ổn thì bật được", () => expect(chatAdvice({ turns: 60, failed: 2 })).toMatchObject({ ready: true, text: expect.stringContaining("từng nhóm một") }));
});

describe("thứ tự", () => {
  it("nhóm đang bật trước, rồi tin mới nhất", () => {
    const xs = [group("a", { lastMessageAt: "2026-12-15T00:00:00Z" }), group("b", { mode: "CUSTOMER", lastMessageAt: "2026-12-01T00:00:00Z" }), group("c", { mode: "INTERNAL", lastMessageAt: "2026-12-10T00:00:00Z" })];
    expect(sortGroups(xs).map((g) => g.id)).toEqual(["c", "b", "a"]);
  });

  it("nạp lại sau khi đổi thiết lập thì dòng không nhảy chỗ, nhóm mới xuống cuối", () => {
    const shown = [group("a"), group("b"), group("mat")];
    const fresh = [group("moi"), group("b", { mode: "CUSTOMER" }), group("a")];
    expect(keepOrder(shown, fresh).map((g) => [g.id, g.mode])).toEqual([
      ["a", null],
      ["b", "CUSTOMER"],
      ["moi", null],
    ]);
  });
});
