import { mixAssignments } from "@/lib/design/pieces";
import { describe, expect, it } from "vitest";
import { REF_GROUP_MAX_LOGOS, renderOnGeneratedProductPrompt, renderOnProductPrompt, renderProductPhotoPrompt, renderRefLogoGroupPrompt, renderRefLogoMixPrompt, renderRefLogoPrompt } from "./reference";

const engraved = { printTech: "Khắc laser", technique: "khac-laser", frontColorName: "bạc gương", frontColorFamily: "bac", backColorName: "đen", backColorFamily: "den", surfaceFinish: "guong" };
const cut = { printTech: "Cắt laser", technique: "cat-laser", frontColorName: "đỏ nhung", frontColorFamily: "do", surfaceFinish: "nhung-long" };

describe("renderRefLogoPrompt", () => {
  it("không chọn chất liệu: ảnh 1 là tệp hình của khách, ảnh 2 là mảnh để bắt chước, không nhắc tới ảnh 3", () => {
    const p = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "" });
    expect(p).toContain("IMAGE 1 = ARTWORK FILE (the customer's logo)");
    expect(p).toContain("IMAGE 2 = PIECE TO IMITATE");
    expect(p).not.toContain("IMAGE 3");
    expect(p).not.toContain("Reference image 3");
    expect(p).toContain("Colours: follow the sample.");
    expect(p).toContain("Extra notes from the sales team: none");
  });

  it("vai của hai ảnh nói ngay đầu và có câu kiểm tra cuối cùng (D188)", () => {
    for (const material of [null, engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "logo", note: "" });
      expect(p.startsWith("TWO IMAGES, TWO ROLES.")).toBe(true);
      expect(p.split("\n\n").at(-1)).toMatch(/^FINAL CHECK before answering: \(1\) the symbol and letters are those of image 1 and nothing of image 2's artwork;/);
    }
  });

  it("logo là bản duyệt mẫu của xưởng (D192): bỏ tên người, số mẫu, kích thước ghi quanh logo; logo lặp hai lần chỉ dùng một", () => {
    const p = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "" });
    expect(p).toContain("It is often a workshop approval sheet");
    expect(p).toContain('a person\'s name or nickname with a sample number (for example "a sơn 12"), a size ("2x2cm", "5x3cm", "7cm")');
    expect(p).toContain("If the sheet shows the same logo twice (a drawing and a photo, or two sizes), use it once.");
    expect(p).toContain("(4) no name, sample number or size note from an approval sheet is on the piece.");
  });

  it("có chọn chất liệu: câu bỏ ghi chú bản duyệt mẫu dùng bản ngắn để lời dặn còn dưới 5.000 ký tự (D192)", () => {
    for (const material of [engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "sample", note: "" });
      expect(p).toContain('Notes around the logo on an approval sheet (a name with a number like "a sơn 12", a size like "2x2cm", measuring lines) are NOT part of the logo: never put them on the piece.');
      expect(p).not.toContain("It is often a workshop approval sheet");
      expect(p).not.toContain("(4) no name");
    }
  });

  it("luôn cấm chép hình và chữ của mẫu, và chỉ chụp một tấm logo trên nền trơn", () => {
    for (const material of [null, engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "logo", note: "x" });
      expect(p).toContain("The artwork on the sample (its logo, symbols, letters, brand name) is NOT used and must not appear anywhere in the result");
      expect(p).toContain("exactly ONE finished piece");
      expect(p).toContain("Do not write any text");
    }
  });

  it("logo là ảnh chụp một tấm thành phẩm (D177, D188): chỉ lấy biểu tượng và chữ, bỏ hình dạng, khung, nền, vân của tấm; những thứ đó lấy từ mẫu", () => {
    for (const material of [null, engraved, cut]) {
      const p = renderRefLogoPrompt({ material, colorFrom: "logo", note: "" });
      expect(p).toContain("If it looks like a photo of a physical piece (patch, plate, coin, label, badge, sticker), IGNORE the piece completely");
      expect(p).toContain("corner marks, background panel, base colour, material, texture, relief and shadow are NOT part of the artwork");
      expect(p).toContain("Only the symbol and the lettering are taken.");
      expect(p).toContain("It supplies the whole physical piece: its kind, shape and outline, base colour, material");
      expect(p).toContain("(2) the piece has no shape, frame, corner marks or base colour taken from image 1");
    }
  });

  it("không liệt kê loại tấm cụ thể cho ảnh mẫu: thử thật cho thấy chữ 'patch / nhãn dệt' kéo mẫu in trên giấy thành miếng thêu (D188)", () => {
    for (const colorFrom of ["logo", "sample"] as const) {
      const p = renderRefLogoPrompt({ material: null, colorFrom, note: "" });
      expect(p).not.toMatch(/embroidered patch|woven label|rubber or silicone patch|a label, patch, badge or emblem|Fit the artwork into the piece/);
    }
  });

  it("màu theo logo của khách khi người dùng chọn vậy: chỉ phần hình lấy màu logo, tấm giữ chất liệu và màu nền của mẫu", () => {
    const p = renderRefLogoPrompt({ material: null, colorFrom: "logo", note: "" });
    expect(p).toContain("Colours: keep the logo's own colours for its artwork where the technique allows; the piece itself stays in the sample's material and base colour.");
    expect(p).not.toContain("Colours: follow the sample.");
  });

  it("có chất liệu khắc: ảnh 3 là chất liệu hai mặt, màu theo chất liệu, có đối chiếu màu hai mặt", () => {
    const p = renderRefLogoPrompt({ material: engraved, colorFrom: "sample", note: "viền chỉ như mẫu" });
    expect(p).toContain("IMAGE 3 = MATERIAL SAMPLE from our workshop");
    expect(p).toContain("the material is that of image 3");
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

describe("renderRefLogoPrompt kiểu BIẾN TẤU THEO MẪU (D204, D211)", () => {
  const p = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "làm cỡ nhỏ", restyle: true, brandName: "SEY ACTIVE" });

  it("sửa chính tấm mẫu (ảnh 1): tên khách vào chỗ tên của mẫu, biểu tượng của khách (ảnh 2) vào chỗ biểu tượng, giữ nguyên tấm và họa tiết", () => {
    expect(p).toContain("IMAGE 1 = THE PIECE TO REWORK");
    expect(p).toContain("IMAGE 2 = THE CUSTOMER'S LOGO");
    expect(p).toContain("rework the piece of image 1 for the customer's brand");
    expect(p).toContain("Where image 1 has its brand name, write the customer's name instead");
    expect(p).toContain("Where image 1 has its symbol or main mark, put the symbol of image 2");
    expect(p).toContain("pattern, stripes, rules and layout");
    // không còn câu "giữ nguyên, không sắp xếp lại" của kiểu thường
    expect(p).not.toContain("without redrawing, restyling or adding anything");
  });

  it("D211: kiểu chữ theo mẫu, logo chỉ cho NỘI DUNG chữ; không bảo giữ nét chữ của logo", () => {
    expect(p).toContain("typed in exactly the same font as the text already on image 1");
    expect(p).toContain("The lettering of image 2 (font, handwriting, letter design) is thrown away");
    expect(p).toContain("never in image 2's lettering");
    expect(p).not.toContain("letter design of image 2 is kept");
  });

  it("đưa sẵn chính tả của tên thương hiệu (thử thật: không đưa thì model viết sai tên, bịa chữ)", () => {
    expect(p).toContain('Our file calls the brand "SEY ACTIVE": write only the words of it that image 2 really shows');
    expect(renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "", restyle: true })).not.toContain("Our file calls the brand");
    // tên dài bị cắt, xuống dòng bị gộp: không phá lời dặn
    const long = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "", restyle: true, brandName: `A\nB ${"x".repeat(200)}` });
    expect(long).toContain(`Our file calls the brand "A B ${"x".repeat(56)}"`);
  });

  it("thương hiệu vẫn phải nhận ra: đúng tên từng chữ, giữ hình biểu tượng; bỏ hẳn tên và biểu tượng của mẫu; không bịa chữ", () => {
    expect(p).toContain("correctly spelled, letter for letter");
    expect(p).toContain("keep its exact shape");
    expect(p).toContain("Nothing of image 1's brand stays");
    expect(p).toContain("Write no other words");
    expect(p).toContain("take only its main piece");
    expect(p).toContain("FINAL CHECK before answering");
  });

  it("vẫn theo nguồn màu đã chọn, có ghi chú của sale, và dưới 5.000 ký tự kể cả khi ghi chú và tên đều dài tối đa", () => {
    expect(p).toContain("Colours: follow the sample. Keep the colour scheme of image 1's piece");
    expect(renderRefLogoPrompt({ material: null, colorFrom: "logo", note: "", restyle: true })).toContain("keep the logo's own colours (those of image 2)");
    expect(p).toContain("Extra notes from the sales team: làm cỡ nhỏ");
    expect(renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "a".repeat(1000), restyle: true, brandName: "B".repeat(200) }).length).toBeLessThan(5000);
    expect(p).not.toMatch(/\n\n\n/);
  });

  it("ghi chú của phiên tạo trước D211 nói 'Tấm mẫu ở ảnh 2' thì bỏ số ảnh: ở kiểu này tấm mẫu là ảnh 1", () => {
    const redo = renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "Tấm mẫu ở ảnh 2 (theo người đã xem ảnh gốc): nhãn da nâu", restyle: true });
    expect(redo).toContain("Tấm mẫu (theo người đã xem ảnh gốc): nhãn da nâu");
    expect(redo).not.toContain("ở ảnh 2");
  });

  it("có chọn chất liệu của xưởng thì KHÔNG biến tấu: lời dặn y như kiểu thường (nhánh đó đã sát giới hạn độ dài)", () => {
    expect(renderRefLogoPrompt({ material: engraved, colorFrom: "sample", note: "x", restyle: true, brandName: "SEY ACTIVE" })).toBe(renderRefLogoPrompt({ material: engraved, colorFrom: "sample", note: "x" }));
  });

  it("không bật thì lời dặn thường không đổi một chữ (web và mẫu mới gửi nhóm vẫn dùng kiểu thường)", () => {
    expect(renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "x", restyle: false, brandName: "SEY ACTIVE" })).toBe(renderRefLogoPrompt({ material: null, colorFrom: "sample", note: "x" }));
  });
});

describe("renderOnProductPrompt", () => {
  it("ảnh 1 là tấm logo đã tạo, ảnh 2 là sản phẩm, giữ nguyên sản phẩm và khung cảnh", () => {
    const p = renderOnProductPrompt({ productName: "", note: "" });
    expect(p.startsWith("TWO IMAGES, TWO ROLES.")).toBe(true);
    expect(p).toContain("IMAGE 1 = THE LOGO PIECE: a photo of the finished logo piece");
    expect(p).toContain("IMAGE 2 = THE PRODUCT PHOTO. Keep the product and the whole scene as they are");
    expect(p).toContain("Placement: Attach the piece where a brand label");
    expect(p).toContain("Extra notes from the sales team: none");
    expect(p.split("\n\n").at(-2)).toMatch(/^FINAL CHECK before answering:/);
  });

  it("ghi tên sản phẩm và ưu tiên vị trí trong ghi chú của sale", () => {
    const p = renderOnProductPrompt({ productName: "  áo khoác   gió ", note: "gắn ở ngực trái" });
    expect(p).toContain("IMAGE 2 = THE PRODUCT PHOTO (áo khoác gió).");
    expect(p).toContain("Placement: Follow the sales team's notes below. Where they do not say, attach the piece");
    expect(p).toContain("Extra notes from the sales team: gắn ở ngực trái");
  });

  it("dặn bỏ logo của thương hiệu khác trên sản phẩm mẫu", () => {
    expect(renderOnProductPrompt({ productName: "", note: "" })).toContain("remove any other brand's logo or wording");
  });

  it("khung đã vẽ trên ảnh (D194): dặn đặt vào khung đỏ, khung không được hiện; có ghi chú thì theo thêm ghi chú", () => {
    const p = renderOnProductPrompt({ productName: "túi vải", note: "logo hơi nghiêng theo quai", placement: { box: [0.2, 0.3, 0.5, 0.5] }, marker: true });
    expect(p).toContain("Placement: A RED DASHED RECTANGLE has been drawn on image 2.");
    expect(p).toContain("Also follow the sales team's notes below.");
    expect(p).not.toContain("where a brand label or logo naturally sits");
    expect(p).toContain("the red dashed rectangle itself is gone");
  });

  it("vùng và cỡ bằng lời khi không có khung", () => {
    const p = renderOnProductPrompt({ productName: "", note: "", placement: { zone: "tl", size: "s" } });
    expect(p).toContain("Placement: Place the piece in the upper-left area of the product as it appears in the photo");
    expect(p).toContain("Size of the piece: small");
    expect(p).not.toContain("RED DASHED");
  });

  it("nguồn là logo gốc (artwork): dặn in / thêu hình lên như một dấu hiệu thật, không bê tấm nền của tệp", () => {
    const p = renderOnProductPrompt({ productName: "", note: "", source: "artwork" });
    expect(p).toContain("IMAGE 1 = THE LOGO ARTWORK: the customer's logo as a flat digital file");
    expect(p).toContain("Placement: Attach the logo mark where a brand label");
    expect(p).not.toContain("casts a natural contact shadow");
    const any = renderOnProductPrompt({ productName: "", note: "", source: "any" });
    expect(any).toContain("IMAGE 1 = THE LOGO TO APPLY. If it shows a finished logo piece");
  });
});

describe("renderOnGeneratedProductPrompt (D194, một bước)", () => {
  it("chỉ một ảnh là logo, sản phẩm vẽ theo mô tả, chỗ gắn theo vùng và ghi chú", () => {
    const p = renderOnGeneratedProductPrompt({ description: " áo khoác  gió xanh đậm ", note: "Vị trí gắn: tay dưới", source: "any", placement: { zone: "bl", size: "s" } });
    expect(p).toContain("ONE IMAGE IS GIVEN: the logo. The product is NOT in any image");
    expect(p).toContain("IMAGE 1 = THE LOGO TO APPLY.");
    expect(p).toContain("THE PRODUCT: áo khoác gió xanh đậm.");
    expect(p).toContain("Placement: Place the piece in the lower-left area of the product");
    expect(p).toContain("Size of the piece: small");
    expect(p).toContain("Also follow the sales team's notes below.");
    expect(p).toContain("Extra notes from the sales team: Vị trí gắn: tay dưới");
    expect(p).not.toContain("image 2");
    expect(p).not.toContain("RED DASHED");
  });

  it("logo gốc là tệp (artwork); khung vẽ bị bỏ qua vì chưa có ảnh; không ghi chú thì tự chọn chỗ", () => {
    const p = renderOnGeneratedProductPrompt({ description: "mũ lưỡi trai đen", note: "", source: "artwork", placement: { box: [0.1, 0.1, 0.3, 0.3] } });
    expect(p).toContain("IMAGE 1 = THE LOGO ARTWORK");
    expect(p).toContain("Placement: Attach the logo mark where a brand label or logo naturally sits");
    expect(p).not.toContain("centred about");
    expect(p).toContain("Extra notes from the sales team: none");
  });
});

describe("renderProductPhotoPrompt (D194)", () => {
  it("ảnh sản phẩm trơn theo mô tả, không logo, chừa mặt sẽ gắn", () => {
    const p = renderProductPhotoPrompt({ description: " áo thun  trắng cổ tròn ", placement: { zone: "tl", size: "s" } });
    expect(p).toContain("Create one realistic product photo for a sales catalogue: áo thun trắng cổ tròn.");
    expect(p).toContain("NO logo, brand name, label, badge");
    expect(p).toContain("especially the upper-left area of the product");
    expect(p).not.toContain("Extra notes");
    expect(renderProductPhotoPrompt({ description: "mũ lưỡi trai đen", note: "chất vải kaki" })).toContain("Extra notes from the sales team: chất vải kaki");
  });
});

describe("renderRefLogoGroupPrompt (D192)", () => {
  it("ba logo: ảnh 1 đến 3 là logo, ảnh 4 là mẫu, mỗi tấm đúng một logo", () => {
    const p = renderRefLogoGroupPrompt({ count: 3, colorFrom: "sample", note: "" });
    expect(p.startsWith("4 IMAGES, TWO ROLES.")).toBe(true);
    expect(p).toContain("IMAGES 1 to 3 = ARTWORK FILES: 3 different logos of the same customer, ONE logo per image.");
    expect(p).toContain("IMAGE 4 (the last one) = PIECE TO IMITATE");
    expect(p).toContain("photograph 3 finished pieces together in one picture");
    expect(p).toContain("the first piece carries the logo of image 1, the second piece carries the logo of image 2, the third piece carries the logo of image 3");
    expect(p).toContain("never merge two logos on one piece, never leave a logo out, never show a logo twice");
    expect(p).toContain("Every piece uses the colour scheme of image 4");
    expect(p.split("\n\n").at(-1)).toMatch(/^FINAL CHECK before answering: \(1\) there are exactly 3 pieces and each logo of images 1 to 3 is on exactly one of them/);
  });

  it("hai logo: ảnh mẫu là ảnh 3, không nhắc tới tấm thứ ba", () => {
    const p = renderRefLogoGroupPrompt({ count: 2, colorFrom: "logo", note: "  viền   mỏng " });
    expect(p.startsWith("3 IMAGES, TWO ROLES.")).toBe(true);
    expect(p).toContain("IMAGE 3 (the last one) = PIECE TO IMITATE");
    expect(p).toContain("exactly 2 pieces");
    expect(p).not.toContain("third piece");
    expect(p).toContain("Colours: each logo keeps its own colours for its artwork where the technique allows");
    expect(p).not.toContain("Colours: follow the sample.");
    expect(p).toContain("Extra notes from the sales team: viền mỏng");
  });

  it("model tự xếp bố cục theo hình dáng từng tấm, tấm nào cũng trọn và không chồng nhau", () => {
    const p = renderRefLogoGroupPrompt({ count: 3, colorFrom: "sample", note: "" });
    expect(p).toContain("Each piece takes the proportions that suit ITS OWN logo");
    expect(p).toContain("choose the layout that suits their shapes and fills the frame well");
    expect(p).toContain("they never touch or overlap and none is cut by the edge of the frame");
    expect(p).not.toContain("exactly ONE finished piece");
  });

  it("giữ dáng và bố cục bên trong của từng logo, nhóm tấm chiếm phần lớn khung ảnh (thử thật: mẫu ngang từng kéo nhãn dọc thành nhãn ngang, có lượt các tấm bị nhỏ)", () => {
    const p = renderRefLogoGroupPrompt({ count: 3, colorFrom: "sample", note: "" });
    expect(p).toContain("a logo that is taller than it is wide gets an upright piece, taller than wide, even when the sample is a wide piece");
    expect(p).toContain("Inside each logo every element keeps its place");
    expect(p).toContain("Never stretch, squeeze, turn or rearrange a logo");
    expect(p).toContain("together the pieces span about three quarters of its width or of its height");
  });

  it("ảnh gộp 3 logo kèm ghi chú ngắn vẫn dưới 5.000 ký tự", () => {
    expect(renderRefLogoGroupPrompt({ count: 3, colorFrom: "sample", note: "a".repeat(50) }).length).toBeLessThan(5000);
    expect(renderRefLogoGroupPrompt({ count: 3, colorFrom: "logo", note: "a".repeat(50) }).length).toBeLessThan(5000);
  });

  it("giữ các điều cấm của lời dặn một logo: không chép hình của mẫu, bỏ tấm vật lý và ghi chú bản duyệt mẫu trong ảnh logo", () => {
    const p = renderRefLogoGroupPrompt({ count: 3, colorFrom: "sample", note: "" });
    expect(p).toContain("The artwork on the sample (its logo, symbols, letters, brand name) is NOT used and must not appear anywhere in the result");
    expect(p).toContain("IGNORE the piece completely");
    expect(p).toContain("It is often a workshop approval sheet");
    expect(p).toContain("(4) no name, sample number or size note from an approval sheet is on any piece.");
    expect(p).not.toMatch(/embroidered patch|woven label|rubber or silicone patch/);
  });

  it("số logo lạ được kẹp về khoảng dùng được", () => {
    expect(renderRefLogoGroupPrompt({ count: 1, colorFrom: "sample", note: "" })).toContain("exactly 2 pieces");
    expect(REF_GROUP_MAX_LOGOS).toBe(3);
  });
});

describe("renderRefLogoMixPrompt (D193)", () => {
  const base = { logoCount: 2, styleCount: 2, pairs: mixAssignments(2, 2), colorFrom: "sample" as const, extraText: "", note: "" };

  it("đánh số logo trước, mẫu cắt sau, và nói tấm nào theo mẫu nào", () => {
    const p = renderRefLogoMixPrompt(base);
    expect(p.startsWith("4 IMAGES, TWO ROLES.")).toBe(true);
    expect(p).toContain("IMAGES 1 to 2 = ARTWORK FILES");
    expect(p).toContain("IMAGES 3 to 4 = DESIGNS TO IMITATE");
    expect(p).toContain("piece 1 = the design of image 3 carrying the logo of image 1; piece 2 = the design of image 4 carrying the logo of image 1; piece 3 = the design of image 3 carrying the logo of image 2; piece 4 = the design of image 4 carrying the logo of image 2");
    expect(p).toContain("one row or one column per logo");
    expect(p).toContain("Never invent words, numbers, QR codes or barcodes.");
    expect(p).toContain("The customer's logo keeps ALL of its own text"); // khẩu hiệu, trang web trong logo không bị thay bằng nét kẻ
  });

  it("không có chữ phụ thì thay bằng nét kẻ; có thì viết đúng chữ đó", () => {
    expect(renderRefLogoMixPrompt(base)).toContain("replace the design's secondary lines, numbers and codes with plain rules");
    expect(renderRefLogoMixPrompt({ ...base, extraText: "Since 2020" })).toContain('write exactly this and nothing else: "Since 2020"');
  });

  it("dài nhất (6 nhãn, chữ phụ và ghi chú đầy) vẫn dưới 5.000 ký tự", () => {
    const p = renderRefLogoMixPrompt({ logoCount: 3, styleCount: 2, pairs: mixAssignments(3, 2), colorFrom: "sample", extraText: "x".repeat(80), note: "y".repeat(200) });
    expect(p.length).toBeLessThan(5000);
  });
});
