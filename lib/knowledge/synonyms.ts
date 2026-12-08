/**
 * Từ đồng nghĩa và ý hỏi, dùng khi chấm độ liên quan giữa câu hỏi và bài kiến thức / chất liệu. Thuần, có test.
 *
 * Việc chọn bài dựa trên chữ trùng nhau (select.ts), nên hai cách nói cùng một thứ ("in lụa" và "in lưới", "đề can" và
 * "decal", "laze" và "laser") trước đây không khớp nhau, và câu hỏi không nhắc chữ nào của bài ("in 30 áo có nhận không")
 * không kéo được bài cần (số lượng tối thiểu). File này xử lý hai việc đó:
 *  - GROUPS: các cách viết khác được đổi về MỘT cách viết chuẩn, áp cho cả câu hỏi lẫn nội dung bài.
 *  - HINTS: cách hỏi quen miệng được gắn thêm chữ của chủ đề, CHỈ áp cho câu hỏi.
 * Chỉ ghi những cặp chắc chắn cùng nghĩa trong ngành in, thêu, may mặc. Cặp riêng của một bài thì admin thêm vào tag của bài đó.
 *
 * Mọi chuỗi ở đây viết dạng "trơn": chữ thường, không dấu, đ thành d, từ cách nhau một dấu cách.
 */

/** Chữ thường, bỏ dấu, đ thành d; mọi ký tự khác chữ và số thành một dấu cách. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** [cách viết chuẩn, ...các cách viết khác]. */
const GROUPS: [string, ...string[]][] = [
  ["laser", "laze", "lazer"],
  ["decal", "de can", "decan", "decals"],
  ["in luoi", "in lua", "in keo lua", "keo lua"],
  ["pet", "dtf"],
  ["chuyen nhiet", "sublimation", "thang hoa"],
  ["ep nhiet", "dap nhiet", "ui nhiet"],
  ["dinh da", "gan da", "dan da", "hotfix", "rhinestone"],
  ["ao phoi", "ao tron"],
  ["ao long vu", "ao phao"],
  ["ban thanh pham", "btp"],
  ["san pham", "sp", "pcs", "pc"],
  ["nguyen phu lieu", "npl"],
  ["so luong toi thieu", "moq"],
  ["ma so thue", "mst"],
  ["giao hang", "ship", "freeship", "van chuyen", "gui hang"],
];

const CANONICAL = new Map<string, string>();
for (const [canonical, ...variants] of GROUPS) for (const v of variants) CANONICAL.set(v, canonical);

// cách viết dài đứng trước để "in keo lua" không bị "keo lua" ăn mất một nửa
const VARIANT_RE = new RegExp(`(?<![a-z0-9])(${[...CANONICAL.keys()].sort((a, b) => b.length - a.length).join("|")})(?![a-z0-9])`, "g");

/** Chuỗi trơn của `text`, các cách viết khác đã đổi về cách viết chuẩn. */
export function applySynonyms(text: string): string {
  return plain(text).replace(VARIANT_RE, (m) => CANONICAL.get(m) ?? m);
}

const W = (alternatives: string) => new RegExp(`(?<![a-z0-9])(?:${alternatives})(?![a-z0-9])`);

/** Cách hỏi quen miệng -> chữ của chủ đề (trùng với tiêu đề, tag hoặc tên danh mục của bài nói về chủ đề đó). */
const HINTS: { test: RegExp; add: string }[] = [
  // "in 30 áo có nhận không", "làm ít có được không"
  { test: W("\\d+ ?(?:ao|cai|chiec|con|bo|tam|mieng|mau|san pham|sp|pcs|pc)|so luong it|lam it|dat it|in it|lam le|don nho"), add: "so luong toi thieu" },
  { test: W("bao lau|may ngay|may hom|bao gio (?:xong|co|lay|nhan|giao)|khi nao (?:xong|co|lay|nhan|giao)|can gap|lam gap|lay gap|kip khong|kip ko"), add: "thoi gian san xuat" },
  { test: W("bao nhieu tien|bn tien|nhieu tien|gia sao|gia the nao|gia ca|chi phi"), add: "gia bao gia" },
  // không có "chỗ nào": hay dùng theo nghĩa khác ("khác nhau chỗ nào")
  { test: W("o dau|dia diem|den xuong|qua xuong|toi xuong"), add: "dia chi lien he" },
  { test: W("chuyen khoan|tra tien|tra truoc|ung truoc|cong no"), add: "thanh toan dat coc" },
  { test: W("vat|xuat hoa don|hoa don do"), add: "hoa don phap ly" },
  { test: W("bi loi|hang loi|bong troc|bi troc|phai mau|khieu nai|lam lai|den bu"), add: "doi tra bao hanh" },
  { test: W("file|ban ve|vector|pdf|png|psd|cdr|corel"), add: "file thiet ke" },
];

/** Chữ của các chủ đề mà cách hỏi trong `question` gợi ra (chuỗi trơn, có thể rỗng). */
export function questionHints(question: string): string {
  const text = plain(question);
  return HINTS.filter((h) => h.test.test(text))
    .map((h) => h.add)
    .join(" ");
}
