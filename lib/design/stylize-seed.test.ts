import { describe, expect, it } from "vitest";
import { buildLearnStyleMessages, readLearnedStyle } from "./stylize-learn";
import { isSeedStyle, missingSeedStyles, SEED_PREFIX, SEED_STYLES, seedKey } from "./stylize-seed";

describe("gu cách điệu dựng sẵn (D178)", () => {
  it("có ít nhất 20 gu, mã và tên không trùng", () => {
    expect(SEED_STYLES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(SEED_STYLES.map((s) => s.id)).size).toBe(SEED_STYLES.length);
    expect(new Set(SEED_STYLES.map((s) => s.name)).size).toBe(SEED_STYLES.length);
    for (const s of SEED_STYLES) expect(s.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("đúng giới hạn của gu học từ ảnh (tên 2-60, mô tả tới 300, công thức 40-700 ký tự, một dòng, không ký tự phá lời dặn)", () => {
    for (const s of SEED_STYLES) {
      expect(s.name.length, s.id).toBeGreaterThanOrEqual(2);
      expect(s.name.length, s.id).toBeLessThanOrEqual(60);
      expect(s.description.length, s.id).toBeGreaterThan(10);
      expect(s.description.length, s.id).toBeLessThanOrEqual(300);
      expect(s.recipe.length, s.id).toBeGreaterThanOrEqual(40);
      expect(s.recipe.length, s.id).toBeLessThanOrEqual(700);
      expect(s.recipe, s.id).not.toMatch(/[{}<>`\n]/);
    }
  });

  it("công thức đọc lại được như một gu học từ ảnh (cùng bộ đọc câu trả lời của AI)", () => {
    for (const s of SEED_STYLES) {
      const r = readLearnedStyle(JSON.stringify({ usable: true, name: s.name, desc: s.description, recipe: s.recipe, cut: s.forCut, fine: s.fine }));
      expect(r, s.id).toEqual({ usable: true, name: s.name, description: s.description, recipe: s.recipe, forCut: s.forCut, fine: s.fine });
    }
  });

  it("công thức gọi nhãn của khách là \"the logo\" và không nhắc màu, chất liệu, chữ hay thương hiệu", () => {
    for (const s of SEED_STYLES) {
      expect(s.recipe.toLowerCase(), s.id).toContain("the logo");
      expect(s.recipe, s.id).not.toMatch(/colou?r|gold|silver|black|white|grey|gray|\bred\b|blue|green|yellow|leather|metal|denim|jean|fabric|cotton|rubber|silicone|embroider|woven thread/i);
      expect(s.recipe, s.id).not.toMatch(/\btext\b|lettering|wording|slogan|caption|brand/i);
      // công thức chỉ tả hình: cách tạo nét (khắc hay cắt) do lời dặn của từng kiểu hàng quyết định
      expect(s.recipe, s.id).not.toMatch(/engrav|laser|\bcut (out|through)\b|\bcutting\b/i);
    }
  });

  it("không dùng hiệu ứng đồ họa mà chế độ làm theo gu cấm (vệt tốc độ, bóng đổ, tia tỏa, bóng nổi khối)", () => {
    for (const s of SEED_STYLES) {
      expect(s.recipe, s.id).not.toMatch(/shadow|speed|rays?\b|sunburst|gradient|3d|emboss|bevel|glow|streak/i);
    }
  });

  it("đủ cả hai loại: có gu làm được bằng hàng cắt và gu chỉ hàng khắc", () => {
    expect(SEED_STYLES.filter((s) => s.forCut).length).toBeGreaterThanOrEqual(10);
    expect(SEED_STYLES.filter((s) => !s.forCut).length).toBeGreaterThanOrEqual(8);
    // gu nét mảnh không chiếm đa số: bề mặt sần, rối chỉ còn lại gu nét mảnh nếu xưởng chỉ có gu này
    expect(SEED_STYLES.filter((s) => !s.fine).length).toBeGreaterThan(SEED_STYLES.length / 2);
  });

  it("gu làm được bằng hàng cắt không dựa vào đường viền kín hay đường chia hết chiều cao (cắt ra sẽ rời cả mảnh)", () => {
    for (const s of SEED_STYLES.filter((x) => x.forCut)) {
      expect(s.recipe, s.id).not.toMatch(/border line|bold (ring|line)|follows the outline|runs the full height|divided by|thin ring/i);
    }
  });

  it("khóa dòng gu dựng sẵn nhận ra được và không lẫn với địa chỉ ảnh Pinterest", () => {
    expect(seedKey("mac-jean")).toBe(`${SEED_PREFIX}mac-jean`);
    expect(isSeedStyle(seedKey("mac-jean"))).toBe(true);
    expect(isSeedStyle("https://i.pinimg.com/736x/ab/cd.jpg")).toBe(false);
    expect(isSeedStyle("")).toBe(false);
  });

  it("chỉ thêm gu còn thiếu: đã có dòng nào (kể cả dòng đã bị bỏ) thì không thêm lại", () => {
    expect(missingSeedStyles([])).toHaveLength(SEED_STYLES.length);
    const have = [seedKey(SEED_STYLES[0].id), seedKey(SEED_STYLES[3].id), "https://i.pinimg.com/x.jpg"];
    const left = missingSeedStyles(have);
    expect(left).toHaveLength(SEED_STYLES.length - 2);
    expect(left.map((s) => s.id)).not.toContain(SEED_STYLES[0].id);
    expect(missingSeedStyles(SEED_STYLES.map((s) => seedKey(s.id)))).toEqual([]);
  });

  it("lời nhờ học gu và công thức dựng sẵn cùng một khuôn (công thức tiếng Anh, tối đa 700)", () => {
    const { system } = buildLearnStyleMessages("Xưởng A");
    expect(system).toContain("at most 600 characters");
    for (const s of SEED_STYLES) expect(s.recipe.length).toBeLessThanOrEqual(700);
  });
});
