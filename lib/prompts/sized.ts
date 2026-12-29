import type { ColourZones } from "@/lib/imaging/sized-guide";
import type { VariantLetter } from "@/lib/materials/variants";
import { faceClause, faceWords, finishWord, type FaceInfo } from "./face-words";
import { FINISH_LABEL, type FinishKind } from "./finish";

/**
 * Lời dặn của ảnh catalog ĐÚNG CỠ THẬT (docs/DECISIONS.md D227). Thứ tự ảnh gửi AI: ảnh 1 = logo, ảnh 2 = ẢNH DẪN BỐ CỤC (bản ghép đúng
 * cỡ do máy chủ dựng, lib/imaging/sized-guide.ts), ảnh 3 trở đi = ảnh từng chất liệu theo thứ tự ô (các biến thể của một chất liệu dùng
 * chung một ảnh). AI vẽ lại ảnh dẫn thành ảnh chụp thật: hình theo logo, họa tiết nằm đâu và to bao nhiêu theo ảnh dẫn, màu và chất bề
 * mặt theo ảnh chất liệu.
 *
 * Lời dặn này KHÔNG lấy từ mẫu prompt CATALOG trong CSDL: mẫu đó dặn AI tự bày họa tiết theo cả tấm mẫu, trái hẳn việc phải giữ đúng
 * chỗ cắt. Ba điều rút ra khi thử với model thật (nano banana 3), sửa lời dặn thì phải giữ:
 * 1. Ô có họa tiết KHÔNG ghi tên màu của xưởng: tên đó tả cả tấm, AI đọc xong thì đảo họa tiết hoặc vẽ thêm màu mà mẩu cắt không có.
 * 2. Decal chuyển màu ghi các màu ĐO trên mẩu cắt (`zones`), theo thứ tự từ trên xuống hoặc từ trái sang.
 * 3. Không gọi tên họa tiết (sóng, rằn ri, hình học): gọi tên là AI vẽ cả họa tiết đó thu nhỏ lên miếng decal.
 */

export type SizedPromptCell = FaceInfo & {
  kind: FinishKind;
  /** chất liệu trơn (surfacePattern = "tron"): ghi tên màu như ảnh catalog thường */
  plain: boolean;
  /** decal chuyển màu: các màu đo trên mẩu cắt đúng cỡ của ô này */
  zones?: ColourZones | null;
  /** chữ cái biến thể (D170): các ô liền nhau của một chất liệu, mỗi ô cắt ở một chỗ khác trên tấm */
  variant?: VariantLetter | null;
};

/** Tấm decal mẫu, số tròn để nói với AI. */
const SHEET = { w: 5, h: 11 };

const cm = (x: number) => String(Math.round(x * 10) / 10);
const pct = (x: number) => String(Math.max(1, Math.round(x * 100)));

/** Mỗi ô một dòng. `firstRef` = số của ảnh chất liệu đầu tiên. */
function cellLines(cells: SizedPromptCell[], cols: number, firstRef: number): string[] {
  let ref = firstRef - 1;
  let groupFirst = 0;
  return cells.map((c, i) => {
    const continues = !!c.variant && c.variant !== "a" && i > 0;
    if (!continues) {
      ref++;
      groupFirst = i;
    }
    const where = `Cell ${i + 1} (row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}) = image ${ref}`;
    const hues = c.zones?.names.length ? `hues of this piece measured on image 2, ${c.zones.axis}: ${c.zones.names.join(", then ")}; no other hue of the sample sheet appears on the piece` : "";
    if (continues) {
      return [`${where}: same material and type as cell ${groupFirst + 1}`, "a different part of the same sheet, exactly as image 2 shows it", hues].filter(Boolean).join("; ");
    }
    const head = `${where}: ${FINISH_LABEL[c.kind]}`;
    if (c.plain) return [head, faceClause(c.kind, c), "plain, no pattern"].filter(Boolean).join("; ");
    const engrave = c.kind === "ENGRAVE";
    const finish = finishWord(c.surfaceFinish);
    const back = engrave ? faceWords(c).back : "";
    return [
      head,
      finish && `${engrave ? "face" : "surface"} finish: ${finish}`,
      back && `engraved marks = BACK panel: ${back}`,
      hues ? `colour transition; ${hues}` : `patterned; ${engrave ? "pattern and colours of the face" : "pattern and colours"} exactly as image 2 shows them`,
    ]
      .filter(Boolean)
      .join("; ");
  });
}

/**
 * `size` = cỡ thật của logo (cm). `turned` = mẩu được cắt trên tấm mẫu xoay ngang (logo ngang dài hơn bề rộng tấm), để nói đúng mẩu
 * chiếm bao nhiêu phần của tấm.
 */
export function sizedCatalogPrompt(cells: SizedPromptCell[], grid: { cols: number; rows: number }, size: { w: number; h: number }, opts: { turned?: boolean } = {}): string {
  const n = cells.length;
  const total = grid.cols * grid.rows;
  const refs = cells.filter((c, i) => !(c.variant && c.variant !== "a" && i > 0)).length;
  const last = 2 + refs;
  const shared = refs < n;
  // mẩu nằm ngang hay dọc trên tấm 5 x 11 cm
  const across = opts.turned ? size.h : size.w;
  const along = opts.turned ? size.w : size.h;
  const zoom = SHEET.w / across;
  const kinds = new Set(cells.map((c) => c.kind));
  const types = [
    kinds.has("CUT") &&
      "- CUT-ONLY: a single layer of the FRONT material, die-cut exactly to the shape image 2 shows. Outlines and lines of the logo artwork are not a second colour here: the material runs right up to the cut edge, and every narrow gap or opening that image 2 shows inside the piece is cut clean through (the grey surface underneath shows through it). No rim, no outline, no engraving, no second colour.",
    kinds.has("ENGRAVE") &&
      "- ENGRAVED: two layers. The face is the FRONT material. Wherever image 2 shows the back-layer colour (the logo's outline and inner lines, and the thin rim around the piece) the laser has engraved a hair below the face and the BACK material shows, matt. The outer edge of the piece is exactly as image 2 draws it: where image 2 ends in a back-layer line or rim, that line keeps the width image 2 gives it and nothing of the front material lies outside it, not even a hairline. Engraved lines look slightly recessed (a tiny step, with a faint shadow along the edge nearest the light), never raised, never chrome, never a glued-on emblem.",
  ].filter(Boolean);
  const empty = n < total ? (n + 1 === total ? `Cell ${total} stays` : `Cells ${n + 1} to ${total} stay`) + " completely empty (plain white), as in image 2." : "";

  return `Create ONE photorealistic product-sample sheet by re-photographing image 2: a strict grid of ${grid.cols} columns and ${grid.rows} rows, ${total} equal cells separated by thin white gutters. ${n < total ? `Each of the first ${n} cells` : "Every cell"} is a studio macro photograph of one small finished logo patch lying on a seamless light-grey surface.${empty ? ` ${empty}` : ""}

THE INPUT IMAGES AND WHAT EACH ONE DECIDES

Image 1 = the customer's logo artwork. It decides the SHAPE only: the exact silhouette, notches, curves and inner lines and, where the logo has lettering, every letter (same spelling, same letterforms, same spacing). Never copy its colours or its background, and never add anything it does not have (no extra lines, shapes, ornaments or text).

Image 2 = the LAYOUT GUIDE: a flat digital paste-up of this very sheet, already in the final layout (same ${grid.cols} x ${grid.rows} grid, same cell order, every piece at its final place, size and orientation). Each piece in it was cut by computer, at true physical size, out of a phone photo of that cell's real material: the patch is only ${cm(size.w)} cm wide and ${cm(size.h)} cm tall, cut from a sample sheet of ${SHEET.w} x ${SHEET.h} cm. Image 2 therefore decides, for every cell:
- which part of the material's pattern lies on which part of the logo: every band, check, stripe, motif and colour transition stays exactly where image 2 has it;
- the SCALE of the pattern relative to the logo: the same number of pattern repeats across the patch as in image 2, no more and no fewer;
- where the front layer shows, where the back layer shows, and where openings are cut through.
Image 2 does NOT decide image quality. It was enlarged from a small phone photo, so it is blurry and flat, has no real light, and its colours are a little dull. Never copy its blur, softness, noise or flat pasted-sticker look.

Images 3 to ${last} = one photo per material, in cell order${shared ? " (a material that fills several cells has ONE photo; each cell's line below names its image)" : ` (image 3 = cell 1 ... image ${last} = cell ${n})`}. Each carries a white header strip: \`CELL n\`${shared ? " (or `CELLS n-m`)" : ""} is its cell number, LEFT = FRONT face and RIGHT = BACK face. They show the whole ${SHEET.w} x ${SHEET.h} cm sample sheet, a much wider view than the ${cm(size.w)} cm patch. They decide what the material physically IS: its true colours, its gloss or matt-ness, and its micro-texture (woven threads and twill ribs, embossed grain, metallic foil sheen, printed lines). Never copy their shape, hole, ruler, table, labels or background, and never draw the strip, its number or its words.

THE TASK
Turn image 2 into a real studio photograph without redesigning it. Work cell by cell, as a faithful enhancement: the outline of the piece, and the arrangement of dark and light areas and of colours inside it, stay where image 2 has them. What changes is only the photographic quality: sharpness, real material texture, real light, shadow and thickness. Image 2 is the tracing, images 3-${last} are the material, image 1 is the cutting die.

SCALE AND PLACEMENT RULES (the most important rules: whenever image 2 and a material photo seem to disagree about the pattern, image 2 is right, even where image 2 looks odd)
1. Close-up. The patch is tiny: it covers only about ${pct(across / SHEET.w)}% of the sample sheet's width and ${pct(along / SHEET.h)}% of its length. The camera is therefore very close and the pattern looks LARGE on the piece, exactly as large as in image 2${zoom >= 1.3 ? ` and about ${cm(zoom)} times larger than it looks on the whole sheet in the material photo` : ""}. Do not shrink the pattern to show more repeats; do not re-tile, shift, rotate, mirror or tidy it.
2. Only what the patch covers. A colour, band, check or motif that is on the sample sheet but not in that cell of image 2 is NOT on the piece. With a large pattern the patch can hold less than one repeat (for example a single place where two big checks meet, or only two or three hues of a rainbow sheet): keep it exactly so, and never complete, repeat or re-centre the pattern.
3. Same count for small patterns. In small regular patterns (carbon-fibre weave, honeycomb, micro-checks, twill ribs, repeated small motifs) the repeats keep the size they have in image 2: count them across the piece in image 2 and draw the same number, not fewer and bigger, not more and smaller.
4. Light stays light, dark stays dark. Whatever is dark in image 2 is dark in the result and whatever is light is light. Never invert a pattern: dark blocks separated by thin light lines stay dark blocks with thin light lines.
5. Colour by place. On colour-transition materials every spot of the piece has the hue image 2 has at that spot, only cleaner and well exposed; the cell's line below lists those hues in order.
6. Nothing extra. Where image 2 shows a plain ground, or a plain ground between motifs, it stays plain: never add a second pattern, grid, tiles, waves, stitching or embossing that image 2 does not show. Fine grain and weave keep the size they have in image 2.
7. Photo flaws are not material. A small bright speck, glare patch or dust spot inside a piece of image 2 is a flaw of the phone photo: paint over it with the material around it. Never turn it into a bead, hole, rivet, eye, patch or second material.

PRODUCT TYPES (fixed by the workshop for each cell; image 2 already shows them)
${types.join("\n")}
On every material, fabrics included, the cut edge is a clean laser cut exactly on the outline: no fraying, no loose threads or fibres sticking out beyond the outline, no stitching.

CELLS, in reading order (left to right, top to bottom); quoted names are the workshop's own colour labels, a cross-check only:
${cellLines(cells, grid.cols, 3).join("\n")}${empty ? `\n${empty}` : ""}

LOOK (as important as the scale and placement rules)
A real studio product photograph, not a 3D render and not a sticker mock-up:
- Each piece is a real die-cut patch about 0.5-1 mm thick lying flat on a seamless, very light cool-grey studio surface (about RGB 226, 228, 232), the same tone in every cell. The camera is almost directly above, so the piece keeps the outline, position and orientation it has in image 2.
- Soft, large studio light from the upper left. A soft, realistic contact shadow falls to the lower right. The cut edge is clean with a tiny bevel, and the thin side wall is just visible on the shadow side.
- Macro sharpness across the whole piece: single threads, ribs, grain and printed lines are crisp, and the material's own surface relief is visible (woven fabric looks woven, embossed film looks embossed, metallic film has a soft directional sheen, matt film stays matt, smooth film stays smooth: never add a fabric weave to a smooth material).
- Fabrics are thin decal fabrics with fine threads in scale with a ${cm(size.w)} cm patch (a single thread is a fraction of a millimetre): never thick yarn, knitting, wool felt or tapestry.
- Colours: neutral white balance and correct exposure. Keep each material's own hues as in its photo: gold stays gold, navy stays navy, black stays deep black, white is clean white rather than grey, greys stay neutral. Do not recolour and do not add tints.
- Same camera, light, background and piece size in every cell; the piece is large in its cell, as in image 2.

RULES
- The same grid and cell order as image 2: ${n < total ? `${n} pieces in the first ${n} cells, the remaining cells empty and plain white` : `exactly ${n} cells, one piece in each`}, thin white gutters, nothing else.
- No text, numbers, labels, captions, rulers, holes, rings, tags, frames or watermarks anywhere.
- Never swap or blend materials between cells. Before finishing, check every cell twice: against its cell in image 2 (same pattern position, same pattern scale, same layers and openings) and against its material photo (same colour and finish).`;
}
