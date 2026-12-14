import { describe, expect, it } from "vitest";
import { addressedToAccount } from "./addressing";

const OWN = "1111";

describe("addressedToAccount: gọi bằng mention của Zalo", () => {
  it("mention đúng mã tài khoản thì là gọi, và bỏ chữ @tên khỏi lời dặn", () => {
    const text = "@Xưởng Gió làm catalog cho khách Minh";
    const r = addressedToAccount({ text, mentions: [{ uid: OWN, pos: 0, len: 10, type: 0 }], ownUid: OWN, names: [] });
    expect(r).toEqual({ addressed: true, text: "làm catalog cho khách Minh" });
  });

  it("mention nằm giữa câu: bỏ đúng đoạn đó, chữ hai bên còn nguyên", () => {
    const text = "nhờ @Xưởng Gió làm catalog giúp";
    const r = addressedToAccount({ text, mentions: [{ uid: OWN, pos: 4, len: 10, type: 0 }], ownUid: OWN, names: [] });
    expect(r).toEqual({ addressed: true, text: "nhờ làm catalog giúp" });
  });

  it("tag người khác thì không phải gọi tài khoản này", () => {
    const r = addressedToAccount({ text: "@Hùng ơi xem giúp", mentions: [{ uid: "9999", pos: 0, len: 5, type: 0 }], ownUid: OWN, names: [] });
    expect(r.addressed).toBe(false);
  });

  it("@tất cả (type 1) không tính là gọi", () => {
    const r = addressedToAccount({ text: "@All mai nghỉ", mentions: [{ uid: OWN, pos: 0, len: 4, type: 1 }], ownUid: OWN, names: [] });
    expect(r.addressed).toBe(false);
  });

  it("vị trí mention hỏng (vượt quá độ dài tin) thì bỏ qua, không cắt bừa", () => {
    const r = addressedToAccount({ text: "xin chào", mentions: [{ uid: OWN, pos: 5, len: 50, type: 0 }], ownUid: OWN, names: [] });
    expect(r.addressed).toBe(false);
    expect(r.text).toBe("xin chào");
  });

  it("hai lần tag cùng tài khoản đều được bỏ", () => {
    const text = "@Gió ơi @Gió làm đi";
    const r = addressedToAccount({
      text,
      mentions: [
        { uid: OWN, pos: 0, len: 4, type: 0 },
        { uid: OWN, pos: 8, len: 4, type: 0 },
      ],
      ownUid: OWN,
      names: [],
    });
    expect(r).toEqual({ addressed: true, text: "ơi làm đi" });
  });

  it("chưa biết mã tài khoản (ownUid trống) thì mention không được tin", () => {
    const r = addressedToAccount({ text: "@Gió làm đi", mentions: [{ uid: OWN, pos: 0, len: 5, type: 0 }], ownUid: null, names: [] });
    expect(r.addressed).toBe(false);
  });
});

describe("addressedToAccount: gõ tay @tên", () => {
  it("gõ @tên tài khoản (không chọn gợi ý) vẫn nhận, không phân biệt hoa thường và dấu", () => {
    const r = addressedToAccount({ text: "@xuong gio làm catalog", mentions: undefined, ownUid: OWN, names: ["Xưởng Gió"] });
    expect(r).toEqual({ addressed: true, text: "làm catalog" });
  });

  it("tên đứng một mình trong câu (không có dấu @) KHÔNG là gọi", () => {
    const r = addressedToAccount({ text: "xưởng gió hôm nay nghỉ nhé", mentions: [], ownUid: OWN, names: ["Xưởng Gió"] });
    expect(r.addressed).toBe(false);
    expect(r.text).toBe("xưởng gió hôm nay nghỉ nhé");
  });

  it("không có tên nào để so thì tin thường không bao giờ là lệnh", () => {
    const r = addressedToAccount({ text: "làm catalog cho khách Minh", mentions: [], ownUid: OWN, names: [] });
    expect(r).toEqual({ addressed: false, text: "làm catalog cho khách Minh" });
  });

  it("tin chỉ có mỗi @tên thì là gọi, lời dặn rỗng", () => {
    const r = addressedToAccount({ text: "@Xưởng Gió", mentions: [], ownUid: OWN, names: ["Xưởng Gió"] });
    expect(r).toEqual({ addressed: true, text: "" });
  });
});
