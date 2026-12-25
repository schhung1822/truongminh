import { placementWords, type LogoPlacement } from "@/lib/design/placement";
import { faceWords, type FaceInfo } from "./face-words";
import { finishKindOf } from "./finish";

/**
 * Lời dặn AI cho hai việc thêm ở D146. Phép tính thuần, không phụ thuộc CSDL, có test.
 *
 * 1. LÀM LOGO THEO MẪU THAM CHIẾU (renderRefLogoPrompt): khách đưa ảnh một mẫu logo thành phẩm họ thích (nhãn dệt, patch
 *    cao su, miếng thêu, tem kim loại...) và muốn logo của mình làm đúng kiểu đó. Ảnh tham chiếu: 1 = logo của khách,
 *    2 = ảnh mẫu, 3 = chất liệu của xưởng (chỉ khi người dùng chọn chất liệu).
 *    Khác hẳn lời dặn catalog / thiết kế (lib/prompts/defaults.ts): ở đó tấm logo LUÔN là decal mỏng phẳng (FLAT_LOOK) và
 *    kiểu hàng do công nghệ của chất liệu quyết định. Ở đây cách làm (độ dày, độ nổi, viền, đường may) lấy theo MẪU, nên
 *    không chép FLAT_LOOK vào. Điểm phải giữ chặt: chỉ lấy CÁCH LÀM của mẫu, không bao giờ chép hình, chữ, tên thương hiệu
 *    trên mẫu (mẫu thường là hàng của một thương hiệu khác).
 * 2. GẮN LOGO LÊN SẢN PHẨM (renderOnProductPrompt): ảnh tham chiếu 1 = ảnh logo thành phẩm vừa tạo ở việc 1, 2 = ảnh sản
 *    phẩm (người dùng tải lên, hoặc một mẫu trong kho Pinterest). Giữ nguyên sản phẩm và khung cảnh, chỉ thêm tấm logo.
 *
 * Hai lời dặn này nằm trong mã (chưa đưa vào Quản trị > Prompt) vì còn mới, cần chỉnh qua vài lượt thử thật trước đã.
 */

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * D188. Hai ảnh, hai VAI, nói thẳng ngay đầu lời dặn. Đo bằng model thật (kie.ai, gpt-image-2-5): khi chỉ dặn "ảnh 1 là logo,
 * ảnh 2 là mẫu" thì model hay trộn vai, và hỏng theo hai kiểu khách đã gặp:
 *  - logo của khách là ảnh chụp một tấm thành phẩm (patch, tem, huy hiệu): model lấy luôn hình dạng, màu nền, khung của tấm
 *    đó và chỉ "đặt hình của mẫu" lên, tức là NGƯỢC (hình của mẫu mặc áo của logo);
 *  - chỉ đổi kiểu vẽ, không đổi chất liệu (mẫu in nổi trên giấy mà ra miếng thêu).
 * Cách sửa đã thử đúng: ảnh 1 = "tệp hình" (chỉ biểu tượng và chữ, bỏ hết cái tấm vật lý trong ảnh), ảnh 2 = "mảnh để bắt
 * chước" (cả hình dạng, nền, chất liệu, bề mặt, cách áp hình), thêm câu kiểm tra cuối. Thứ tự gửi ảnh vẫn là logo trước,
 * mẫu sau (lib/jobs/process.ts), không đổi.
 */
/**
 * D192. Logo khách gửi thường là BẢN DUYỆT MẪU của xưởng: cái logo vẽ trên trang trắng, quanh nó có ghi chú sản xuất (tên người đặt
 * kèm số mẫu như "a sơn 12", kích thước "2x2cm", đường đo). Thử thật (nano-banana-3): không dặn gì thì model đúc luôn mấy dòng đó
 * lên tấm, 2/2 lượt. Câu này đi ngay sau phần tả ảnh logo, ở cả lời dặn một logo lẫn lời dặn gộp nhiều logo.
 * Nhánh CÓ chọn chất liệu của xưởng dùng bản ngắn SHEET_NOTES_SHORT và không thêm ý (4) vào câu kiểm tra cuối: lời dặn nhánh đó vốn
 * đã dài, kèm ghi chú 1.000 ký tự của sale phải còn dưới 5.000 ký tự (giới hạn của Seedream, MiniMax, Qwen ở lib/providers/kie-models.ts).
 */
const SHEET_NOTES = `It is often a workshop approval sheet: the logo drawn on a blank page with production notes typed or written around it. Those notes are NOT part of the logo and must never appear on the piece: a person's name or nickname with a sample number (for example "a sơn 12"), a size ("2x2cm", "5x3cm", "7cm"), measuring lines, arrows and order codes. They usually sit apart from the logo, above, below or beside it, in a plain typeface unlike the logo's own lettering. If the sheet shows the same logo twice (a drawing and a photo, or two sizes), use it once.`;

const SHEET_NOTES_SHORT = `Notes around the logo on an approval sheet (a name with a number like "a sơn 12", a size like "2x2cm", measuring lines) are NOT part of the logo: never put them on the piece.`;

const ARTWORK_ONLY = `Treat it as a flat digital file that contains only a symbol and/or lettering. If it looks like a photo of a physical piece (patch, plate, coin, label, badge, sticker), IGNORE the piece completely: its shape, outline, border, frame, corner marks, background panel, base colour, material, texture, relief and shadow are NOT part of the artwork and must not appear in the result. Only the symbol and the lettering are taken.`;

const SAMPLE_SUPPLIES = `It supplies the whole physical piece: its kind, shape and outline, base colour, material, surface texture and gloss, thickness, relief, border and edge finish, and the technique by which its artwork is applied (ink, deboss, emboss, embroidery, engraving, moulding...). The artwork on the sample (its logo, symbols, letters, brand name) is NOT used and must not appear anywhere in the result. If the sample photo shows several pieces or other objects, follow only its main piece.`;

const rolesHead = (hasMaterial: boolean) => `TWO IMAGES, TWO ROLES. Read this first.

IMAGE 1 = ARTWORK FILE (the customer's logo). ${ARTWORK_ONLY} ${hasMaterial ? SHEET_NOTES_SHORT : SHEET_NOTES}

IMAGE 2 = PIECE TO IMITATE (the design sample the customer wants to follow, made by a workshop). ${SAMPLE_SUPPLIES}`;

const ROLES_IMAGE_3 = `IMAGE 3 = MATERIAL SAMPLE from our workshop (described under Material below): the piece is made from this material instead of the sample's own material.`;

/**
 * Cố ý KHÔNG liệt kê loại tấm ("nhãn dệt, miếng thêu, patch...") và KHÔNG có đoạn "vừa khít hình vào tấm": thử thật cho thấy
 * những chữ đó kéo model về miếng thêu / đĩa kim loại ngay cả khi mẫu là chữ in nổi trên giấy (ca mẫu Pinterest đầu tiên của
 * khách). Hình dạng của tấm đã nằm trong "shape and outline" của ảnh 2.
 */
const TASK = `TASK: photograph one finished piece that is the piece of image 2 (same kind, same material, same finish, same way of applying artwork) but carrying the artwork of image 1 instead of its own. Reproduce the artwork of image 1 exactly: symbol, letterforms, proportions and spacing, without redrawing, restyling or adding anything. Render it with the technique of the sample's artwork, in the same place, with a similar margin.`;

const finalCheck = (hasMaterial: boolean) =>
  `FINAL CHECK before answering: (1) the symbol and letters are those of image 1 and nothing of image 2's artwork; (2) the piece has no shape, frame, corner marks or base colour taken from image 1; (3) ${hasMaterial ? "the construction and finish are those of image 2 and the material is that of image 3" : "the material and finish are those of image 2; (4) no name, sample number or size note from an approval sheet is on the piece"}.`;

const COMPOSITION = `Composition: exactly ONE finished piece, shown whole and centred, photographed straight from above (flat lay, no tilt, everything in focus), lying on a clean, plain light-grey surface with soft, even lighting and a small natural contact shadow. Leave a generous empty margin all around the piece. Nothing else is in the frame: no hands, tools, rulers, tags, packaging, second piece or props. It must look like a real photographed product, not a 3D render or a flat graphic.`;

const NO_TEXT = `Do not write any text, numbers or captions in the image. The logo's own letters are the only text.`;

const COLOUR_RULE: Record<"sample" | "logo", string> = {
  sample:
    "Colours: follow the sample. Use the colour scheme of image 2 (its base colour, artwork colour, border, thread or metal tones) and map the parts of the customer's logo onto it in the most natural way. Do not use the colours of the logo graphic.",
  logo: "Colours: keep the logo's own colours for its artwork where the technique allows; the piece itself stays in the sample's material and base colour.",
};

export type RefLogoMaterial = { printTech: string; technique?: string | null } & FaceInfo;

/** Đoạn dặn khi người dùng chọn một chất liệu của xưởng: chất liệu và màu lấy theo ảnh 3, cách làm vẫn theo mẫu. */
function materialRule(m: RefLogoMaterial): string {
  const kind = finishKindOf(m);
  const { front, back } = faceWords(m);
  const how =
    kind === "CUT"
      ? "Our workshop cuts this material from ONE flat layer: only the FRONT panel is used, the RIGHT (back) panel is not."
      : "This is a two-layer sheet: the FRONT material is the main face of the piece, and wherever the sample's construction shows a second colour or layer (border, engraved or recessed artwork, backing) use the BACK material for it.";
  const colours =
    kind === "CUT"
      ? front && `Colour of this material, as a cross-check (quoted Vietnamese names are our workshop's labels): ${front}.`
      : (front || back) &&
        `Colours of this material, as a cross-check (quoted Vietnamese names are our workshop's labels): ${[front && `FRONT panel: ${front}`, back && `BACK panel: ${back}`].filter(Boolean).join("; ")}. Never swap the two faces.`;
  return [
    `Reference image 3 is a material sample from our workshop, a two-panel photo: LEFT panel = FRONT material, RIGHT panel = BACK material. The piece is made from THIS material instead of the sample's material: take texture, colour, pattern and gloss from the panels and reproduce them faithfully (a mirror material stays mirror-bright, glitter stays glittery, fabric keeps its weave). Never copy the shape, holes, labels, rulers, tables or backgrounds visible in the material photo.`,
    `${how} Production technique of this material in our workshop: ${clean(m.printTech) || "laser"}.`,
    colours || "",
    "Colours: they come from this material, not from the logo graphic and not from the sample. From the sample keep the layout, outline style, border, proportions and the way the artwork is rendered, as far as this material allows; the piece is as thin as this sheet material really is.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * D204. Kiểu "BIẾN TẤU THEO MẪU": chủ dự án muốn "làm theo thiết kế của ảnh mẫu" nghĩa là logo của khách được SẮP XẾP LẠI theo bố cục
 * và phong cách đồ họa của mẫu (tên nằm chỗ tên của mẫu, biểu tượng nằm chỗ biểu tượng của mẫu, giữ các họa tiết sọc, chấm, đường kẻ),
 * miễn vẫn nhận ra thương hiệu gốc: tên đúng từng chữ, giữ hình biểu tượng. Khác lời dặn thường ở trên (giữ nguyên logo, chỉ mượn cái
 * tấm). Chỉ dùng khi KHÔNG chọn chất liệu của xưởng: nhánh có chất liệu đã sát giới hạn 5.000 ký tự.
 *
 * D211: KIỂU CHỮ cũng theo mẫu, logo chỉ cho NỘI DUNG chữ và hình biểu tượng. Lời dặn viết theo kiểu "SỬA CHÍNH TẤM MẪU", ảnh 1 = tấm
 * mẫu, ảnh 2 = logo, gửi AI ảnh mẫu TRƯỚC (snapshot.design.refLogo.sampleFirst, lib/jobs/process.ts). Thử thật bằng model (gpt-image-2-5):
 * kiểu cũ "ảnh 1 là logo, ảnh 2 là mẫu" chép nguyên phông của logo (logo chữ viết tay vẫn ra chữ viết tay) dù đã dặn rất kỹ; kiểu sửa tấm
 * mẫu đổi đúng phông theo mẫu, giữ nguyên hình biểu tượng và khẩu hiệu.
 */
const restyleRoles = (brandName: string) => `TWO IMAGES, TWO ROLES. Read this first.

IMAGE 1 = THE PIECE TO REWORK: a finished piece a workshop made for ANOTHER brand. If the photo shows several pieces or other objects, take only its main piece.

IMAGE 2 = THE CUSTOMER'S LOGO. Take from it only two things: the shape of its SYMBOL or monogram, and the TEXT of its words, read as plain typed text. The lettering of image 2 (font, handwriting, letter design) is thrown away.${brandName ? ` Our file calls the brand "${brandName}": write only the words of it that image 2 really shows, spelled and accented like this.` : ""} If image 2 is a photo of a physical piece, ignore that piece (shape, frame, colours, material). Production notes around the logo (a name with a number, a size) are not part of it.`;

const RESTYLE_TASK = `TASK: rework the piece of image 1 for the customer's brand, as its own designer would make the customer's version of that exact piece:
1. Keep everything physical and graphic of image 1's piece: kind, shape, outline, base colour, material, surface texture and gloss, thickness, relief, border, edge finish, artwork technique, pattern, stripes, rules and layout.
2. Where image 1 has its brand name, write the customer's name instead, at a similar size, typed in exactly the same font as the text already on image 1 (same typeface, weight, width, slant, capitals and spacing). If image 1 shows no words, use a plain typeface that suits the piece.
3. Where image 1 has its symbol or main mark, put the symbol of image 2, alone without its words, at a similar size. A monogram or emblem is a symbol, not a word: keep its exact shape. If image 2 has no separate symbol, leave image 1's mark out and let the name be the main element; if it has no words, the symbol is.
4. Replace image 1's smaller lines with the customer's own slogan if image 2 shows one, in the font of image 1's smaller lines, otherwise plain rules.
Nothing of image 1's brand stays: not its name, symbol, slogan, numbers or codes. Write no other words. The customer's name is complete, correctly spelled, letter for letter, and appears ONCE on the whole piece.`;

/** Ảnh biến tấu đánh số ngược với lời dặn thường (ảnh 1 = mẫu, ảnh 2 = logo), nên câu màu viết riêng. */
const RESTYLE_COLOUR: Record<"sample" | "logo", string> = {
  sample: "Colours: follow the sample. Keep the colour scheme of image 1's piece; the customer's words and symbol take the colours image 1's artwork had. Do not use the colours of image 2.",
  logo: "Colours: the customer's words and symbol keep the logo's own colours (those of image 2) where the technique allows; the piece keeps image 1's material and base colour.",
};

const RESTYLE_TURN = "Turn the piece so its words read left to right. Nothing that lay under or around the original piece (tape, paper, a table, a hand) is kept.";

const RESTYLE_CHECK = `FINAL CHECK before answering: (1) it is image 1's piece, shown alone; (2) every word is in the font of image 1's text, never in image 2's lettering; (3) the name is complete, spelled exactly, once only, and the symbol is image 2's; (4) no name, symbol, number or text of image 1's brand remains, and no word is invented.`;

/**
 * Lời dặn "làm logo theo mẫu tham chiếu". `material` = null khi người dùng không chọn chất liệu của xưởng (chất liệu và,
 * tùy `colorFrom`, màu lấy theo mẫu). Có chất liệu thì `colorFrom` không dùng: màu theo chất liệu.
 * `restyle` = biến tấu logo theo bố cục của mẫu (D204); chỉ có tác dụng khi không chọn chất liệu của xưởng.
 */
export function renderRefLogoPrompt(input: { material: RefLogoMaterial | null; colorFrom: "sample" | "logo"; note: string; restyle?: boolean; brandName?: string }): string {
  const note = clean(input.note) || "none";
  if (input.restyle && !input.material) {
    // phiên biến tấu tạo trước D211 ghi "Tấm mẫu ở ảnh 2 (...)" vào ghi chú; "Tạo lại" thì tấm mẫu đã là ảnh 1
    const restyleNote = note.replace(/Tấm mẫu ở ảnh 2 \(/g, "Tấm mẫu (");
    return [
      restyleRoles(clean(input.brandName ?? "").slice(0, 60)),
      `${RESTYLE_TASK}\n\n${RESTYLE_COLOUR[input.colorFrom]}`,
      `${COMPOSITION} ${RESTYLE_TURN}`,
      `Extra notes from the sales team: ${restyleNote}`,
      RESTYLE_CHECK,
    ].join("\n\n");
  }
  return [
    // Vai của từng ảnh nói ngay đầu (D188), câu kiểm tra cuối đặt sau cùng để model nhớ lúc vẽ.
    input.material ? `${rolesHead(true)}\n\n${ROLES_IMAGE_3}` : rolesHead(false),
    input.material ? TASK : `${TASK} ${COLOUR_RULE[input.colorFrom]}`,
    input.material ? materialRule(input.material) : "",
    COMPOSITION,
    `Extra notes from the sales team: ${note}`,
    NO_TEXT,
    finalCheck(!!input.material),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Số logo tối đa vẽ chung vào một ảnh (D192). */
export const REF_GROUP_MAX_LOGOS = 3;

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/**
 * Lời dặn "làm logo theo mẫu" cho NHIỀU logo trong MỘT ảnh (D192, luồng "mẫu mới gửi nhóm Zalo" khi thư mục khách có từ hai logo):
 * ảnh tham chiếu 1..N là N logo của khách (mỗi ảnh một logo), ảnh cuối là ảnh mẫu. Model vẽ N tấm cùng kiểu với mẫu, mỗi tấm mang
 * đúng một logo, chụp chung một khung và TỰ xếp bố cục theo hình dáng từng tấm (chữ ngang thì tấm dài, biểu tượng gọn thì tấm gọn).
 * Một tác vụ AI thay cho N tác vụ. Chỉ dùng khi không chọn chất liệu của xưởng (chất liệu theo mẫu).
 */
export function renderRefLogoGroupPrompt(input: { count: number; colorFrom: "sample" | "logo"; note: string }): string {
  const n = Math.max(2, Math.min(Math.floor(input.count), ORDINALS.length));
  const sample = n + 1;
  const note = clean(input.note) || "none";
  const pairs = Array.from({ length: n }, (_, i) => `the ${ORDINALS[i]} piece carries the logo of image ${i + 1}`).join(", ");
  const colours =
    input.colorFrom === "sample"
      ? `Colours: follow the sample. Every piece uses the colour scheme of image ${sample} (its base colour, artwork colour, border, thread or metal tones), and the parts of each logo are mapped onto it in the most natural way. Do not use the colours of the logo graphics.`
      : "Colours: each logo keeps its own colours for its artwork where the technique allows; the pieces themselves stay in the sample's material and base colour.";
  return [
    `${sample} IMAGES, TWO ROLES. Read this first.

IMAGES 1 to ${n} = ARTWORK FILES: ${n} different logos of the same customer, ONE logo per image. Each image is used the same way. ${ARTWORK_ONLY} ${SHEET_NOTES}

IMAGE ${sample} (the last one) = PIECE TO IMITATE (the design sample the customer wants to follow, made by a workshop). ${SAMPLE_SUPPLIES}`,
    `TASK: photograph ${n} finished pieces together in one picture. Every one of them is the piece of image ${sample} (same kind, same material, same finish, same way of applying artwork) but carries one of the customer's logos instead of the sample's own artwork: ${pairs}. Each logo appears exactly once and each piece carries exactly one logo: never merge two logos on one piece, never leave a logo out, never show a logo twice. Reproduce each artwork exactly: symbol, letterforms, proportions and spacing, without redrawing, restyling or adding anything, rendered with the technique of the sample's artwork. ${colours}`,
    `Shape of each piece: all ${n} pieces are clearly one matching set, with the sample's corner style, border, edge finish, thickness and colours. Each piece takes the proportions that suit ITS OWN logo, with a margin around the artwork similar to the sample's: a long line of lettering gets a long, low piece; a compact symbol gets a compact piece; a logo that is taller than it is wide gets an upright piece, taller than wide, even when the sample is a wide piece. Inside each logo every element keeps its place: the same lines of text, the same relative positions and sizes as in its artwork image. Never stretch, squeeze, turn or rearrange a logo to make it fit the sample's proportions or the layout of the photo.`,
    `Composition: exactly ${n} pieces, each shown whole, photographed straight from above (flat lay, no tilt, everything in focus), lying on a clean, plain light-grey surface with soft, even lighting and small natural contact shadows. Arrange them like a tidy product-set photo and choose the layout that suits their shapes and fills the frame well: long pieces stacked one above the other, compact pieces side by side, or a long piece on its own row with the compact ones in a row next to it. Keep even gaps between the pieces; they never touch or overlap and none is cut by the edge of the frame. Give the pieces a similar visual weight, so that no logo ends up tiny. The group is large in the picture: together the pieces span about three quarters of its width or of its height, with a modest empty margin all around. Nothing else is in the frame: no hands, tools, rulers, tags, packaging or props. It must look like a real photographed product set, not a 3D render or a flat graphic.`,
    `Extra notes from the sales team: ${note}`,
    `Do not write any text, numbers or captions in the image. The logos' own letters are the only text.`,
    `FINAL CHECK before answering: (1) there are exactly ${n} pieces and each logo of images 1 to ${n} is on exactly one of them, complete and unchanged; (2) nothing of image ${sample}'s artwork appears; (3) no piece has a shape, frame, corner marks or base colour taken from a logo image, and the material and finish are those of image ${sample}; (4) no name, sample number or size note from an approval sheet is on any piece.`,
  ].join("\n\n");
}

/**
 * Lời dặn cho ảnh ghép NHIỀU KIỂU (D193): ảnh mẫu là bảng nhiều thiết kế, các mẫu được chọn đã cắt riêng. Ảnh tham chiếu:
 * 1..L là logo của khách, L+1..L+S là các mẫu đã cắt. `pairs` nói tấm nào theo mẫu nào, mang logo nào (mixAssignments).
 * Khác lời dặn một mẫu: mẫu kiểu này sống nhờ bố cục và các dòng chữ phụ (mã số, "performance", QR) của một hãng khác, nên
 * phải nói rõ chỗ chữ phụ điền gì: đúng chữ sale nhập, hoặc nét kẻ / sọc, không bao giờ để model tự bịa.
 */
export function renderRefLogoMixPrompt(input: { logoCount: number; styleCount: number; pairs: { logo: number; style: number }[]; colorFrom: "sample" | "logo"; extraText: string; note: string }): string {
  const { logoCount: l, styleCount: s, pairs } = input;
  const n = pairs.length;
  const range = (from: number, count: number) => (count > 1 ? `IMAGES ${from} to ${from + count - 1}` : `IMAGE ${from}`);
  const extra = clean(input.extraText);
  const note = clean(input.note) || "none";
  const list = pairs.map((p, i) => `piece ${i + 1} = the design of image ${l + p.style + 1} carrying the logo of image ${p.logo + 1}`).join("; ");
  const colours =
    input.colorFrom === "sample"
      ? "Colours: each piece uses the colour scheme of its own design image, and the parts of the logo are mapped onto it. Do not use the colours of the logo graphics."
      : "Colours: each logo keeps its own colours where the technique allows; each piece keeps the base colour and material of its own design image.";
  const contrast = "Every part of the logo, small lettering included, must contrast strongly with the area right behind it: use a light tone on a dark panel and a dark tone on a light one.";
  const text = extra
    ? `SECONDARY TEXT: where a design has smaller secondary lines, write exactly this and nothing else: "${extra}" (split over lines if needed, keep every accent mark). Any remaining slot gets a plain rule, stripe or blank space.`
    : "SECONDARY TEXT: replace the design's secondary lines, numbers and codes with plain rules, stripes or dot patterns of the same size and place, or leave that space clean.";
  return [
    `${l + s} IMAGES, TWO ROLES. Read this first.

${range(1, l)} = ARTWORK FILE${l > 1 ? "S: the customer's logos, one per image" : ": the customer's logo"}. ${ARTWORK_ONLY} ${SHEET_NOTES_SHORT}

${range(l + 1, s)} = DESIGN${s > 1 ? "S" : ""} TO IMITATE, each cut out of a sample sheet of labels made by a workshop. Each gives a whole piece: its shape, outline, border, background, material, texture, relief, technique and INNER LAYOUT (where the main mark sits, panels, dividers, rules, stripes). The brand on it belongs to another company: its logo, symbol, mascot, name, slogan, website, serial numbers, QR code, barcode and signature marks (such as a sportswear three-stripe mark or swoosh) must not appear anywhere.`,
    `TASK: photograph ${n} finished piece${n > 1 ? "s together in one picture" : ""}: ${list}. In each, the customer's logo takes the place of the design's brand mark and brand name, reproduced exactly (symbol, letterforms, proportions), never redrawn. ${n > 1 ? "Keep the pieces clearly different from each other, each faithful to its own design." : ""}`,
    text,
    "That rule is about the words on the DESIGN images only. The customer's logo keeps ALL of its own text: a small slogan, description line or website under the name is part of the logo, so write it in full under the name, small but legible, and never turn it into rules or leave it out.",
    "Never invent words, numbers, QR codes or barcodes.",
    `${colours} ${contrast}`,
    `Composition: each piece is shown whole, photographed straight from above (flat lay, everything in focus) on a clean, plain light-grey surface with soft, even light and small contact shadows. ${l > 1 && s > 1 ? `Arrange them as a neat grid in which the ${s} pieces of one logo sit together, one row or one column per logo, whichever fills the frame better; even gaps, pieces never touch and have a similar size.` : n > 1 ? "Stack wide pieces one above the other, put compact ones side by side, with even gaps; pieces never touch and have a similar size." : ""} The group spans about three quarters of the picture. Nothing else is in the frame. It looks like a real photographed product, not a flat graphic.`,
    `Extra notes from the sales team: ${note}`,
    `FINAL CHECK before answering: (1) exactly ${n} piece${n > 1 ? "s" : ""}, each with the customer's logo complete and unchanged, every line of its text included; (2) no brand name, mark, number or code from the design images anywhere; (3) no background, frame or colour panel taken from a logo image; (4) no words other than the logo's own${extra ? " and the secondary text given above" : ""}.`,
  ].join("\n\n");
}

/** Nguồn hình gắn lên sản phẩm (D194): tấm logo thành phẩm đã tạo, tệp logo gốc của khách, hay ảnh bất kỳ sale đưa vào. */
export type OnProductSourceKind = "piece" | "artwork" | "any";

const SOURCE_ROLE: Record<OnProductSourceKind, string> = {
  piece:
    "IMAGE 1 = THE LOGO PIECE: a photo of the finished logo piece made by our workshop, lying on a plain background. Use this exact piece: the same artwork, letters, proportions, colours, material, texture, gloss, thickness, relief, border and outline. Do not redraw, restyle, recolour or simplify it, and do not add anything to it. Leave its plain background and its shadow behind: only the piece itself is used.",
  artwork:
    "IMAGE 1 = THE LOGO ARTWORK: the customer's logo as a flat digital file (symbol and/or lettering on a plain or transparent background). Reproduce the artwork exactly: same shapes, letterforms, proportions, spacing and colours; do not redraw, restyle or add anything. The file's background, any panel, frame or corner marks around the logo are NOT part of the artwork and must not appear. Apply the artwork to the product the way a real brand mark is made on that kind of surface (printed, embroidered, woven label, engraved, debossed or heat-pressed, whichever is natural for the material), as one neat mark.",
  any: "IMAGE 1 = THE LOGO TO APPLY. If it shows a finished logo piece (patch, label, plate, sticker) lying or photographed on its own, use that exact piece: same artwork, material, colours, thickness and outline, leaving its background behind. If it is a flat artwork file (symbol and/or lettering on a plain or transparent background), reproduce the artwork exactly and apply it to the product the way a real brand mark is made on that surface (printed, embroidered, woven, engraved or heat-pressed). Never redraw, restyle or add anything to the logo; any background, frame or corner marks around it are not part of it.",
};

/**
 * Lời dặn "gắn logo lên sản phẩm". `productName` (không bắt buộc) là tên sản phẩm người dùng gõ, giúp AI hiểu ảnh 2;
 * `note` là ghi chú tự do của sale ("ngực trái", "góc dưới túi"). `placement` (D194) là vị trí người dùng chỉ: khung đã vẽ trên
 * ảnh (`marker` = ảnh 2 gửi AI đã có khung đỏ nét đứt), hoặc vùng và cỡ bằng lời. Không có gì thì AI tự chọn chỗ một nhãn hiệu
 * hay nằm. `source` nói ảnh 1 là gì (mặc định tấm logo thành phẩm như trước D194).
 */
export function renderOnProductPrompt(input: { productName: string; note: string; source?: OnProductSourceKind; placement?: LogoPlacement; marker?: boolean }): string {
  const name = clean(input.productName);
  const note = clean(input.note);
  const source = input.source ?? "piece";
  const where = placementWords(input.placement, !!input.marker);
  const piece = source === "artwork" ? "the logo mark" : "the piece";
  const naturalSpot = `attach ${piece} where a brand label or logo naturally sits on this kind of product, at a realistic size for such a label: clearly readable, never covering most of the product.`;
  const placement = where
    ? `${where}${note ? " Also follow the sales team's notes below." : ""}`
    : note
      ? `Follow the sales team's notes below. Where they do not say, ${naturalSpot}`
      : `${naturalSpot[0].toUpperCase()}${naturalSpot.slice(1)}`;
  return [
    "TWO IMAGES, TWO ROLES. Read this first.",
    SOURCE_ROLE[source],
    `IMAGE 2 = THE PRODUCT PHOTO${name ? ` (${name})` : ""}. Keep the product and the whole scene as they are: the same product, shape, colour, material, camera angle, framing, lighting and background. Change nothing except what is needed to attach the logo.`,
    `TASK: create one realistic product photo: the product of image 2 with the logo of image 1 attached to it, shown once only.`,
    `Placement: ${placement} Show it once only.`,
    attachRule(source, piece),
    "If the product photo already shows another logo, brand name or label, our logo takes its place where that fits; remove any other brand's logo or wording from the product and leave clean material there.",
    `Extra notes from the sales team: ${note || "none"}`,
    `FINAL CHECK before answering: (1) the product, scene, angle and background are those of image 2; (2) the logo is exactly that of image 1, shown once${input.marker ? ", inside the marked area, and the red dashed rectangle itself is gone" : ""}; (3) no other brand's mark remains on the product.`,
    NO_OTHER_TEXT,
  ].join("\n\n");
}

/** Câu dặn tấm logo phải thuộc về khung cảnh (theo bề mặt, ánh sáng, cách gắn thật), dùng chung cho hai lời dặn gắn. */
function attachRule(source: OnProductSourceKind, piece: string): string {
  return `${piece[0].toUpperCase()}${piece.slice(1)} must belong to the scene: it follows the product's surface (same perspective, curvature and folds), is lit by the scene's own light${source === "artwork" ? "" : " and casts a natural contact shadow"}, and is attached the way such a mark really is${source === "artwork" ? "" : " (sewn, heat-pressed or glued flat)"}. It never floats above the product and never looks like a flat graphic pasted over the photo.`;
}

const NO_OTHER_TEXT = "Do not write any other text, numbers or captions in the image. The letters of the logo are the only text.";

/**
 * Lời dặn gắn hình lên SẢN PHẨM DO AI TỰ VẼ theo mô tả (D194, bản MỘT BƯỚC): chỉ gửi một ảnh (hình nguồn); AI vừa vẽ sản phẩm
 * vừa gắn hình trong cùng một ảnh, không tốn thêm ảnh sản phẩm trơn. `placement` chỉ có vùng và cỡ (chưa có ảnh để vẽ khung);
 * khung (nếu có) bị bỏ qua. Chỗ gắn nói bằng bộ phận sản phẩm ("tay dưới áo khoác") đi trong `note`.
 */
export function renderOnGeneratedProductPrompt(input: { description: string; note: string; source?: OnProductSourceKind; placement?: LogoPlacement }): string {
  const description = clean(input.description);
  const note = clean(input.note);
  const source = input.source ?? "any";
  const piece = source === "artwork" ? "the logo mark" : "the piece";
  const p = input.placement ?? {};
  const where = placementWords(p.zone || p.size ? { ...(p.zone ? { zone: p.zone } : {}), ...(p.size ? { size: p.size } : {}) } : undefined, false);
  const naturalSpot = `attach ${piece} where a brand label or logo naturally sits on this kind of product, at a realistic size for such a label: clearly readable, never covering most of the product.`;
  const placement = where
    ? `${where}${note ? " Also follow the sales team's notes below." : ""}`
    : note
      ? `Follow the sales team's notes below. Where they do not say, ${naturalSpot}`
      : `${naturalSpot[0].toUpperCase()}${naturalSpot.slice(1)}`;
  return [
    "ONE IMAGE IS GIVEN: the logo. The product is NOT in any image; you create it from the description below.",
    SOURCE_ROLE[source],
    `THE PRODUCT: ${description || "a plain product"}. Create it as one realistic product photo for a sales catalogue: one product only, shown whole, in a natural pose for this kind of item (a garment on an invisible form or laid flat, a bag standing, a cap seen from the front), on a clean neutral light background with soft studio light and a slight contact shadow. Colours and materials as described; if not stated, use a plain mid-tone colour and the material usual for this product. It must look like a real photograph, not a 3D render or illustration. The side where the logo goes faces the camera and is clearly visible.`,
    `TASK: create one realistic product photo: that product with the logo of image 1 attached to it, shown once only.`,
    `Placement: ${placement} Show it once only.`,
    attachRule(source, piece),
    "The product carries no other logo, brand name, label, badge, print or wording: our logo is its only mark.",
    `Extra notes from the sales team: ${note || "none"}`,
    "FINAL CHECK before answering: (1) the product matches the description and is otherwise plain; (2) the logo is exactly that of image 1, shown once, at the requested place; (3) no other brand's mark is on the product.",
    NO_OTHER_TEXT,
  ].join("\n\n");
}

/**
 * Lời dặn AI TỰ TẠO ẢNH SẢN PHẨM (D194) khi khách chưa có ảnh: một tấm ảnh sản phẩm trơn, chưa có logo, chụp kiểu ảnh bán hàng,
 * để lượt sau gắn logo lên đúng như ảnh sản phẩm thật. Không gửi ảnh tham chiếu nào (văn bản sang ảnh). `placement` chỉ để dặn
 * chừa mặt phẳng sạch ở vùng sẽ gắn.
 */
export function renderProductPhotoPrompt(input: { description: string; note?: string; placement?: LogoPlacement }): string {
  const description = clean(input.description);
  const note = clean(input.note);
  const zone = input.placement?.zone ? placementWords({ zone: input.placement.zone }, false).replace(/^Place the piece in /, "").replace(/ \(not the centre.*$/, "") : "";
  return [
    `Create one realistic product photo for a sales catalogue: ${description || "a plain product"}.`,
    "The product is completely plain: NO logo, brand name, label, badge, print, pattern, text or decoration of any kind on it, so that a logo can be added later. One product only, shown whole, in a natural pose for this kind of item (a garment on an invisible form or laid flat, a bag standing, a cap seen from the front), on a clean neutral light background with soft studio light and a slight contact shadow.",
    `The side where a brand mark usually sits faces the camera and is clearly visible, smooth and unobstructed${zone ? `, especially ${zone} of the product` : ""}.`,
    `Colours and materials: as described above${description ? "" : ", otherwise neutral"}; if not stated, use a plain mid-tone colour and the material usual for this product. It must look like a real photograph, not a 3D render or illustration.`,
    note ? `Extra notes from the sales team: ${note}` : "",
    "Do not write any text, numbers or captions in the image.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
