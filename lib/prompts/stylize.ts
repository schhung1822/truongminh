import type { StylizeIdea } from "@/lib/design/stylize";
import { APPROACH_NOTE, keepsLogo } from "@/lib/design/stylize-approaches";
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

/**
 * Thay cho hai đoạn trên khi AI chat tự nghĩ ý tưởng cho riêng logo này (D218). Như CURATED_STYLISATION, thêm điều quan trọng nhất
 * của chế độ này: dáng tấm là thiết kế riêng, phải vẽ đúng lời tả chứ không quy về hình cơ bản cho dễ.
 */
const FREE_STYLISATION =
  "The logo itself is never altered: in every panel its symbol, letterforms, proportions and spacing are exactly those of reference image 1, it is the first thing the eye sees and it is recognisable at a glance. The rule above about not adding anything is about the logo's own shapes only. Around it, each panel is a bespoke design made for this one logo: cut the outer shape exactly as its treatment describes it, with every notch, curve and point it names, clean and well balanced, and never swap it for a simpler stock shape. Build it the way a real fashion brand makes a label or patch: a calm and balanced layout, generous empty space around the logo and only the details the treatment names, placed evenly. Add no extra effects, patterns or ornaments. Never add words, letters, numbers, other brands' symbols or new colours.";

/**
 * Kiểu mặc định (D223): logo là bản vẽ phải đồ lại, không phải đề tài để minh họa. Thử thật trên một logo cừu gồm vài mảng phẳng: chỉ nói
 * "giữ logo" thì AI vẽ ra con cừu có mặt, lông, móng; phải cấm đích danh và gọi việc này là đồ lại.
 */
const KEEP_LOGO_REF =
  "Reference image 1 is the customer's logo (a clean graphic, or a photo of a physical sample). TRACE it. In every panel the logo is the same drawing as reference image 1, as if cut with the same cutting file: the same separate shapes, the same gaps and empty spaces between them, the same outer contour, corners and curves, the same pose, proportions, tilt and facing direction, the same flat simplified way of drawing. It is artwork to copy, not a subject to illustrate. Never redraw it more realistically or in another style; never add a face, eye, mouth, ear, fur, hoof, joint, muscle or any other detail that is not in reference image 1; never round off, fill, merge, mirror, repeat or crop its shapes. Laid over reference image 1, the logo in every panel coincides with it; at least nine tenths of it is untouched. If reference image 1 contains lettering, that complete lettering is present in EVERY panel, solid, in the same FRONT material as the symbol unless it stands on a plate, spelled exactly, in its own letterforms, at the same place and size relative to the symbol, even when a treatment does not mention it. Its colours mean nothing: whatever colour a solid shape has in reference image 1, even black, on the piece it is untouched FRONT material from edge to edge. Never copy its colours, its plain background or the surface it lies on, its perspective, its lighting or any relief.";

const KEEP_STYLISATION =
  "Each panel adds ONE simple idea to that fixed logo, exactly as its treatment describes it: marks on the surface inside its shapes, a border that follows it, one small spot, or one plain shape right beside it. Unless a treatment says otherwise the logo's shapes are solid, clean FRONT material. The logo stays the largest and strongest element of the piece, and nothing covers it. What is added is drawn in the same flat, crisp graphic language as the logo and touches or closely follows it, so that the two read as one mark. It is bold rather than busy: exactly the number of elements the treatment gives, each one large and clearly visible at thumbnail size. Unless a treatment explicitly describes a plate, there is NO plate, tag, badge, label, patch, frame, ring or background shape behind or around the logo: the piece is cut along its own contours and lies directly on the backdrop, which shows through the logo's own gaps: every gap of reference image 1 is a real opening in every panel, never an engraved line, unless that panel's border fills it. Marks inside a shape are clipped by that shape's own edge: they never spill outside it or bridge a gap. A mark belongs only to the panel whose treatment names it; never carry it over into another panel, and never engrave a whole shape solid. If any words in a treatment could be read as redrawing the logo, ignore them: the logo of reference image 1 always wins. Add no other effects, patterns or ornaments. Never add words, letters, numbers, other brands' symbols or new colours.";

/**
 * Luật "làm thật, mặc thật" (D224) cho AI vẽ: không có đoạn này thì model ảnh tự thêm chi tiết cho "đẹp" dù lời tả chỉ xin vài nét. Không dùng
 * khi SỬA mẫu, vì ở đó mọi chi tiết khách không nhắc tới phải còn nguyên.
 */
const GARMENT =
  "Made to be produced and worn: every piece is a real garment decal about 5 to 8 cm wide, cut and engraved by laser from one thin sheet, weeded by hand and heat-pressed on the chest of a shirt or on a cap. It is as simple as a good sportswear logo: few, large, solid shapes that can be counted at a glance and read from two metres away. Every added line, gap and strip is about one thirtieth to one twentieth of the piece's width, even in width, with blunt or rounded ends, so the difference from the plain logo is obvious at once. No hairlines, needle-thin tips, slivers, crumbs, flying fragments, dense hatching, contour-map lines, fur, scenery, foliage or filigree. The outline is compact and smooth: nothing sticks far out from the body of the piece. Where a treatment leaves room for doubt, choose the simpler version.";

/**
 * Các lối vẽ lại logo tự do của D222, chỉ còn dùng khi SỬA một mẫu đã làm theo các lối đó: điều phải giữ là nhận ra được logo, không phải
 * từng nét của nó.
 */
const MIX_LOGO_REF =
  "Reference image 1 is the customer's logo (a clean graphic, or a photo of a physical sample). It is the subject of every panel and must be recognised within a second by its subject, pose, facing direction and signature features. It is the starting point, not the result: each treatment redraws, splits, extends, repeats, mirrors, inverts or crops it, and that treatment decides how the logo looks in its panel. A panel that looks like reference image 1 with a few small marks added has failed. Never make the subject clumsy or turn it into another one. If reference image 1 contains lettering, that complete lettering is present in EVERY panel, spelled exactly, in its own letterforms and readable at once, placed close to the symbol so the two read as one design; this holds even when a treatment does not mention it or says there is no lettering. Leaving it out is a failure. Never copy its colours, its plain background or the surface it lies on, its perspective, its lighting or any relief.";

const MIX_STYLISATION =
  "These are bold, original proposals in which the logo itself is transformed; they are not one logo placed on a set of differently shaped plates. Unless a panel's treatment explicitly describes a plate, there is NO plate, tag, badge, label, patch, frame, ring or background shape behind or around the logo: the piece is cut to exactly the contour its treatment describes and lies directly on the backdrop, which shows through every gap and opening. Never add a plate or an outline to be safe, and never fall back to the plain original logo: the change each treatment describes is the whole point, so draw it completely, precisely and with confidence, clearly visible even at thumbnail size. Everything else stays calm: no extra effects, patterns or ornaments. Never add words, letters, numbers, other brands' symbols or new colours.";

/**
 * Kiểu "đổi bên trong logo" (D219), thay cho LOGO_REF: câu chung kia cấm vẽ lại MỌI nét của logo, còn ở đây các nét BÊN TRONG biểu tượng
 * chính là thứ phải thay. Đường bao và chữ thì vẫn giữ tuyệt đối.
 */
const INSIDE_LOGO_REF =
  "Reference image 1 is the customer's logo (a clean graphic, or a photo of a physical sample). Its OUTLINE is fixed: trace the outer silhouette of the symbol exactly, with the same pose, proportions and tilt, every point, notch, gap and separate part, and place the lettering exactly where it is, at the same size, letter for letter. Only the lines and shapes INSIDE the symbol's silhouette are replaced, by each panel's treatment. Never copy its colours, its plain background or the surface it lies on, its perspective, its lighting or any relief.";

const INSIDE_STYLISATION =
  "The piece IS the logo itself: the symbol and every letter are cut along their own outer contours and lie directly on the backdrop, arranged as in reference image 1. There is no plate, tag, badge, patch, frame, ring, outer border, halo or background shape behind or around them. The outline is identical in every panel: laid on top of each other, the silhouettes would coincide exactly. What changes from panel to panel is only the treatment inside the symbol. Draw that treatment completely and precisely, exactly as its panel describes it, following the volumes of the symbol; its marks stay inside the silhouette and never reshape it, and the small features that make the symbol recognisable stay readable. The lettering stays solid and plain in every panel unless the logo has no symbol at all. Never add words, numbers, other symbols or new colours.";

/** Câu của INSIDE_LOGO_REF bảo thay hết nét bên trong; khi SỬA mẫu (D221) thì nét bên trong lấy theo mẫu cũ, không thì AI vẽ bỏ bớt. */
const INSIDE_REPLACED = "Only the lines and shapes INSIDE the symbol's silhouette are replaced, by each panel's treatment.";
const INSIDE_FROM_EARLIER = "The lines and shapes INSIDE the symbol's silhouette come from each panel's earlier proposal (see below), every one of them, not from this image.";

/** Logo dạng huy hiệu: nền và khung sẵn có của logo là một phần của hình, phải giữ. */
const INSIDE_BADGE =
  "This logo is a badge: its own background plate, border and lettering are part of the logo and stay exactly as they are in reference image 1, and that badge outline is the outer shape of the piece. Only the inside of the symbol on it changes; add no further plate or frame.";

/**
 * SỬA mẫu đã gửi (D221): ảnh các mẫu cũ đi kèm làm ảnh tham chiếu 3 trở đi, đúng thứ tự ô. Không có ảnh thì AI vẽ ra một mẫu khác hẳn dù
 * lời tả giống, khách sẽ thấy là không sửa mà làm lại.
 */
const fixRef = (n: number, mix: boolean) =>
  `${n === 1 ? "Reference image 3 is our own earlier proposal" : `Reference images 3 to ${n + 2} are our own earlier proposals`} for this logo, already reviewed by the customer. ${n === 1 ? "The piece" : "Each panel"} rebuilds its earlier proposal faithfully: the same outer shape, layout, motifs, line directions and proportions, recognisable at a glance as the same design. Every opening, line and small detail visible in it is still there, in the same place and the same number, unless the treatment explicitly removes it: never drop, merge, add or move one. Change ONLY what the treatment says has changed, and make that change clearly visible. Take only the design from ${n === 1 ? "this image" : "these images"}: colours and texture always come from reference image 2, ${mix ? "and the logo is drawn the way the earlier proposal draws it" : "the logo's own shapes from reference image 1"}.`;

/**
 * Kiểu tự do hay có khoảng cắt trống ngay cạnh nét khắc: nền chụp tối trùng màu mặt sau đen thì không phân biệt được đâu là lỗ, đâu là nét
 * khắc (thử trên YYB-033). Chỉ cho hàng khắc; hàng cắt không có màu thứ hai.
 */
const MIX_BACKDROP = "a plain muted backdrop colour that is clearly lighter or darker than BOTH faces of the material (pale warm off-white when neither face is pale, a muted mid tone when one of them is), so that the silhouette stands out at once and an opening is never mistaken for an engraved mark; the same backdrop in every panel";
const PLAIN_BACKDROP = "deep charcoal behind a light material, soft warm light grey behind a dark one, the same backdrop in every panel";

/** Cách chụp: ảnh trình bày mẫu cho khách chứ không phải ảnh catalog đối chiếu chất liệu (D159). */
const PRESENTATION =
  `Presentation: high-end studio product photography, the way a design studio shows a concept to a client. The soft light comes slightly from the upper left so that the engraved or cut edges, the material's own sheen and its texture read clearly. Each piece fills most of its panel, on a seamless solid matte backdrop that makes it stand out: ${PLAIN_BACKDROP}. The whole image is fully opaque.`;

const MATERIAL_REF =
  "Reference image 2 is a two-panel material photo from our workshop: LEFT panel = FRONT material, RIGHT panel = BACK material. Take only texture, colour, pattern and gloss from the panels and reproduce them faithfully (a mirror material stays mirror-bright, glitter stays glittery, fabric keeps its weave). Never copy the shape, holes, labels, rulers, tables or backgrounds visible in the sample photo. Every panel uses this one material; it never changes from panel to panel.";

/** Giới hạn của chất liệu theo công nghệ: câu này thắng mọi chi tiết trong kiểu cách điệu của từng ô. */
function materialLimits(m: StylizeMaterialForPrompt): string {
  const kind = finishKindOf(m);
  const faces = faceClause(kind, m);
  const colours = faces ? ` Colours of this material, as a cross-check (quoted Vietnamese names are our workshop's labels): ${faces}.${kind === "ENGRAVE" ? " Never swap the two faces." : ""}` : "";
  if (kind === "CUT") {
    return `SINGLE-LAYER CUT-ONLY material (technique: ${clean(m.printTech) || "laser cutting"}). Every piece is ONE thin flat layer of the FRONT material (LEFT panel only), shaped purely by cutting: outer contour cuts, and cut-out openings through which the panel background shows. There is no engraving, no second colour or second material, no recessed area and no printed mark anywhere; the RIGHT (back) panel is not used. If a treatment below mentions engraving or a second colour, render those marks as wide cut-through slots or openings instead. Whatever remains after cutting holds together as pieces that could really be handled.${colours}`;
  }
  return `TWO-LAYER LASER-ENGRAVED material (technique: ${clean(m.printTech) || "laser engraving"}). Every piece is cut from one thin two-layer sheet. Wherever the surface is untouched it shows the FRONT material (LEFT panel); wherever the laser engraves, a hair below the surface, it shows the BACK material (RIGHT panel). These are the only two looks on the piece: no third colour, no printing. Engraved marks are bold and clearly spaced, and in total the engraved area is always clearly SMALLER than the untouched FRONT surface, because engraving a large area scorches the material: never engrave away a whole background or any large solid fill. If a treatment below would do that, use lines or dots there instead. ${ENGRAVE_LOOK} The two materials must be clearly distinguishable so every engraved line reads.${colours}`;
}

type PanelIdea = Pick<StylizeIdea, "prompt" | "approach">;

/** Danh sách ô theo thứ tự đọc, có hàng / cột làm điểm neo (cùng cách với catalog, D105). */
function panelLines(ideas: PanelIdea[], cols: number, rows: number, fix?: boolean): string[] {
  const lines = ideas.map((idea, i) => `Panel ${i + 1} (row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1})${fix ? `, revising reference image ${i + 3}` : ""}${idea.approach ? ` [${APPROACH_NOTE[idea.approach]}]` : ""}: ${clean(idea.prompt)}`);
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
  /** có `approach` = kiểu mặc định, mỗi ý một lối (D222, D223); không có = kiểu trên tấm, hoặc ảnh làm trước D222 */
  ideas: PanelIdea[];
  note: string;
  /** các kiểu theo gu xưởng học từ mẫu thật (D162) */
  curated?: boolean;
  /** các ý tưởng do AI tự nghĩ cho riêng logo này (D218) */
  free?: boolean;
  /** chỉ đổi phần cắt khắc bên trong hình logo, giữ nguyên đường bao, không có tấm nền (D219) */
  inside?: boolean;
  /** sửa các mẫu đã gửi, ảnh từng mẫu là ảnh tham chiếu 3 trở đi theo thứ tự ô (D221) */
  fix?: boolean;
}): string {
  const { cols, rows, ideas, free, inside, fix } = input;
  // cả hai chế độ đều nhắm tới một cái mác thật, tiết chế; khác nhau ở đoạn dặn cách dựng tấm
  const curated = input.curated || free;
  const n = ideas.length;
  // một ảnh có ý nào giữ nguyên logo thì cả ảnh theo luật đó (D223); chỉ toàn lối cũ mới là vẽ lại tự do
  const keep = !inside && ideas.some((i) => keepsLogo(i.approach));
  const mix = !inside && !keep && ideas.some((i) => i.approach);
  const grid = `a strict grid of ${cols} column${cols > 1 ? "s" : ""} and ${rows} row${rows > 1 ? "s" : ""}, equal panels separated by thin white gutters`;
  const single = inside ? "cut along the logo's own outline, with a custom treatment inside the symbol" : keep ? "with the logo traced unchanged and one simple, striking idea added to it" : mix ? "in a bold, original reinterpretation of the logo itself" : curated ? "as a tasteful, ready-to-produce fashion label" : "with a striking custom design";
  const many = fix
    ? "Every panel is a revised version of one earlier design for the SAME logo, made as ONE thin flat piece from the SAME workshop material and photographed top-down, as listed below."
    : inside
    ? "Every panel shows the SAME logo with exactly the SAME outline, at the same size and position, cut from the SAME thin flat workshop material and photographed top-down. Only the treatment inside the symbol differs from panel to panel, as listed below."
    : keep
    ? "Every panel shows the SAME logo, traced identically from reference image 1 at the same size, with a DIFFERENT single simple idea added to it, made as a thin flat cut piece from the SAME workshop material and photographed top-down, as listed below."
    : mix
    ? "Every panel is a different, daring reinterpretation of the SAME logo, the kind a design studio with a strong point of view would show a fashion brand, made as a thin flat cut piece from the SAME workshop material and photographed top-down, as listed below."
    : curated
    ? "Every panel is a different tasteful fashion label design for the SAME logo, the kind a clothing brand would really sew onto a garment, made as ONE thin flat piece from the SAME workshop material and photographed top-down, as listed below."
    : "Every panel is a different, striking design for the SAME logo, made as ONE thin flat piece from the SAME workshop material and photographed top-down. The designs differ in outer shape and composition, not just in their border, as listed below.";
  const board =
    n === 1
      ? `Create one premium design-proposal photo of a customer's logo, made as ONE thin flat piece of our workshop material ${single}, photographed top-down.`
      : `Create one premium design-proposal board for a customer's logo: ${grid}. ${many}`;
  return [
    `${board} Never show the piece on a product, tag, card or keychain; never add holes, rings or hands.`,
    inside ? (fix ? INSIDE_LOGO_REF.replace(INSIDE_REPLACED, INSIDE_FROM_EARLIER) : INSIDE_LOGO_REF) : keep ? KEEP_LOGO_REF : mix ? MIX_LOGO_REF : LOGO_REF,
    inside ? INSIDE_STYLISATION : keep ? KEEP_STYLISATION : mix ? MIX_STYLISATION : free ? FREE_STYLISATION : curated ? CURATED_STYLISATION : STYLISATION,
    input.badge && inside
      ? INSIDE_BADGE
      : input.badge && keep
      ? "This logo is a badge: its own background plate and border are part of the logo and are traced unchanged with it. Never put it on a further plate."
      : input.badge && mix
      ? "This logo is a badge: its own background plate and border are part of the logo and follow the same rules as the rest of it. Never put it on a further plate."
      : input.badge
      ? "This logo is a badge: it has its own background plate and border. Where a treatment does not say otherwise, keep that badge outline as the outer shape of the piece."
      : "",
    (keep || inside || free) && !mix && !fix ? GARMENT : "",
    MATERIAL_REF,
    fix ? fixRef(n, mix) : "",
    `What this material allows (fixed by our workshop from its production technique; it overrides any conflicting detail in a panel's treatment): ${materialLimits(input.material)}`,
    [n === 1 ? "Treatment:" : "Treatments, panel by panel in reading order (left to right, top to bottom):", ...panelLines(ideas, cols, rows, fix)].join("\n"),
    FLAT_LOOK,
    (keep || mix) && finishKindOf(input.material) === "ENGRAVE" ? PRESENTATION.replace(PLAIN_BACKDROP, MIX_BACKDROP) : PRESENTATION,
    [
      "Rules:",
      n > 1 ? "- Same camera, lighting and backdrop in every panel; each piece is centred in its panel with a little margin around it." : "",
      n > 1
        ? fix
          ? "- Each panel stays true to its own earlier proposal; never blend two designs or make them more alike."
          : inside
          ? "- The outline, size and lettering are the same in every panel; the insides of the symbol look clearly different from each other at a glance."
          : keep
          ? "- Compare the panels before finishing: the logo's outline, shapes and gaps are identical in all of them and identical to reference image 1; only the added idea differs, and it differs clearly at a glance. A mark drawn inside the logo in one panel appears in NO other panel: where a panel's treatment names no mark inside a shape, that shape is one plain solid surface. If the logo has lettering, it appears complete and correctly spelled in every panel."
          : mix
          ? "- Placed side by side, the pieces have clearly different silhouettes or are clearly drawn in different ways; the viewer recognises the same logo in all of them. If the logo has lettering, count it: it appears complete and correctly spelled in every panel."
          : curated
          ? `- Each design is clearly its own, by outer shape ${free ? "and" : "or"} layout, and all of them share the same refined, wearable taste. The logo stays the same.`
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
