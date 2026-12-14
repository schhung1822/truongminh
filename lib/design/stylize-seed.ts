/**
 * GU CÁCH ĐIỆU DỰNG SẴN (docs/DECISIONS.md D178). Phần thuần: không đọc CSDL, không gọi AI, có test.
 *
 * Gu học từ Pinterest (D162) cần quản trị viên lưu mẫu và trả credit cho AI xem từng ảnh. Bộ này là các gu viết tay sẵn,
 * cùng dạng với gu đã học (tên, một câu mô tả, công thức tiếng Anh cho AI vẽ, cờ "làm được bằng cắt" và "nét mảnh") nên nạp
 * thẳng vào bảng stylize_styles và nằm chung với gu đã học: vẫn bật, tắt, bỏ được ở Quản trị > Gu cách điệu.
 *
 * Mỗi gu là cách trình bày của một cái mác, patch may lên quần áo, mũ, túi: dáng miếng, viền, chỗ đặt logo, vài chi tiết phụ.
 * Cố ý TIẾT CHẾ (lời dặn của chế độ làm theo gu cấm hiệu ứng đồ họa như vệt tốc độ, bóng đổ, tia tỏa). Công thức không nhắc
 * màu, chất liệu, chữ hay tên thương hiệu: màu và chất liệu lấy theo chất liệu của xưởng, chữ chỉ là chữ của chính logo.
 * Không viết "khắc" hay "cắt" trong công thức: lời dặn của từng kiểu hàng đã nói rõ cách tạo nét (khắc lộ lớp dưới, hay
 * cắt thủng một lớp), công thức chỉ tả hình.
 */

export type SeedStyle = {
  /** mã cố định, ghép vào khóa nhận biết dòng đã thêm */
  id: string;
  /** tên tiếng Việt, 2 đến 5 chữ */
  name: string;
  /** một câu tiếng Việt cho người xem */
  description: string;
  /** công thức tiếng Anh đưa cho AI vẽ ảnh, tối đa 700 ký tự, gọi nhãn của khách là "the logo" */
  recipe: string;
  /** vẫn đẹp khi chỉ cắt thủng một lớp một màu (không cần hai màu, không cần đường viền kín rời hẳn phần trong) */
  forCut: boolean;
  /** dựa vào nét rất mảnh: tránh cho bề mặt sần hoặc họa tiết rối */
  fine: boolean;
};

/** Tiền tố khóa đặt vào cột imageUrl của dòng gu dựng sẵn (gu dựng sẵn không có ảnh). */
export const SEED_PREFIX = "builtin:";

/** Tên bảng ghi trên dòng gu dựng sẵn. */
export const SEED_BOARD = "Gu dựng sẵn của xưởng";

export const seedKey = (id: string): string => `${SEED_PREFIX}${id}`;

/** Dòng này có phải gu dựng sẵn không (khác gu học từ ảnh Pinterest). */
export const isSeedStyle = (imageUrl: string): boolean => imageUrl.startsWith(SEED_PREFIX);

export const SEED_STYLES: SeedStyle[] = [
  {
    id: "mac-jean",
    name: "Mác quần jean",
    description: "Mác chữ nhật bo góc nhẹ, đường chỉ may giả chạy sát mép và hai chấm đinh tán ở góc trên, như mác sau cạp quần.",
    recipe:
      "A rectangular patch wider than tall, with softly rounded corners. A row of short evenly spaced dashes imitating a stitch runs all the way around, parallel to the edge and set in a little from it. Two small round dots sit near the top corners. The logo sits large and centred with generous empty space around it, and one short thin line sits beneath the logo.",
    forCut: true,
    fine: true,
  },
  {
    id: "vuong-bo-lon",
    name: "Vuông bo lớn tối giản",
    description: "Miếng vuông bo góc rất lớn, một đường viền mảnh sát mép, logo ở giữa; gọn như mác áo cao cấp.",
    recipe:
      "A square patch with very large rounded corners, almost a squircle. A single thin line follows the outline, close to the edge and parallel to it. The logo sits centred at about half the width of the piece, with a wide empty margin all around. No other detail.",
    forCut: false,
    fine: true,
  },
  {
    id: "the-treo-lo",
    name: "Thẻ treo có lỗ xỏ",
    description: "Thẻ đứng bo góc, một lỗ tròn xỏ dây ở đỉnh, logo giữa thẻ và một vạch ngắn bên dưới.",
    recipe:
      "An upright rectangular tag with rounded corners. One round hole sits centred near the top, with a clear solid margin around it. The logo sits in the middle of the tag, and one short horizontal bar sits beneath the logo, centred. The layout is calm and perfectly symmetric.",
    forCut: true,
    fine: false,
  },
  {
    id: "bat-giac-det",
    name: "Bát giác dẹt",
    description: "Miếng ngang vát bốn góc như một hình bát giác dài, viền đậm theo dáng miếng, hai chấm vuông hai bên logo.",
    recipe:
      "A wide rectangle with all four corners cut off at 45 degrees, like a long flattened octagon. A bold border line follows the shape, set in from the edge by a clear margin. The logo sits centred with space on both sides, and one small square dot sits on each side of it, on the centre line.",
    forCut: false,
    fine: false,
  },
  {
    id: "tron-vanh-cham",
    name: "Huy hiệu tròn vành chấm",
    description: "Huy hiệu tròn có vành đậm sát mép và một vòng chấm đều bên trong, logo giữa, một vạch ngắn bên dưới.",
    recipe:
      "A circular patch. A bold ring runs just inside the edge and, inside that ring, a circle of evenly spaced small dots of equal size. The logo sits centred, filling about half of the diameter, and one short horizontal bar sits beneath it. No other ornament.",
    forCut: false,
    fine: false,
  },
  {
    id: "vom-cung",
    name: "Mác vòm cung",
    description: "Miếng đứng đỉnh vòm cung, đáy phẳng, viền đậm theo dáng, logo ở nửa trên và một thanh dày chặn đáy.",
    recipe:
      "An upright patch with a semicircular arched top and a flat bottom. A single bold line follows the outline, set in from the edge. The logo sits in the upper middle under the arch, and one short thick bar sits centred near the base, closing the composition.",
    forCut: false,
    fine: false,
  },
  {
    id: "vien-thuoc",
    name: "Viên thuốc chấm chạy",
    description: "Miếng dài hai đầu tròn hẳn, logo ở đầu trái, một hàng chấm đều chạy hết phần còn lại.",
    recipe:
      "A long capsule-shaped piece with fully rounded ends. The logo sits at the left end, at nearly the full height of the piece. To its right a single row of evenly spaced small dots of equal size runs to the other end, centred vertically. Nothing else frames the piece.",
    forCut: true,
    fine: false,
  },
  {
    id: "gap-hai-dau",
    name: "Mác gập hai đầu",
    description: "Dải ngang thấp, hai đường kẻ dọc gần hai đầu như nếp gập của mác dệt, logo nằm giữa hai nếp.",
    recipe:
      "A wide, low rectangular label with squared corners. Near each short end a thin vertical line runs the full height of the label like a fold mark, so the piece reads as a woven label folded at both ends. The logo sits centred between the two fold lines with generous space on both sides.",
    forCut: false,
    fine: true,
  },
  {
    id: "vat-cheo-ngoai-troi",
    name: "Patch ngoài trời vát chéo",
    description: "Miếng chữ nhật vát hai góc chéo nhau, viền mảnh, logo lệch trái và cột ba vạch ngắn bên phải.",
    recipe:
      "A rectangle with two opposite corners (top left and bottom right) cut off at a clear diagonal and the other two corners squared. A thin border line follows the shape, set in from the edge. The logo sits left of centre, and on the right a column of three short horizontal bars of equal length is stacked and centred vertically.",
    forCut: false,
    fine: true,
  },
  {
    id: "dai-manh",
    name: "Dải mảnh logo một đầu",
    description: "Dải rất mảnh dài gấp bốn lần cao, logo ở đầu trái, một đường kẻ mảnh chạy hết phần còn lại.",
    recipe:
      "A slim strip about four times wider than tall, with squared ends and very lightly rounded corners. The logo sits at the left end at nearly the full height of the strip. To its right a single thin horizontal line runs to the far end, centred vertically. No border.",
    forCut: true,
    fine: true,
  },
  {
    id: "dinh-tan",
    name: "Tem vuông bốn đinh tán",
    description: "Miếng vuông vát nhẹ bốn góc, bốn chấm tròn nhỏ ở bốn góc như đinh tán, logo to ở giữa.",
    recipe:
      "A square piece with its four corners softly chamfered. A small round dot sits in each corner, all four equally inset from the edges. The logo sits large and centred, and one thin short line sits beneath it.",
    forCut: true,
    fine: false,
  },
  {
    id: "hai-khoang",
    name: "Hai khoang lệch",
    description: "Miếng ngang chia hai khoang bằng một đường dọc: logo ở khoang rộng, khoang hẹp có ba vạch ngắn dần.",
    recipe:
      "A wide rectangle with rounded corners, divided by one vertical line into a larger left cell and a narrower right cell. The logo sits in the larger cell with an even margin. In the right cell three short horizontal bars of decreasing length are stacked and centred.",
    forCut: false,
    fine: false,
  },
  {
    id: "luoi-cham",
    name: "Nền lưới chấm",
    description: "Miếng vuông bo góc phủ lưới chấm đều, chừa một vùng sạch quanh logo ở giữa.",
    recipe:
      "A square patch with softly rounded corners. A regular grid of small dots of equal size and equal spacing covers the background, and a clean dot-free zone wraps the logo with a comfortable gap. The logo sits centred. The dots stay clear of the edge by a solid margin.",
    forCut: true,
    fine: true,
  },
  {
    id: "soc-hai-dau",
    name: "Cụm vạch hai đầu",
    description: "Miếng ngang bo góc nhẹ, mỗi đầu có một cụm ba vạch dọc đối xứng, logo nằm giữa.",
    recipe:
      "A wide rectangle with slightly rounded corners. At each short end stands a cluster of three thin vertical bars of equal height, set in from the edge, and the two clusters mirror each other exactly. The logo sits centred between them with ample space.",
    forCut: true,
    fine: false,
  },
  {
    id: "mot-goc-vat",
    name: "Một góc vát",
    description: "Hình chữ nhật chỉ vát một góc trên phải thật rõ, logo giữa hơi lệch trái, một thanh ngắn ở góc dưới phải.",
    recipe:
      "A rectangle with only its upper right corner cut off at a generous diagonal, the other three corners lightly rounded. The logo sits centred and slightly to the left. One short thick bar sits in the lower right corner, aligned with the bottom of the logo. Asymmetric but calm.",
    forCut: true,
    fine: false,
  },
  {
    id: "bac-thang-lech",
    name: "Mác bậc thang lệch",
    description: "Dáng miếng có một bậc: khối trên rộng chứa logo, khối dưới hẹp hơn dồn về bên trái.",
    recipe:
      "A piece whose outline has a single step: a wider upper block and a narrower lower block, both aligned along the left edge, with softly rounded corners. The logo sits in the upper block. A short thin line sits inside the lower block, aligned to the logo's left side.",
    forCut: true,
    fine: false,
  },
  {
    id: "mui-ten-det",
    name: "Mác mũi nhọn",
    description: "Miếng ngang đầu trái vuông, đầu phải nhọn như mũi tên dẹt, logo ở thân và một chữ V nhỏ ở mũi.",
    recipe:
      "A wide label whose left end is squared and whose right end is pointed like a flat arrow. The logo sits in the body, left of centre. One small chevron mark sits in the pointed end, running parallel to the angled edges.",
    forCut: true,
    fine: false,
  },
  {
    id: "luc-giac-ba-cham",
    name: "Lục giác ba chấm",
    description: "Miếng lục giác đều góc bo nhẹ, viền đậm theo dáng, logo giữa, một hàng ba chấm bên dưới.",
    recipe:
      "A regular hexagon with slightly softened corners. One bold line follows the outline, set in from the edge. The logo sits centred. Three small dots of equal size sit in a row beneath the logo.",
    forCut: false,
    fine: false,
  },
  {
    id: "tem-tron-gon",
    name: "Tem tròn viền gợn",
    description: "Con dấu tròn có mép gợn sóng đều, một vòng mảnh đi theo mép gợn, logo giữa, một vạch ngắn bên dưới.",
    recipe:
      "A circular seal piece whose edge is scalloped with evenly sized rounded bumps. A thin ring follows the scalloped edge on the inside, set in from it. The logo sits centred and large, and one short horizontal line sits beneath it.",
    forCut: false,
    fine: true,
  },
  {
    id: "dai-duoi",
    name: "Dải ngang chân thẻ",
    description: "Thẻ đứng bo góc, logo ở hai phần ba trên, một dải ngang rộng ở chân thẻ chứa ba chấm tròn.",
    recipe:
      "An upright rectangle with rounded corners. The logo sits in the upper two thirds. Below it a broad horizontal band spans the full width of the piece and holds three small circles of equal size, evenly spaced and centred in the band.",
    forCut: false,
    fine: false,
  },
  {
    id: "khung-lech",
    name: "Khung thoáng logo lệch",
    description: "Khung chữ nhật bo góc viền mảnh, logo đặt lệch xuống góc dưới trái, góc trên phải để trống trừ một chấm nhỏ.",
    recipe:
      "A rectangle with rounded corners and a thin border set in from the edge. The logo sits in the lower left of the frame, leaving the upper right empty except for one very small dot. The composition is asymmetric and airy, with lots of open space.",
    forCut: false,
    fine: true,
  },
  {
    id: "co-duoi-nheo",
    name: "Mác đuôi cờ",
    description: "Miếng ngang như lá cờ nhỏ, đầu phải xẻ đuôi én, logo ở thân và một vạch mảnh ngăn trước đuôi.",
    recipe:
      "A wide label shaped like a small flag: squared on the left, with a swallow-tail notch cut into the right end. The logo sits in the body, left of centre, and one thin vertical line sits just before the forked end, running the height of the body.",
    forCut: false,
    fine: true,
  },
  {
    id: "tem-buu-chinh",
    name: "Tem bưu chính",
    description: "Miếng chữ nhật có mép răng cưa tròn đều bốn cạnh như con tem, logo giữa với lề rộng.",
    recipe:
      "A postage-stamp shaped piece: the outline of a rectangle with a regular row of small semicircular notches all along every edge, the same size everywhere. The logo sits centred with a wide, clean margin all around.",
    forCut: true,
    fine: false,
  },
  {
    id: "the-moc-khoa",
    name: "Mác lỗ móc khóa",
    description: "Miếng chữ nhật bo góc có một lỗ tròn ở đầu trái, logo nằm bên phải lỗ.",
    recipe:
      "A rounded rectangle with one circular hole near its left end, surrounded by a clear solid collar. The logo sits to the right of the hole, centred vertically and filling the remaining length. Nothing else.",
    forCut: true,
    fine: false,
  },
  {
    id: "thoi-hai-cham",
    name: "Thoi hai chấm",
    description: "Miếng hình thoi đầu nhọn bo nhẹ, logo ở giữa, hai chấm nhỏ ở hai đỉnh trái và phải.",
    recipe:
      "A rhombus with softly rounded tips, wider than tall. The logo sits centred. One small round dot sits near the left tip and one near the right tip, both on the centre line and equally inset.",
    forCut: true,
    fine: false,
  },
  {
    id: "hai-vach-chan",
    name: "Thẻ đứng hai vạch chân",
    description: "Thẻ đứng bo góc, logo ở phía trên giữa, hai vạch ngang dài ngắn khác nhau xếp ở chân thẻ.",
    recipe:
      "An upright rectangle with rounded corners. The logo sits in the upper centre. Near the bottom, two thin horizontal lines are stacked and centred, the upper one longer than the lower one, with a clear gap between them.",
    forCut: true,
    fine: true,
  },
];

/** Các gu dựng sẵn chưa có dòng trong bảng. `haveKeys` là các giá trị imageUrl đang có (kể cả dòng đã bị bỏ: bỏ rồi thì không thêm lại). */
export function missingSeedStyles(haveKeys: Iterable<string>): SeedStyle[] {
  const have = new Set(haveKeys);
  return SEED_STYLES.filter((s) => !have.has(seedKey(s.id)));
}
