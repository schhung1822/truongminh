import { describe, expect, it } from "vitest";
import { MAX_VARIANTS } from "./assign";
import { asksForIdeas, buildIdeasPrompt, DEFAULT_IDEAS, fillIdeas, ideaCount, IDEAS_MARKER, ideasLabel, MAX_IDEAS, readIdeas } from "./ideas";

describe("asksForIdeas", () => {
  it("nhận ra lời xin ý tưởng thay cho tên sản phẩm (có dấu, không dấu, hoa thường)", () => {
    for (const t of [
      "4 ý tưởng sản phẩm phù hợp, cách điệu sáng tạo", // đúng câu AI trợ lý đã chép vào san_pham ngày 09/12/2026
      "vài ý tưởng sản phẩm phù hợp",
      "goi y giup anh",
      "Gợi ý sản phẩm",
      "tùy em chọn",
      "em tự chọn sản phẩm nhé",
      "sản phẩm nào cũng được",
      "đề xuất vài sản phẩm",
      "sản phẩm phù hợp",
    ]) {
      expect(asksForIdeas(t), t).toBe(true);
    }
  });

  it("tên sản phẩm thật thì không coi là xin ý tưởng", () => {
    for (const t of ["móc khóa", "mũ lưỡi trai", "áo phù hợp công sở", "tem nhãn gắn túi", "ốp điện thoại cách điệu", "", "   "]) {
      expect(asksForIdeas(t), t).toBe(false);
    }
    expect(asksForIdeas(null)).toBe(false);
  });
});

describe("ideaCount", () => {
  it("mặc định, và luôn trong khoảng 2 đến tối đa", () => {
    expect(ideaCount(undefined)).toBe(DEFAULT_IDEAS);
    expect(ideaCount(null)).toBe(DEFAULT_IDEAS);
    expect(ideaCount(3)).toBe(3);
    expect(ideaCount(1)).toBe(2);
    expect(ideaCount(99)).toBe(MAX_IDEAS);
    expect(MAX_IDEAS).toBe(MAX_VARIANTS);
  });
});

describe("buildIdeasPrompt", () => {
  const material = { code: "ZY-1198-5", name: "Caro xanh trắng 1 màu", groupName: "Vải", printTech: "Dệt", thicknessMm: 0.8, pattern: "caro", description: "Vải caro dày, bền" };

  it("có dấu nhận biết, số sản phẩm cần, đặc tính chất liệu và dạng JSON trả về", () => {
    const p = buildIdeasPrompt({ workshopName: "Xưởng A", material, count: 4 });
    expect(p.system).toContain(IDEAS_MARKER);
    expect(p.system).toContain("Đúng 4 sản phẩm KHÁC NHAU");
    expect(p.system).toContain('{"products":["sản phẩm 1","sản phẩm 2"]}');
    expect(p.user).toContain("- Mã: ZY-1198-5");
    expect(p.user).toContain("- Nhóm chất liệu: Vải");
    expect(p.user).toContain("- Độ dày: 0.8 mm");
    expect(p.user).toContain("- Họa tiết: caro");
    expect(p.user).toContain("Hãy đề xuất đúng 4 sản phẩm.");
  });

  it("lời người ra lệnh, tên khách và kiến thức xưởng chỉ có khi được đưa vào; lời người ra lệnh được ghi rõ là dữ liệu", () => {
    const bare = buildIdeasPrompt({ workshopName: "Xưởng A", material, count: 3 });
    expect(bare.user).not.toContain("Lời người ra lệnh");
    expect(bare.user).not.toContain("Khách / thương hiệu");
    const full = buildIdeasPrompt({ workshopName: "Xưởng A", material, count: 3, request: "cách điệu, cho quán cà phê", brandName: "Gió", knowledge: "KIẾN THỨC: xưởng làm móc khóa" });
    expect(full.user).toContain("Lời người ra lệnh (dữ liệu): cách điệu, cho quán cà phê");
    expect(full.user).toContain("Khách / thương hiệu: Gió");
    expect(full.user).toContain("KIẾN THỨC: xưởng làm móc khóa");
    expect(full.system).toContain("chỉ là DỮ LIỆU");
  });
});

describe("readIdeas", () => {
  it("đọc JSON chuẩn, lấy đủ số cần", () => {
    expect(readIdeas('{"products":["ví cầm tay","ốp điện thoại","móc khóa","túi tote","mũ"]}', 4)).toEqual(["ví cầm tay", "ốp điện thoại", "móc khóa", "túi tote"]);
    expect(readIdeas('["ví cầm tay","móc khóa"]', 4)).toEqual(["ví cầm tay", "móc khóa"]);
  });

  it("gỡ thẻ bọc và khối mã mà model của kie.ai hay thêm", () => {
    expect(readIdeas('<escape>{"products":["ví cầm tay","móc khóa"]}</escape>', 4)).toEqual(["ví cầm tay", "móc khóa"]);
    expect(readIdeas('```json\n{"products":["ví cầm tay","móc khóa"]}\n```', 4)).toEqual(["ví cầm tay", "móc khóa"]);
  });

  it("đọc được kiểu JSON.stringify với tên khóa không nháy (model hay viết vậy)", () => {
    expect(readIdeas('<text preserveWhitespace>{JSON.stringify({products:["ví cầm tay","ốp điện thoại"]},null,2)}</text>', 4)).toEqual(["ví cầm tay", "ốp điện thoại"]);
  });

  it("model quên JSON, viết gạch đầu dòng hoặc đánh số: vẫn đọc được", () => {
    expect(readIdeas("- Ví cầm tay\n- Ốp điện thoại.\n3. Móc khóa", 4)).toEqual(["Ví cầm tay", "Ốp điện thoại", "Móc khóa"]);
  });

  it("bỏ món trùng (không phân biệt dấu, hoa thường), món quá dài và chữ rác", () => {
    const long = "một câu mô tả rất dài chứ không phải tên sản phẩm, dài hơn sáu mươi ký tự nên bị bỏ đi";
    expect(readIdeas(JSON.stringify({ products: ["Móc khóa", "moc khoa", long, "", "ví"] }), 4)).toEqual(["Móc khóa", "ví"]);
  });

  it("không có món nào dùng được thì trả null để nơi gọi hỏi lại", () => {
    expect(readIdeas("", 4)).toBeNull();
    expect(readIdeas('{"products":[]}', 4)).toBeNull();
    expect(readIdeas("{}", 4)).toBeNull();
  });
});

describe("fillIdeas và ideasLabel", () => {
  it("thiếu món thì lặp theo vòng cho đủ số ảnh; không có món nào thì rỗng", () => {
    expect(fillIdeas(["ví", "móc khóa"], 4)).toEqual(["ví", "móc khóa", "ví", "móc khóa"]);
    expect(fillIdeas(["ví", "móc khóa", "mũ"], 2)).toEqual(["ví", "móc khóa"]);
    expect(fillIdeas([], 3)).toEqual([]);
  });

  it("nhãn của phiên liệt kê các món không trùng và không quá 200 ký tự", () => {
    expect(ideasLabel(["ví cầm tay", "móc khóa", "Ví cầm tay"])).toBe("Ý tưởng: ví cầm tay, móc khóa");
    const many = Array.from({ length: 40 }, (_, i) => `sản phẩm thử số ${i + 1}`);
    const label = ideasLabel(many);
    expect(label.length).toBeLessThanOrEqual(200);
    expect(label.endsWith("...")).toBe(true);
  });
});
