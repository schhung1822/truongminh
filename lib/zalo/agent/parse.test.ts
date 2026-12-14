import { describe, expect, it } from "vitest";
import { extractJson, isContinuous, resolvePicks, sampleRanges, startsWithTag, stripTag, tagNames, type CatalogImageCells } from "./parse";

describe("stripTag", () => {
  it("chưa đặt tên bot thì mọi tin là lệnh", () => {
    expect(stripTag("  làm catalog đi ", "")).toEqual({ mentioned: true, text: "làm catalog đi" });
  });
  it("nhận ra và bỏ @tên bot, không phân biệt hoa thường và dấu", () => {
    expect(stripTag("@Trợ Lý Xưởng làm catalog đi", "Trợ lý xưởng")).toEqual({ mentioned: true, text: "làm catalog đi" });
    expect(stripTag("làm catalog @tro ly xuong", "Trợ lý xưởng").mentioned).toBe(true);
  });
  it("không nhắc tên bot thì không phải lệnh", () => {
    expect(stripTag("mai khách tới lấy hàng", "Trợ lý xưởng")).toEqual({ mentioned: false, text: "mai khách tới lấy hàng" });
  });
  it("tên bot có ký tự đặc biệt không làm hỏng regex", () => {
    expect(stripTag("@Bot (xưởng) làm đi", "Bot (xưởng)")).toEqual({ mentioned: true, text: "làm đi" });
  });

  it("gõ tên không dấu vẫn bỏ được chữ tag khỏi nội dung", () => {
    expect(stripTag("@tro ly xuong lam catalog", "Trợ lý xưởng")).toEqual({ mentioned: true, text: "lam catalog" });
  });

  it("tin chỉ có mỗi chữ tag thì nội dung rỗng (nơi gọi hiện hướng dẫn hoặc ghi nhận ảnh)", () => {
    expect(stripTag("@Trợ lý xưởng", "Trợ lý xưởng")).toEqual({ mentioned: true, text: "" });
    expect(stripTag("  @Trợ lý xưởng  ", "Trợ lý xưởng").text).toBe("");
  });

  it("đổi bot mà ô tên còn là tên bot cũ (D149): tag đúng tên gợi nhớ của bot đang nhận tin vẫn là lệnh", () => {
    // đúng tình huống đã gặp: ô tên còn "Bot của hùng 3", bot mới trên Zalo tên "Bot chat Công", tên gợi nhớ trên web "Bot chat công"
    expect(stripTag("@Bot chat Công /help", "Bot của hùng 3")).toEqual({ mentioned: false, text: "@Bot chat Công /help" });
    expect(stripTag("@Bot chat Công /help", "Bot của hùng 3", ["Bot chat công"])).toEqual({ mentioned: true, text: "/help" });
    expect(stripTag("@Bot chat Công làm catalog cho logo này", "Bot của hùng 3", ["Bot chat công"]).text).toBe("làm catalog cho logo này");
    // ô tên vẫn dùng được như cũ
    expect(stripTag("@Bot của hùng 3 xong chưa", "Bot của hùng 3", ["Bot chat công"])).toEqual({ mentioned: true, text: "xong chưa" });
  });

  it("tên gợi nhớ chỉ tính khi viết liền sau dấu @ (tên gợi nhớ có thể là chữ thường gặp trong câu)", () => {
    expect(stripTag("mai gửi mẫu cho sale nhé", "Trợ lý xưởng", ["Sale"]).mentioned).toBe(false);
    expect(stripTag("@Anh Minh xem mẫu sale gửi nhé", "Trợ lý xưởng", ["Sale"]).mentioned).toBe(false);
    expect(stripTag("@Sale báo giá ảnh 1 số 2", "Trợ lý xưởng", ["Sale"])).toEqual({ mentioned: true, text: "báo giá ảnh 1 số 2" });
  });

  it("ô tên ghi được nhiều tên cách nhau bằng dấu phẩy; tên dài được xét trước", () => {
    expect(stripTag("@Bot nhóm sỉ tính giá", "Bot chat Công, Bot nhóm sỉ")).toEqual({ mentioned: true, text: "tính giá" });
    expect(stripTag("@Bot chat Công tính giá", "Bot chat Công, Bot nhóm sỉ").mentioned).toBe(true);
    expect(stripTag("@Bot khác tính giá", "Bot chat Công, Bot nhóm sỉ").mentioned).toBe(false);
    expect(stripTag("@Bot chat Công 2 xong chưa", "Bot chat Công; Bot chat Công 2").text).toBe("xong chưa");
  });

  it("chưa điền tên nào: mọi tin là lệnh, nhưng tag tên gợi nhớ vẫn được bỏ khỏi nội dung", () => {
    expect(stripTag("@Bot chat Công xong chưa", "", ["Bot chat công"])).toEqual({ mentioned: true, text: "xong chưa" });
    expect(stripTag("xong chưa", " , ", ["Bot chat công"])).toEqual({ mentioned: true, text: "xong chưa" });
  });
});

describe("tagNames, startsWithTag", () => {
  it("tách ô tên theo dấu phẩy, chấm phẩy, xuống dòng; bỏ chữ @ thừa, tên trùng và chỗ trống", () => {
    expect(tagNames("Bot chat Công, @Bot nhóm sỉ ;\n Bot chat Công")).toEqual(["Bot chat Công", "Bot nhóm sỉ"]);
    expect(tagNames("  ")).toEqual([]);
    expect(tagNames("Trợ lý xưởng")).toEqual(["Trợ lý xưởng"]);
  });

  it("nhận ra tin mở đầu bằng một chữ tag", () => {
    expect(startsWithTag("@Bot chat Công /help")).toBe(true);
    expect(startsWithTag("  @Ai đó xem nhé")).toBe(true);
    expect(startsWithTag("xem @Ai đó")).toBe(false);
    expect(startsWithTag("@ ")).toBe(false);
  });
});

describe("extractJson", () => {
  it("lấy JSON trong khối code và có chữ thừa", () => {
    expect(extractJson('Đây:\n```json\n{"a":{"b":"}"}}\n``` hết')).toEqual({ a: { b: "}" } });
  });
  it("không có JSON thì null", () => {
    expect(extractJson("không có gì")).toBeNull();
    expect(extractJson('{"a":')).toBeNull();
  });
});

const cells = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => ({ materialId: `${prefix}${i + 1}`, code: `${prefix.toUpperCase()}-${i + 1}`, name: `Mẫu ${prefix}${i + 1}` }));
const IMAGES: CatalogImageCells[] = [
  { imageNumber: 1, cells: cells(4, "a") },
  { imageNumber: 2, cells: cells(4, "b") },
];

describe("resolvePicks", () => {
  it("đổi ảnh + số ô thành chất liệu", () => {
    const r = resolvePicks(IMAGES, [{ image: 2, cells: [1, 3] }, { image: 1, cells: [4] }], []);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.materials.map((m) => m.materialId)).toEqual(["b1", "b3", "a4"]);
  });
  it("không nói ảnh nào: một ảnh thì dùng luôn, nhiều ảnh thì hỏi lại", () => {
    expect(resolvePicks([IMAGES[0]], [{ image: null, cells: [2] }], []).ok).toBe(true);
    expect(resolvePicks(IMAGES, [{ image: null, cells: [2] }], []).ok).toBe(false);
  });
  it("báo lỗi khi ảnh hoặc ô không tồn tại", () => {
    expect(resolvePicks(IMAGES, [{ image: 9, cells: [1] }], []).ok).toBe(false);
    expect(resolvePicks(IMAGES, [{ image: 1, cells: [5] }], []).ok).toBe(false);
    expect(resolvePicks(IMAGES, [{ image: 1, cells: [0] }], []).ok).toBe(false);
  });
  it("nhận mã chất liệu, bỏ trùng", () => {
    const r = resolvePicks(IMAGES, [{ image: 1, cells: [1] }], ["a-1", "B-2"]);
    expect(r.ok && r.materials.map((m) => m.materialId)).toEqual(["a1", "b2"]);
    expect(resolvePicks(IMAGES, [], ["zzz"]).ok).toBe(false);
  });
  it("chưa chọn gì hoặc chọn quá 10", () => {
    expect(resolvePicks(IMAGES, [], []).ok).toBe(false);
    const big: CatalogImageCells[] = [{ imageNumber: 1, cells: cells(12, "c") }];
    expect(resolvePicks(big, [{ image: 1, cells: Array.from({ length: 11 }, (_, i) => i + 1) }], []).ok).toBe(false);
  });
});

describe("resolvePicks với catalog đánh số liên tục (D155)", () => {
  // ảnh 1 mang mẫu 1-4, ảnh 2 mang mẫu 5-7
  const CONT: CatalogImageCells[] = [
    { imageNumber: 1, firstNumber: 1, cells: cells(4, "a") },
    { imageNumber: 2, firstNumber: 5, cells: cells(3, "b") },
  ];
  it("chỉ cần số mẫu: số 6 nằm ở ảnh 2, không phải nói ảnh nào", () => {
    const r = resolvePicks(CONT, [{ image: null, cells: [6, 2] }], []);
    expect(r.ok && r.materials.map((m) => [m.materialId, m.number])).toEqual([
      ["b2", 6],
      ["a2", 2],
    ]);
  });
  it('"ảnh 6" (AI điền số vào ô ảnh, không có số ô) cũng là mẫu 6', () => {
    const r = resolvePicks(CONT, [{ image: 6, cells: [] }], []);
    expect(r.ok && r.materials.map((m) => m.materialId)).toEqual(["b2"]);
  });
  it("AI vẫn điền số ảnh kèm số mẫu thì bỏ qua số ảnh", () => {
    const r = resolvePicks(CONT, [{ image: 1, cells: [7] }], []);
    expect(r.ok && r.materials.map((m) => m.materialId)).toEqual(["b3"]);
  });
  it("số không có trên catalog thì báo các khoảng số đang có", () => {
    const r = resolvePicks(CONT, [{ image: null, cells: [9] }], []);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("không có mẫu số 9");
    if (!r.ok) expect(r.error).toContain("1-4, 5-7");
  });
  it("ảnh 1 hỏng (chỉ còn ảnh 2): số của ảnh 2 vẫn giữ nguyên, số của ảnh 1 báo không có", () => {
    const only2 = [CONT[1]];
    expect(resolvePicks(only2, [{ image: null, cells: [5] }], []).ok).toBe(true);
    expect(resolvePicks(only2, [{ image: null, cells: [1] }], []).ok).toBe(false);
  });
  it("trộn số mẫu với mã chất liệu, bỏ trùng; chưa chọn gì thì hỏi theo cách nói mới", () => {
    const r = resolvePicks(CONT, [{ image: null, cells: [5] }], ["b-1", "A-3"]);
    expect(r.ok && r.materials.map((m) => m.materialId)).toEqual(["b1", "a3"]);
    const none = resolvePicks(CONT, [], []);
    expect(!none.ok && none.error).toContain('"số 3 và 14"');
  });
  it("catalog cũ (không có firstNumber) vẫn chọn theo ảnh và số ô như trước", () => {
    expect(isContinuous(IMAGES)).toBe(false);
    expect(isContinuous(CONT)).toBe(true);
    expect(isContinuous([])).toBe(false);
    expect(sampleRanges(CONT)).toBe("1-4, 5-7");
    expect(sampleRanges([{ imageNumber: 1, firstNumber: 9, cells: cells(1, "z") }])).toBe("9");
  });
});

describe("catalog có chất liệu biến thể (D170): số mẫu tính theo chất liệu, không theo ô", () => {
  const cell = (id: string, variant?: "a" | "b" | "c" | "d") => ({ materialId: id, code: id.toUpperCase(), name: `Mẫu ${id}`, ...(variant ? { variant } : {}) });
  // ảnh 1: mẫu 1 (x1), mẫu 2 = g1a..g1d (4 ô), mẫu 3 (x2); ảnh 2: mẫu 4 = g2a, g2b, mẫu 5 (x3)
  const VAR: CatalogImageCells[] = [
    { imageNumber: 1, firstNumber: 1, cells: [cell("x1"), cell("g1", "a"), cell("g1", "b"), cell("g1", "c"), cell("g1", "d"), cell("x2")] },
    { imageNumber: 2, firstNumber: 4, cells: [cell("g2", "a"), cell("g2", "b"), cell("x3")] },
  ];

  it("khoảng số mẫu đếm theo chất liệu: ảnh 1 có 6 ô nhưng chỉ có mẫu 1-3, ảnh 2 có mẫu 4-5", () => {
    expect(sampleRanges(VAR)).toBe("1-3, 4-5");
  });

  it('"14b" hay "14" đều là chất liệu số 14: chọn trúng chất liệu, chỉ một lần dù chọn nhiều biến thể', () => {
    const r = resolvePicks(VAR, [{ image: null, cells: [2, 3, 5] }], []);
    expect(r.ok && r.materials.map((m) => [m.materialId, m.number])).toEqual([
      ["g1", 2],
      ["x2", 3],
      ["x3", 5],
    ]);
  });

  it("số sau chất liệu biến thể không bị lệch: mẫu 4 là g2, mẫu 5 là x3; số 6 không có", () => {
    const r = resolvePicks(VAR, [{ image: null, cells: [4] }], []);
    expect(r.ok && r.materials[0].materialId).toBe("g2");
    const bad = resolvePicks(VAR, [{ image: null, cells: [6] }], []);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain("1-3, 4-5");
  });
});
