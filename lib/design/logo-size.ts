/**
 * Cỡ thật của logo khi làm catalog đúng cỡ (docs/DECISIONS.md D225). Phép tính thuần: người ra lệnh chỉ cần nói một cạnh ("rộng 3cm"),
 * cạnh kia tính theo tỉ lệ của hình logo.
 */

/** Cỡ người ra lệnh nói, tính bằng cm. `long` = "dài N cm": cạnh dài hơn của logo, dù logo nằm ngang hay đứng. */
export type SizeWish = { w?: number; h?: number; long?: number };
/** Cỡ thật của logo (cm), đã đủ hai cạnh. */
export type LogoSize = { w: number; h: number };
/** Vì sao họ nói cỡ mà ảnh vẫn làm theo cách thường: logo là ảnh chụp / nền loang màu nên không tách được hình, hoặc to hơn tấm mẫu. */
export type SizeSkipped = { why: "photo" } | { why: "too_big"; size: LogoSize };

/** Phần dùng được của một tấm decal mẫu 5 x 11 cm sau khi bỏ mép (đo trên ảnh chụp các tấm của xưởng). */
export const SAMPLE_SHEET_CM = { w: 5.2, h: 10.7 };
/** Cỡ lớn nhất nhận từ người dùng: quá số này là gõ nhầm đơn vị. */
export const MAX_SIZE_CM = 300;

const good = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MAX_SIZE_CM;

/** Lọc cỡ nhận từ ngoài (AI, trình duyệt, JSON đã lưu). Không còn số nào dùng được thì trả null = làm như bình thường. */
export function cleanWish(raw: unknown): SizeWish | null {
  if (!raw || typeof raw !== "object") return null;
  const { w, h, long } = raw as Record<string, unknown>;
  const out: SizeWish = { ...(good(w) ? { w } : {}), ...(good(h) ? { h } : {}), ...(good(long) ? { long } : {}) };
  return Object.keys(out).length > 0 ? out : null;
}

const tenth = (n: number) => Math.max(0.1, Math.round(n * 10) / 10);

/**
 * Đủ hai cạnh từ một cạnh đã biết và tỉ lệ rộng / cao của hình logo. Logo không bao giờ bị kéo méo: họ nói cả hai cạnh mà không khớp tỉ
 * lệ thì theo cạnh dài ("dài ..."), rồi tới bề rộng.
 */
export function sizeFrom(wish: SizeWish, ratio: number): LogoSize {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const w = wish.long ? (r >= 1 ? wish.long : wish.long * r) : (wish.w ?? (wish.h ?? 1) * r);
  return { w: tenth(w), h: tenth(w / r) };
}

const num = (n: number) => String(tenth(n)).replace(".", ",");
/** "3 x 2,1 cm" (rộng x cao) */
export const sizeText = (s: LogoSize) => `${num(s.w)} x ${num(s.h)} cm`;

/** Câu nói với người ra lệnh khi không ghép đúng cỡ được. */
export function sizeSkippedText(s: SizeSkipped): string {
  return s.why === "photo"
    ? "Logo này là ảnh chụp hoặc có nền loang màu nên chưa cắt đúng cỡ được, ảnh làm theo cách thường."
    : `Logo ${sizeText(s.size)} lớn hơn tấm decal mẫu (5 x 11 cm) nên ảnh làm theo cách thường, chưa đúng cỡ.`;
}

/** Ô "Logo rộng ... cm" trên web: "3", "3,5", "3 cm". Bỏ trống thì `wish` null và không báo lỗi; gõ mà không đọc được thì `bad`. */
export function readWidth(text: string): { wish: SizeWish | null; bad: boolean } {
  const t = text.trim();
  if (!t) return { wish: null, bad: false };
  const m = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:cm)?$/i.exec(t);
  const wish = m ? cleanWish({ w: Number(m[1].replace(",", ".")) }) : null;
  return { wish, bad: !wish };
}

const SIZE_NUMBER = "(\\d{1,3}(?:[.,]\\d{1,2})?)";
const SIZE_UNIT = "(cm|centimet|xentimet|phân|phan|mm)";
const SIDE = "(bề rộng|chiều rộng|rộng|bề ngang|chiều ngang|ngang|be rong|chieu rong|rong|be ngang|chieu ngang|chiều cao|cao|chieu cao|chiều dài|dài|chieu dai|dai)";
const ONE_SIDE = new RegExp(`^(?:logo\\s+)?(?:(?:cỡ|size|kích thước)\\s+)?${SIDE}\\s*:?\\s*(?:khoảng|khoang|tầm|tam|là)?\\s*${SIZE_NUMBER}\\s*${SIZE_UNIT}?$`, "i");
const TWO_SIDES = new RegExp(`^(?:logo\\s+)?(?:(?:cỡ|size|kích thước)\\s*:?\\s*)?${SIZE_NUMBER}\\s*${SIZE_UNIT}?\\s*[x×*]\\s*${SIZE_NUMBER}\\s*${SIZE_UNIT}$`, "i");

/** Đọc một đoạn CHỈ nói cỡ: "rộng 3cm", "logo ngang 3,5 cm", "3x2cm". Không phải thì null. */
export function readSizePart(part: string): SizeWish | null {
  const t = part.normalize("NFC").trim().replace(/[.!]+$/, "");
  const cm = (n: string, unit?: string) => Number(n.replace(",", ".")) / (unit?.toLowerCase() === "mm" ? 10 : 1);
  const two = TWO_SIDES.exec(t);
  if (two) return cleanWish({ w: cm(two[1], two[2] ?? two[4]), h: cm(two[3], two[4]) });
  const one = ONE_SIDE.exec(t);
  if (!one) return null;
  const n = cm(one[2], one[3]);
  const side = one[1].toLowerCase();
  return cleanWish(/cao/.test(side) ? { h: n } : /dài|dai/.test(side) ? { long: n } : { w: n });
}
