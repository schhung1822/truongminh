/**
 * LOGO GỐC của thương hiệu (docs/DECISIONS.md D211), phần thuần: so tên và chọn logo. Không đụng CSDL/mạng, có test; dùng chung cho
 * web và trợ lý Zalo.
 *
 * Một thương hiệu thật thường nằm thành nhiều thư mục thương hiệu trong thư mục khách ("Gió Coffee khiên", "Gió Coffee chữ ký"...:
 * mỗi logo lưu từ ảnh là một thư mục, D202). Người dùng đánh dấu MỘT logo là logo gốc của "Gió Coffee" (`originalOfBrand`); từ đó
 * lệnh nói tới "Gió Coffee" mà không chỉ đích danh biến thể nào thì dùng logo gốc, không hỏi lại.
 */
import { fold } from "@/lib/zalo/text";

export type NamedLogo = {
  id: string;
  /** tên thư mục thương hiệu chứa logo */
  brandName: string;
  /** logo này là logo gốc của thương hiệu nào; null = logo thường */
  originalOfBrand: string | null;
};

/** Khóa so tên: không phân biệt hoa thường, dấu, dấu câu, khoảng trắng thừa. */
export function originalKey(name: string): string {
  return fold(name.normalize("NFC")).replace(/[^a-z0-9]+/g, " ").trim();
}

const words = (name: string) => originalKey(name).split(" ").filter(Boolean);

/** Số từ đầu giống nhau của hai tên. */
function commonPrefix(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Tên thương hiệu gợi ý khi đánh dấu logo gốc: phần đầu chung dài nhất với các thư mục thương hiệu anh em ("Gió Coffee chữ ký" cạnh
 * "Gió Coffee khiên" → "Gió Coffee"). Chỉ chung một từ thì chưa chắc là cùng thương hiệu ("Gió Coffee" và "Gió Sport"), trừ khi từ đó
 * đúng là tên trọn vẹn của một thư mục ("Gió" cạnh "Gió tròn"). Không chung gì thì lấy nguyên tên thư mục.
 */
export function suggestOriginalName(brandName: string, otherBrandNames: readonly string[]): string {
  const clean = brandName.trim().replace(/\s+/g, " ");
  const mine = words(clean);
  let best = 0;
  for (const other of otherBrandNames) {
    const theirs = words(other);
    const n = commonPrefix(mine, theirs);
    if (n >= 2 || (n === 1 && (theirs.length === 1 || mine.length === 1))) best = Math.max(best, n);
  }
  if (best === 0 || best >= mine.length) return clean;
  // lấy đúng chữ (còn dấu, còn hoa thường) của số từ đầu đó
  return clean.split(" ").slice(0, best).join(" ");
}

/** Logo này có thuộc họ của logo gốc kia không: tên thư mục bắt đầu bằng tên thương hiệu gốc, hoặc hai tên thư mục chung từ hai từ đầu. */
function sameFamily(logo: NamedLogo, original: NamedLogo): boolean {
  if (logo.id === original.id) return true;
  const name = originalKey(logo.brandName);
  const family = originalKey(original.originalOfBrand ?? "");
  if (family && (name === family || name.startsWith(`${family} `))) return true;
  return commonPrefix(words(logo.brandName), words(original.brandName)) >= 2;
}

/** Logo gốc đứng cho logo này (chính nó nếu nó là logo gốc); null = thương hiệu của nó chưa có logo gốc. */
export function originalFor<T extends NamedLogo>(logo: T, logos: readonly T[]): T | null {
  if (logo.originalOfBrand) return logo;
  const family = logos.filter((o) => o.originalOfBrand && sameFamily(logo, o));
  // nhiều logo gốc cùng khớp (ví dụ "Gió" và "Gió Coffee"): lấy tên dài nhất, tức sát logo này nhất
  family.sort((a, b) => originalKey(b.originalOfBrand!).length - originalKey(a.originalOfBrand!).length);
  return family[0] ?? null;
}

/** Từ chung chung không đủ để coi là nêu đích danh một biến thể ("logo", "mẫu", "gốc"...). */
const GENERIC = new Set(["logo", "mau", "moi", "goc", "chinh", "ban", "anh", "nhan", "hieu", "thuong"]);

/** Phần riêng của tên biến thể sau tên thương hiệu: "Gió Coffee chữ ký" của "Gió Coffee" → "chu ky". Rỗng = không có phần riêng. */
export function variantPhrase(brandName: string, family: string): string {
  const mine = words(brandName);
  const theirs = words(family);
  // tên thương hiệu gốc có thể còn để nguyên tên một biến thể: khi đó phần chung là các từ đầu giống nhau
  const n = commonPrefix(mine, theirs);
  return n === 0 ? "" : mine.slice(n).join(" ");
}

const hasPhrase = (haystack: string, phrase: string) => !!phrase && ` ${haystack} `.includes(` ${phrase} `);

/** Đứng ngay trước một cụm từ thì cụm đó đang tả TẤM MẪU hay ảnh ("làm theo mẫu tròn này"), không phải gọi tên biến thể logo. */
const ABOUT_SAMPLE = new Set(["mau", "anh", "hinh"]);

/** Có lần nào cụm từ này được nói như tên một biến thể (không đứng ngay sau "mẫu", "ảnh", "hình"). */
function saysVariant(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  const padded = ` ${haystack} `;
  for (let at = padded.indexOf(` ${phrase} `); at >= 0; at = padded.indexOf(` ${phrase} `, at + 1)) {
    if (!ABOUT_SAMPLE.has(padded.slice(0, at).trim().split(" ").pop() ?? "")) return true;
  }
  return false;
}

/** Người ra lệnh có chỉ đích danh biến thể này không: nêu đủ tên thư mục, hoặc phần riêng của nó ("kiểu chữ ký"). */
export function namesVariant(said: string, logo: NamedLogo, original: NamedLogo): boolean {
  const hay = originalKey(said);
  if (!hay) return false;
  const family = original.originalOfBrand ?? original.brandName;
  const full = originalKey(logo.brandName);
  if (full !== originalKey(family) && hasPhrase(hay, full)) return true;
  const phrase = variantPhrase(logo.brandName, family);
  return phrase.split(" ").some((w) => !GENERIC.has(w)) && saysVariant(hay, phrase);
}

/** Đúng một biến thể (khác logo gốc) của thương hiệu được chỉ đích danh trong lời; không có hoặc nhiều hơn một thì null. */
export function variantSpoken<T extends NamedLogo>(original: T, logos: readonly T[], said: string): T | null {
  const named = logos.filter((l) => l.id !== original.id && originalFor(l, logos)?.id === original.id && namesVariant(said, l, original));
  return named.length === 1 ? named[0] : null;
}

/**
 * Trong lời đang nói và các lời trước đó trong mạch (mới nhất trước), lời đầu tiên có nhắc tới thương hiệu hay một biến thể của
 * logo này: câu "đây nhé" sau câu "làm logo khiên theo mẫu" vẫn là đang nói về bản khiên.
 */
export function relevantWords<T extends NamedLogo>(messages: readonly string[], logos: readonly T[], pick: T): string {
  const original = originalFor(pick, logos);
  const family = original ? logos.filter((l) => originalFor(l, logos)?.id === original.id) : [];
  return (original ? messages.find((m) => namesFamily(m, original) || family.some((l) => namesVariant(m, l, original))) : undefined) ?? messages[0] ?? "";
}

/**
 * Thư mục chỉ có MỘT thương hiệu đã đánh dấu logo gốc và mọi logo khác đều là biến thể của nó: lệnh không nêu gì thì dùng logo gốc đó,
 * khỏi hỏi. Còn thương hiệu khác trong thư mục thì null.
 */
export function soleOriginal<T extends NamedLogo>(logos: readonly T[]): T | null {
  const originals = logos.filter((l) => l.originalOfBrand);
  return originals.length === 1 && logos.every((l) => originalFor(l, logos)?.id === originals[0].id) ? originals[0] : null;
}

/**
 * Tên `hint` mà lệnh nêu (thương hiệu của logo cần làm) đã có logo gốc không: có thì trả logo nên dùng (logo gốc, hoặc biến thể người
 * ra lệnh chỉ đích danh trong `hint` hay `said`); chưa có thì null, để làm như trước (có thể là logo MỚI của thương hiệu đó).
 */
export function originalChoice<T extends NamedLogo>(hint: string, said: string, logos: readonly T[]): T | null {
  const q = originalKey(hint);
  if (!q) return null;
  const marked = logos.filter((l) => l.originalOfBrand && originalKey(l.originalOfBrand) === q);
  let original = marked.length === 1 ? marked[0] : null;
  if (!original) {
    const named = logos.find((l) => originalKey(l.brandName) === q);
    original = named ? originalFor(named, logos) : null;
    if (!named || !original) return null;
    // nêu đúng tên một biến thể khác logo gốc: đó là logo họ muốn
    if (named.id !== original.id && namesVariant(hint, named, original)) return named;
  }
  return variantSpoken(original, logos, said) ?? original;
}

/** Người ra lệnh có nói tới tên thương hiệu của logo gốc này không. */
export function namesFamily(said: string, original: NamedLogo): boolean {
  return hasPhrase(originalKey(said), originalKey(original.originalOfBrand ?? ""));
}

/** Họ đòi đúng "logo gốc" / "bản gốc". Phải còn dấu hoặc không theo sau bởi hướng: "logo góc trái" là chỗ đặt, không phải logo gốc. */
export function saysOriginal(said: string): boolean {
  return /(logo|bản|cái|file)\s+gốc/.test(said.normalize("NFC").toLowerCase()) || /\b(logo|ban|cai|file) goc\b(?! (trai|phai|tren|duoi))/.test(said.toLowerCase());
}

/** Lời họ có nhắc phần riêng của biến thể, kể cả bỏ chữ chung đứng đầu ("chữ nhật" của "nhãn chữ nhật"): đủ để GIỮ biến thể đã chọn. */
function hintsVariant(said: string, logo: NamedLogo, original: NamedLogo): boolean {
  if (namesVariant(said, logo, original)) return true;
  const rest = variantPhrase(logo.brandName, original.originalOfBrand ?? original.brandName).split(" ");
  while (rest.length > 0 && GENERIC.has(rest[0])) rest.shift();
  return saysVariant(originalKey(said), rest.join(" "));
}

/**
 * ƯU TIÊN LOGO GỐC: trợ lý (hay một bước tự chọn) đã định dùng `pick`; nên dùng logo nào của thương hiệu đó.
 * - Họ đòi "logo gốc": logo gốc.
 * - Họ chỉ đích danh `pick`: giữ nó. Chỉ đích danh một biến thể khác: theo lời họ, kể cả khi trợ lý đã chọn logo gốc.
 * - Họ không nhắc tên thương hiệu mà `pick` là logo đang được chỉ tới trong cuộc chat (`inContext`): giữ nó.
 * - Còn lại: logo gốc. Thương hiệu chưa đánh dấu logo gốc thì giữ `pick`.
 */
export function preferOriginal<T extends NamedLogo>(pick: T, logos: readonly T[], said: string, inContext = false): T {
  const original = originalFor(pick, logos);
  if (!original) return pick;
  if (saysOriginal(said)) return original;
  if (original.id !== pick.id && hintsVariant(said, pick, original)) return pick;
  if (namesVariant(said, original, original)) return original;
  const other = variantSpoken(original, logos, said);
  if (other) return other;
  if (original.id === pick.id || !inContext || namesFamily(said, original)) return original;
  return pick;
}

/** Bỏ các chữ đệm quanh tên thương hiệu mà AI hay chép theo lời người dùng: "logo gốc của Gió" → "gio". */
const stripFiller = (q: string) => q.replace(/^(?:(?:cai|mau) )?(?:logo )?(?:goc |chinh )?(?:cua )?(?:thuong hieu |brand )?/, "").trim();

/**
 * Các logo khớp với chữ `raw` (tên thương hiệu người ra lệnh / AI đưa), đã áp ưu tiên logo gốc. `match` = cách khớp tên thư mục sẵn
 * có của nơi gọi (folder-match.ts). Trả một phần tử khi chọn được, nhiều phần tử khi còn phải hỏi, rỗng khi không có tên nào như vậy.
 */
export function matchByName<T extends NamedLogo>(logos: readonly T[], raw: string, match: (logos: readonly T[], raw: string) => T[]): T[] {
  const lookup = (name: string): T[] => {
    const q = originalKey(name);
    if (!q) return [];
    // 1. đúng tên thương hiệu của một logo gốc: chính logo đó, kể cả khi có thư mục khác trùng tên
    const exact = logos.filter((l) => l.originalOfBrand && originalKey(l.originalOfBrand) === q);
    if (exact.length === 1) return exact;
    const found = match(logos, name);
    if (found.length === 0) return found;
    if (found.length === 1) return [preferOriginal(found[0], logos, name)];
    // 2. khớp nhiều logo: đúng một logo gốc đứng cho tất cả thì lấy nó
    const originals = found.filter((l) => l.originalOfBrand);
    if (originals.length === 1 && found.every((l) => sameFamily(l, originals[0]))) return originals;
    // 3. người ra lệnh nêu thêm phần riêng ("Gió Coffee chữ ký"): đúng một biến thể được nêu đích danh
    const named = found.filter((l) => {
      const o = originalFor(l, logos);
      return o ? namesVariant(name, l, o) : false;
    });
    return named.length === 1 ? named : found;
  };
  const first = lookup(raw);
  if (first.length > 0) return first;
  const q = originalKey(raw);
  const bare = stripFiller(q);
  return bare && bare !== q ? lookup(bare) : first;
}

/**
 * Tên thương hiệu đã đánh dấu logo gốc mà người ra lệnh nhắc tới trong lời họ, khi lệnh không nêu logo nào. Trả logo gốc (hoặc biến
 * thể họ chỉ đích danh); null khi lời họ không nhắc đúng MỘT thương hiệu nào.
 */
export function originalSpokenOf<T extends NamedLogo>(said: string, logos: readonly T[]): T | null {
  const hit = logos.filter((l) => l.originalOfBrand && namesFamily(said, l));
  // "Gió" và "Gió Coffee" cùng khớp câu "làm Gió Coffee": tên dài nhất là đúng ý
  hit.sort((a, b) => originalKey(b.originalOfBrand!).length - originalKey(a.originalOfBrand!).length);
  const [first, second] = hit;
  if (!first || (second && !originalKey(first.originalOfBrand!).includes(originalKey(second.originalOfBrand!)))) return null;
  return variantSpoken(first, logos, said) ?? first;
}

/**
 * Lời người ra lệnh nói chính ảnh vừa gửi LÀ logo cần làm ("logo này", "logo mới", "logo trên", "lấy ảnh này làm logo"): khi đó dùng
 * ảnh đó, không lấy logo gốc đã lưu thế vào. "mẫu này", "ảnh này" không tính (đó thường là ảnh mẫu).
 */
export function saysSentImageIsLogo(said: string): boolean {
  const t = originalKey(said);
  return /\blogo (nay|moi|tren|vua gui|duoi|o tren|hinh \d+|anh \d+)\b/.test(t) || /\b(anh|hinh|file)( nay| tren| \d+)? (la|lam) logo\b/.test(t) || /\b(dung|lay) (anh|hinh|file)( nay| tren| \d+)? lam logo\b/.test(t);
}

/**
 * Lúc ĐẶT logo gốc: lời người ra lệnh có đang chỉ vào tấm ảnh vừa gửi không. Rộng hơn saysSentImageIsLogo vì ở đây không có ảnh
 * mẫu để lẫn: "đây là logo gốc của Gió", "đặt cái này làm logo gốc", "logo gốc của Gió đây". Chỉ gọi tên ("logo gốc của Gió là bản
 * chữ ký") thì không. "đó" xét theo chữ còn dấu để khỏi nhầm "logo đỏ".
 */
export function pointsAtSentImage(said: string): boolean {
  if (saysSentImageIsLogo(said)) return true;
  if (/(cái|ảnh|hình|file|tấm|logo) đó(?!\p{L})/u.test(said.normalize("NFC").toLowerCase())) return true;
  const t = originalKey(said);
  return /\b(cai|anh|hinh|file|tam|logo) (nay|vua gui|tren)\b/.test(t) || /\bday( moi| chinh)? la (logo|ban goc|file goc)\b/.test(t) || /\blogo goc( cua( [a-z0-9]+){1,5})? day\b/.test(t);
}
