import { describe, expect, it } from "vitest";
import { isCommandPair, namedInWords, swapFromKinds, type PairImage } from "./ref-pair";

const img = (o: Partial<PairImage> = {}): PairImage => ({ fresh: true, used: false, ...o });

describe("swapFromKinds: vai hai ảnh theo điều bước phân tích đã nhìn", () => {
  it("ảnh mới nhất là logo, ảnh trước là mẫu: giữ thứ tự mặc định", () => {
    expect(swapFromKinds("LOGO", "MAU_THAM_CHIEU")).toBe(false);
  });
  it("ảnh mới nhất là mẫu, ảnh trước là logo: đổi vai", () => {
    expect(swapFromKinds("MAU_THAM_CHIEU", "LOGO")).toBe(true);
  });
  it("thiếu một ảnh chưa ai nhìn, hoặc hai ảnh cùng loại: không kết luận", () => {
    expect(swapFromKinds("LOGO", undefined)).toBeUndefined();
    expect(swapFromKinds(undefined, undefined)).toBeUndefined();
    expect(swapFromKinds("LOGO", "LOGO")).toBeUndefined();
    expect(swapFromKinds("MAU_THAM_CHIEU", "MAU_THAM_CHIEU")).toBeUndefined();
    expect(swapFromKinds("LOGO", "SAN_PHAM")).toBeUndefined();
  });
});

describe("isCommandPair: hai ảnh vừa gửi là logo mới và mẫu của chính lệnh này", () => {
  it("ca thật: một album hai ảnh vừa gửi, chưa ai nhìn ảnh, chưa dùng cho việc nào → là một cặp", () => {
    expect(isCommandPair(img(), img(), false)).toBe(true);
  });
  it("ảnh trước đã cũ (gửi từ lâu, không phải ảnh được reply) → không phải cặp, lệnh làm như trước", () => {
    expect(isCommandPair(img(), img({ fresh: false }), false)).toBe(false);
  });
  it("ảnh trước là mẫu của lượt trước, nay gửi thêm một mẫu nữa → không phải cặp (vẫn là logo đang làm)", () => {
    expect(isCommandPair(img(), img({ used: true }), false)).toBe(false);
    expect(isCommandPair(img({ used: true }), img(), false)).toBe(false);
  });
  it("người ra lệnh hoặc AI đã nói rõ ảnh nào là logo, ảnh nào là mẫu → là cặp dù ảnh đã cũ", () => {
    expect(isCommandPair(img({ fresh: false }), img({ fresh: false }), true)).toBe(true);
  });
  it("AI nhìn thấy một logo và một mẫu → là cặp, kể cả khi một ảnh đã dùng ở việc trước", () => {
    expect(isCommandPair(img({ kind: "LOGO" }), img({ kind: "MAU_THAM_CHIEU", used: true, fresh: false }), false)).toBe(true);
    expect(isCommandPair(img({ kind: "MAU_THAM_CHIEU" }), img({ kind: "LOGO" }), false)).toBe(true);
  });
  it("AI nhìn thấy một ảnh là sản phẩm, ảnh trợ lý gửi hay ảnh không liên quan → không phải cặp, dù có cờ đổi vai", () => {
    expect(isCommandPair(img({ kind: "MAU_THAM_CHIEU" }), img({ kind: "SAN_PHAM" }), false)).toBe(false);
    expect(isCommandPair(img({ kind: "LOGO" }), img({ kind: "ANH_TRO_LY_GUI" }), true)).toBe(false);
    expect(isCommandPair(img(), img({ kind: "KHAC" }), false)).toBe(false);
  });
  it("AI nhìn thấy hai ảnh cùng loại (hai mẫu, hai logo) → không phải cặp", () => {
    expect(isCommandPair(img({ kind: "MAU_THAM_CHIEU" }), img({ kind: "MAU_THAM_CHIEU" }), false)).toBe(false);
    expect(isCommandPair(img({ kind: "LOGO" }), img({ kind: "LOGO" }), true)).toBe(false);
  });
  it("AI mới nhìn một ảnh: xét như chưa nhìn", () => {
    expect(isCommandPair(img({ kind: "LOGO" }), img(), false)).toBe(true);
    expect(isCommandPair(img({ kind: "LOGO" }), img({ fresh: false }), false)).toBe(false);
  });
});

describe("namedInWords: người ra lệnh có tự nêu logo đã có không", () => {
  it("ca thật: lời nhắn không hề có tên logo AI tự điền", () => {
    expect(namedInWords("giúp tôi làm tương tự logo hình 1 với hình 2", ["Emporio Armani", "Emporio Armani"])).toBe(false);
  });
  it("nêu tên thương hiệu, không phân biệt dấu và hoa thường", () => {
    expect(namedInWords("làm logo GIÓ theo mẫu này nhé", ["gió"])).toBe(true);
    expect(namedInWords("lam logo gio theo mau nay", ["Gió"])).toBe(true);
    expect(namedInWords("làm logo Emporio  Armani giống mẫu", ["L3", "Emporio Armani"])).toBe(true);
  });
  it("nêu mã logo", () => {
    expect(namedInWords("làm L3 theo mẫu này", ["L3", "Gió"])).toBe(true);
  });
  it("so theo từ: tên ngắn nằm trong một từ khác thì không tính", () => {
    expect(namedInWords("làm giống hình này", ["Gió"])).toBe(false);
    expect(namedInWords("làm logo theo mẫu L30", ["L3"])).toBe(false);
  });
  it("không có tên nào để so, hoặc tên rỗng → không tính là đã nêu", () => {
    expect(namedInWords("làm theo mẫu", [])).toBe(false);
    expect(namedInWords("làm theo mẫu", ["", null, undefined, "  "])).toBe(false);
  });
  it("không biết họ nói gì thì coi như có nêu, không gạt tên đi", () => {
    expect(namedInWords(undefined, ["Gió"])).toBe(true);
    expect(namedInWords(null, [])).toBe(true);
  });
});
