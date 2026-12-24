/**
 * Lời dặn AI cho việc TÁCH LOGO KHỎI ẢNH CHỤP (docs/DECISIONS.md D202). Phép tính thuần, không phụ thuộc CSDL, có test.
 *
 * Vì sao cần: người trong nhóm Zalo hay gửi ẢNH CHỤP một tấm logo thật (decal còn dính miếng nhựa cắt thừa, nhãn đặt trên bàn phím,
 * cuốn sổ có chữ dập nổi bên cạnh, hai nhãn chung một ảnh) rồi bảo "làm các chất liệu cho logo này". Lưu nguyên tấm ảnh đó làm logo
 * thì mọi lời dặn về sau (catalog, thiết kế, cách điệu) đều nhận một "logo" có cả miếng nhựa và vật thừa, và model ảnh vẽ lại đúng
 * những thứ đó (ảnh catalog ra cả miếng nhựa hình thang quanh chữ). Sửa ở gốc: vẽ lại riêng cái logo thành một tệp hình phẳng, sạch,
 * rồi mới lưu làm logo.
 *
 * Ảnh tham chiếu: đúng MỘT ảnh, là ảnh chụp (đã cắt quanh vùng có logo nếu bước phân tích chỉ ra vùng đó). Lời tả logo (`describe`)
 * và các thứ phải bỏ (`ignore`) do bước phân tích bằng Claude viết sau khi NHÌN ảnh (lib/zalo/agent/mcp), không phải do người dùng gõ.
 */

const clean = (s: string | null | undefined, max: number) => (s ?? "").replace(/["\s]+/g, " ").trim().slice(0, max);

export const EXTRACT_DESCRIBE_MAX = 600;
export const EXTRACT_IGNORE_MAX = 500;

export type ExtractLogoInput = {
  /** logo cần lấy là gì: chữ đọc được, biểu tượng, hình dạng, nằm ở đâu trong ảnh */
  describe: string;
  /** những thứ trong ảnh KHÔNG thuộc logo: miếng nhựa cắt thừa, đồ vật, logo khác, chữ dập trên sổ... */
  ignore?: string | null;
  /** logo dạng nhãn / huy hiệu: tấm nền có hình riêng là một phần của thiết kế (D113, D191) */
  badge: boolean;
};

const BADGE_RULE =
  "THIS LOGO IS A LABEL / BADGE: the panel that carries the lettering and symbol has its own designed shape (shield, rectangle, rounded rectangle, circle...) and that shape IS part of the logo. Draw the panel's outline as a clean solid line in exactly that shape, with the artwork inside it in the same arrangement. Border lines that belong to the design (an inner frame line, a dashed stitch-style line running along the edge) are kept as flat lines. The panel is filled plain white unless the design clearly uses a flat fill colour. What the panel is MADE of (carbon weave, leather grain, fabric, metal, rubber) is not part of the logo and is not drawn.";

const PLAIN_RULE =
  "THIS LOGO IS ONLY A SYMBOL AND / OR LETTERING. Whatever it sits on in the photo is NOT part of it: a backing sheet, a clear or coloured film, a leftover piece of plastic or vinyl cut loosely around it, a patch, a card, a product. Do not draw that carrier, do not draw its outline, do not draw a panel, box or frame around the logo. The result is the symbol and lettering alone on the white background.";

/** Lời dặn vẽ lại MỘT logo từ ảnh chụp thành tệp hình phẳng trên nền trắng. */
export function renderExtractLogoPrompt(input: ExtractLogoInput): string {
  const describe = clean(input.describe, EXTRACT_DESCRIBE_MAX) || "the main logo in the photo";
  const ignore = clean(input.ignore, EXTRACT_IGNORE_MAX);
  return [
    "REDRAW ONE LOGO FROM A PHOTO AS A CLEAN, FLAT ARTWORK FILE.",
    "",
    "IMAGE 1 is a casual PHOTO taken with a phone. Somewhere in it is the one logo to extract:",
    `"${describe}"`,
    ...(ignore ? ["", `Also in the photo but NOT part of this logo, never draw any of it: ${ignore}.`] : []),
    "",
    "OUTPUT: a flat, front-facing, two-dimensional graphic of ONLY that logo, as if it were the designer's original vector file exported as an image.",
    "",
    input.badge ? BADGE_RULE : PLAIN_RULE,
    "",
    "COPY THE DESIGN EXACTLY. Every letter with the same spelling, the same letterforms (the same handwriting or typeface, the same stroke weights, slant and joins), the same spacing and line breaks; every symbol with the same shape and proportions; everything in the same arrangement and relative sizes, and the logo as a whole in the same proportions (not stretched wider or taller than in the photo). Do not add, remove, translate, restyle, tidy up or improve anything. Do not invent text that is not legible in the photo.",
    "",
    "REMOVE EVERYTHING PHYSICAL. Correct the camera angle so the logo is seen straight on, upright, not tilted or skewed. No material texture, no gloss or reflections, no shadows, no relief or embossing, no wrinkles or bubbles, no glare, no dust or scratches. No table, keyboard, notebook, hand, packaging or any other object. No other logos or lettering that happen to be in the photo.",
    "",
    "COLOURS. Flat solid colours only, no gradients. Keep the logo's own colours. If the logo itself is white, silver, transparent or very light, draw it in solid black instead so that it shows. The background is pure white (#FFFFFF) and completely empty.",
    "",
    "FRAMING. One logo, centred, filling about 80% of the frame, with an even white margin all around. No mockup, no 3D, no drop shadow, no border around the image, no caption, no watermark.",
    "",
    `FINAL CHECK before you output: (1) only the one logo described is in the image; (2) its letters and shapes match the photo exactly; (3) ${input.badge ? "the badge outline has the same shape as in the photo and no material texture" : "there is no outline, panel or leftover carrier shape around the logo"}; (4) the background is plain white.`,
  ].join("\n");
}
