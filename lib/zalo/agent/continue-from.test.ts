import { describe, expect, it } from "vitest";
import { askedStyles, lastStyleCount, mentionsNumber, parseSentBack, SENT_BACK_MARKER, sentBackPrompt } from "./continue-from";

describe("tiếp tục đi (D220): số lượng", () => {
  it.each([
    [undefined, "1, 5, 8 tiếp tục đi", [1, 5, 8], undefined],
    // AI tự điền mức mặc định 4 khi họ không nói gì: không tin
    [4, "ưng số 3 và 7, tiếp tục đi", [3, 7], undefined],
    [4, "tiếp tục đi", [], undefined],
    // số 4 là số mẫu gốc, không phải số lượng
    [4, "mẫu 4 tiếp tục đi", [4], undefined],
    [4, "mẫu 4, làm thêm 4 kiểu", [4], 4],
    [4, "làm thêm 4 kiểu từ mẫu 3", [3], 4],
    [4, "thêm bốn mẫu nữa", [], 4],
    [4, "làm thêm vài kiểu giống mẫu 3", [3], 4],
    [4, "thêm mấy mẫu nữa đi", [], 4],
    // mã chất liệu không phải số lượng
    [4, "làm tiếp trên YYB-4 đi", [], undefined],
    [20, "thêm 20 ý tưởng từ mẫu 1 và 8", [1, 8], 20],
    [6, "tiếp tục đi", [], 6],
    // họ nói "vài" mà AI quên điền: vài là 4, không phải 20 như lượt trước
    [undefined, "làm thêm vài kiểu giống mẫu 3", [3], 4],
    [undefined, "cho ít mẫu nữa", [], 4],
    [undefined, "ít chi tiết hơn, tiếp tục đi", [], undefined],
  ])("AI điền %s, họ nói %j (mẫu %j) → %s", (asked, words, samples, want) => expect(askedStyles(asked, words, samples)).toBe(want));

  it("không biết họ nói gì thì tin AI", () => expect(askedStyles(4, undefined, [])).toBe(4));

  it("số trong lời: đúng số, không nhầm với mã chất liệu", () => {
    expect(mentionsNumber("1, 5, 8 tiếp tục đi", 5)).toBe(true);
    expect(mentionsNumber("mẫu 15 nhé", 5)).toBe(false);
    expect(mentionsNumber("tiếp tục theo mẫu này đi", 31)).toBe(false);
    expect(mentionsNumber("chất liệu YYB-047", 47)).toBe(false);
    expect(mentionsNumber("số 07 đi", 7)).toBe(true);
  });

  const image = (materialId: string, stylize: object) => ({ snapshot: { cells: [{ materialId }], design: { stylize } } });
  it("bằng lượt trước của đúng chất liệu, kể cả khi vài ảnh vẽ hỏng", () => {
    const twenty = { count: 4, ideas: [1, 2, 3, 4], batch: { sizes: [4, 4, 4, 4, 4] } };
    expect(lastStyleCount([image("a", twenty), image("a", twenty)], ["a"])).toBe(20);
    expect(lastStyleCount([image("a", twenty), image("b", { count: 4, ideas: [1, 2, 3] })], ["b"])).toBe(3);
    // chất liệu mới, lượt trước không có: theo số mẫu chung của lượt
    expect(lastStyleCount([image("a", twenty)], ["c"])).toBe(20);
    expect(lastStyleCount([], ["a"])).toBeUndefined();
  });
});

describe("ảnh họ gửi lại (D220)", () => {
  it("lời hỏi có dấu nhận biết và các số đang có", () => {
    const p = sentBackPrompt([1, 2, 3, 4, 9]);
    expect(p.system).toContain(SENT_BACK_MARKER);
    expect(p.system).toContain("1 đến 4 và 9");
  });

  it.each([
    ["CHON 3, 7", { kind: "ours", marked: true, numbers: [3, 7] }],
    ["<escape>CHỌN: 3 và 7</escape>", { kind: "ours", marked: true, numbers: [3, 7] }],
    ["SO 5, 6, 7, 8", { kind: "ours", marked: false, numbers: [5, 6, 7, 8] }],
    ["SỐ 5 5", { kind: "ours", marked: false, numbers: [5] }],
    ["NGOAI", { kind: "outside" }],
    ["Ngoài.", { kind: "outside" }],
    ["KHONGRO", null],
    ["Không rõ", null],
    ["CHON", null],
    ["CHON 3 hoặc NGOAI", null],
    ["", null],
  ])("đọc %j", (raw, want) => expect(parseSentBack(raw)).toEqual(want));
});

describe("lượt sửa mẫu (D221)", () => {
  it("không nói lên họ muốn bao nhiêu ý mới: bỏ qua khi đếm lượt trước", () => {
    const img = (count: number, fix?: boolean) => ({ snapshot: { cells: [{ materialId: "m1" }], design: { stylize: { count, ...(fix ? { fix } : {}), ideas: Array.from({ length: count }, () => ({})) } } } });
    expect(lastStyleCount([img(4)], ["m1"])).toBe(4);
    expect(lastStyleCount([img(1, true)], ["m1"])).not.toBe(1);
  });
});
