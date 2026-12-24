import { beforeEach, describe, expect, it } from "vitest";
import { brandOfCaption, noteSentPhotos, resetSentPhotos, resultCaption, takeSentCaption } from "./sent-photos";

beforeEach(() => resetSentPhotos());

describe("nhãn của ảnh kết quả trợ lý đã gửi (D208)", () => {
  it("viết nhãn có loại kết quả và tên logo, đọc lại được đúng tên", () => {
    const c = resultCaption("catalog chất liệu", "Sey.Active chữ ký");
    expect(c).toBe('ảnh catalog chất liệu của logo "Sey.Active chữ ký"');
    expect(brandOfCaption(c)).toBe("Sey.Active chữ ký");
  });

  it('loại kết quả đã bắt đầu bằng "ảnh" thì không lặp chữ đó', () => {
    expect(resultCaption("ảnh cách điệu logo", "Gió")).toBe('ảnh cách điệu logo của logo "Gió"');
    expect(brandOfCaption(resultCaption("ảnh cách điệu logo", "Gió"))).toBe("Gió");
  });

  it("tên có dấu nháy kép hay xuống dòng không làm hỏng nhãn", () => {
    const c = resultCaption("catalog chất liệu", 'Gió "Coffee"\nHouse');
    expect(c.split("\n")).toHaveLength(1);
    expect(brandOfCaption(c)).toBe("Gió Coffee House");
  });

  it("chữ không phải nhãn thì không đọc ra tên logo", () => {
    expect(brandOfCaption(null)).toBeNull();
    expect(brandOfCaption("")).toBeNull();
    expect(brandOfCaption("Em lấy ảnh này làm logo, đúng không ạ?")).toBeNull();
    // chú thích do chủ tài khoản tự gõ, có chữ na ná: phải khớp cả khuôn
    expect(brandOfCaption('logo "Gió" đẹp quá')).toBeNull();
  });

  it("ghi nhớ nhãn theo mã tin, lấy một lần rồi quên", () => {
    noteSentPhotos(["p:a:1", "p:a:2"], "nhãn A", 1000);
    expect(takeSentCaption("p:a:1", 2000)).toBe("nhãn A");
    expect(takeSentCaption("p:a:1", 2000)).toBeNull();
    expect(takeSentCaption("p:a:2", 2000)).toBe("nhãn A");
    expect(takeSentCaption("p:a:3", 2000)).toBeNull();
  });

  it("nhãn quá 10 phút thì không dùng nữa", () => {
    noteSentPhotos(["p:a:1"], "nhãn A", 0);
    expect(takeSentCaption("p:a:1", 10 * 60_000 + 1)).toBeNull();
  });

  it("ghi lại cùng một mã thì lấy nhãn mới", () => {
    noteSentPhotos(["p:a:1"], "cũ", 0);
    noteSentPhotos(["p:a:1"], "mới", 10);
    expect(takeSentCaption("p:a:1", 20)).toBe("mới");
  });

  it("quá đầy thì bỏ mục cũ nhất, mục mới vẫn còn", () => {
    noteSentPhotos(Array.from({ length: 700 }, (_, i) => `id${i}`), "x", 0);
    expect(takeSentCaption("id0", 1)).toBeNull();
    expect(takeSentCaption("id699", 1)).toBe("x");
  });
});
