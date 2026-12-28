import type { StylizeKind } from "./stylize";

/**
 * Các LỐI cách điệu của kiểu mặc định (docs/DECISIONS.md D222). Phần thuần, có test.
 *
 * Trước đây kiểu mặc định bắt mọi ý phải có "đường bao tấm, cách đóng khung, chi tiết phụ" và cấm đụng vào hình logo, nên 20 mẫu là 20 cái
 * khuôn khác nhau với cùng một logo ở giữa. Nay mỗi ý được giao một lối, phần lớn KHÔNG có khuôn: chính logo biến hóa.
 *
 * Mỗi ý còn được giao một NGÓN NGHỀ (SPARKS). Thử với AI thật: chỉ giao lối thì ý nào cũng là "vài dải rộng song song", vẽ ra gần như y
 * logo gốc. Ngón nghề tả một cách làm chung (không phải họa tiết cho một logo cụ thể), rút khác nhau mỗi lượt, để AI có chỗ bật ra rồi tự
 * tìm cách áp vào đúng hình của khách.
 */
export type Approach = "MOC_RA" | "BEN_TRONG" | "DUNG_LAI" | "DOT_PHA" | "VIEN_DANG" | "KHUON";

const HOW: Record<Approach, string> = {
  MOC_RA: "chi tiết MỌC RA NGOÀI từ logo. Không có tấm. Logo cộng với phần mới nối liền từ chính đường của nó, phần mới chiếm ít nhất một phần ba miếng và làm nên một dáng ngoài mới, không quy về hình tròn, chữ nhật hay khiên.",
  BEN_TRONG: "đổi BÊN TRONG. Không có tấm, đường bao của logo giữ nguyên. Cả phần ruột được vẽ lại thành một hệ nét, mảng hoàn toàn khác, phủ mọi bộ phận lớn của hình.",
  DUNG_LAI: "DỰNG LẠI logo bằng một ngôn ngữ hình khác. Không có tấm. Vẫn đúng chủ thể và tư thế, nhưng cả hình làm từ MỘT loại nét, mảng hay mảnh ghép duy nhất, như một họa sĩ khác vẽ lại từ đầu.",
  DOT_PHA: "ĐỘT PHÁ. Đổi hẳn cách nhìn logo, khiến người xem phải nhìn lại lần thứ hai.",
  VIEN_DANG: "VIỀN THEO DÁNG. Mép ngoài chạy theo dáng logo, không phải khuôn hình học. Cái hay nằm ở chính đường viền và khoảng giữa viền với logo.",
  KHUON: "TRONG KHUÔN, nhưng dáng tấm lấy từ chính logo và logo phá vào tấm. Không dùng hình tròn, chữ nhật, lục giác, khiên, thẻ có sẵn.",
};

/** Ngón nghề của từng lối: cách làm chung, áp được cho con vật, đồ vật, chữ. */
const SPARKS: Record<Approach, readonly string[]> = {
  MOC_RA: [
    "nơi nó đang đứng: mặt đất, sườn dốc, mặt nước hay bầu trời dựng từ vài mảng lớn, dính liền vào chân hình",
    "đường đắt giá nhất của logo chạy tiếp ra ngoài, lượn một vòng rộng rồi ôm lại cả hình",
    "phần phía sau tan thành những dải dài ngắn khác nhau, như hình đang lao đi và để lại vệt",
    "từ một điểm của hình nở bung ra một chùm nét to dần về đầu mút",
    "phần mềm của hình (lông, đuôi, tóc, vạt, nét chữ cuối) cuộn thành những lọn lớn bay ra xa",
    "một nhịp có sẵn trong logo được lặp lại ra ngoài, mỗi lần to hơn, như tiếng vang",
    "cây lá, mây hay sóng cách điệu mọc xen vào hình, cùng loại nét với logo, trước sau đan nhau",
  ],
  BEN_TRONG: [
    "đường đồng mức như bản đồ địa hình, xếp lớp ôm theo khối từng bộ phận",
    "nét khắc gỗ to dần rồi nhọn đi, dày ở phía tối, thưa ở phía sáng, nhìn ra khối",
    "mỗi bộ phận lớn một họa tiết hình học riêng, ngăn nhau bằng đường trống, như thổ cẩm",
    "một phong cảnh nhỏ nằm gọn trong thân hình, chân trời đi xuyên qua các bộ phận",
    "một nửa đặc hoàn toàn, nửa kia chỉ còn nét, chuyển nhau ở một đường cắt dứt khoát",
    "sọc một hướng xuyên suốt cả hình, sọc nở ra và thắt lại để vẽ nên khối",
    "lớp lông, vảy hay cánh hoa xếp gối nhau phủ kín mọi bộ phận, to ở giữa, nhỏ về đầu mút",
  ],
  DUNG_LAI: [
    "một nét liền duy nhất, bề rộng không đổi, đi hết cả hình không nhấc bút; lòng hình rỗng, chỉ còn nét",
    "các mặt phẳng gấp giấy: toàn đa giác cạnh thẳng, cách nhau khe đều",
    "tối giản tới cùng: chỉ còn 3 đến 5 khối lớn, bỏ mọi thứ không cần để nhận ra",
    "một dải băng bản rộng gấp khúc, luồn trên luồn dưới chính nó để tạo ra hình",
    "vài nhát cọ lớn kiểu thư pháp, đầu tròn đuôi xước, dứt khoát",
    "toàn bộ làm từ các ô vuông bậc thang như hoa văn dệt",
    "chỉ dùng cung tròn và hình tròn cắt nhau, như vẽ bằng compa",
    "các vạch ngang đều nhau, hình hiện ra chỉ nhờ độ dài ngắn và chỗ ngắt của vạch",
  ],
  DOT_PHA: [
    "phóng to và cắt cúp: chỉ còn bộ phận đắt giá nhất, tràn hết miếng, phần còn lại để người xem tự tưởng tượng",
    "đảo hình và nền: hình không được vẽ, nó hiện ra từ khoảng trống giữa những mảng bao quanh",
    "hai bản soi gương, đầu chạm đầu hay lưng tựa lưng, khoảng giữa tạo thành một hình thứ ba",
    "ba bản to, vừa, nhỏ nối đuôi, chồng lên nhau thành một đoàn",
    "giấu một hình thứ hai trong dáng logo, thuộc về câu chuyện của nó, hai hình dùng chung một đường",
    "một đầu nguyên vẹn, đi dần về đầu kia thì vỡ thành các mảnh nhỏ dần rồi biến mất",
    "bốn bản xoay quanh một tâm thành một họa tiết đối xứng, như bông hoa hay chong chóng",
    "một bộ ba miếng rời đặt cạnh nhau: cả hình, một chi tiết phóng to, một họa tiết rút ra từ hình",
  ],
  VIEN_DANG: [
    "viền chỉ có ở một phía, dày như bóng đổ, phía kia để trống hoàn toàn",
    "dải viền rộng gộp cả hình thành một bóng liền mạch, logo nằm bên trong bằng hai màu tương phản",
    "viền tỏa thành răng, gai hay ngọn lửa theo hướng của từng bộ phận, dài ngắn khác nhau",
    "nhiều lớp viền song song, mỗi lớp ra xa lại mềm và đơn giản hơn, hở ở vài chỗ",
  ],
  KHUON: [
    "tấm lớn đặc, logo khoét thủng xuyên qua và phá vỡ một cạnh của tấm",
    "mép tấm chính là đường cong lớn nhất của logo kéo dài ra, một bộ phận của logo vươn hẳn ra ngoài tấm",
    "tấm bị logo chẻ làm hai nửa so le nhau",
  ],
};

export const APPROACHES = Object.keys(HOW) as Approach[];

/** Thứ tự giao lối cho các ý của một lượt. Bốn ý đầu là bốn lối không khuôn, nên xin ít mẫu cũng không dính khuôn; 10 ý chỉ có một khuôn. */
const ORDER: readonly Approach[] = ["MOC_RA", "BEN_TRONG", "DUNG_LAI", "DOT_PHA", "VIEN_DANG", "MOC_RA", "DOT_PHA", "DUNG_LAI", "BEN_TRONG", "KHUON"];

/** Lối của `count` ý, bắt đầu từ ý thứ `offset` của cả lượt (20 ý được hỏi làm hai lần). */
export function approachSlots(count: number, offset = 0): Approach[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => ORDER[(offset + i) % ORDER.length]);
}

/** Số giả ngẫu nhiên nhưng cố định theo chuỗi (FNV-1a), để một lượt hỏi lại vẫn rút đúng các ngón nghề cũ. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Lối và ngón nghề của từng ý. Mỗi lượt (`seed`) xáo một khác; trong một lượt, một ngón chỉ lặp lại khi lối đó đã dùng hết ngón. */
export function dealSparks(count: number, offset: number, seed: string): { approach: Approach; spark: string }[] {
  const shuffled = Object.fromEntries(APPROACHES.map((a) => [a, [...SPARKS[a]].sort((x, y) => hash(`${seed}:${x}`) - hash(`${seed}:${y}`))])) as Record<Approach, string[]>;
  const used: Partial<Record<Approach, number>> = {};
  return approachSlots(offset + count)
    .map((approach) => {
      const nth = used[approach] ?? 0;
      used[approach] = nth + 1;
      return { approach, spark: shuffled[approach][nth % shuffled[approach].length] };
    })
    .slice(offset);
}

/** Mã lối AI ghi trong câu trả lời; viết sai hay thiếu thì trả undefined, nơi gọi dùng lối đã giao. */
export function approachOf(raw: unknown): Approach | undefined {
  if (typeof raw !== "string") return undefined;
  const code = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return APPROACHES.find((a) => a === code);
}

/** Danh sách các lối để AI đọc; `only` = chỉ những lối được giao trong lượt hỏi này. */
export function approachGuide(only: readonly Approach[] = APPROACHES): string[] {
  return APPROACHES.filter((a) => only.includes(a)).map((a) => `- ${a}: ${HOW[a]}`);
}

/** Không có tấm đỡ thì phải lo miếng cắt không rời, không gãy. */
export function looseLimits(kind: StylizeKind): string {
  return `Không có tấm đỡ thì nét hay mảng đứng một mình phải rộng ít nhất 2 mm và nối vào thân hình ở ít nhất một chỗ rộng từ 1,5 mm; ý nào cố tình tách rời thì mỗi miếng phải đủ lớn để dán riêng (từ 1 cm).${kind === "ENGRAVE" ? " Hai màu là lợi thế: ý nào cần tương phản thì để nền liền rồi khắc nét, sọc, chấm; ý nào cần khoảng trống lớn thì cắt bỏ hẳn chứ không khắc cả mảng." : ""}`;
}

/** Nhắc AI vẽ ở từng ô: ô nào không có tấm thì nói thẳng, vì các ô trong một ảnh mỗi ô một lối và AI vẽ hay tự thêm tấm cho "an toàn". */
export const APPROACH_NOTE: Record<Approach, string> = {
  MOC_RA: "NO plate behind it: the logo and the new elements growing out of it are one connected cut-out with a new silhouette",
  BEN_TRONG: "NO plate behind it: cut along the logo's own outline; the whole inside of the symbol is replaced by the new treatment",
  DUNG_LAI: "NO plate behind it: the logo is redrawn from scratch in the style described; do not reuse the original's solid shapes",
  DOT_PHA: "an unexpected idea: follow it literally, even where it repeats, mirrors, crops or hides the logo; add no plate unless the text describes one",
  VIEN_DANG: "NO geometric plate: the outer edge follows the logo's own silhouette",
  KHUON: "on a plate of exactly the shape described",
};
