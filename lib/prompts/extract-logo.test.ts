import { describe, expect, it } from "vitest";
import { EXTRACT_DESCRIBE_MAX, EXTRACT_IGNORE_MAX, renderExtractLogoPrompt } from "./extract-logo";

const base = { describe: "Chữ viết tay Sey.Active một dòng", ignore: "tấm nhựa trong hình thang, bìa sổ có chữ BUSINESS", badge: false };

describe("lời dặn tách logo khỏi ảnh chụp (D202)", () => {
  it("nêu logo cần lấy và những thứ phải bỏ đúng như bước phân tích đã viết", () => {
    const p = renderExtractLogoPrompt(base);
    expect(p).toContain('"Chữ viết tay Sey.Active một dòng"');
    expect(p).toContain("NOT part of this logo, never draw any of it: tấm nhựa trong hình thang, bìa sổ có chữ BUSINESS.");
  });

  it("logo chỉ là chữ / hình: cấm vẽ tấm mang, viền, khung quanh logo (miếng nhựa cắt thừa)", () => {
    const p = renderExtractLogoPrompt(base);
    expect(p).toContain("THIS LOGO IS ONLY A SYMBOL AND / OR LETTERING");
    expect(p).toContain("a leftover piece of plastic or vinyl cut loosely around it");
    expect(p).toContain("there is no outline, panel or leftover carrier shape around the logo");
    expect(p).not.toContain("THIS LOGO IS A LABEL / BADGE");
  });

  it("logo dạng nhãn: giữ hình dáng và đường viền của nhãn, bỏ chất liệu của nó", () => {
    const p = renderExtractLogoPrompt({ ...base, badge: true });
    expect(p).toContain("THIS LOGO IS A LABEL / BADGE");
    expect(p).toContain("What the panel is MADE of (carbon weave, leather grain, fabric, metal, rubber) is not part of the logo");
    expect(p).toContain("the badge outline has the same shape as in the photo and no material texture");
    expect(p).not.toContain("THIS LOGO IS ONLY A SYMBOL");
  });

  it("luôn dặn: chép đúng thiết kế và tỉ lệ, bỏ mọi thứ vật lý, logo trắng thì vẽ đen, nền trắng trơn", () => {
    for (const badge of [true, false]) {
      const p = renderExtractLogoPrompt({ ...base, badge });
      expect(p).toContain("COPY THE DESIGN EXACTLY");
      expect(p).toContain("not stretched wider or taller than in the photo");
      expect(p).toContain("Do not invent text that is not legible in the photo");
      expect(p).toContain("REMOVE EVERYTHING PHYSICAL");
      expect(p).toContain("draw it in solid black instead");
      expect(p).toContain("pure white (#FFFFFF)");
    }
  });

  it("không có gì phải bỏ thì không có dòng đó; lời tả trống thì vẫn có câu chỉ logo chính", () => {
    const p = renderExtractLogoPrompt({ describe: "  ", ignore: null, badge: false });
    expect(p).toContain('"the main logo in the photo"');
    expect(p).not.toContain("NOT part of this logo");
  });

  it("chữ do AI viết không phá được khuôn lời dặn: bỏ dấu nháy kép, gộp xuống dòng, cắt đúng độ dài", () => {
    const p = renderExtractLogoPrompt({ describe: `chữ "SEY"\n\ndòng hai ${"x".repeat(2000)}`, ignore: "y".repeat(2000), badge: false });
    const line = p.split("\n").find((l) => l.startsWith('"chữ SEY'))!;
    expect(line).toBeTruthy();
    expect(line.length).toBeLessThanOrEqual(EXTRACT_DESCRIBE_MAX + 2);
    expect(p).toContain(`${"y".repeat(EXTRACT_IGNORE_MAX)}.`);
    expect(p).not.toContain("y".repeat(EXTRACT_IGNORE_MAX + 1));
  });

  it("lời dặn dài nhất vẫn gọn (model ảnh nhận tối đa vài nghìn ký tự)", () => {
    const longest = renderExtractLogoPrompt({ describe: "a".repeat(5000), ignore: "b".repeat(5000), badge: true });
    expect(longest.length).toBeLessThan(5000);
  });
});
