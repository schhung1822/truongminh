import { describe, expect, it } from "vitest";
import { SELECTABLE_KIE_MODELS, kieModel, supportedResolutions } from "./kie-models";

describe("danh mục model kie.ai", () => {
  it("ô chọn model có cả GPT Image 2.5 Sunburst (mặc định) lẫn Nano Banana 3", () => {
    const ids = SELECTABLE_KIE_MODELS.map((m) => m.id);
    expect(ids).toContain("gpt-image-2-5-sunburst-image-to-image");
    expect(ids).toContain("nano-banana-3");
  });

  it("Nano Banana 3: ảnh tham chiếu qua image_input, 1K/2K/4K, 4/6/9 credit, tối đa 14 ảnh", () => {
    const m = kieModel("nano-banana-3")!;
    expect(m.refField).toBe("image_input");
    expect(m.sizeField).toBe("resolution");
    expect(m.maxRefImages).toBe(14);
    expect(m.maxPromptChars).toBe(20_000);
    expect(m.sizes.map((s) => [s.resolution, s.value, s.credits])).toEqual([
      ["1K", "1K", 4],
      ["2K", "2K", 6],
      ["4K", "4K", 9],
    ]);
    expect(supportedResolutions("nano-banana-3")).toEqual(["1K", "2K", "4K"]);
  });
});
