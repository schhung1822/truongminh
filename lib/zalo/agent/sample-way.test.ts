import { describe, expect, it } from "vitest";
import { parseSampleWay, SAMPLE_WAY_MARKER, sampleWayPrompt } from "./sample-way";

describe("ảnh mẫu khách gửi khoe phần bên trong hay tấm nền (D219)", () => {
  it("lời hỏi có dấu nhận biết, nói rõ số ảnh", () => {
    expect(sampleWayPrompt(2).system).toContain(SAMPLE_WAY_MARKER);
    expect(sampleWayPrompt(2).system).toContain("2 ảnh mẫu");
  });

  it.each([
    ["TRONG", "inside"],
    ["<escape>TRONG</escape>", "inside"],
    ["Tấm", "plate"],
    ["TAM.", "plate"],
    ["KHONGRO", null],
    ["Không rõ", null],
    ["TRONG hoặc TAM", null],
    ["", null],
    ["Em xin lỗi", null],
  ])("đọc %j thành %s", (raw, way) => expect(parseSampleWay(raw)).toBe(way));
});
