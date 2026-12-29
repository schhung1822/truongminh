import { describe, expect, it } from "vitest";
import { sizedCatalogPrompt, type SizedPromptCell } from "./sized";

const plainEngrave: SizedPromptCell = { kind: "ENGRAVE", plain: true, frontColorName: "đen mờ", frontColorFamily: "den", backColorName: "trắng", backColorFamily: "trang", surfaceFinish: "mo" };
const plaidCut: SizedPromptCell = { kind: "CUT", plain: false, frontColorName: "caro đỏ đen", frontColorFamily: "do", surfaceFinish: "vai" };
const rainbow: SizedPromptCell = { kind: "CUT", plain: false, frontColorName: "bảy sắc cầu vồng", frontColorFamily: "da-sac", zones: { axis: "from top to bottom", names: ["blue", "violet", "magenta-pink"] } };
const patternedEngrave: SizedPromptCell = { kind: "ENGRAVE", plain: false, frontColorName: "rằn ri xanh", frontColorFamily: "xanh-la", backColorName: "đen", backColorFamily: "den", surfaceFinish: "vai" };

const size = { w: 3, h: 2 };

describe("sizedCatalogPrompt (D227)", () => {
  it("giữ đúng câu tả lưới mà nhà cung cấp giả đọc, và nói rõ ảnh nào quyết định điều gì", () => {
    const p = sizedCatalogPrompt([plainEngrave, plaidCut, rainbow], { cols: 3, rows: 1 }, size);
    expect(p).toMatch(/a strict grid of 3 columns and 1 rows/);
    expect(p).toContain("Image 1 = the customer's logo artwork");
    expect(p).toContain("Image 2 = the LAYOUT GUIDE");
    // ba chất liệu, mỗi chất liệu một ảnh: ảnh 3 tới 5
    expect(p).toContain("Images 3 to 5 = one photo per material, in cell order (image 3 = cell 1 ... image 5 = cell 3)");
    expect(p).toContain("Cell 1 (row 1, column 1) = image 3: ENGRAVED");
    expect(p).toContain("Cell 3 (row 1, column 3) = image 5: CUT-ONLY");
    expect(p).toContain("exactly 3 cells, one piece in each");
  });

  it("ô có họa tiết không ghi tên màu của xưởng; ô trơn thì có", () => {
    const p = sizedCatalogPrompt([plainEngrave, plaidCut, patternedEngrave], { cols: 3, rows: 1 }, size);
    expect(p).toContain("đen mờ");
    expect(p).toContain("plain, no pattern");
    expect(p).not.toContain("caro đỏ đen");
    expect(p).not.toContain("rằn ri xanh");
    expect(p).toContain("patterned; pattern and colours exactly as image 2 shows them");
    // ô khắc có họa tiết: mặt sau trơn nên vẫn ghi màu mặt sau
    expect(p).toMatch(/Cell 3 .*engraved marks = BACK panel: .*đen/);
    expect(p).toContain("pattern and colours of the face exactly as image 2 shows them");
  });

  it("decal chuyển màu ghi các màu đo trên mẩu cắt theo thứ tự, không ghi tên xưởng đặt", () => {
    const p = sizedCatalogPrompt([rainbow], { cols: 1, rows: 1 }, size);
    expect(p).toContain("colour transition; hues of this piece measured on image 2, from top to bottom: blue, then violet, then magenta-pink; no other hue of the sample sheet appears on the piece");
    expect(p).not.toContain("bảy sắc cầu vồng");
  });

  it("các biến thể của một chất liệu dùng chung một ảnh, số ảnh của ô sau không bị lệch", () => {
    const cells: SizedPromptCell[] = [{ ...plaidCut, variant: "a" }, { ...plaidCut, variant: "b" }, { ...plaidCut, variant: "c" }, plainEngrave];
    const p = sizedCatalogPrompt(cells, { cols: 2, rows: 2 }, size);
    expect(p).toContain("Images 3 to 4 = one photo per material, in cell order (a material that fills several cells has ONE photo");
    expect(p).toContain("Cell 2 (row 1, column 2) = image 3: same material and type as cell 1; a different part of the same sheet, exactly as image 2 shows it");
    expect(p).toContain("Cell 3 (row 2, column 1) = image 3: same material and type as cell 1");
    expect(p).toContain("Cell 4 (row 2, column 2) = image 4: ENGRAVED");
  });

  it("lưới còn ô trống thì dặn để trắng", () => {
    const one = sizedCatalogPrompt([plainEngrave, plaidCut, rainbow, plainEngrave, plaidCut], { cols: 3, rows: 2 }, size);
    expect(one).toContain("Cell 6 stays completely empty (plain white), as in image 2.");
    expect(one).toContain("5 pieces in the first 5 cells, the remaining cells empty and plain white");
    const many = sizedCatalogPrompt([plainEngrave], { cols: 2, rows: 2 }, size);
    expect(many).toContain("Cells 2 to 4 stay completely empty (plain white), as in image 2.");
  });

  it("chỉ tả loại sản phẩm có trên ảnh, và nói miếng chiếm bao nhiêu phần tấm mẫu 5 x 11 cm", () => {
    const cut = sizedCatalogPrompt([plaidCut], { cols: 1, rows: 1 }, { w: 2, h: 2.9 });
    expect(cut).toContain("- CUT-ONLY:");
    expect(cut).not.toContain("- ENGRAVED:");
    expect(cut).toContain("about 40% of the sample sheet's width and 26% of its length");
    // mẩu cắt trên tấm xoay ngang: bề ngang logo chạy dọc tấm
    const turned = sizedCatalogPrompt([plainEngrave], { cols: 1, rows: 1 }, { w: 8, h: 3 }, { turned: true });
    expect(turned).toContain("- ENGRAVED:");
    expect(turned).not.toContain("- CUT-ONLY:");
    expect(turned).toContain("about 60% of the sample sheet's width and 73% of its length");
  });

  it("không gọi tên họa tiết của chất liệu và vừa giới hạn độ dài của model ảnh", () => {
    const cells = Array.from({ length: 10 }, (_, i) => (i % 2 ? patternedEngrave : plaidCut));
    const p = sizedCatalogPrompt(cells, { cols: 5, rows: 2 }, size);
    expect(p.length).toBeLessThan(20_000);
    expect(p).not.toMatch(/camouflage|camo\b/i);
  });
});
