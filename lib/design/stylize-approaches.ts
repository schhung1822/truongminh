import type { StylizeKind } from "./stylize";

/**
 * Các LỐI cách điệu của kiểu mặc định (docs/DECISIONS.md D222, D223, D224). Phần thuần, có test.
 *
 * Trước D222 kiểu mặc định bắt mọi ý phải có "đường bao tấm, cách đóng khung, chi tiết phụ", nên 20 mẫu là 20 cái khuôn. D222 cho chính logo
 * biến hóa thì lại quá tay: AI vẽ lại hẳn một con vật khác. D223 đồ lại logo y nguyên, ít nhất 90%, và mỗi ý thêm đúng MỘT thứ.
 *
 * D224: thứ được thêm phải LÀM THẬT được: đây là decal mỏng ép lên áo, máy laser cắt khắc, thợ bóc phần thừa bằng tay. Vân đồng mức, mảnh vỡ,
 * sóng nhiều lớp, cây cối nhìn ảnh thì đẹp nhưng không ai cắt và mặc được. Mọi ngón nghề dưới đây vì vậy đều đếm được trên đầu ngón tay.
 *
 * Mỗi ý còn được giao một NGÓN NGHỀ (SPARKS). Thử với AI thật: chỉ giao lối thì ý nào cũng là "vài dải song song". Ngón nghề tả một cách làm
 * chung (không phải họa tiết cho một logo cụ thể), rút khác nhau mỗi lượt, để AI có chỗ bật ra rồi tự tìm cách áp vào đúng hình của khách.
 */
export type KeepApproach = "THEM_NGOAI" | "DOI_TRONG" | "DIEM_NHAN" | "VIEN_THEO" | "TAM_THEO";
/** Các lối của D222, vẽ lại logo tự do. Không giao nữa; còn đây vì ảnh đã làm có lưu mã, sửa đúng mẫu đó (D221) thì phải giữ cách vẽ cũ. */
export type LooseApproach = "MOC_RA" | "BEN_TRONG" | "DUNG_LAI" | "DOT_PHA" | "VIEN_DANG" | "KHUON";
export type Approach = KeepApproach | LooseApproach;

const HOW: Record<KeepApproach, string> = {
  DOI_TRONG: "NÉT BÊN TRONG. Logo y nguyên đường bao, khe hở và các mảng rời, không tấm. Chỉ MỘT loại nét, to và đều tay, từ 3 tới 10 nét cho cả miếng, đủ to để chiếm từ một phần ba tới một nửa của mảng nó nằm trên; đặt ở một hai mảng lớn hoặc đi một nhịp qua cả hình, phần còn lại để đặc.",
  VIEN_THEO: "VIỀN THEO DÁNG. Logo y nguyên; mép ngoài chạy theo dáng logo, trơn và bo mềm, không phải khuôn hình học. Viền gộp các mảng rời của logo thành một miếng liền, dễ bóc và dễ ép lên áo. Viền phải dày, thấy ngay khi thu nhỏ; ngoài viền ra không thêm gì.",
  DIEM_NHAN: "MỘT ĐIỂM NHẤN. Logo y nguyên, không tấm, chỉ ĐÚNG MỘT chỗ nhỏ (khoảng một phần mười hình) khác đi bằng một hình hay một nhát cắt đơn giản, tương phản mạnh tới mức mắt nhìn vào đó trước tiên. Mọi mảng khác để đặc.",
  THEM_NGOAI: "MỘT HÌNH Ở NGOÀI. Logo y nguyên, không tấm. Thêm MỘT hình phẳng, đặc, gọi được tên, gồm 1 tới 3 mảng to, chạm hoặc ôm sát logo; chiếm không quá một phần tư miếng và không làm miếng rộng hay cao thêm quá một phần năm. Hình đó để đặc cùng mặt với logo, không dựng cảnh.",
  TAM_THEO: "TRÊN TẤM, nhưng dáng tấm lấy từ chính đường cong của logo, chỉ vài đường cong lớn, góc bo. Logo y nguyên, to gần kín tấm; mặt tấm để trơn. Không dùng hình tròn, chữ nhật, lục giác, khiên, thẻ có sẵn.",
};

/** Ngón nghề của từng lối: cách làm chung, áp được cho con vật, đồ vật, chữ. Ngón nào cũng ít nét, nét to, cắt khắc và bóc được (D224). */
const SPARKS: Record<KeepApproach, readonly string[]> = {
  DOI_TRONG: [
    "4 tới 6 sọc ngang bản lớn đi qua nửa dưới của hình, sọc dưới cùng dày nhất, mỏng dần lên trên",
    "3 đường cong song song, cùng bề rộng, chạy theo mép của mảng lớn nhất",
    "một đường viền chìm bản vừa, rộng đều, chạy bên trong mép của các mảng lớn",
    "6 tới 9 nhát khắc to hình lưỡi liềm, đầu tù, xếp đều dọc theo nét cong dài nhất, nhỏ dần về một đầu",
    "4 hoặc 5 sọc chéo bản lớn ở đúng một mảng, mọi mảng khác đặc",
    "2 hoặc 3 chữ V to lồng nhau ở mảng lớn nhất, chỉ về hướng hình đang đi",
    "mỗi mảng lớn đúng một nhát cong to đi theo khối, các nhát cùng một hướng chảy",
    "nửa dưới của mảng lớn nhất có 3 làn sóng to, đều nhau, nửa trên đặc",
    "một hình bóng đơn giản chỉ 1 tới 3 mảng (hai đỉnh núi và mặt trời tròn, một chiếc lá lớn, một con sóng) nằm gọn và to gần kín mảng lớn nhất",
  ],
  VIEN_THEO: [
    "một dải viền rộng đều màu tương phản ôm sát cả hình, gộp mọi mảng thành một miếng",
    "viền đôi: vòng trong dày, vòng ngoài mỏng bằng nửa, cách nhau một khe đều",
    "viền chỉ có ở phía dưới và một bên, dày như bóng đổ chéo bản lớn, cùng một độ lệch cho cả hình; phía kia không có viền",
    "viền ngoài bo thật mềm, lấp luôn các hốc nhỏ quanh hình, như một miếng sticker cắt liền",
    "viền chỉ ôm nửa dưới của hình như một cái nôi, hai đầu vát gọn",
  ],
  DIEM_NHAN: [
    "đúng một mảng cỡ vừa (không lấy mảng bé nhất) khác hẳn phần còn lại: chỉ còn viền dày, ruột rỗng",
    "một nhát chém chéo thẳng, rộng đều, đi qua cả hình; hai phần vẫn đúng chỗ",
    "một mảng vừa mang một hình khoét đơn giản to gần kín mảng đó, thuộc câu chuyện của logo (chiếc lá, đỉnh núi, giọt nước, vầng trăng...)",
    "trong khoảng trống sẵn có lớn nhất của logo đặt một hình đặc đơn giản (chấm tròn, trăng khuyết, hạt), to bằng khoảng một nửa khoảng trống đó",
    "ba vạch dày ngắn song song ở đúng một chỗ, như vạch trên áo thể thao",
  ],
  THEM_NGOAI: [
    "một dải nền dày ngay dưới hình, thẳng hoặc hơi cong, nối các điểm thấp nhất thành một miếng",
    "một cung tròn dày ôm một phía của hình, cùng tâm với đường cong lớn nhất",
    "ba vạch dày sau lưng hình, dài ngắn khác nhau, đầu vát cùng một góc, nằm sát hình",
    "một dãy núi chỉ hai đỉnh, một mảng liền, thấp, ngay dưới hình",
    "một nhành chỉ 3 tới 5 lá to, cuống dày, ôm một phía của hình",
    "một nửa mặt trời đặc hay vầng trăng khuyết dày ló ra sau lưng hình",
  ],
  TAM_THEO: [
    "tấm lớn đặc, logo nổi trên tấm bằng hai màu hoặc khoét thủng xuyên qua",
    "mép tấm chính là đường cong lớn nhất của logo kéo dài ra, một bộ phận của logo chạm đúng mép tấm",
    "tấm chỉ đỡ nửa dưới của logo, nửa trên đứng tự do bên ngoài",
  ],
};

export const APPROACHES = Object.keys(HOW) as KeepApproach[];

/** Lối giữ nguyên logo (D223), khác với các lối vẽ lại logo của D222. */
export const keepsLogo = (a: Approach | undefined): a is KeepApproach => (APPROACHES as (Approach | undefined)[]).includes(a);

/** Thứ tự giao lối cho các ý của một lượt. Bốn ý đầu là bốn lối không khuôn, nên xin ít mẫu cũng không dính khuôn; 10 ý chỉ có một tấm. */
const ORDER: readonly KeepApproach[] = ["DOI_TRONG", "VIEN_THEO", "DIEM_NHAN", "THEM_NGOAI", "DOI_TRONG", "VIEN_THEO", "DOI_TRONG", "DIEM_NHAN", "THEM_NGOAI", "TAM_THEO"];

/** Lối của `count` ý, bắt đầu từ ý thứ `offset` của cả lượt (20 ý được hỏi làm hai lần). */
export function approachSlots(count: number, offset = 0): KeepApproach[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => ORDER[(offset + i) % ORDER.length]);
}

/** Số giả ngẫu nhiên nhưng cố định theo chuỗi (FNV-1a), để một lượt hỏi lại vẫn rút đúng các ngón nghề cũ. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Lối và ngón nghề của từng ý. Mỗi lượt (`seed`) xáo một khác; trong một lượt, một ngón chỉ lặp lại khi lối đó đã dùng hết ngón. */
export function dealSparks(count: number, offset: number, seed: string): { approach: KeepApproach; spark: string }[] {
  const shuffled = Object.fromEntries(APPROACHES.map((a) => [a, [...SPARKS[a]].sort((x, y) => hash(`${seed}:${x}`) - hash(`${seed}:${y}`))])) as Record<KeepApproach, string[]>;
  const used: Partial<Record<KeepApproach, number>> = {};
  return approachSlots(offset + count)
    .map((approach) => {
      const nth = used[approach] ?? 0;
      used[approach] = nth + 1;
      return { approach, spark: shuffled[approach][nth % shuffled[approach].length] };
    })
    .slice(offset);
}

/** Mã lối AI ghi trong câu trả lời; viết sai hay thiếu thì trả undefined, nơi gọi dùng lối đã giao. */
export function approachOf(raw: unknown): KeepApproach | undefined {
  if (typeof raw !== "string") return undefined;
  const code = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return APPROACHES.find((a) => a === code);
}

/** Danh sách các lối để AI đọc; `only` = chỉ những lối được giao trong lượt hỏi này. */
export function approachGuide(only: readonly KeepApproach[] = APPROACHES): string[] {
  return APPROACHES.filter((a) => only.includes(a)).map((a) => `- ${a}: ${HOW[a]}`);
}

/** Không có tấm đỡ thì phải lo miếng cắt không rời, không gãy. */
export function looseLimits(kind: StylizeKind): string {
  return `Không có tấm đỡ thì phần thêm phải rộng ít nhất 2 mm ở mọi chỗ và nên dính vào thân hình; cố tình để rời thì tối đa 3 mảnh, mỗi mảnh từ 8 mm.${kind === "ENGRAVE" ? " Hai màu là lợi thế: cần tương phản thì để nền liền rồi khắc vài nét to; cần khoảng trống lớn thì cắt bỏ hẳn; không khắc kín cả một mảng của logo hay cả hình thêm vào." : " Viền của hàng cắt là một dải giữ lại, cách logo một khe đều."}`;
}

/**
 * Luật "làm thật, mặc thật" của mọi kiểu cách điệu (D224): chủ dự án xem album 20 mẫu thấy đẹp nhưng "phần lớn không phù hợp để làm logo decal gắn
 * lên áo", quá phức tạp cho máy laser. `refs` = khách gửi ảnh mẫu: phong cách của họ được dùng, chỉ vẽ to và thưa lại.
 */
export function garmentRules(refs: boolean): string[] {
  return [
    "HỢP ĐỂ GẮN LÊN ÁO VÀ CHẠY MÁY LASER (quan trọng ngang việc giữ logo; khách đã chê những mẫu nhìn ảnh thì đẹp mà rối, không làm thật được):",
    "- Đây là miếng decal mỏng rộng khoảng 5 đến 8 cm, ép lên ngực áo, mũ, túi. Đứng cách hai mét vẫn đọc ra: ít nét, nét to, mảng đặc là chính.",
    "- ĐẾM ĐƯỢC: cả miếng thêm không quá khoảng 10 nét hoặc 3 mảng. Phải nói được con số; không đếm nổi thì bỏ ý đó.",
    "- ĐỦ TO: số mm ở mục sản xuất là mức tối thiểu của máy, không phải cỡ nên dùng. Mỗi nét thêm rộng khoảng 2 đến 3 mm, tức một phần ba mươi tới một phần hai mươi bề rộng cả miếng, kể cả khi nét sẵn có của logo mảnh hơn thế. Đặt cạnh logo gốc mà phải tìm mới thấy khác là chưa đạt.",
    "- GỌN: không gì chĩa dài ra ngoài, dáng ngoài gần với dáng logo; nét rộng đều, đầu tù hoặc bo, không nhọn như kim.",
    refs
      ? "- Ảnh mẫu khách gửi rối hơn mức này thì vẫn giữ đúng phong cách của nó, chỉ vẽ to hơn và thưa lại."
      : "- KHÔNG dùng: mảnh vỡ, hạt bay; đường đồng mức, vân gỗ, lông, vảy, hoa văn phủ kín; sóng, mây, lửa nhiều lọn; cảnh vật, cây nhiều lá; logo lặp lại, lồng nhau hay chẻ nhiều mảnh.",
    "- Nhân viên ghi rõ là muốn cầu kỳ hơn thì được thêm nét, nhưng vẫn không mảnh hơn giới hạn sản xuất bên dưới.",
  ];
}

/** Nhắc AI vẽ ở từng ô: ô nào không có tấm thì nói thẳng, vì các ô trong một ảnh mỗi ô một lối và AI vẽ hay tự thêm tấm cho "an toàn". */
export const APPROACH_NOTE: Record<Approach, string> = {
  THEM_NGOAI: "NO plate; the logo traced unchanged from reference image 1, every shape of it plain and unmarked; the only addition is outside it",
  DOI_TRONG: "NO plate; the logo's outline, gaps and separate shapes traced unchanged from reference image 1; only the surface inside those shapes carries the marks below, and every shape not named stays plain",
  DIEM_NHAN: "NO plate; the logo traced unchanged from reference image 1, every shape of it plain and unmarked except the one spot described below",
  VIEN_THEO: "NO geometric plate; the logo traced unchanged from reference image 1, every shape of it plain and unmarked; the only addition is the border described below, following the logo's own silhouette, on exactly the side and at exactly the width described",
  TAM_THEO: "the logo traced unchanged from reference image 1, every shape of it plain and unmarked, on a plate of exactly the shape described",
  // các lối của D222
  MOC_RA: "NO plate behind it: the logo and the new elements growing out of it are one connected cut-out with a new silhouette",
  BEN_TRONG: "NO plate behind it: cut along the logo's own outline; the whole inside of the symbol is replaced by the new treatment",
  DUNG_LAI: "NO plate behind it: the logo is redrawn from scratch in the style described; do not reuse the original's solid shapes",
  DOT_PHA: "an unexpected idea: follow it literally, even where it repeats, mirrors, crops or hides the logo; add no plate unless the text describes one",
  VIEN_DANG: "NO geometric plate: the outer edge follows the logo's own silhouette",
  KHUON: "on a plate of exactly the shape described",
};
