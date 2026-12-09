import { describe, expect, it } from "vitest";
import { botBucket, canManageBot, MAX_BOTS_PER_USER, toggleKind, whyCannotAddBot } from "./bot-access";

const admin = { id: "a", role: "ADMIN" as const };
const sale = { id: "s", role: "SALE" as const };
const mkt = { id: "m", role: "MKT" as const };

describe("canManageBot", () => {
  it("quản lý sửa được mọi bot", () => {
    expect(canManageBot(admin, { ownerId: null })).toBe(true);
    expect(canManageBot(admin, { ownerId: "s" })).toBe(true);
  });
  it("nhân viên chỉ sửa được bot của mình", () => {
    expect(canManageBot(sale, { ownerId: "s" })).toBe(true);
    expect(canManageBot(sale, { ownerId: "m" })).toBe(false);
    expect(canManageBot(mkt, { ownerId: "m" })).toBe(true);
  });
  it("bot chung của xưởng (không có chủ) thì nhân viên không sửa được", () => {
    expect(canManageBot(sale, { ownerId: null })).toBe(false);
  });
});

describe("whyCannotAddBot", () => {
  it("quản lý luôn thêm được", () => {
    expect(whyCannotAddBot(admin, "NONE", 99)).toBeNull();
  });
  it("sale và marketing đang được dùng bot thì tự thêm được", () => {
    expect(whyCannotAddBot(sale, "FULL", 0)).toBeNull();
    expect(whyCannotAddBot(mkt, "LOOKUP", 3)).toBeNull();
  });
  it("quyền Không dùng bot thì không thêm được", () => {
    expect(whyCannotAddBot(sale, "NONE", 0)).toMatch(/chưa được cấp quyền/);
  });
  it("chạm giới hạn số bot thì dừng", () => {
    expect(whyCannotAddBot(sale, "FULL", MAX_BOTS_PER_USER)).toMatch(/tối đa/);
    expect(whyCannotAddBot(sale, "FULL", MAX_BOTS_PER_USER - 1)).toBeNull();
  });
});

describe("toggleKind", () => {
  const free = { lockedAt: null };
  const locked = { lockedAt: new Date() };
  it("chủ bot bật/tắt bot của mình", () => {
    expect(toggleKind(sale, { ownerId: "s", ...free }, false)).toBe("toggle");
    expect(toggleKind(sale, { ownerId: "s", ...free }, true)).toBe("toggle");
  });
  it("chủ bot không tự bật lại bot đang bị quản lý khóa, nhưng tắt thì được", () => {
    expect(toggleKind(sale, { ownerId: "s", ...locked }, true)).toBe("locked");
    expect(toggleKind(sale, { ownerId: "s", ...locked }, false)).toBe("toggle");
  });
  it("quản lý tắt bot của người khác là khóa, bật lại là mở khóa", () => {
    expect(toggleKind(admin, { ownerId: "s", ...free }, false)).toBe("lock");
    expect(toggleKind(admin, { ownerId: "s", ...locked }, true)).toBe("lock");
  });
  it("quản lý với bot chung và bot của chính mình thì bật/tắt thường", () => {
    expect(toggleKind(admin, { ownerId: null, ...free }, false)).toBe("toggle");
    expect(toggleKind(admin, { ownerId: "a", ...free }, false)).toBe("toggle");
  });
  it("người khác không đụng được", () => {
    expect(toggleKind(mkt, { ownerId: "s", ...free }, false)).toBe("denied");
    expect(toggleKind(sale, { ownerId: null, ...free }, true)).toBe("denied");
  });
});

describe("botBucket", () => {
  it("xếp bot theo người xem", () => {
    expect(botBucket(sale, { ownerId: "s" })).toBe("mine");
    expect(botBucket(sale, { ownerId: null })).toBe("shared");
    expect(botBucket(admin, { ownerId: "s" })).toBe("others");
  });
});
