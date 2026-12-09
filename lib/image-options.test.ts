import { describe, expect, it } from "vitest";
import { ASPECT_RATIOS, nearestAspect } from "./image-options";

describe("nearestAspect", () => {
  it("ảnh đúng tỉ lệ thì trả đúng tỉ lệ đó", () => {
    expect(nearestAspect(1000, 1000)).toBe("1:1");
    expect(nearestAspect(1600, 900)).toBe("16:9");
    expect(nearestAspect(900, 1600)).toBe("9:16");
    expect(nearestAspect(800, 1200)).toBe("2:3");
    expect(nearestAspect(1200, 900)).toBe("4:3");
  });

  it("ảnh lệch tỉ lệ thì lấy khung gần nhất, ảnh dọc và ảnh ngang đối xứng nhau", () => {
    expect(nearestAspect(1080, 1350)).toBe("3:4"); // 4:5 của Instagram
    expect(nearestAspect(1350, 1080)).toBe("4:3");
    expect(nearestAspect(3000, 1000)).toBe("16:9"); // rất dẹt: khung ngang nhất đang có
    expect(nearestAspect(1000, 4000)).toBe("9:16");
    expect(nearestAspect(1050, 1000)).toBe("1:1");
  });

  it("kích thước không hợp lệ thì dùng giá trị dự phòng", () => {
    expect(nearestAspect(0, 0)).toBe("1:1");
    expect(nearestAspect(0, 100, "3:2")).toBe("3:2");
    expect(nearestAspect(Number.NaN, 100)).toBe("1:1");
  });

  it("luôn trả về một tỉ lệ hệ thống đang hỗ trợ", () => {
    for (const [w, h] of [[123, 457], [999, 1001], [640, 480], [2048, 1365]]) expect(ASPECT_RATIOS).toContain(nearestAspect(w, h));
  });
});
