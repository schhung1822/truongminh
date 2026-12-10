import type { StylizeIdea } from "@/lib/design/stylize";
import { FLAT_LOOK, LOGO_REF } from "./defaults";
import { faceClause, type FaceInfo } from "./face-words";
import { ENGRAVE_AREA, ENGRAVE_LOOK, finishKindOf } from "./finish";

/**
 * Lời dặn cho AI vẽ ảnh "cách điệu logo trên chất liệu" (docs/DECISIONS.md D154). Phép tính thuần, không đọc CSDL.
 *
 * Một ảnh là một lưới ô (tối đa 4): mỗi ô là CHÍNH logo của khách làm từ CHÍNH chất liệu đã chọn, chỉ khác nhau ở kiểu khắc /
 * cắt do AI chat đề xuất (lib/design/stylize.ts). Ảnh tham chiếu gửi kèm: 1 = logo, 2 = ảnh chất liệu hai nửa, giống ảnh
 * thiết kế thường.
 *
 * Ba điều phải giữ chặt, vì kiểu cách điệu là chữ do AI chat viết ra nên có thể đòi quá tay:
 * - hình của logo không đổi (LOGO_REF và đoạn "Stylisation" ngay sau nó);
 * - giới hạn của chất liệu thắng mọi câu trong kiểu cách điệu: hàng cắt không bao giờ có nét khắc hay màu thứ hai, hàng khắc
 *   không bao giờ khắc mảng lớn (D122);
 * - tấm mỏng phẳng (FLAT_LOOK dùng chung với catalog và ảnh thiết kế).
 */

export type StylizeMaterialForPrompt = { printTech: string; technique?: string | null } & FaceInfo;

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const STYLISATION =
  "Stylisation never changes the logo itself: in every panel the symbol, letterforms, proportions and spacing are exactly those of reference image 1 and the logo is recognisable at a glance. A treatment only changes how the laser works the sheet: what is cut free, what is cut out as an opening, what is engraved, what is left untouched, how the outline or border runs, and whether the logo stands alone or sits on a simple base shape or inside a thin frame cut from the same sheet. Never add new symbols, icons, words, slogans or colours.";

const MATERIAL_REF =
  "Reference image 2 is a two-panel material photo from our workshop: LEFT panel = FRONT material, RIGHT panel = BACK material. Take only texture, colour, pattern and gloss from the panels and reproduce them faithfully (a mirror material stays mirror-bright, glitter stays glittery, fabric keeps its weave). Never copy the shape, holes, labels, rulers, tables or backgrounds visible in the sample photo. Every panel uses this one material; it never changes from panel to panel.";

/** Giới hạn của chất liệu theo công nghệ: câu này thắng mọi chi tiết trong kiểu cách điệu của từng ô. */
function materialLimits(m: StylizeMaterialForPrompt): string {
  const kind = finishKindOf(m);
  const faces = faceClause(kind, m);
  const colours = faces ? ` Colours of this material, as a cross-check (quoted Vietnamese names are our workshop's labels): ${faces}.${kind === "ENGRAVE" ? " Never swap the two faces." : ""}` : "";
  if (kind === "CUT") {
    return `SINGLE-LAYER CUT-ONLY material (technique: ${clean(m.printTech) || "laser cutting"}). Every piece is ONE thin flat layer of the FRONT material (LEFT panel only), shaped purely by cutting: outer contour cuts, and cut-out openings through which the panel background shows. There is no engraving, no second colour or second material, no recessed area and no printed mark anywhere; the RIGHT (back) panel is not used. If a treatment below mentions engraving or a second colour, render those marks as fine cut-through lines or openings instead. Whatever remains after cutting holds together as pieces that could really be handled.${colours}`;
  }
  return `TWO-LAYER LASER-ENGRAVED material (technique: ${clean(m.printTech) || "laser engraving"}). Every piece is cut from one thin two-layer sheet. Wherever the surface is untouched it shows the FRONT material (LEFT panel); wherever the laser engraves, a hair below the surface, it shows the BACK material (RIGHT panel). These are the only two looks in the whole image: no third colour, no printing. ${ENGRAVE_AREA} If a treatment below would engrave a large fill, engrave only its outline or a sparse line pattern instead. ${ENGRAVE_LOOK}${colours}`;
}

/** Danh sách ô theo thứ tự đọc, có hàng / cột làm điểm neo (cùng cách với catalog, D105). */
function panelLines(ideas: Pick<StylizeIdea, "prompt">[], cols: number, rows: number): string[] {
  const lines = ideas.map((idea, i) => `Panel ${i + 1} (row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}): ${clean(idea.prompt)}`);
  const total = cols * rows;
  if (ideas.length < total) {
    const first = ideas.length + 1;
    lines.push(first === total ? `Panel ${total}: leave completely empty (plain white).` : `Panels ${first} to ${total}: leave completely empty (plain white).`);
  }
  return lines;
}

export function renderStylizePrompt(input: {
  material: StylizeMaterialForPrompt;
  /** logo dạng huy hiệu / bảng (Logo.isBadge) */
  badge: boolean;
  cols: number;
  rows: number;
  ideas: Pick<StylizeIdea, "prompt">[];
  note: string;
}): string {
  const { cols, rows, ideas } = input;
  const n = ideas.length;
  const board =
    n === 1
      ? "Create one design-proposal photo of a customer's logo made as ONE thin flat piece of our workshop material, photographed top-down, centred with a generous margin on a clean light-grey background."
      : `Create one design-proposal board for a customer's logo: a strict grid of ${cols} column${cols > 1 ? "s" : ""} and ${rows} row${rows > 1 ? "s" : ""}, equal panels, thin white gutters, plain white background. Every panel shows the SAME logo made as ONE thin flat piece from the SAME workshop material, photographed top-down. Only the laser treatment differs from panel to panel, as listed below.`;
  return [
    `${board} Never show the piece on a product, tag, card or keychain; never add holes, rings or hands.`,
    LOGO_REF,
    STYLISATION,
    input.badge
      ? "This logo is a badge: it has its own background plate and border. Where a treatment does not say otherwise, keep that badge outline as the outer shape of the piece."
      : "",
    MATERIAL_REF,
    `What this material allows (fixed by our workshop from its production technique; it overrides any conflicting detail in a panel's treatment): ${materialLimits(input.material)}`,
    [n === 1 ? "Treatment:" : "Treatments, panel by panel in reading order (left to right, top to bottom):", ...panelLines(ideas, cols, rows)].join("\n"),
    FLAT_LOOK,
    [
      "Rules:",
      n > 1 ? "- Same logo size, same camera and lighting in every panel; each piece is centred with a generous margin on a clean light-grey panel background." : "",
      n > 1 ? "- The treatments must look clearly different from each other at a glance, while the logo stays the same." : "",
      "- Keep the material's pattern scale realistic and consistent with the sample.",
      "- Do not write any text, numbers or captions in the image. The logo's own letters are the only text.",
    ]
      .filter(Boolean)
      .join("\n"),
    `Extra notes from the sales team: ${clean(input.note) || "none"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
