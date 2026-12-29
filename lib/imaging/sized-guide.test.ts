import { describe, expect, it } from "vitest";
import type { Rgb } from "./sample-sheet";
import { colourName, colourZones, guideSize } from "./sized-guide";

/** Ảnh RGB dựng từ một hàm cho màu theo vị trí (0..1). */
function paint(width: number, height: number, at: (x: number, y: number) => [number, number, number]): Rgb {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(at(x / width, y / height), (y * width + x) * 3);
  }
  return { data, width, height } as Rgb;
}

describe("guideSize", () => {
  it("cạnh dài 2752 điểm, đúng tỉ lệ khung, số chẵn", () => {
    expect(guideSize("16:9")).toEqual({ width: 2752, height: 1548 });
    const tall = guideSize("9:16");
    expect(tall.height).toBe(2752);
    expect(tall.width).toBeLessThan(tall.height);
    for (const ratio of ["1:1", "3:2", "4:3", "2:3"]) {
      const { width, height } = guideSize(ratio);
      expect(Math.max(width, height)).toBe(2752);
      expect([width % 2, height % 2]).toEqual([0, 0]);
    }
  });
});

describe("colourName", () => {
  it("màu không sắc gọi theo độ sáng", () => {
    expect([[0, 0, 0], [70, 70, 70], [128, 128, 128], [200, 200, 200], [250, 250, 250]].map(colourName)).toEqual(["black", "dark grey", "grey", "light grey", "white"]);
  });

  it("màu có sắc gọi theo góc màu, thêm sáng tối", () => {
    expect(colourName([220, 30, 30])).toBe("red");
    expect(colourName([30, 60, 200])).toBe("blue");
    expect(colourName([20, 30, 90])).toBe("dark blue");
    expect(colourName([40, 160, 60])).toBe("green");
    expect(colourName([240, 200, 40])).toBe("yellow");
    expect(colourName([90, 60, 20])).toBe("dark brown");
    expect(colourName([250, 190, 200])).toMatch(/^(light|pale) /);
  });
});

describe("colourZones", () => {
  it("đọc màu theo chiều màu đổi nhiều hơn, đúng thứ tự", () => {
    const down = colourZones(paint(40, 80, (_, y) => (y < 0.5 ? [220, 30, 30] : [30, 60, 200])));
    expect(down).toEqual({ axis: "from top to bottom", names: ["red", "blue"] });
    const across = colourZones(paint(80, 40, (x) => (x < 0.25 ? [40, 160, 60] : x < 0.75 ? [240, 200, 40] : [220, 30, 30])));
    expect(across).toEqual({ axis: "from left to right", names: ["green", "yellow", "red"] });
  });

  it("mẩu một màu chỉ ra một tên", () => {
    expect(colourZones(paint(30, 30, () => [30, 60, 200])).names).toEqual(["blue"]);
  });
});
