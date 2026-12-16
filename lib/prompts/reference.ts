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
const ROLES_HEAD = `TWO IMAGES, TWO ROLES. Read this first.

IMAGE 1 = ARTWORK FILE (the customer's logo). Treat it as a flat digital file that contains only a symbol and/or lettering. If it looks like a photo of a physical piece (patch, plate, coin, label, badge, sticker), IGNORE the piece completely: its shape, outline, border, frame, corner marks, background panel, base colour, material, texture, relief and shadow are NOT part of the artwork and must not appear in the result. Only the symbol and the lettering are taken.

IMAGE 2 = PIECE TO IMITATE (the design sample the customer wants to follow, made by a workshop). It supplies the whole physical piece: its kind, shape and outline, base colour, material, surface texture and gloss, thickness, relief, border and edge finish, and the technique by which its artwork is applied (ink, deboss, emboss, embroidery, engraving, moulding...). The artwork on the sample (its logo, symbols, letters, brand name) is NOT used and must not appear anywhere in the result. If the sample photo shows several pieces or other objects, follow only its main piece.`;

const ROLES_IMAGE_3 = `IMAGE 3 = MATERIAL SAMPLE from our workshop (described under Material below): the piece is made from this material instead of the sample's own material.`;

/**
 * Cố ý KHÔNG liệt kê loại tấm ("nhãn dệt, miếng thêu, patch...") và KHÔNG có đoạn "vừa khít hình vào tấm": thử thật cho thấy
 * những chữ đó kéo model về miếng thêu / đĩa kim loại ngay cả khi mẫu là chữ in nổi trên giấy (ca mẫu Pinterest đầu tiên của
 * khách). Hình dạng của tấm đã nằm trong "shape and outline" của ảnh 2.
 */
const TASK = `TASK: photograph one finished piece that is the piece of image 2 (same kind, same material, same finish, same way of applying artwork) but carrying the artwork of image 1 instead of its own. Reproduce the artwork of image 1 exactly: symbol, letterforms, proportions and spacing, without redrawing, restyling or adding anything. Render it with the technique of the sample's artwork, in the same place, with a similar margin.`;

const finalCheck = (hasMaterial: boolean) =>
  `FINAL CHECK before answering: (1) the symbol and letters are those of image 1 and nothing of image 2's artwork; (2) the piece has no shape, frame, corner marks or base colour taken from image 1; (3) ${hasMaterial ? "the construction and finish are those of image 2 and the material is that of image 3" : "the material and finish are those of image 2"}.`;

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
 * Lời dặn "làm logo theo mẫu tham chiếu". `material` = null khi người dùng không chọn chất liệu của xưởng (chất liệu và,
 * tùy `colorFrom`, màu lấy theo mẫu). Có chất liệu thì `colorFrom` không dùng: màu theo chất liệu.
 */
export function renderRefLogoPrompt(input: { material: RefLogoMaterial | null; colorFrom: "sample" | "logo"; note: string }): string {
  const note = clean(input.note) || "none";
  return [
    // Vai của từng ảnh nói ngay đầu (D188), câu kiểm tra cuối đặt sau cùng để model nhớ lúc vẽ.
    input.material ? `${ROLES_HEAD}\n\n${ROLES_IMAGE_3}` : ROLES_HEAD,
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

/**
 * Lời dặn "gắn logo lên sản phẩm". `productName` (không bắt buộc) là tên sản phẩm người dùng gõ, giúp AI hiểu ảnh 2;
 * `note` thường là vị trí gắn ("ngực trái", "góc dưới túi"). Không có ghi chú thì AI tự chọn chỗ một nhãn hiệu hay nằm.
 */
export function renderOnProductPrompt(input: { productName: string; note: string }): string {
  const name = clean(input.productName);
  const note = clean(input.note);
  return [
    "Create one realistic product photo: the product shown in reference image 2, with our finished logo piece from reference image 1 attached to it.",
    "Reference image 1 is a photo of the finished logo piece made by our workshop, lying on a plain background. Use this exact piece: the same artwork, letters, proportions, colours, material, texture, gloss, thickness, relief, border and outline. Do not redraw, restyle, recolour or simplify it, and do not add anything to it. Leave its plain background and its shadow behind: only the piece itself is used.",
    `Reference image 2 is the product photo${name ? ` (${name})` : ""}. Keep the product and the whole scene as they are: the same product, shape, colour, material, camera angle, framing, lighting and background. Change nothing except what is needed to attach the logo piece.`,
    `Placement: ${note ? `follow the sales team's notes below. Where they do not say, ` : ""}attach the piece where a brand label or logo patch naturally sits on this kind of product, at a realistic size for such a label: clearly readable, never covering most of the product. Show the piece once only.`,
    "The piece must belong to the scene: it follows the product's surface (same perspective, curvature and folds), is lit by the scene's own light and casts a natural contact shadow, and is attached the way such a piece really is (sewn, heat-pressed or glued flat). It never floats above the product and never looks like a flat graphic pasted over the photo.",
    "If the product photo already shows another logo, brand name or label, our piece takes its place where that fits; remove any other brand's logo or wording from the product and leave clean material there.",
    `Extra notes from the sales team: ${note || "none"}`,
    "Do not write any other text, numbers or captions in the image. The letters on the logo piece are the only text.",
  ].join("\n\n");
}
