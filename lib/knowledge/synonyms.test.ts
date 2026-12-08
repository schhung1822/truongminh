import { describe, expect, it } from "vitest";
import { formatMaterials, type KnowledgeMaterial } from "./format";
import { gapKey } from "./rules";
import { matchTokens, questionTokens, relevance, selectWithinBudget, tokenize, type Candidate } from "./select";
import { applySynonyms, plain, questionHints } from "./synonyms";

const cand = (o: Partial<Candidate> & { id: string }): Candidate => ({
  title: o.id,
  category: "khac",
  body: "",
  tags: [],
  priority: 0,
  alwaysInclude: false,
  updatedAt: new Date(0),
  ...o,
});

describe("từ đồng nghĩa", () => {
  it("plain bỏ dấu, đổi đ thành d, gộp ký tự lạ thành một dấu cách", () => {
    expect(plain("  Đề-can / ÉP nhiệt?  ")).toBe("de can ep nhiet");
  });

  it.each([
    ["in lụa áo thun", "in luoi ao thun"],
    ["In kéo lụa", "in luoi"],
    ["đề can khắc laze", "decal khac laser"],
    ["Khắc Lazer nano", "khac laser nano"],
    ["in DTF", "in pet"],
    ["dập nhiệt lên áo phao", "ep nhiet len ao long vu"],
    ["hàng BTP 200 pcs", "hang ban thanh pham 200 san pham"],
    ["MOQ bao nhiêu", "so luong toi thieu bao nhieu"],
    ["ship về Đà Nẵng", "giao hang ve da nang"],
  ])('"%s" đổi về cách viết chuẩn', (text, expected) => {
    expect(applySynonyms(text)).toBe(expected);
  });

  it("chỉ đổi khi đứng thành từ riêng, không đổi giữa một từ khác", () => {
    expect(applySynonyms("lazerx spa")).toBe("lazerx spa"); // "sp" nằm trong "spa", "lazer" nằm trong "lazerx"
    expect(applySynonyms("petrol")).toBe("petrol");
  });

  it("bài viết theo cách này vẫn khớp câu hỏi viết theo cách kia", () => {
    const inLuoi = cand({ id: "luoi", title: "In lưới cao cấp", body: "Các kiểu in lưới." });
    const theu = cand({ id: "theu", title: "Thêu vi tính", body: "Thêu logo." });
    expect(relevance("xưởng có in lụa không", inLuoi)).toBeGreaterThan(relevance("xưởng có in lụa không", theu));
    // ngược lại: bài ghi "đề can", câu hỏi ghi "decal"
    const deCan = cand({ id: "decan", title: "Đề can ép nhiệt", body: "" });
    expect(relevance("decal", deCan)).toBeGreaterThan(0);
  });

  it("tokenize giữ nguyên như cũ nên khóa gom câu hỏi chưa trả lời được không đổi", () => {
    expect(tokenize("in lụa laze")).toEqual(["in", "lua", "laze"]);
    expect(matchTokens("in lụa laze")).toEqual(["in", "luoi", "laser"]);
    expect(gapKey("SALE_ASSISTANT", "in lụa")).not.toBe(gapKey("SALE_ASSISTANT", "in lưới"));
  });
});

describe("ý hỏi", () => {
  it.each([
    ["shop em muốn in 30 áo thôi có nhận không ạ", "so luong toi thieu"],
    ["làm ít có được không", "so luong toi thieu"],
    ["in 200sp thì mấy ngày có hàng", "so luong toi thieu thoi gian san xuat"],
    ["khi nào xong hàng vậy em", "thoi gian san xuat"],
    ["thêu logo bao nhiêu tiền", "gia bao gia"],
    ["xưởng ở đâu vậy", "dia chi lien he"],
    ["chuyển khoản trước hay sao em", "thanh toan dat coc"],
    ["bên em có xuất VAT không", "hoa don phap ly"],
    ["hàng lỗi thì xử lý sao", "doi tra bao hanh"],
    ["gửi file png được không", "file thiet ke"],
  ])('"%s" gợi ra "%s"', (question, expected) => {
    expect(questionHints(question)).toBe(expected);
  });

  it("câu không có cách hỏi nào quen thì không thêm gì", () => {
    expect(questionHints("in lưới cao thành khác bột nổi chỗ nào")).toBe("");
    // "áo bông" bỏ dấu thành "ao bong": không được hiểu là hình in bị bong
    expect(questionHints("áo bông có ép được không")).toBe("");
    // "ai" (người nào) không phải file .ai
    expect(questionHints("ai báo cho khách")).toBe("");
  });

  it("câu hỏi về số lượng kéo được bài số lượng tối thiểu dù không trùng chữ nào", () => {
    const big = "x".repeat(300);
    const list = [
      cand({ id: "gioi-thieu", title: "Giới thiệu công ty", body: `Nhận in áo. ${big}` }),
      cand({ id: "toi-thieu", title: "Số lượng tối thiểu mỗi đơn", body: big }),
    ];
    expect(selectWithinBudget(list, 400, "shop em muốn in 30 áo thôi có nhận không ạ").chosen.map((c) => c.id)).toEqual(["toi-thieu"]);
    expect(questionTokens("in 30 áo")).toContain("thieu");
  });
});

describe("chất liệu", () => {
  const mats: KnowledgeMaterial[] = [
    ...Array.from({ length: 70 }, (_, i) => ({ code: `MC-${i}`, name: `Mica ${i}`, groupName: "Nhựa", printTech: "In UV", descHuman: null })),
    { code: "ZY-01", name: "Decal 1 màu ZY 01", groupName: "Nhựa", printTech: "Khắc laser", descHuman: null },
  ];

  it("khi phải cắt bớt, chất liệu khớp theo từ đồng nghĩa vẫn được giữ", () => {
    // vai chăm sóc nhóm chỉ nhận 60 chất liệu; "đề can ... laze" phải kéo được chất liệu ghi "Decal ... Khắc laser" ở cuối danh sách
    expect(formatMaterials("CARE_PLANNER", mats, "đề can khắc laze")).toContain("Decal 1 màu ZY 01");
    expect(formatMaterials("CARE_PLANNER", mats, "gỗ")).not.toContain("Decal 1 màu ZY 01");
  });
});
