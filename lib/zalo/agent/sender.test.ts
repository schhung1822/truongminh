import { describe, expect, it } from "vitest";
import { askerImageFilter, senderIdOf, withPinnedImage, type PinnedImage } from "./sender";

const botStaff = { chatId: "bot-user-1", accountId: null, threadId: null };
const personalStaff = { chatId: "p:acc1:8888", accountId: "acc1", threadId: "8888" };

describe("senderIdOf", () => {
  it("nhân viên của bot: chatId chính là mã người gửi trong nhóm", () => {
    expect(senderIdOf(botStaff)).toBe("bot-user-1");
  });

  it("nhân viên của tài khoản cá nhân: mã Zalo thật nằm ở threadId, không phải chatId có tiền tố p:", () => {
    expect(senderIdOf(personalStaff)).toBe("8888");
  });

  it("thiếu threadId (dữ liệu hỏng) thì lùi về chatId thay vì ném lỗi", () => {
    expect(senderIdOf({ chatId: "p:acc1:x", accountId: "acc1", threadId: null })).toBe("p:acc1:x");
  });
});

describe("askerImageFilter", () => {
  it("nhóm của tài khoản cá nhân: chỉ ảnh của chính người ra lệnh", () => {
    expect(askerImageFilter({ accountId: "acc1", chatType: "GROUP" }, personalStaff)).toEqual({ senderId: "8888" });
  });

  it("nhóm của bot và chat riêng: không lọc (như trước đây)", () => {
    expect(askerImageFilter({ accountId: null, chatType: "GROUP" }, botStaff)).toEqual({});
    expect(askerImageFilter({ accountId: "acc1", chatType: "PRIVATE" }, personalStaff)).toEqual({});
  });
});

describe("withPinnedImage", () => {
  const img = (id: string): PinnedImage => ({ id, mediaPath: `k/${id}.jpg`, createdAt: new Date(0) });

  it("không có ảnh được chỉ đích danh thì giữ nguyên danh sách", () => {
    const rows = [img("a"), img("b")];
    expect(withPinnedImage(rows, null, 2)).toBe(rows);
    expect(withPinnedImage(rows, undefined, 2)).toBe(rows);
  });

  it("ảnh được chỉ đích danh (kể cả của người khác) đứng đầu, đẩy ảnh cũ ra, cắt còn đúng số cần", () => {
    expect(withPinnedImage([img("a"), img("b")], img("x"), 2).map((r) => r.id)).toEqual(["x", "a"]);
    expect(withPinnedImage([img("a")], img("x"), 1).map((r) => r.id)).toEqual(["x"]);
  });

  it("ảnh đã có sẵn trong danh sách thì chuyển lên đầu, không bị đếm hai lần", () => {
    expect(withPinnedImage([img("a"), img("b"), img("c")], img("b"), 3).map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("ảnh được chỉ tải hỏng (mediaPath trống) vẫn đứng đầu để nơi gọi báo thẳng, không lùi về ảnh cũ", () => {
    const lost: PinnedImage = { id: "x", mediaPath: null, createdAt: new Date(0) };
    const out = withPinnedImage([img("a")], lost, 2);
    expect(out[0].mediaPath).toBeNull();
    expect(out.findIndex((r) => !r.mediaPath)).toBe(0);
  });
});

describe("askerImageFilter: nhóm dùng chung mạch việc (D199)", () => {
  const chat = { accountId: "acc1", chatType: "GROUP" };
  const asker = { chatId: "p:acc1:8888", accountId: "acc1", threadId: "8888" };

  it("lấy cả ảnh của người đang cùng ra lệnh trong mạch, không trùng, không gồm mã trống", () => {
    expect(askerImageFilter(chat, { ...asker, coUids: ["7777", "7777", "", "8888"] })).toEqual({ senderId: { in: ["8888", "7777"] } });
  });

  it("không có ai cùng ra lệnh thì như cũ: chỉ ảnh của chính người ra lệnh", () => {
    expect(askerImageFilter(chat, { ...asker, coUids: [] })).toEqual({ senderId: "8888" });
    expect(askerImageFilter(chat, { ...asker, coUids: ["8888"] })).toEqual({ senderId: "8888" });
  });

  it("nhóm của bot và chat riêng vẫn không lọc", () => {
    expect(askerImageFilter({ accountId: null, chatType: "GROUP" }, { chatId: "u1", accountId: null, threadId: null, coUids: ["x"] })).toEqual({});
  });
});
