import { describe, expect, it } from "vitest";
import { renderOnProductPrompt, renderRefLogoPrompt } from "./reference";

const engraved = { printTech: "Khắc laser", technique: "khac-laser", frontColorName: "bạc gương", frontColorFamily: "bac", backColorName: "đen", backColorFamily: "den", surfaceFinish: "guong" };
const cut = { printTech: "Cắt laser", technique: "cat-laser", frontColorName: "đỏ nhung", frontColorFamily: "do", surfaceFinish: "nhung-long" };

describe("renderRefLogoPrompt", () => {
  it("không chọn chất liệu: ảnh 1 là logo, ảnh 2 là mẫu, không nhắc tới ảnh 3", () => {
    const p = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "" });
    expect(p).toContain("Reference image 1 is the customer's logo");
    expect(p).toContain("Reference image 2 is the design sample");
    expect(p).not.toContain("Reference image 3");
    expect(p).toContain("Material: the same material and finish as the sample.");
    expect(p).toContain("Colours: follow the sample.");
    expect(p).toContain("Extra notes from the sales team: none");
  });

  it("luôn cấm chép hình và chữ của mẫu, và chỉ chụp một tấm logo trên nền trơn", () => {
    for (const material of [null, engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "logo", note: "x" });
      expect(p).toContain("Never copy the sample's own artwork");
      expect(p).toContain("exactly ONE finished piece");
      expect(p).toContain("Do not write any text");
    }
  });

  it("logo là ảnh chụp một tấm thành phẩm (D177): chỉ lấy biểu tượng và chữ, bỏ hình dạng, khung, nền, vân của tấm; những thứ đó lấy từ mẫu", () => {
    for (const material of [null, engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "logo", note: "" });
      expect(p).toContain("If it is a photo of a finished piece (patch, plate, label, badge), take only its symbol and lettering");
      expect(p).toContain("its outline, frame, backing, base colour, texture and relief are not artwork");
      expect(p).toContain("the new piece takes those from reference image 2");
    }
  });

  it("màu theo logo của khách khi người dùng chọn vậy", () => {
    const p = renderRefLogoPrompt({ material: null, colorFrom: "logo", note: "" });
    expect(p).toContain("Colours: follow the customer's logo.");
    expect(p).not.toContain("Colours: follow the sample.");
  });

  it("có chất liệu khắc: ảnh 3 là chất liệu hai mặt, màu theo chất liệu, có đối chiếu màu hai mặt", () => {
    const p = renderRefLogoPrompt({ material: engraved, colorFrom: "sample", note: "viền chỉ như mẫu" });
    expect(p).toContain("Reference image 3 is a material sample from our workshop");
    expect(p).toContain("two-layer sheet");
    expect(p).toContain("Khắc laser");
    expect(p).toContain('FRONT panel: mirror silver "bạc gương"');
    expect(p).toContain('BACK panel: black "đen"');
    expect(p).toContain("Colours: they come from this material");
    // có chất liệu thì lựa chọn màu theo mẫu / theo logo không còn tác dụng
    expect(p).not.toContain("Colours: follow the sample.");
    expect(p).toContain("Extra notes from the sales team: viền chỉ như mẫu");
  });

  it("có chất liệu cắt: chỉ dùng mặt trước", () => {
    const p = renderRefLogoPrompt({ material: cut, colorFrom: "sample", note: "" });
    expect(p).toContain("ONE flat layer");
    expect(p).toContain("only the FRONT panel is used");
    expect(p).not.toContain("BACK panel:");
  });

  it("chất liệu thiếu dữ liệu màu thì bỏ câu đối chiếu, không để dòng trống thừa", () => {
    const p = renderRefLogoPrompt({ material: { printTech: "Khắc laser" }, colorFrom: "sample", note: "" });
    expect(p).not.toContain("cross-check");
    expect(p).not.toMatch(/\n\n\n/);
  });

  it("gọn hơn nhiều so với giới hạn 5.000 ký tự của các model nhận lời dặn ngắn", () => {
    expect(renderRefLogoPrompt({ material: engraved, colorFrom: "sample", note: "a".repeat(1000) }).length).toBeLessThan(5000);
  });
});

describe("renderOnProductPrompt", () => {
  it("ảnh 1 là tấm logo đã tạo, ảnh 2 là sản phẩm, giữ nguyên sản phẩm và khung cảnh", () => {
    const p = renderOnProductPrompt({ productName: "", note: "" });
    expect(p).toContain("Reference image 1 is a photo of the finished logo piece");
    expect(p).toContain("Reference image 2 is the product photo.");
    expect(p).toContain("Keep the product and the whole scene as they are");
    expect(p).toContain("Placement: attach the piece where a brand label");
    expect(p).toContain("Extra notes from the sales team: none");
  });

  it("ghi tên sản phẩm và ưu tiên vị trí trong ghi chú của sale", () => {
    const p = renderOnProductPrompt({ productName: "  áo khoác   gió ", note: "gắn ở ngực trái" });
    expect(p).toContain("Reference image 2 is the product photo (áo khoác gió).");
    expect(p).toContain("Placement: follow the sales team's notes below.");
    expect(p).toContain("Extra notes from the sales team: gắn ở ngực trái");
  });

  it("dặn bỏ logo của thương hiệu khác trên sản phẩm mẫu", () => {
    expect(renderOnProductPrompt({ productName: "", note: "" })).toContain("remove any other brand's logo or wording");
  });
});
