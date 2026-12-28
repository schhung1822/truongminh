/**
 * Thư viện HƯỚNG THIẾT KẾ cho ảnh cách điệu (docs/DECISIONS.md D159). Phần thuần, có test.
 *
 * Trước đây AI chat được gợi ý "viền mảnh, tấm nền bo góc hay lục giác, khắc đường bao, viền kép" và nó chép đúng mấy gợi ý
 * đó: ra bốn mẫu na ná nhau, không có gì để khách trầm trồ. Giờ mỗi hướng là một ý đồ thị giác khác hẳn, đã nghĩ sẵn sao cho
 * máy laser làm được. Chương trình lọc các hướng hợp bề mặt chất liệu và xáo mỗi lượt một khác; AI chọn trong đó rồi biến
 * tấu theo hình khối của chính logo.
 */
import type { StylizeKind } from "./stylize";
import { keepsLogo, type Approach, type KeepApproach } from "./stylize-approaches";

export type Direction = {
  id: string;
  kind: StylizeKind;
  /** tên tiếng Việt */
  name: string;
  /** cho AI chat: ý đồ và cách làm */
  how: string;
  /** một câu cho người xem, dùng khi phải lấy hướng này làm mẫu dựng sẵn */
  desc: string;
  /** lời dặn tiếng Anh cho AI vẽ, dùng khi phải lấy hướng này làm mẫu dựng sẵn */
  prompt: string;
  /** dựa vào nhiều nét mảnh: không hợp bề mặt sần, dệt, nhũ, hay họa tiết đã rối */
  fine?: boolean;
  /** đẹp nhất trên bề mặt bóng, gương, ánh kim */
  shine?: boolean;
  /** lối của kiểu tự do (D222), để AI vẽ biết ô này không có tấm nền */
  approach?: Approach;
};

export const DIRECTIONS: Direction[] = [
  /* ---------- Hàng KHẮC (hai lớp: nét khắc lộ màu lớp dưới) ---------- */
  {
    id: "toc-do",
    kind: "ENGRAVE",
    name: "Vệt tốc độ",
    how: "Kéo các cạnh của logo thành chùm vệt khắc thuôn nhọn lao về một phía, dài ngắn xen kẽ; tấm cắt vát hai đầu đúng theo góc nghiêng đó. Cảm giác đang phóng đi.",
    desc: "Vệt khắc thuôn dần lao ra từ logo, tấm cắt vát như đang tăng tốc.",
    prompt:
      "A sleek parallelogram-shaped piece with both short ends cut at the same sharp slant. From the left side of the logo, a stack of engraved speed streaks of different lengths and thicknesses tapers to fine points and runs off the edge, so the logo seems to be racing to the right. The logo stays solid and untouched, separated from the streaks by a clean narrow gap.",
  },
  {
    id: "bong-do",
    kind: "ENGRAVE",
    name: "Bóng đổ dài",
    how: "Mọi mảng của logo đổ một bóng chéo 45 độ làm bằng các nét khắc song song sít nhau, chạy tới mép một tấm vuông bo rất lớn. Tấm phẳng mà nhìn như nổi khối.",
    desc: "Bóng đổ chéo bằng nét khắc tạo cảm giác nổi khối trên tấm phẳng.",
    prompt:
      "A squircle piece, a square with very large soft corners. Every shape of the logo casts a long flat shadow at 45 degrees toward the lower right, built only from tight parallel engraved lines that stop at the edge of the piece. The logo faces stay untouched with a thin engraved edge, giving a strong illusion of depth on a perfectly flat surface.",
  },
  {
    id: "chong-lop",
    kind: "ENGRAVE",
    name: "Chồng lớp chuyển động",
    how: "Đường viền của logo lặp lại 4 đến 5 lần, mỗi lần trượt chéo thêm một chút và mảnh dần, như logo vừa lướt tới để lại dấu; tấm cắt ôm theo cả chuỗi.",
    desc: "Logo để lại chuỗi bóng viền phía sau như đang lướt tới.",
    prompt:
      "A piece die-cut around the whole composition. Behind the logo, its outline is repeated four or five times, each copy shifted further diagonally to the lower left and engraved thinner than the one before, like a stacked motion trail or retro layered lettering. The front logo stays solid and untouched, clearly on top of its trail.",
  },
  {
    id: "lat-chem",
    kind: "ENGRAVE",
    name: "Nhát chém chéo",
    how: "Hai ba nhát khắc chéo to nhỏ khác nhau quét ngang tấm phía sau logo (dừng trước viền logo, không cắt ngang logo), giữa các nhát là mảng sọc xen mảng trơn; mép tấm sắc cạnh, bất đối xứng.",
    desc: "Những nhát chéo mạnh quét sau logo, dáng tấm sắc cạnh đầy cá tính.",
    prompt:
      "An aggressive asymmetric piece with sharp angled edges. Three bold diagonal slashes of different widths sweep across the sheet behind the logo; between two of them a field of parallel diagonal hatching sits next to a smooth untouched field. The slashes stop a narrow gap short of the logo's outline so the logo stays whole and dominant.",
  },
  {
    id: "pha-khung",
    kind: "ENGRAVE",
    name: "Logo phá khung",
    how: "Logo phóng to vượt ra ngoài mép một tấm nền hình học (vuông nghiêng, tròn): đường cắt đi vòng ôm phần logo thò ra, khung khắc bị ngắt đúng chỗ logo xuyên qua.",
    desc: "Logo lớn bứt ra khỏi khung nền, tạo cảm giác mạnh và có chiều sâu.",
    prompt:
      "A bold geometric base, a tilted square or a circle, that the logo breaks out of: the logo is oversized so some of its parts extend well past the base, and the cut contour wraps around those protruding parts. A thick engraved frame runs inside the base and is interrupted exactly where the logo crosses it, with a few bold engraved bars behind at the logo's own angle.",
  },
  {
    id: "huy-hieu",
    kind: "ENGRAVE",
    name: "Huy hiệu phong trần",
    how: "Dáng khiên kiểu đồ đi đường: viền nhiều bậc, một đường khâu giả đứt nét, đinh tán hình thoi bốn phía, chùm vạch tia trên đỉnh và vạch ngang dưới chân. Không chữ.",
    desc: "Huy hiệu nhiều lớp với đường khâu giả và đinh tán, đậm chất phong trần.",
    prompt:
      "A rugged workwear crest: a shield-shaped piece with a stepped outline. Inside the edge run a bold engraved ring and then a dashed line that looks like stitching, with a small diamond rivet mark at the top, bottom and both sides, a fan of short rays above the logo and a few horizontal bars below it. No lettering. The logo sits large and untouched in the middle.",
  },
  {
    id: "dong-chay",
    kind: "ENGRAVE",
    name: "Dòng chảy",
    how: "Một dải nhiều đường sóng song song dày mỏng khác nhau chảy từ góc này sang góc kia, luồn sau logo; mép trên dưới của tấm uốn theo sóng.",
    desc: "Dải sóng mềm mại luồn sau logo, thổi chuyển động vào hình khối.",
    shine: true,
    prompt:
      "A fluid piece whose top and bottom edges are cut as flowing curves. A ribbon of parallel engraved wave lines with varying weight sweeps from the lower left to the upper right, swelling and narrowing, and passes behind the logo, leaving a clean gap around it. Large untouched areas keep the composition calm and the logo dominant.",
  },
  {
    id: "dong-muc",
    kind: "ENGRAVE",
    name: "Sóng địa hình",
    how: "Các đường đồng mức uốn lượn tỏa ra từ viền logo như bản đồ địa hình, gần logo khít, ra xa giãn; mép tấm cắt uốn theo vòng ngoài cùng.",
    desc: "Những vòng sóng tỏa ra từ logo như bản đồ địa hình.",
    fine: true,
    shine: true,
    prompt:
      "An organic free-form piece. Engraved contour lines ripple outward from the logo's outline like a topographic map, tightly spaced and finer near the logo, wider apart toward the edge, gently bending into natural curves. The outer cut edge follows the shape of the last ripple. The logo is untouched and stands out clearly against the rhythm of lines.",
  },
  {
    id: "hao-quang",
    kind: "ENGRAVE",
    name: "Hào quang tia",
    how: "Tia khắc dày mảnh xen kẽ tỏa ra từ tâm phía sau logo tới mép tròn lượn răng nhỏ như con dấu cao cấp; quanh logo chừa một quầng trơn.",
    desc: "Tia khắc tỏa từ tâm như con dấu cao cấp, bắt sáng theo góc nhìn.",
    fine: true,
    shine: true,
    prompt:
      "A circular seal-like piece with a finely scalloped edge. Engraved rays radiate from the centre behind the logo, alternating thicker and thin, and end at a ring near the edge. A smooth untouched halo follows the logo's outline so the logo floats clearly in the middle of the sunburst.",
  },
  {
    id: "mach",
    kind: "ENGRAVE",
    name: "Mạch công nghệ",
    how: "Từ các đầu nét của logo chạy ra những đường mạch gấp góc 45 độ đi thành bó, kết thúc bằng khoen tròn; tấm cắt bát giác vát góc, mạch dồn một bên cho lệch.",
    desc: "Đường mạch điện tử mọc ra từ logo, đậm chất công nghệ.",
    fine: true,
    prompt:
      "An octagonal piece with chamfered corners. Engraved circuit traces leave the ends of the logo's strokes, bend at 45 degrees and run in parallel bundles toward the edges, each ending in a small ring node. The traces are denser on one side for an asymmetric high-tech feel; the logo stays untouched in the middle.",
  },
  {
    id: "cham-chuyen",
    kind: "ENGRAVE",
    name: "Chấm chuyển sắc",
    how: "Lưới chấm tròn rõ từng chấm, to ở một góc rồi nhỏ dần theo hàng lối đến hết, phần còn lại trơn sạch; logo nằm vắt ngang vùng chuyển; tấm chữ nhật vát mạnh một góc.",
    desc: "Lưới chấm tan dần tạo hiệu ứng chuyển sắc hiện đại sau logo.",
    fine: true,
    prompt:
      "A rectangular piece with one corner boldly chamfered. A precise grid of clearly separate round engraved dots is largest in the lower right corner and gets steadily smaller toward the upper left until the grid stops, leaving the rest of the surface completely clean; the fade comes only from dot size. The logo sits untouched across the transition with a clean narrow gap around it.",
  },
  {
    id: "hoa-van",
    kind: "ENGRAVE",
    name: "Hoa văn từ logo",
    how: "Thu nhỏ biểu tượng của logo, lặp thành hoa văn đều phủ nền như vải của nhà mốt; logo lớn nằm trong một ô trơn ở giữa có hình ăn theo logo.",
    desc: "Biểu tượng lặp thành hoa văn nền sang trọng, logo lớn nổi bật ở giữa.",
    fine: true,
    prompt:
      "A rounded-square piece covered with a luxury monogram pattern: a small version of the logo's main symbol engraved as thin outlines and repeated in a tight offset grid, like a fashion house canvas. In the centre, a clean untouched window whose shape echoes the logo holds the full logo large and clear.",
  },
  {
    id: "da-dien",
    kind: "ENGRAVE",
    name: "Mảnh đa diện",
    how: "Nền chia thành các mảng tam giác theo đúng góc của logo, mỗi mảng khắc sọc một hướng, có mảng để trơn, bắt sáng như đá quý.",
    desc: "Các mảng sọc nhiều hướng bắt sáng như mặt đá quý.",
    fine: true,
    shine: true,
    prompt:
      "A faceted polygonal piece whose outline follows the angles of the logo. The area around the logo is divided into large triangular facets, each filled with parallel hatching in a different direction, a few left untouched, so light catches them like a cut gemstone. The logo stays smooth and untouched on top.",
  },

  {
    id: "chia-doi",
    kind: "ENGRAVE",
    name: "Chia đôi tương phản",
    how: "Một đường chéo cùng góc với logo chia tấm thành hai nửa: một nửa để trơn hoàn toàn, nửa kia khắc vài sọc thật to; logo lớn nằm vắt ngang ranh giới, quanh logo chừa viền trơn.",
    desc: "Nửa trơn đối nửa sọc, logo nằm ngay ranh giới rất nổi.",
    prompt:
      "A wide piece split by one diagonal that follows the angle of the logo. One half stays completely smooth; the other half carries a few very broad evenly spaced engraved stripes. The logo sits large across the dividing line, kept whole by a clean untouched margin around it.",
  },
  {
    id: "khoi-lap-the",
    kind: "ENGRAVE",
    name: "Khối lập thể",
    how: "Từ các cạnh của logo kéo nét xiên cùng một hướng rồi khép lại thành mặt bên như khối 3D vẽ bằng nét; mặt bên khắc sọc đậm, mặt trước để trơn; tấm cắt ôm theo cả khối.",
    desc: "Logo hiện lên như khối 3D chỉ bằng nét khắc trên tấm phẳng.",
    prompt:
      "A piece die-cut around the whole composition. The logo is drawn as an isometric block: from its edges, parallel lines run down and to the right and close into side faces filled with bold engraved stripes, while the front faces of the logo stay smooth and untouched. The surface itself stays perfectly flat.",
  },
  {
    id: "khung-ngam",
    kind: "ENGRAVE",
    name: "Khung ngắm",
    how: "Bốn góc khung thật đậm kiểu ống ngắm ôm lấy logo, giữa các góc là hàng vạch thước dài ngắn đều nhau; tấm chữ nhật khuyết bốn góc. Cảm giác thiết bị chính xác.",
    desc: "Bốn góc khung và vạch thước đưa logo vào tâm điểm.",
    prompt:
      "A rectangular piece with all four corners notched. Four thick engraved corner brackets frame the logo like a camera viewfinder, and between them run rows of evenly spaced ruler ticks, alternately long and short. A small engraved crosshair sits at the middle of the top and bottom edges. Generous untouched space surrounds the logo.",
  },
  {
    id: "tam-ve",
    kind: "ENGRAVE",
    name: "Tấm vé sưu tầm",
    how: "Dáng chiếc vé khuyết bán nguyệt hai bên, một đường chấm to ngăn cuống vé, trên cuống là các thanh dày mỏng xen kẽ như mã vạch trang trí. Không chữ, không số.",
    desc: "Dáng tấm vé lạ mắt với đường xé và dải vạch trang trí.",
    prompt:
      "A ticket-shaped piece with a half-round notch in both short sides. A line of large engraved dots separates a narrow stub, which carries vertical engraved bars of alternating widths like a decorative barcode with no numbers. The logo sits large on the main part inside a single bold engraved rule.",
  },
  {
    id: "cung-lech",
    kind: "ENGRAVE",
    name: "Cung xoay lệch tâm",
    how: "Vài cung tròn thật đậm, lệch tâm, quét quanh logo, mỗi cung một độ dày và đứt ở một chỗ, một hai chấm tròn to nằm trên cung; tấm tròn.",
    desc: "Những cung tròn lệch tâm xoay quanh logo, đầy chuyển động.",
    shine: true,
    prompt:
      "A circular piece. Several bold engraved arcs with different centres sweep around the logo like orbits, each of a different thickness and broken at a different place, with one or two large engraved dots riding on them. The logo stays untouched in the middle with clear space around it.",
  },

  /* ---------- Hàng CẮT (một lớp một màu: chỉ tạo hình bằng đường cắt) ---------- */
  {
    id: "duoi-toc-do",
    kind: "CUT",
    name: "Đuôi tốc độ",
    how: "Cạnh bên của logo kéo dài thành các dải đuôi thuôn nhọn dài ngắn khác nhau, liền khối với logo.",
    desc: "Logo kéo thành những đuôi nhọn như đang lao đi.",
    prompt:
      "The logo cut as one flat piece whose left-hand edges extend into long tapered speed tails of different lengths, still attached to the shapes they grow from, so the whole silhouette looks as if it is racing to the right. The logo's own shapes stay intact and readable.",
  },
  {
    id: "soc-cat",
    kind: "CUT",
    name: "Sọc cắt nhịp",
    how: "Cả logo dựng từ các sọc ngang (hoặc theo góc của logo) tách nhau bằng khe hẹp, sọc dày một đầu rồi mỏng dần.",
    desc: "Logo dựng từ những sọc dày mỏng dần, rất thể thao.",
    prompt:
      "The logo silhouette built entirely from horizontal stripes separated by narrow cut gaps, thick at the top and gradually thinner toward the bottom, like iconic striped sportswear marks. The outer contour of the logo is perfectly preserved so it reads instantly.",
  },
  {
    id: "quy-dao",
    kind: "CUT",
    name: "Quỹ đạo vòng rời",
    how: "Quanh logo đặc là hai ba dải viền cắt rời đồng tâm, mỗi dải đứt đoạn ở chỗ khác nhau như quỹ đạo.",
    desc: "Những vòng cung rời quay quanh logo như quỹ đạo.",
    prompt:
      "The solid logo surrounded by two or three separate bands that follow its outline at increasing distance, each band broken at different places into long arcs like orbit rings, with even gaps between them. Everything is cut from the same single layer and arranged flat.",
  },
  {
    id: "am-ban",
    kind: "CUT",
    name: "Âm bản sắc cạnh",
    how: "Một tấm nền dáng sắc, bất đối xứng; logo cắt thủng xuyên qua (có cầu nối giữ phần ruột), thêm vài rãnh nghiêng cùng góc với logo.",
    desc: "Logo cắt thủng trên khối nền sắc cạnh, nền dưới hiện ra qua hình logo.",
    prompt:
      "A bold asymmetric plate with sharp angled edges. The logo is cut clean out of it as openings, stencil style, with small bridges holding the inner parts, so the background shows through the logo's shapes. A group of narrow slanted slots on one side echoes the logo's angle.",
  },
  {
    id: "nan-quat",
    kind: "CUT",
    name: "Hào quang nan quạt",
    how: "Tấm tròn, logo đặc ở giữa, xung quanh là các khe hình nan quạt tỏa ra, to dần về mép; một vành ngoài giữ cả tấm.",
    desc: "Những nan cắt tỏa quanh logo như hào quang.",
    prompt:
      "A circular piece. The logo stays solid in the centre, and around it long wedge-shaped slots are cut in a sunburst, widening toward the rim; a continuous outer ring holds the piece together and small bridges connect the logo to the rays.",
  },
  {
    id: "bong-ranh",
    kind: "CUT",
    name: "Bóng đổ khe cắt",
    how: "Logo đặc, kéo thêm bóng đổ chéo làm bằng các dải song song tách nhau bởi khe cắt, dính liền cạnh logo.",
    desc: "Bóng đổ bằng khe cắt tạo chiều sâu chỉ với một lớp phẳng.",
    prompt:
      "The solid logo with a long diagonal shadow toward the lower right made of parallel strips separated by cut slits, all attached to the logo's edges, creating a layered depth illusion with a single flat layer.",
  },
  {
    id: "rang-cua",
    kind: "CUT",
    name: "Huy hiệu răng cưa",
    how: "Tấm tròn mép răng cưa sắc, một vòng khe đứt nét như đường may, logo cắt thủng ở giữa, kèm hai hình thoi nhỏ.",
    desc: "Huy hiệu mép răng cưa với vòng đường may cắt thủng.",
    prompt:
      "A round badge with a crisp sawtooth edge. Inside it runs a ring of short evenly spaced cut slits like stitching, and the logo is cut out of the centre as openings with small bridges, flanked by two small cut diamonds.",
  },
  {
    id: "khung-goc",
    kind: "CUT",
    name: "Bốn góc thước",
    how: "Logo đặc ở giữa, bốn góc là bốn thước góc to bản kiểu ống ngắm, nối vào logo bằng vài cầu ngắn chắc.",
    desc: "Bốn thước góc to bản ôm quanh logo đặc.",
    prompt:
      "The solid logo held in the middle of four thick L-shaped corner brackets, like a viewfinder, each joined to the logo by a short sturdy bridge. The space between the logo and the brackets is cut completely away.",
  },
  {
    id: "khien-thung",
    kind: "CUT",
    name: "Khiên xuyên thủng",
    how: "Tấm hình khiên vai vát, logo cắt thủng ở nửa trên, nửa dưới là ba khe chữ V xếp chồng chỉ xuống mũi khiên.",
    desc: "Dáng khiên mạnh mẽ với logo cắt xuyên và các khe chữ V.",
    prompt:
      "A shield-shaped plate with chamfered shoulders. The logo is cut out of the upper part as openings, with small bridges holding the inner parts, and three stacked chevron slots below it point down to the tip of the shield.",
  },
  {
    id: "dai-bang",
    kind: "CUT",
    name: "Dải băng đuôi én",
    how: "Một dải rộng chạy chéo sau logo đặc, hai đầu xẻ đuôi én; giữa logo và dải có khe viền ngắt bởi cầu nối nên vẫn là một mảnh.",
    desc: "Dải băng chéo đuôi én lao phía sau logo.",
    prompt:
      "A broad diagonal band with forked swallow-tail ends runs behind the solid logo. The logo is separated from the band by a narrow cut channel interrupted by small bridges, so everything stays one piece and the logo reads clearly on top.",
  },
  {
    id: "doi-canh",
    kind: "CUT",
    name: "Đôi cánh bậc thang",
    how: "Hai bên logo là các thanh dài ngắn xếp bậc xòe ra như đôi cánh, liền khối với logo ở gốc.",
    desc: "Đôi cánh bằng các thanh xếp bậc nâng logo lên.",
    prompt:
      "The solid logo with a pair of wings made of stacked bars, longest at the top and stepping shorter toward the bottom, spreading symmetrically to both sides. Every bar is attached to the logo or to a shared spine, and the gaps between the bars are cut through.",
  },
  {
    id: "ve-duc-lo",
    kind: "CUT",
    name: "Tấm vé đục lỗ",
    how: "Tấm dáng vé khuyết bán nguyệt hai cạnh, một hàng lỗ tròn ngăn cuống vé, logo cắt thủng ở phần lớn, cuống có các khe dọc dày mỏng.",
    desc: "Tấm vé đục lỗ độc đáo, nhìn là muốn cầm.",
    prompt:
      "A ticket-shaped plate with a half-round notch in both short sides and a row of round holes separating a narrow stub. The logo is cut out of the main part as openings with small bridges, and the stub carries vertical slots of alternating widths.",
  },
  {
    id: "lo-chuyen",
    kind: "CUT",
    name: "Lỗ tròn chuyển sắc",
    how: "Tấm nền đục các lỗ tròn to dần về một phía; logo đặc nằm giữa, ngăn bằng một khe bao quanh có cầu nối.",
    desc: "Hàng lỗ to dần tạo chuyển sắc quanh logo đặc.",
    fine: true,
    prompt:
      "A rectangular plate with rounded corners perforated by round holes that grow from small to large toward one side, forming a halftone fade. The logo sits solid in the clean area, outlined by a narrow cut channel interrupted by small bridges.",
  },
  {
    id: "ghep-manh",
    kind: "CUT",
    name: "Ghép mảnh đa giác",
    how: "Logo chia thành các mảnh góc cạnh ghép sát, cách nhau khe đều như tranh kính; đường chia ăn theo góc của logo.",
    desc: "Logo ghép từ các mảnh góc cạnh như tranh kính.",
    fine: true,
    prompt:
      "The logo silhouette divided into angular facets separated by narrow even gaps, like a mosaic or stained-glass version of the mark. The facet lines follow the logo's own angles and the outer contour is kept exactly.",
  },
];

export type SurfaceTraits = { busy: boolean; rough: boolean; shiny: boolean };

const BUSY_PATTERNS = ["caro", "ke-soc", "hinh-hoc", "song-xoay-ran-ri", "nut-ran", "van-nhien"];
const ROUGH_FINISHES = ["nhu-lap-lanh", "nhung-long", "vai-det", "gia-da", "phong-noi"];
const SHINY_FINISHES = ["bong", "guong", "anh-kim-xuoc", "anh-cau-vong"];

/** Đặc tính bề mặt đọc từ mã danh mục của chất liệu (lib/materials/option-types.ts). Mã lạ thì coi như trơn mờ. */
export function surfaceTraits(m: { surfacePattern?: string | null; surfaceFinish?: string | null }): SurfaceTraits {
  return {
    busy: BUSY_PATTERNS.includes(m.surfacePattern ?? ""),
    rough: ROUGH_FINISHES.includes(m.surfaceFinish ?? ""),
    shiny: SHINY_FINISHES.includes(m.surfaceFinish ?? ""),
  };
}

/** Lời khuyên cho AI chat theo đặc tính bề mặt. */
export function surfaceAdvice(t: SurfaceTraits): string {
  const lines: string[] = [];
  if (t.busy) lines.push("Chất liệu có họa tiết mạnh, chính họa tiết là cái đẹp: chừa mảng mặt trước rộng để khoe họa tiết, nét trang trí đậm, thưa, dứt khoát, đừng phủ vân dày làm rối mắt.");
  if (t.rough) lines.push("Bề mặt sần, dệt hoặc nhũ: nét mảnh sẽ chìm mất, dùng mảng khối và nét thật dày, hình rõ ràng.");
  if (t.shiny) lines.push("Bề mặt bóng, gương hoặc ánh kim: tận dụng ánh phản chiếu, các nét song song đổi hướng, tia tỏa và đường cong sẽ bắt sáng rất đẹp.");
  if (lines.length === 0) lines.push("Bề mặt trơn mờ: đất diễn cho đường nét sắc sảo, nhịp dày mỏng rõ ràng và tương phản mạnh.");
  return lines.join(" ");
}

/** Số hướng đưa cho AI chọn: đủ để chọn theo logo, đủ ít để mỗi lượt ra tổ hợp khác. */
export const SHORTLIST_SIZE = 7;

/** Số băm FNV-1a: cùng chuỗi luôn ra cùng số, để thứ tự xáo trộn lặp lại được. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/**
 * Các hướng hợp chất liệu này, thứ tự xáo theo `seed` (mã ảnh) để mỗi lượt khách thấy tổ hợp mới. Bề mặt sần hoặc họa tiết
 * rối thì bỏ các hướng nét mảnh; bề mặt bóng thì cho tối đa ba hướng bắt sáng lên đầu.
 */
export function shortlistDirections(kind: StylizeKind, traits: SurfaceTraits, seed: string, size = SHORTLIST_SIZE): Direction[] {
  const pool = DIRECTIONS.filter((d) => d.kind === kind && !(d.fine && (traits.busy || traits.rough)));
  const shuffled = [...pool].sort((a, b) => hash(`${seed}:${a.id}`) - hash(`${seed}:${b.id}`));
  if (!traits.shiny) return shuffled.slice(0, size);
  const first = shuffled.filter((d) => d.shine).slice(0, 3);
  return [...first, ...shuffled.filter((d) => !first.includes(d))].slice(0, size);
}

/**
 * Nhiều ảnh cho cùng một chất liệu (D160): mỗi ảnh nhận một phần RIÊNG của thư viện nên không hai mẫu nào cùng một hướng.
 * Các ảnh dùng chung một `seed`; chia vòng tròn để hướng bắt sáng không dồn hết vào ảnh đầu. Ảnh nào cũng được ít nhất bằng
 * số mẫu của nó (`sizes`), thư viện còn dư thì chia thêm để AI có cái mà chọn theo logo và ngành hàng; thư viện không đủ cho cả bộ
 * (20 mẫu trong khi hàng cắt chỉ có 14 hướng, D217) thì thêm các bản biến tấu.
 */
export function batchDirections(kind: StylizeKind, traits: SurfaceTraits, seed: string, sizes: number[], index: number): Direction[] {
  return dealDirections(withVariations(shortlistDirections(kind, traits, seed, DIRECTIONS.length), sum(sizes)), sizes, index);
}

const sum = (sizes: number[]) => sizes.reduce((total, n) => total + n, 0);

/** Phát vòng tròn các hướng cho từng ảnh của một bộ và trả về phần của ảnh `index`. */
function dealDirections(ordered: Direction[], sizes: number[], index: number): Direction[] {
  const parts: Direction[][] = sizes.map(() => []);
  let next = 0;
  const deal = (cap: (i: number) => number) => {
    let moved = true;
    while (moved && next < ordered.length) {
      moved = false;
      for (let i = 0; i < parts.length && next < ordered.length; i++) {
        if (parts[i].length >= cap(i)) continue;
        parts[i].push(ordered[next++]);
        moved = true;
      }
    }
  };
  deal((i) => sizes[i]);
  deal(() => SHORTLIST_SIZE);
  return parts[index] ?? [];
}

/* ---------- Dự phòng cho kiểu "đổi bên trong logo" (D219) ---------- */

/** Các cách xẻ bên trong dùng được cho hình nào cũng hợp; MARKS được thay bằng nét khắc hay khe cắt tùy chất liệu. */
const INSIDE_TREATMENTS: { id: string; name: string; desc: string; prompt: string }[] = [
  { id: "soc-cheo", name: "Sọc chéo dứt khoát", desc: "Các vệt chéo song song chạy suốt thân hình.", prompt: "Evenly spaced diagonal MARKS, all at the same angle, run right across the large parts of the symbol; the small pointed parts stay solid." },
  { id: "ve-theo-khoi", name: "Vệt cong theo khối", desc: "Vệt cong nhọn hai đầu ôm theo từng khối hình.", prompt: "Long curved MARKS that taper to a point at both ends follow the volume of each part of the symbol, fanning gently apart; about a third of the surface stays solid." },
  { id: "manh-nut", name: "Mảnh ghép góc cạnh", desc: "Thân hình chia thành các mảnh góc cạnh cách nhau khe đều.", prompt: "The symbol is divided into angular facets of varied size by narrow even MARKS that meet at sharp corners, like cracked stone; every facet stays solid." },
  { id: "vay-xep", name: "Vảy xếp lớp", desc: "Các vảy tròn xếp so le, to ở giữa thân, nhỏ dần về đầu mút.", prompt: "Overlapping rounded scales drawn by arc-shaped MARKS in staggered rows, largest in the middle of the symbol and smaller toward its ends." },
  { id: "vach-ngang", name: "Vạch ngang tốc độ", desc: "Vạch ngang dày ở dưới, thưa dần lên trên.", prompt: "Horizontal parallel MARKS cross the whole symbol, thick and close at the bottom and gradually thinner and further apart toward the top, which stays solid." },
  { id: "cham-chuyen", name: "Chấm chuyển cỡ", desc: "Các chấm tròn to dần về một phía.", prompt: "Clean round dots made as MARKS in a regular staggered grid, growing steadily from small on one side of the symbol to large on the other." },
  { id: "mot-nhat", name: "Vài nhát lớn", desc: "Gần như đặc, chỉ vài nhát lớn tách các khối chính.", prompt: "Almost entirely solid: only four to six bold sweeping MARKS separate the main volumes of the symbol, each starting wide and ending in a fine point." },
  { id: "chu-v", name: "Nhịp chữ V", desc: "Các nét chữ V lồng nhau đi dọc thân hình.", prompt: "Nested chevron MARKS march along the main axis of the symbol, evenly spaced and pointing the way it faces; the outer parts stay solid." },
  { id: "song-luon", name: "Sóng lượn", desc: "Các làn sóng mềm chạy xuyên suốt hình.", prompt: "Smooth flowing wave MARKS run through the whole symbol from one end to the other, their width swelling and thinning along the way." },
  { id: "dao-mang", name: "Đảo mảng đặc rỗng", desc: "Các mảng lớn xen kẽ đặc và sọc dày.", prompt: "The main parts of the symbol alternate between fully solid and densely striped with fine parallel MARKS, so that neighbouring parts always contrast." },
];

const INSIDE_VARIATIONS = [
  { vi: "nét to và thưa hơn", en: "Variation: make the marks clearly bolder and fewer, leaving larger solid areas." },
  { vi: "đổi hướng nét", en: "Variation: run the marks in the opposite direction and let them cover other parts of the symbol than before." },
];

function insideDirections(kind: StylizeKind): Direction[] {
  const marks = kind === "CUT" ? "cut-through slots" : "engraved lines";
  return INSIDE_TREATMENTS.map((t) => ({ id: `trong-${t.id}`, kind, name: t.name, desc: t.desc, how: t.desc, prompt: t.prompt.replace(/MARKS/g, marks) }));
}

/* ---------- Gu học từ ảnh mẫu thật (D162) ---------- */

/** Một gu đã học, theo các cột của bảng stylize_styles. */
export type LearnedRow = { id: string; name: string; description: string; recipe: string; fine: boolean };

/** Gu (hoặc hướng dựng sẵn) ít hơn số mẫu cần thì biến tấu thêm từ chính các gu đó, theo lần lượt các cách này. */
const VARIATIONS = [
  { vi: "đổi dáng ngoài của miếng (ngang thành đứng, vuông thành bo tròn)", en: "Variation: give the piece a clearly different outer shape or orientation while keeping the same style language." },
  { vi: "đổi cách xếp viền và chi tiết phụ quanh logo", en: "Variation: keep the style language but arrange the border and the secondary details differently around the logo." },
  { vi: "làm bản tối giản hơn, bớt chi tiết, thêm khoảng trống", en: "Variation: a quieter take on the same style, with fewer details and more empty space." },
];

/** Danh sách đủ `total` hướng khác nhau: hết hướng gốc thì nối thêm bản biến tấu của từng hướng, lần lượt theo VARIATIONS. */
function withVariations(base: readonly Direction[], total: number, variations: readonly { vi: string; en: string }[] = VARIATIONS): Direction[] {
  const out = [...base];
  for (let i = 0; base.length > 0 && out.length < total; i++) {
    const source = base[i % base.length];
    const round = Math.floor(i / base.length);
    const variation = variations[round % variations.length];
    out.push({
      ...source,
      id: `${source.id}-v${round + 2}`,
      name: `${source.name} (biến tấu ${round + 1})`,
      how: `Biến tấu của "${source.name}": ${variation.vi}. ${source.how}`,
      prompt: `${source.prompt} ${variation.en}`,
    });
  }
  return out;
}

/**
 * Các hướng đưa cho một ảnh. Xưởng chưa có gu nào hợp thì dùng thư viện dựng sẵn như trước. Đã có gu thì CHỈ dùng gu của
 * xưởng (`curated`), kể cả khi chỉ có một: trộn hiệu ứng dựng sẵn vào là lại ra mẫu không đúng gu.
 * `learned` đã được lọc theo công nghệ ở nơi gọi (hàng cắt chỉ nhận gu làm được bằng cắt).
 */
export function pickDirections(input: {
  kind: StylizeKind;
  traits: SurfaceTraits;
  learned: LearnedRow[];
  /** mã ảnh, để mỗi lượt xáo một khác */
  imageId: string;
  batch?: { seed: string; sizes: number[]; index: number };
  /** số ô của ảnh này */
  count: number;
  /** các mẫu khách chọn để phát triển tiếp (D218): có thì chỉ biến tấu từ chính các mẫu đó, không lấy gu hay thư viện */
  samples?: readonly { number: number; name: string; desc: string; prompt: string; approach?: Approach }[];
  /** kiểu đổi bên trong logo (D219): gu và thư viện đều là về tấm quanh logo nên không dùng */
  inside?: boolean;
  /** kiểu tự do (D222): dự phòng cũng không được rơi về khuôn, nên mượn các cách xẻ bên trong */
  free?: boolean;
}): { directions: Direction[]; curated: boolean } {
  const { kind, traits, learned, imageId, batch } = input;
  const variations = input.inside || (input.free && !input.samples?.length) ? INSIDE_VARIATIONS : VARIATIONS;
  if (input.samples?.length) {
    const origin: Direction[] = input.samples.map((s) => ({ id: `mau-${s.number}`, kind, name: s.name, desc: s.desc, how: s.desc, prompt: s.prompt, ...(input.free ? { approach: spareApproach(s.approach) } : {}) }));
    const own = batch?.sizes ?? [input.count];
    // bỏ chính các mẫu gốc: khách đã có chúng rồi
    return { directions: dealDirections(withVariations(origin, origin.length + sum(own), variations).slice(origin.length), own, batch?.index ?? 0), curated: true };
  }
  if (input.inside || input.free) {
    const own = batch?.sizes ?? [input.count];
    const seed = batch?.seed ?? imageId;
    const base = insideDirections(kind).map((d): Direction => (input.free ? { ...d, approach: "DOI_TRONG" } : d)).sort((a, b) => hash(`${seed}:${a.id}`) - hash(`${seed}:${b.id}`));
    return { directions: dealDirections(withVariations(base, sum(own), variations), own, batch?.index ?? 0), curated: true };
  }
  if (learned.length === 0) {
    return { directions: batch ? batchDirections(kind, traits, batch.seed, batch.sizes, batch.index) : shortlistDirections(kind, traits, imageId), curated: false };
  }
  const seed = batch?.seed ?? imageId;
  const sizes = batch?.sizes ?? [input.count];
  // bề mặt sần hoặc rối thì tránh gu nét mảnh, trừ khi xưởng chỉ có toàn gu nét mảnh
  const sturdy = learned.filter((g) => !(g.fine && (traits.busy || traits.rough)));
  const base: Direction[] = [...(sturdy.length ? sturdy : learned)]
    .sort((a, b) => hash(`${seed}:${a.id}`) - hash(`${seed}:${b.id}`))
    .map((g) => ({ id: `gu-${g.id}`, kind, name: g.name, desc: g.description, how: `${g.description} Công thức: ${g.recipe}`, prompt: g.recipe, fine: g.fine }));
  return { directions: dealDirections(withVariations(base, sum(sizes)), sizes, batch?.index ?? 0), curated: true };
}

/** Lối cho bản biến tấu của một mẫu gốc: mẫu trước D222 là mẫu trên tấm; mẫu vẽ lại logo của D222 thì chỉ giữ phần thêm, logo về đúng gốc. */
function spareApproach(own: Approach | undefined): KeepApproach {
  if (!own) return "TAM_THEO";
  return keepsLogo(own) ? own : "THEM_NGOAI";
}
