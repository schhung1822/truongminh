import { describe, expect, it } from "vitest";
import { boxOfZone, cleanBox, parsePlacement, placementFromText, placementLabel, placementWords, zoneOfBox } from "./placement";

describe("cleanBox", () => {
  it("nhận khung hợp lệ, kẹp vào 0..1 và làm tròn", () => {
    expect(cleanBox([0.1, 0.2, 0.5, 0.6])).toEqual([0.1, 0.2, 0.5, 0.6]);
    expect(cleanBox([-0.2, 0.123456, 1.4, 0.9])).toEqual([0, 0.1235, 1, 0.9]);
    expect(cleanBox(["0.1", "0.1", "0.3", "0.3"])).toEqual([0.1, 0.1, 0.3, 0.3]);
  });

  it("khung lộn ngược, quá bé hoặc sai dạng thì null", () => {
    expect(cleanBox([0.5, 0.2, 0.1, 0.6])).toBeNull();
    expect(cleanBox([0.1, 0.1, 0.11, 0.5])).toBeNull();
    expect(cleanBox([0.1, 0.1, 0.5])).toBeNull();
    expect(cleanBox("x")).toBeNull();
    expect(cleanBox([0.1, NaN, 0.5, 0.5])).toBeNull();
  });
});

describe("parsePlacement", () => {
  it("đọc khung, vùng, cỡ; bỏ giá trị lạ", () => {
    expect(parsePlacement({ box: [0.1, 0.1, 0.3, 0.3], zone: "tl", size: "s" })).toEqual({ box: [0.1, 0.1, 0.3, 0.3], zone: "tl", size: "s" });
    expect(parsePlacement({ zone: "xx", size: "m" })).toEqual({ size: "m" });
    expect(parsePlacement({ box: [1, 1, 0, 0] })).toBeUndefined();
    expect(parsePlacement(null)).toBeUndefined();
    expect(parsePlacement([])).toBeUndefined();
    expect(parsePlacement({})).toBeUndefined();
  });
});

describe("zoneOfBox / boxOfZone", () => {
  it("tâm khung rơi vào đúng vùng", () => {
    expect(zoneOfBox([0.05, 0.05, 0.2, 0.2])).toBe("tl");
    expect(zoneOfBox([0.4, 0.4, 0.6, 0.6])).toBe("mc");
    expect(zoneOfBox([0.7, 0.8, 0.95, 0.95])).toBe("br");
    expect(zoneOfBox([0.4, 0.05, 0.6, 0.2])).toBe("tc");
  });

  it("khung gợi ý của vùng nằm đúng vùng đó và to dần theo cỡ", () => {
    for (const zone of ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"] as const) {
      expect(zoneOfBox(boxOfZone(zone, "s"))).toBe(zone);
    }
    const s = boxOfZone("mc", "s");
    const l = boxOfZone("mc", "l");
    expect(l[2] - l[0]).toBeGreaterThan(s[2] - s[0]);
  });
});

describe("placementWords", () => {
  it("không có vị trí thì rỗng", () => {
    expect(placementWords(undefined, false)).toBe("");
  });

  it("có khung và ảnh đã vẽ khung đỏ: dặn đặt vào khung, nói rõ khung không được hiện ra", () => {
    const p = placementWords({ box: [0.1, 0.2, 0.3, 0.4] }, true);
    expect(p).toContain("A RED DASHED RECTANGLE has been drawn on image 2");
    expect(p).toContain("the upper-left area of the photo, centred about 20% from the left edge and 30% from the top edge");
    expect(p).toContain("covering about 20% of the image width and 20% of its height");
    expect(p).toContain("must NOT appear in the result");
  });

  it("có khung nhưng không vẽ được khung lên ảnh: chỉ tả vị trí bằng lời", () => {
    const p = placementWords({ box: [0.6, 0.6, 0.9, 0.9] }, false);
    expect(p).toMatch(/^Place the piece in the lower-right area of the photo/);
    expect(p).not.toContain("RED DASHED");
  });

  it("vùng và cỡ: nói theo vùng của sản phẩm trong ảnh và cỡ so với bề ngang sản phẩm", () => {
    const p = placementWords({ zone: "tr", size: "xs" }, false);
    expect(p).toContain("Place the piece in the upper-right area of the product as it appears in the photo");
    expect(p).toContain("Size of the piece: very small");
    expect(placementWords({ size: "l" }, false)).toMatch(/^Size of the piece: large/);
  });
});

describe("placementLabel", () => {
  it("tên ngắn cho nhãn và câu của bot", () => {
    expect(placementLabel(undefined)).toBe("");
    expect(placementLabel({ box: [0, 0, 0.5, 0.5], zone: "tl" })).toBe("khung đã vẽ");
    expect(placementLabel({ zone: "bl", size: "s" })).toBe("dưới trái, nhỏ");
    expect(placementLabel({ size: "m" })).toBe("vừa");
  });
});

describe("placementFromText", () => {
  it("đọc vùng trong ảnh từ lời nói tiếng Việt", () => {
    expect(placementFromText("góc trên bên trái")).toEqual({ zone: "tl" });
    expect(placementFromText("Góc dưới phải, nhỏ thôi")).toEqual({ zone: "br", size: "s" });
    expect(placementFromText("chính giữa")).toEqual({ zone: "mc" });
    expect(placementFromText("phía trên")).toEqual({ zone: "tc" });
    expect(placementFromText("bên phải")).toEqual({ zone: "mr" });
    expect(placementFromText("to")).toEqual({ size: "l" });
  });

  it("bộ phận sản phẩm (ngực trái, tay áo) không đổi thành vùng ảnh", () => {
    expect(placementFromText("ngực trái")).toBeUndefined();
    expect(placementFromText("tay áo phải, nhỏ")).toEqual({ size: "s" });
    expect(placementFromText("")).toBeUndefined();
    expect(placementFromText("gắn như mẫu")).toBeUndefined();
  });
});
