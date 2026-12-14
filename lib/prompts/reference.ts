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

const LOGO_ART = `Reference image 1 is the customer's logo (a clean graphic, or a photo of a physical sample). Use only its artwork: reproduce the symbol, letterforms, proportions and spacing exactly, without redrawing, restyling, adding or replacing anything. Never copy its plain background or the surface it lies on, its perspective or its lighting. If it is a photo of a finished piece (patch, plate, label, badge), take only its symbol and lettering: its outline, frame, backing, base colour, texture and relief are not artwork; the new piece takes those from reference image 2.`;

const SAMPLE_HOW = `Reference image 2 is the design sample the customer wants to follow: a photo of a finished piece that carries someone else's artwork. Study HOW it is made and reproduce that faithfully: the kind of piece (for example a woven label, embroidered patch, rubber or silicone patch, metal plate, leather tag, printed or heat-transfer label), its surface texture and gloss, its thickness and any relief (raised or recessed parts, embossing, stitching, thread direction), how the artwork is rendered on it (printed, engraved, embroidered, moulded, cut out), its outline style, border, backing and edge finish.
Never copy the sample's own artwork: its logo, lettering, brand name, symbols and wording must not appear anywhere in the result. Only the way the piece is made carries over. If the sample photo shows several pieces or other objects, follow only its main piece.`;

const FIT = `Fit the customer's logo into the piece the way the sample's artwork sits in the sample, keeping the logo's own proportions. If the sample is cut to the shape of its artwork, cut the new piece to the shape of the customer's logo. If the sample is a shaped patch or plate with the artwork inside it (rectangle, circle, oval, shield...), keep that kind of outline and place the customer's logo inside it with a similar margin.`;

const COMPOSITION = `Composition: exactly ONE finished piece, shown whole and centred, photographed straight from above (flat lay, no tilt, everything in focus), lying on a clean, plain light-grey surface with soft, even lighting and a small natural contact shadow. Leave a generous empty margin all around the piece. Nothing else is in the frame: no hands, tools, rulers, tags, packaging, second piece or props. It must look like a real photographed product, not a 3D render or a flat graphic.`;

const NO_TEXT = `Do not write any text, numbers or captions in the image. The logo's own letters are the only text.`;

const COLOUR_RULE: Record<"sample" | "logo", string> = {
  sample:
    "Colours: follow the sample. Use the colour scheme of reference image 2 (its base colour, artwork colour, border, thread or metal tones) and map the parts of the customer's logo onto it in the most natural way. Do not use the colours of the logo graphic.",
  logo: "Colours: follow the customer's logo. Keep the logo's own colours for its artwork, and choose the base and border colours of the piece so that they suit those colours, while the material, finish and construction stay true to the sample.",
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
    "Create one realistic product photo of a single finished logo piece (a label, patch, badge or emblem) that our workshop will produce for a customer. It is made the same way as the sample piece in reference image 2, but it carries the customer's logo from reference image 1.",
    LOGO_ART,
    SAMPLE_HOW,
    input.material ? materialRule(input.material) : `Material: the same material and finish as the sample.\n${COLOUR_RULE[input.colorFrom]}`,
    FIT,
    COMPOSITION,
    `Extra notes from the sales team: ${note}`,
    NO_TEXT,
  ].join("\n\n");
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
