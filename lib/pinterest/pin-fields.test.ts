import { describe, expect, it } from "vitest";
import { fitText, PIN_ALT_MAX, PIN_TITLE_MAX, PIN_URL_MAX, pinTextFields, urlFits } from "./pin-fields";

describe("fitText", () => {
  it("giữ nguyên chuỗi vừa cột", () => {
    expect(fitText("Logo trà sữa", PIN_TITLE_MAX)).toBe("Logo trà sữa");
  });

  it("cắt tiêu đề quá dài còn đúng giới hạn (lỗi 'value too long for the column: title')", () => {
    const out = fitText("a".repeat(350), PIN_TITLE_MAX);
    expect(out).toHaveLength(PIN_TITLE_MAX);
  });

  it("đếm theo ký tự, không chẻ đôi emoji", () => {
    // mỗi emoji là 2 đơn vị UTF-16 nhưng chỉ là 1 ký tự với MySQL
    const out = fitText("😀".repeat(300), PIN_TITLE_MAX)!;
    expect(Array.from(out)).toHaveLength(PIN_TITLE_MAX);
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/); // không có nửa cặp thay thế mồ côi
  });

  it("chuỗi toàn emoji vừa số ký tự thì giữ nguyên dù dài hơn theo UTF-16", () => {
    const text = "😀".repeat(150); // 300 đơn vị UTF-16, 150 ký tự
    expect(fitText(text, PIN_TITLE_MAX)).toBe(text);
  });

  it("rỗng, khoảng trắng hoặc không phải chữ thì thành null", () => {
    expect(fitText("", PIN_TITLE_MAX)).toBeNull();
    expect(fitText("   \n", PIN_TITLE_MAX)).toBeNull();
    expect(fitText(null, PIN_TITLE_MAX)).toBeNull();
    expect(fitText(undefined, PIN_TITLE_MAX)).toBeNull();
  });

  it("bỏ khoảng trắng thừa ở hai đầu, kể cả chỗ cắt", () => {
    expect(fitText("  abc  ", 10)).toBe("abc");
    expect(fitText("abc def", 4)).toBe("abc");
  });
});

describe("pinTextFields", () => {
  it("cắt tiêu đề và mô tả ảnh, để nguyên mô tả dài", () => {
    const out = pinTextFields({ title: "t".repeat(900), description: "d".repeat(5000), alt_text: "a".repeat(900) });
    expect(out.title).toHaveLength(PIN_TITLE_MAX);
    expect(out.altText).toHaveLength(PIN_ALT_MAX);
    expect(out.description).toHaveLength(5000); // cột Text
  });

  it("thiếu trường thì null", () => {
    expect(pinTextFields({})).toEqual({ title: null, description: null, altText: null });
    expect(pinTextFields({ title: null, description: "  ", alt_text: null })).toEqual({ title: null, description: null, altText: null });
  });
});

describe("urlFits", () => {
  it("chỉ nhận địa chỉ ảnh vừa cột", () => {
    expect(urlFits("https://i.pinimg.com/1200x/aa/bb/cc.jpg")).toBe(true);
    expect(urlFits("https://x.test/" + "a".repeat(PIN_URL_MAX))).toBe(false);
  });
});
