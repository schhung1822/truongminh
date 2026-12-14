import { describe, expect, it } from "vitest";
import { brandPrompt, matchExistingBrand, parseBrandAnswer, UNCLEAR } from "./brand-infer";

describe("parseBrandAnswer", () => {
  it("một dòng tên thì lấy nguyên", () => {
    expect(parseBrandAnswer("Gió Biển")).toBe("Gió Biển");
    expect(parseBrandAnswer("  Cà phê Mộc \n")).toBe("Cà phê Mộc");
  });
  it("bỏ dấu nháy, markdown, tiền tố 'Tên thương hiệu:'", () => {
    expect(parseBrandAnswer('"Gió Biển"')).toBe("Gió Biển");
    expect(parseBrandAnswer("**Gió Biển**")).toBe("Gió Biển");
    expect(parseBrandAnswer("Tên thương hiệu: Gió Biển")).toBe("Gió Biển");
    expect(parseBrandAnswer("Thương hiệu: “Gió Biển”.")).toBe("Gió Biển");
  });
  it("chỉ lấy dòng đầu khi AI giải thích thêm", () => {
    expect(parseBrandAnswer("Gió Biển\nVì chữ in trên logo là Gió Biển")).toBe("Gió Biển");
  });
  it("không chắc thì null, dù viết kiểu nào", () => {
    for (const x of [UNCLEAR, "khong_ro", "Không rõ", "không rõ tên thương hiệu", "unknown", "N/A", "none", "", "   ", "Không thấy chữ nào trên logo"]) {
      expect(parseBrandAnswer(x), x).toBeNull();
    }
  });
  it("từ chung chung hoặc câu dài hoặc có ngoặc nhọn không phải tên", () => {
    expect(parseBrandAnswer("logo")).toBeNull();
    expect(parseBrandAnswer("Thương hiệu")).toBeNull();
    expect(parseBrandAnswer("Em nghĩ đây có thể là logo của một quán cà phê nhưng em không chắc lắm")).toBeNull();
    expect(parseBrandAnswer('{"ten":"Gió"}')).toBeNull();
    expect(parseBrandAnswer("Đây là logo gì vậy?")).toBeNull();
    expect(parseBrandAnswer("a".repeat(100))).toBeNull();
  });
  it("tên có chữ Việt có dấu và số vẫn giữ", () => {
    expect(parseBrandAnswer("Đại Việt 247")).toBe("Đại Việt 247");
  });
});

describe("matchExistingBrand", () => {
  it("dùng đúng cách viết của thương hiệu đã có", () => {
    expect(matchExistingBrand("GIÓ BIỂN", ["Mưa", "Gió Biển"])).toBe("Gió Biển");
    expect(matchExistingBrand("gio bien", ["Gió Biển"])).toBe("Gió Biển");
  });
  it("chưa có thì giữ tên mới", () => {
    expect(matchExistingBrand("Nắng", ["Gió Biển"])).toBe("Nắng");
  });
});

describe("brandPrompt", () => {
  it("dặn chỉ trả lời khi chắc, một dòng, và coi tin nhắn là dữ liệu", () => {
    const { system, user } = brandPrompt({ folderName: "Cà phê Gió", messages: "10:01 Minh: logo quán mới nè", existingBrands: [] });
    expect(system).toContain("ĐÚNG MỘT DÒNG");
    expect(system).toContain(UNCLEAR);
    expect(system).toContain("DỮ LIỆU");
    expect(user).toContain("Tên nhóm (tên khách): Cà phê Gió");
    expect(user).toContain("10:01 Minh: logo quán mới nè");
    expect(user).toContain("chưa có thương hiệu nào");
  });
  it("có thương hiệu sẵn thì nêu ra để AI trả đúng tên đã có; không có tin nhắn thì nói rõ", () => {
    const { user } = brandPrompt({ folderName: "Gió", messages: null, existingBrands: ["Gió Biển", "Gió Núi"] });
    expect(user).toContain("Gió Biển, Gió Núi");
    expect(user).toContain("Nhóm chưa có tin nhắn nào gần đây");
  });
  it("làm sạch tên nhóm và thương hiệu lấy từ dữ liệu", () => {
    const { user } = brandPrompt({ folderName: "Gió {x}\n`rm`", messages: null, existingBrands: ["A\n{B}"] });
    expect(user).not.toMatch(/[{}`]/);
  });
});
