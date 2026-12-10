import { describe, expect, it } from "vitest";
import { imageWhen, isStaleImage, LOST_IMAGE_NOW, lostImageText, sentAtText } from "./image-note";

// 11:41 ngày 10/12/2026 giờ Việt Nam
const now = new Date("2026-12-10T04:41:00Z");
const at = (iso: string) => new Date(iso);

describe("sentAtText", () => {
  it("hôm nay chỉ nói giờ, hôm qua nói thêm, xa hơn nói ngày", () => {
    expect(sentAtText(at("2026-12-10T04:03:00Z"), now)).toBe("gửi lúc 11:03");
    expect(sentAtText(at("2026-12-09T09:48:00Z"), now)).toBe("gửi lúc 16:48 hôm qua");
    expect(sentAtText(at("2026-12-07T02:00:00Z"), now)).toBe("gửi lúc 09:00 ngày 07/12");
  });
  it("tính ngày theo giờ Việt Nam, không theo giờ quốc tế", () => {
    // 00:30 ngày 10/12 giờ Việt Nam là 17:30 ngày 09/12 giờ quốc tế
    expect(sentAtText(at("2026-12-09T17:30:00Z"), now)).toBe("gửi lúc 00:30");
  });
});

describe("imageWhen", () => {
  it("ảnh trong 10 phút là vừa gửi, cũ hơn thì nói giờ", () => {
    expect(imageWhen(at("2026-12-10T04:40:00Z"), now)).toBe("vừa gửi");
    expect(isStaleImage(at("2026-12-10T04:40:00Z"), now)).toBe(false);
    // đúng trường hợp đã xảy ra: tấm ảnh từ 16:48 hôm trước
    expect(imageWhen(at("2026-12-09T09:48:00Z"), now)).toBe("gửi lúc 16:48 hôm qua");
    expect(isStaleImage(at("2026-12-09T09:48:00Z"), now)).toBe(true);
  });
  it("không biết giờ gửi thì coi như vừa gửi", () => {
    expect(imageWhen(undefined, now)).toBe("vừa gửi");
  });
});

describe("câu báo ảnh tải hỏng", () => {
  it("nói rõ chưa làm gì, không lấy ảnh cũ, và cách gửi lại", () => {
    expect(LOST_IMAGE_NOW).toContain("KHÔNG tải được");
    expect(LOST_IMAGE_NOW).toContain("khỏi lấy nhầm ảnh cũ");
    expect(LOST_IMAGE_NOW).toContain("tắt chế độ HD");
    const later = lostImageText(at("2026-12-10T04:40:00Z"), now);
    expect(later).toContain("gửi lúc 11:40");
    expect(later).toContain("không lấy ảnh cũ hơn");
  });
});
