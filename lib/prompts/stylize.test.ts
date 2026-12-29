import { describe, expect, it } from "vitest";
import { defaultStyles } from "@/lib/design/stylize";
import { shortlistDirections } from "@/lib/design/stylize-directions";
import { renderStylizePrompt } from "./stylize";

const engrave = { printTech: "Khắc laser", technique: "khac-laser", frontColorName: "bạc gương", frontColorFamily: "bac", backColorName: "đen", backColorFamily: "den", surfaceFinish: "guong" };
const cut = { printTech: "Cắt laser", technique: "cat-laser", frontColorName: "đỏ đô", frontColorFamily: "do" };
const plain = { busy: false, rough: false, shiny: false };
const engraveIdeas = defaultStyles(shortlistDirections("ENGRAVE", plain, "seed"), 4);
const cutIdeas = defaultStyles(shortlistDirections("CUT", plain, "seed"), 3);

describe("renderStylizePrompt", () => {
  it("4 kiểu trên lưới 2 x 2: mỗi ô một dòng có hàng và cột, giữ nguyên logo và chất liệu", () => {
    const ideas = engraveIdeas;
    const p = renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas, note: "" });
    expect(p).toContain("a strict grid of 2 columns and 2 rows");
    expect(p).toContain(`Panel 1 (row 1, column 1): ${ideas[0].prompt}`);
    expect(p).toContain(`Panel 4 (row 2, column 2): ${ideas[3].prompt}`);
    expect(p).not.toContain("leave completely empty");
    expect(p).toContain("The logo itself is never altered");
    // cho phép dựng thiết kế quanh logo, không rút thành viền trơn (D159)
    expect(p).toContain("so never simplify it to a plain border or a plain plate");
    expect(p).toContain("Presentation: high-end studio product photography");
    expect(p).toContain("The whole image is fully opaque.");
    expect(p).toContain("Every panel uses this one material");
    expect(p).toContain("Reference image 1 is the customer's logo");
    expect(p).toContain("Extra notes from the sales team: none");
    expect(p).toContain("Do not write any text, numbers or captions in the image.");
  });

  it("hàng khắc: hai lớp, phần khắc nhỏ hơn phần để nguyên, có màu hai mặt để đối chiếu", () => {
    const p = renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas: engraveIdeas, note: "" });
    expect(p).toContain("TWO-LAYER LASER-ENGRAVED material (technique: Khắc laser)");
    expect(p).toContain("always clearly SMALLER than the untouched FRONT surface");
    expect(p).toContain('untouched face = FRONT panel: mirror silver "bạc gương"');
    expect(p).toContain('engraved marks = BACK panel: black "đen"');
    expect(p).toContain("it overrides any conflicting detail in a panel's treatment");
  });

  it("hàng cắt: một lớp, cấm khắc và màu thứ hai, kể cả khi kiểu của AI đòi khắc", () => {
    const p = renderStylizePrompt({ material: cut, badge: false, cols: 2, rows: 1, ideas: [{ prompt: "Engrave a fine border." }, { prompt: "Plain die-cut." }], note: "khách thích tối giản" });
    expect(p).toContain("SINGLE-LAYER CUT-ONLY material (technique: Cắt laser)");
    expect(p).toContain("There is no engraving, no second colour");
    expect(p).toContain("render those marks as wide cut-through slots or openings instead");
    expect(p).not.toContain("TWO-LAYER");
    expect(p).toContain('material (FRONT panel only): red "đỏ đô"');
    expect(p).toContain("a strict grid of 2 columns and 1 row,");
    expect(p).toContain("Extra notes from the sales team: khách thích tối giản");
  });

  it("3 kiểu trên một hàng 3 ô; lưới thừa ô thì dặn để trống", () => {
    const three = renderStylizePrompt({ material: cut, badge: false, cols: 3, rows: 1, ideas: cutIdeas, note: "" });
    expect(three).toContain("Panel 3 (row 1, column 3)");
    expect(three).not.toContain("leave completely empty");
    const spare = renderStylizePrompt({ material: cut, badge: false, cols: 2, rows: 2, ideas: cutIdeas, note: "" });
    expect(spare).toContain("Panel 4: leave completely empty (plain white).");
  });

  it("ý tưởng do AI tự nghĩ (D218): vẽ đúng dáng tấm được tả, không quy về hình cơ bản, vẫn tiết chế như mác thật", () => {
    const p = renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas: engraveIdeas, note: "", free: true });
    expect(p).toContain("cut the outer shape exactly as its treatment describes it");
    expect(p).toContain("never swap it for a simpler stock shape");
    expect(p).toContain("fashion label");
    expect(p).toContain("by outer shape and layout");
    expect(p).toContain("The logo itself is never altered");
    expect(p).not.toContain("so never simplify it to a plain border");
  });

  it("chỉ đổi bên trong logo (D219): đường bao và chữ cố định, không tấm nền, chỉ gửi hai ảnh tham chiếu như cũ", () => {
    const draw = (material: typeof engrave | typeof cut, badge = false) => renderStylizePrompt({ material, badge, cols: 2, rows: 2, ideas: engraveIdeas, note: "", free: true, inside: true });
    const p = draw(engrave);
    expect(p).toContain("Its OUTLINE is fixed");
    expect(p).toContain("Only the lines and shapes INSIDE the symbol's silhouette are replaced");
    expect(p).not.toContain("The logo itself is never altered");
    expect(p).not.toContain("cut the outer shape exactly as its treatment describes it");
    expect(p).toContain(`Panel 1 (row 1, column 1): ${engraveIdeas[0].prompt}`);
    expect(p).toContain("Every panel uses this one material");
    expect(draw(engrave, true)).toMatch(/badge/i);
    expect(draw(cut)).not.toContain("TWO-LAYER");
  });

  it("mặc định (D223): logo được đồ lại y nguyên ở mọi ô, chỉ phần thêm là khác nhau", () => {
    const ideas = [
      { name: "Sóng núi", desc: "", prompt: "Three layered waves under the lowest points.", approach: "THEM_NGOAI" as const },
      { name: "Vân gỗ", desc: "", prompt: "Woodcut strokes in the largest shape.", approach: "DOI_TRONG" as const },
      { name: "Giọt đồng", desc: "", prompt: "A teardrop plate.", approach: "TAM_THEO" as const },
    ];
    const draw = (over = {}) => renderStylizePrompt({ material: engrave, badge: false, cols: 3, rows: 1, ideas, note: "", free: true, ...over });
    const p = draw();
    const panel = (n: number) => p.split("\n").find((l) => l.includes(`Panel ${n} (`))!;
    expect(p).toContain("TRACE it");
    expect(p).toContain("at least nine tenths of it is untouched");
    expect(p).toContain("never add a face, eye, mouth");
    expect(p).toContain("that complete lettering is present in EVERY panel");
    expect(p).toContain("the logo's outline, shapes and gaps are identical in all of them");
    // nét của ô này hay bị AI vẽ chép sang ô khác (D224)
    expect(p).toContain("appears in NO other panel");
    expect(panel(1)).toContain("every shape of it plain and unmarked");
    // decal ép lên áo, cắt khắc bằng laser: ít nét, nét to; sửa mẫu thì không thêm luật này vì phải giữ mọi chi tiết cũ
    expect(p).toContain("Made to be produced and worn");
    expect(draw({ inside: true })).toContain("Made to be produced and worn");
    expect(draw({ fix: true })).not.toContain("Made to be produced and worn");
    expect(p).not.toMatch(/starting point/i);
    expect(panel(1)).toContain("NO plate; the logo traced unchanged");
    expect(panel(2)).toContain("only the surface inside those shapes");
    expect(panel(3)).toContain("on a plate of exactly the shape described");
    expect(draw({ badge: true })).toContain("Never put it on a further plate");
    // một ảnh lẫn ý cũ và ý mới thì cả ảnh giữ logo
    expect(draw({ ideas: [ideas[0], { ...ideas[1], approach: "DUNG_LAI" as const }, ideas[2]] })).toContain("TRACE it");
    // kiểu chỉ đổi bên trong có lời dặn riêng
    expect(draw({ inside: true })).not.toContain("TRACE it");
  });

  it("sửa mẫu làm theo các lối vẽ lại logo cũ (D222): vẫn theo lời dặn cũ, từng ô nói rõ có tấm hay không", () => {
    const ideas = [
      { name: "Đuôi lửa", desc: "", prompt: "The tail opens into flames.", approach: "MOC_RA" as const },
      { name: "Nét liền", desc: "", prompt: "One continuous line.", approach: "DUNG_LAI" as const },
      { name: "Nửa ẩn", desc: "", prompt: "A tall slab split by the horn.", approach: "KHUON" as const },
    ];
    const p = renderStylizePrompt({ material: engrave, badge: false, cols: 3, rows: 1, ideas, note: "", free: true });
    const panel = (n: number) => p.split("\n").find((l) => l.includes(`Panel ${n} (`))!;
    expect(panel(1)).toContain("NO plate behind it");
    expect(panel(1)).toContain("The tail opens into flames.");
    expect(panel(2)).toContain("do not reuse the original's solid shapes");
    expect(panel(3)).toContain("on a plate of exactly the shape described");
    // lần vẽ thử, AI vẽ bỏ mất chữ của logo vì lời tả không nhắc tới chữ
    expect(p).toContain("that complete lettering is present in EVERY panel");
    // lời dặn cũ buộc AI vẽ giữ y nguyên logo, đi ngược với việc biến hóa nó
    expect(p).not.toContain("The logo itself is never altered");
    // ảnh cũ không có lối thì vẽ lại vẫn như trước
    expect(renderStylizePrompt({ material: engrave, badge: false, cols: 3, rows: 1, ideas: ideas.map((i) => ({ name: i.name, desc: i.desc, prompt: i.prompt })), note: "", free: true })).toContain("The logo itself is never altered");
  });
  it("sửa mẫu đã gửi (D221): từng ô nhìn đúng ảnh mẫu cũ của nó, chỉ đổi chỗ được góp ý", () => {
    const p = renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas: engraveIdeas, note: "", free: true, inside: true, fix: true });
    expect(p).toContain(`Reference images 3 to ${engraveIdeas.length + 2} are our own earlier proposals`);
    expect(p).toContain("Change ONLY what the treatment says has changed");
    expect(p).toContain(`Panel 2 (row 1, column 2), revising reference image 4: ${engraveIdeas[1].prompt}`);
    expect(p).toContain("never blend two designs");
    // câu "thay hết nét bên trong" của kiểu này làm AI bỏ bớt nét của mẫu cũ
    expect(p).toContain("come from each panel's earlier proposal");
    expect(p).not.toContain("silhouette are replaced");
    const one = renderStylizePrompt({ material: engrave, badge: false, cols: 1, rows: 1, ideas: engraveIdeas.slice(0, 1), note: "", free: true, fix: true });
    expect(one).toContain("Reference image 3 is our own earlier proposal");
    expect(renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas: engraveIdeas, note: "", free: true })).not.toContain("earlier proposal");
  });

  it("logo dạng huy hiệu thì dặn giữ hình bảng", () => {
    const p = renderStylizePrompt({ material: engrave, badge: true, cols: 2, rows: 2, ideas: engraveIdeas, note: "" });
    expect(p).toContain("This logo is a badge");
    expect(renderStylizePrompt({ material: engrave, badge: false, cols: 2, rows: 2, ideas: engraveIdeas, note: "" })).not.toContain("This logo is a badge");
  });

  it("vừa giới hạn 20.000 ký tự của model tạo ảnh, kể cả khi mỗi kiểu dài tối đa", () => {
    const ideas = Array.from({ length: 4 }, () => ({ prompt: "x".repeat(700) }));
    expect(renderStylizePrompt({ material: engrave, badge: true, cols: 2, rows: 2, ideas, note: "n".repeat(1000) }).length).toBeLessThan(12_000);
  });
});
