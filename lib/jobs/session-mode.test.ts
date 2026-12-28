import { describe, expect, it } from "vitest";
import { isDirectDesign, readAiState, readPinIds, standaloneDesignLabel } from "./ai-state";
import { ON_PRODUCT_LABEL, readSessionMode, REF_LOGO_LABEL, sessionModeLabel } from "./session-mode";
import { getStyleRefPinIds, getUsedPinIds } from "./snapshot";

const ref = { refLogo: { samplePath: "mockups/b1/refs/abcdefgh12345678.jpg", colorFrom: "logo", batch: ["s1", "s2"] } };
const product = { onProduct: { productPaths: ["mockups/b1/refs/aaaaaaaaaaaaaaaa.jpg"], pinIds: ["p1", 5, ""] } };

describe("readSessionMode", () => {
  it("đọc phiên logo theo mẫu tham chiếu", () => {
    expect(readSessionMode(ref)).toEqual({ kind: "refLogo", samplePath: "mockups/b1/refs/abcdefgh12345678.jpg", colorFrom: "logo", batch: ["s1", "s2"], logoIds: [] });
  });

  it("phiên ảnh gộp (D192): đọc được danh sách logo vẽ chung", () => {
    const m = readSessionMode({ refLogo: { samplePath: "x.jpg", colorFrom: "sample", batch: ["s1"], logoIds: ["l1", "l2", 3, ""] } });
    expect(m).toMatchObject({ kind: "refLogo", logoIds: ["l1", "l2"] });
  });

  it("màu lạ thì coi là theo mẫu, thiếu danh sách cùng lượt thì rỗng", () => {
    expect(readSessionMode({ refLogo: { samplePath: "x.jpg", colorFrom: "khác" } })).toEqual({ kind: "refLogo", samplePath: "x.jpg", colorFrom: "sample", batch: [], logoIds: [] });
  });

  it("đọc phiên gắn logo lên sản phẩm, bỏ giá trị lạ trong danh sách", () => {
    expect(readSessionMode(product)).toEqual({ kind: "onProduct", productPaths: ["mockups/b1/refs/aaaaaaaaaaaaaaaa.jpg"], pinIds: ["p1"], productImageIds: [], generated: [] });
  });

  it("phiên gắn logo có sản phẩm AI tạo (D194): đọc ảnh sản phẩm dùng lại và các mô tả", () => {
    expect(readSessionMode({ onProduct: { productPaths: [], pinIds: [], productImageIds: ["i1"], generated: ["áo thun trắng", 7] } })).toEqual({
      kind: "onProduct",
      productPaths: [],
      pinIds: [],
      productImageIds: ["i1"],
      generated: ["áo thun trắng"],
    });
  });

  it("đọc phiên cách điệu logo (D154), kể cả khi đi thẳng từ logo", () => {
    expect(readSessionMode({ stylize: { count: 4 } })).toEqual({ kind: "stylize", count: 4 });
    expect(readSessionMode({ stylize: { count: 3 }, direct: true })).toEqual({ kind: "stylize", count: 3 });
    expect(readSessionMode({ stylize: { count: 8, inside: true } })).toEqual({ kind: "stylize", count: 8, inside: true });
    expect(readSessionMode({ stylize: {} })).toEqual({ kind: "stylize", count: 0 });
    expect(sessionModeLabel({ stylize: { count: 4 } })).toBe("Cách điệu logo");
    expect(standaloneDesignLabel({ stylize: { count: 4 }, direct: true })).toBe("Cách điệu logo");
  });

  it("các kiểu phiên khác và dữ liệu lạ thì null", () => {
    for (const raw of [null, undefined, "x", [], {}, { direct: true, pinIds: [] }, { status: "ANALYZING" }, { picks: [] }, { refLogo: {} }, { refLogo: "x" }]) {
      expect(readSessionMode(raw)).toBeNull();
    }
  });
});

describe("tên gọi và các phép đọc cũ", () => {
  it("phiên mới có tên riêng, phiên cũ giữ tên cũ", () => {
    expect(sessionModeLabel(ref)).toBe(REF_LOGO_LABEL);
    expect(sessionModeLabel(product)).toBe(ON_PRODUCT_LABEL);
    expect(sessionModeLabel({ direct: true })).toBeNull();
    expect(standaloneDesignLabel(ref)).toBe(REF_LOGO_LABEL);
    expect(standaloneDesignLabel({ direct: true, pinIds: [] })).toBe("Thiết kế theo chất liệu chỉ định");
    expect(standaloneDesignLabel({ status: "DONE", picks: [], pinIds: ["p"] })).toBe("Thiết kế theo mẫu Pinterest");
  });

  it("phiên mới không bị coi là phiên AI chọn chất liệu hay phiên có mẫu Pinterest làm phong cách", () => {
    for (const raw of [ref, product]) {
      expect(readAiState(raw)).toEqual({ kind: "none" });
      expect(readPinIds(raw)).toEqual([]);
      expect(isDirectDesign(raw)).toBe(false);
    }
  });
});

describe("getUsedPinIds", () => {
  it("gồm pin phong cách và pin làm mẫu sản phẩm, còn getStyleRefPinIds không lấy pin sản phẩm", () => {
    const style = { design: { productType: "a", styleName: "b", note: "", pinterestPinIds: ["s1", "s2"] } };
    const onProduct = { design: { productType: "", styleName: "", note: "", onProduct: { sourceImageId: "i1", pinId: "p9" } } };
    const upload = { design: { productType: "", styleName: "", note: "", onProduct: { sourceImageId: "i1", productPath: "k.jpg" } } };
    expect(getUsedPinIds(style)).toEqual(["s1", "s2"]);
    expect(getUsedPinIds(onProduct)).toEqual(["p9"]);
    expect(getStyleRefPinIds(onProduct)).toEqual([]);
    expect(getUsedPinIds(upload)).toEqual([]);
    expect(getUsedPinIds({})).toEqual([]);
  });
});
