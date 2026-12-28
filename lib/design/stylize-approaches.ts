import type { StylizeKind } from "./stylize";

/**
 * Các LỐI cách điệu của kiểu mặc định (docs/DECISIONS.md D222, D223). Phần thuần, có test.
 *
 * Trước D222 kiểu mặc định bắt mọi ý phải có "đường bao tấm, cách đóng khung, chi tiết phụ", nên 20 mẫu là 20 cái khuôn. D222 cho chính logo
 * biến hóa thì lại quá tay: AI vẽ lại hẳn một con vật khác. Nay (D223) logo được đồ lại y nguyên, ít nhất 90%, và mỗi ý thêm đúng MỘT thứ:
 * ở bên ngoài, ở bên trong, hay ở một điểm nhỏ của logo.
 *
 * Mỗi ý còn được giao một NGÓN NGHỀ (SPARKS). Thử với AI thật: chỉ giao lối thì ý nào cũng là "vài dải song song". Ngón nghề tả một cách làm
 * chung (không phải họa tiết cho một logo cụ thể), rút khác nhau mỗi lượt, để AI có chỗ bật ra rồi tự tìm cách áp vào đúng hình của khách.
 */
export type KeepApproach = "THEM_NGOAI" | "DOI_TRONG" | "DIEM_NHAN" | "VIEN_THEO" | "TAM_THEO";
/** Các lối của D222, vẽ lại logo tự do. Không giao nữa; còn đây vì ảnh đã làm có lưu mã, sửa đúng mẫu đó (D221) thì phải giữ cách vẽ cũ. */
export type LooseApproach = "MOC_RA" | "BEN_TRONG" | "DUNG_LAI" | "DOT_PHA" | "VIEN_DANG" | "KHUON";
export type Approach = KeepApproach | LooseApproach;

const HOW: Record<KeepApproach, string> = {
  THEM_NGOAI: "THÊM Ở NGOÀI. Logo y nguyên, không tấm. Dựng thêm một CẢNH hay một vật có tên gọi (rặng núi, vầng trăng, nhành lá, ngọn sóng...) ở phía sau, bên dưới hay một bên, tựa vào logo, kể tiếp câu chuyện của nó. Phần thêm rộng gần bằng logo và chiếm từ một phần tư tới một phần ba miếng, nhưng logo vẫn là chính. Vài vạch hay vài tia trơ trọi là chưa đạt.",
  DOI_TRONG: "ĐỔI Ở TRONG. Logo y nguyên đường bao, khe hở và các mảnh rời, không tấm. Mặt trong của các mảng được làm lại bằng một hệ nét giàu nhịp, phủ từ nửa tới ba phần tư diện tích hình, ôm theo khối; ít nhất một mảng để đặc cho mắt nghỉ. Một đường viền mảnh hay vài vạch ở một góc là chưa đạt.",
  DIEM_NHAN: "MỘT ĐIỂM BẤT NGỜ. Logo y nguyên, không tấm, chỉ ĐÚNG MỘT chỗ nhỏ (khoảng một phần mười hình) biến thành thứ khiến người xem phải nhìn lại: một vật khác, một hình ẩn, một chuyển động. Nhỏ nhưng phải tương phản mạnh và có ý, không phải vài vạch kẻ. Mọi mảng khác không đổi.",
  VIEN_THEO: "VIỀN THEO DÁNG. Logo y nguyên bên trong; mép ngoài chạy theo dáng logo, không phải khuôn hình học. Cái hay nằm ở đường viền và khoảng giữa viền với logo.",
  TAM_THEO: "TRÊN TẤM, nhưng dáng tấm lấy từ chính đường cong của logo và một phần logo vươn ra khỏi tấm. Logo y nguyên. Không dùng hình tròn, chữ nhật, lục giác, khiên, thẻ có sẵn.",
};

/** Ngón nghề của từng lối: cách làm chung, áp được cho con vật, đồ vật, chữ. */
const SPARKS: Record<KeepApproach, readonly string[]> = {
  THEM_NGOAI: [
    "nơi nó đang đứng: rặng núi, vách đá hay mỏm đất dựng từ ba bốn mảng phẳng góc cạnh, cao thấp khác nhau, đặt ngay dưới chân hình",
    "đường cong đắt giá nhất của logo được nối dài thành một dải lụa lượn vòng ra phía sau, chỗ bản lớn chỗ thắt lại, rồi cuộn ở đầu mút",
    "một vầng trăng khuyết hay mặt trời lớn mọc sau lưng hình, cắt bởi vài dải mây ngang",
    "một bụi cỏ, nhành lá hay bông lúa vươn lên ôm lấy một phía của hình, lá to lá nhỏ, trước sau gối nhau",
    "sóng hoặc mây cuộn nhiều lớp dưới chân hình, đầu sóng cuộn tròn lặp lại đường cong của logo",
    "các mảng gãy góc vỡ ra và bay về phía sau, to ở gần hình, nhỏ dần khi ra xa, như hình đang phá tường lao tới",
    "đường chân trời của một nơi chốn hợp với logo (rừng thông, phố, đồng ruộng) làm một dải bóng phẳng phía sau",
    "ngọn lửa hay luồng gió bản lớn cuộn từ dưới lên ở phía sau, ba bốn lưỡi cong dài ngắn khác nhau",
  ],
  DOI_TRONG: [
    "đường đồng mức như bản đồ địa hình, ôm theo khối từng mảng",
    "nét khắc gỗ to dần rồi nhọn đi, dày ở phía tối, thưa ở phía sáng",
    "mỗi mảng một họa tiết hình học riêng, như thổ cẩm ghép",
    "một phong cảnh nhỏ (núi, mặt trời, cây, sông) nằm gọn trong mảng lớn nhất, các mảng khác đặc",
    "sọc một hướng xuyên qua mọi mảng, sọc nở ra và thắt lại làm nổi khối",
    "lớp lông, vảy hay cánh hoa xếp gối nhau phủ mảng lớn nhất, to ở giữa, nhỏ về đầu mút",
    "các mặt cắt đa giác như đá quý, mặt đặc mặt khắc xen kẽ theo hướng sáng",
    "hoa lá cách điệu bản lớn mọc bên trong, cuống chạy theo đường cong của mảng",
  ],
  DIEM_NHAN: [
    "đầu mút của một bộ phận vỡ thành sáu bảy mảnh nhỏ dần rồi bay đi",
    "một mảng nhỏ được thay bằng một vật khác có đúng dáng và đúng chỗ đó, thuộc câu chuyện của logo (chiếc lá, ngọn núi, vầng trăng...)",
    "trong khoảng trống sẵn có của logo hiện ra một hình nhỏ thứ hai, đặc và rõ",
    "một nhát chém chéo dứt khoát đi qua cả hình, hai phần vẫn đúng chỗ, khe chém hẹp dần từ đầu này sang đầu kia",
    "nét cong đẹp nhất của logo được khắc hoa văn dày dọc suốt chiều dài của nó, chỉ riêng nét đó",
    "đúng một mảng đổi hẳn sang mặt màu kia, trên đó khắc nổi một họa tiết bản lớn",
  ],
  VIEN_THEO: [
    "viền chỉ có ở một phía, dày như bóng đổ, phía kia để trống hoàn toàn",
    "một dải viền rộng gộp cả hình thành một bóng liền mạch, logo nổi bên trong bằng hai màu tương phản",
    "hai lớp viền song song cách nhau một khe đều, lớp ngoài hở ở vài chỗ",
  ],
  TAM_THEO: [
    "mép tấm chính là đường cong lớn nhất của logo kéo dài ra, một bộ phận của logo vươn hẳn ra ngoài tấm",
    "tấm chỉ đỡ nửa dưới của logo, nửa trên đứng tự do bên ngoài",
    "tấm lớn đặc, logo khoét thủng xuyên qua và phá vỡ một cạnh của tấm",
  ],
};

export const APPROACHES = Object.keys(HOW) as KeepApproach[];

/** Lối giữ nguyên logo (D223), khác với các lối vẽ lại logo của D222. */
export const keepsLogo = (a: Approach | undefined): a is KeepApproach => (APPROACHES as (Approach | undefined)[]).includes(a);

/** Thứ tự giao lối cho các ý của một lượt. Bốn ý đầu là bốn lối không khuôn, nên xin ít mẫu cũng không dính khuôn; 10 ý chỉ có một tấm. */
const ORDER: readonly KeepApproach[] = ["THEM_NGOAI", "DOI_TRONG", "DIEM_NHAN", "VIEN_THEO", "THEM_NGOAI", "DOI_TRONG", "DIEM_NHAN", "THEM_NGOAI", "DOI_TRONG", "TAM_THEO"];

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
  return `Không có tấm đỡ thì nét hay mảng đứng một mình phải rộng ít nhất 2 mm và nối vào thân hình ở ít nhất một chỗ rộng từ 1,5 mm; ý nào cố tình tách rời thì mỗi miếng phải đủ lớn để dán riêng (từ 1 cm).${kind === "ENGRAVE" ? " Hai màu là lợi thế: ý nào cần tương phản thì để nền liền rồi khắc nét, sọc, chấm; ý nào cần khoảng trống lớn thì cắt bỏ hẳn chứ không khắc cả mảng." : ""}`;
}

/** Nhắc AI vẽ ở từng ô: ô nào không có tấm thì nói thẳng, vì các ô trong một ảnh mỗi ô một lối và AI vẽ hay tự thêm tấm cho "an toàn". */
export const APPROACH_NOTE: Record<Approach, string> = {
  THEM_NGOAI: "NO plate; the logo traced unchanged from reference image 1, with the elements below added outside it",
  DOI_TRONG: "NO plate; the logo's outline, gaps and separate shapes traced unchanged from reference image 1; only the surface inside those shapes is treated as below",
  DIEM_NHAN: "NO plate; the logo traced unchanged from reference image 1 except for the one small spot described below",
  VIEN_THEO: "NO geometric plate; the logo traced unchanged from reference image 1, with a border that follows its own silhouette",
  TAM_THEO: "the logo traced unchanged from reference image 1, on a plate of exactly the shape described",
  // các lối của D222
  MOC_RA: "NO plate behind it: the logo and the new elements growing out of it are one connected cut-out with a new silhouette",
  BEN_TRONG: "NO plate behind it: cut along the logo's own outline; the whole inside of the symbol is replaced by the new treatment",
  DUNG_LAI: "NO plate behind it: the logo is redrawn from scratch in the style described; do not reuse the original's solid shapes",
  DOT_PHA: "an unexpected idea: follow it literally, even where it repeats, mirrors, crops or hides the logo; add no plate unless the text describes one",
  VIEN_DANG: "NO geometric plate: the outer edge follows the logo's own silhouette",
  KHUON: "on a plate of exactly the shape described",
};
