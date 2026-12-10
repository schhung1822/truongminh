import type { StylizeIdea } from "@/lib/design/stylize";
import { FLAT_LOOK, LOGO_REF } from "./defaults";
import { faceClause, type FaceInfo } from "./face-words";
import { ENGRAVE_LOOK, finishKindOf } from "./finish";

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
  "The logo itself is never altered: in every panel its symbol, letterforms, proportions and spacing are exactly those of reference image 1, it is the first thing the eye sees and it is recognisable at a glance. The rule above about not adding anything is about the logo's own shapes only. Around and behind it, each panel builds its own design from the same sheet: a custom outer shape, and line work, rhythm, texture, depth illusions or simple motifs of the brand's line of business, tied into the logo's own geometry. Draw that decorative work completely, precisely and with confidence, exactly as the panel describes it: it is what makes the proposal exciting, so never simplify it to a plain border or a plain plate. Never add words, letters, numbers, other brands' symbols or new colours.";

/** Thay cho STYLISATION khi các kiểu theo gu xưởng học từ mẫu thật (D162): làm như một cái mác thật, không phô hiệu ứng. */
const CURATED_STYLISATION =
  "The logo itself is never altered: in every panel its symbol, letterforms, proportions and spacing are exactly those of reference image 1, it is the first thing the eye sees and it is recognisable at a glance. The rule above about not adding anything is about the logo's own shapes only. Around it, each panel is built exactly as its treatment describes, the way a real fashion brand makes a woven label or leather patch: a considered outer shape, a calm and balanced layout, generous empty space around the logo and only the few details the treatment names, placed evenly. Add no extra effects, patterns or ornaments. Never add words, letters, numbers, other brands' symbols or new colours.";

/** Cách chụp: ảnh trình bày mẫu cho khách chứ không phải ảnh catalog đối chiếu chất liệu (D159). */
const PRESENTATION =
  "Presentation: high-end studio product photography, the way a design studio shows a concept to a client. The soft light comes slightly from the upper left so that the engraved or cut edges, the material's own sheen and its texture read clearly. Each piece fills most of its panel, on a seamless solid matte backdrop that makes it stand out: deep charcoal behind a light material, soft warm light grey behind a dark one, the same backdrop in every panel. The whole image is fully opaque.";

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
  return `TWO-LAYER LASER-ENGRAVED material (technique: ${clean(m.printTech) || "laser engraving"}). Every piece is cut from one thin two-layer sheet. Wherever the surface is untouched it shows the FRONT material (LEFT panel); wherever the laser engraves, a hair below the surface, it shows the BACK material (RIGHT panel). These are the only two looks on the piece: no third colour, no printing. Engraved line work may be rich and detailed, but in total the engraved area is always clearly SMALLER than the untouched FRONT surface, because engraving a large area scorches the material: never engrave away a whole background or any large solid fill. If a treatment below would do that, use lines or dots there instead. ${ENGRAVE_LOOK} The two materials must be clearly distinguishable so every engraved line reads.${colours}`;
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
  /** các kiểu theo gu xưởng học từ mẫu thật (D162) */
  curated?: boolean;
}): string {
  const { cols, rows, ideas, curated } = input;
  const n = ideas.length;
  const grid = `a strict grid of ${cols} column${cols > 1 ? "s" : ""} and ${rows} row${rows > 1 ? "s" : ""}, equal panels separated by thin white gutters`;
  const single = curated ? "as a tasteful, ready-to-produce fashion label" : "with a striking custom design";
  const many = curated
    ? "Every panel is a different tasteful fashion label design for the SAME logo, the kind a clothing brand would really sew onto a garment, made as ONE thin flat piece from the SAME workshop material and photographed top-down, as listed below."
    : "Every panel is a different, striking design for the SAME logo, made as ONE thin flat piece from the SAME workshop material and photographed top-down. The designs differ in outer shape and composition, not just in their border, as listed below.";
  const board =
    n === 1
      ? `Create one premium design-proposal photo of a customer's logo, made as ONE thin flat piece of our workshop material ${single}, photographed top-down.`
      : `Create one premium design-proposal board for a customer's logo: ${grid}. ${many}`;
  return [
    `${board} Never show the piece on a product, tag, card or keychain; never add holes, rings or hands.`,
    LOGO_REF,
    curated ? CURATED_STYLISATION : STYLISATION,
    input.badge
      ? "This logo is a badge: it has its own background plate and border. Where a treatment does not say otherwise, keep that badge outline as the outer shape of the piece."
      : "",
    MATERIAL_REF,
    `What this material allows (fixed by our workshop from its production technique; it overrides any conflicting detail in a panel's treatment): ${materialLimits(input.material)}`,
    [n === 1 ? "Treatment:" : "Treatments, panel by panel in reading order (left to right, top to bottom):", ...panelLines(ideas, cols, rows)].join("\n"),
    FLAT_LOOK,
    PRESENTATION,
    [
      "Rules:",
      n > 1 ? "- Same camera, lighting and backdrop in every panel; each piece is centred in its panel with a little margin around it." : "",
      n > 1
        ? curated
          ? "- Each design is clearly its own, by outer shape or layout, and all of them share the same refined, wearable taste. The logo stays the same."
          : "- The designs must look completely different from each other at a glance, while the logo stays the same."
        : "",
      "- Keep the material's pattern scale realistic and consistent with the sample.",
      "- The work is machine-precise: straight lines are ruler-straight, curves are smooth, spacing is even, every dot is a clean separate circle and every edge is crisp.",
      "- Surfaces are clean: apart from the material's own pattern and gloss shown in reference image 2, there are no blotches, mottling, smudges, stains, stray scratches or moiré. Every area, large or small, is filled evenly from edge to edge with its material exactly as the sample shows it. Any fade comes only from the size or spacing of crisp shapes, never from soft shading or half-faded marks.",
      "- Do not write any text, numbers or captions in the image. The logo's own letters are the only text.",
    ]
      .filter(Boolean)
      .join("\n"),
    `Extra notes from the sales team: ${clean(input.note) || "none"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
