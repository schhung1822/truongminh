import { hasVariants, type VariantLetter } from "@/lib/materials/variants";
import { finishKindOf } from "./finish";

/**
 * NHÓM PROMPT của một chất liệu trong ảnh catalog (docs/DECISIONS.md D170). Phép tính thuần.
 *
 * Trước đây một prompt ôm mọi quy tắc cho mọi kiểu hàng, kể cả những kiểu không có mặt trong ảnh. Nay mỗi ảnh gửi AI chỉ mang
 * lời dặn của các NHÓM có mặt trong ảnh đó, và tối đa MAX_GROUPS_PER_TASK nhóm:
 * - ENGRAVE: hàng khắc laser hai lớp (câu dặn kiểu hàng nằm ở lib/prompts/finish.ts);
 * - CUT: hàng cắt laser một lớp (cũng ở finish.ts);
 * - VARIANT: chất liệu vẽ nhiều biến thể theo vị trí cắt (câu dặn ở file này).
 * Một chất liệu thuộc 1 nhóm kỹ thuật (khắc hoặc cắt) và thêm nhóm VARIANT nếu có biến thể, nên nó chiếm tối đa 2 nhóm.
 * Bộ chia ảnh (lib/sheets/plan.ts) xếp các chất liệu vào ảnh sao cho không ảnh nào vượt giới hạn này.
 */
export type PromptGroup = "ENGRAVE" | "CUT" | "VARIANT";

/** Số nhóm tối đa trong MỘT lần gửi AI (một ảnh thường, hoặc một mảnh của ảnh chất lượng cao). */
export const MAX_GROUPS_PER_TASK = 2;

export type GroupSource = { technique?: string | null; printTech?: string | null; variantCount?: number | null };

/** Các nhóm prompt của một chất liệu: nhóm kỹ thuật trước, rồi VARIANT nếu có nhiều biến thể. */
export function groupsOf(m: GroupSource): PromptGroup[] {
  const kind: PromptGroup = finishKindOf(m);
  return hasVariants(m) ? [kind, "VARIANT"] : [kind];
}

/** Hợp các nhóm của nhiều chất liệu (không trùng, giữ thứ tự xuất hiện). */
export function groupsOfAll(items: readonly GroupSource[]): PromptGroup[] {
  const out: PromptGroup[] = [];
  for (const m of items) for (const g of groupsOf(m)) if (!out.includes(g)) out.push(g);
  return out;
}

/**
 * Vị trí cắt của từng biến thể (tiếng Anh vì gửi cho AI). Thứ tự theo yêu cầu của chủ xưởng: vùng màu này, vùng màu kia,
 * đoạn chỉ có một vùng màu, rồi xoay ngang / dọc. Chất liệu chỉ có 2 hoặc 3 biến thể thì dùng các vị trí đầu danh sách.
 */
const POSITION: Record<VariantLetter, string> = {
  a: "the logo lies across the main colour transition of the sample, so two colour zones meet inside the logo: the most characteristic look of this material",
  b: "a different stretch of the sample: the logo lies mostly inside the OTHER colour zone than in variant a, with the transition falling at another place on the logo",
  c: "a stretch inside ONE single colour zone: the logo is one colour, or very nearly, with at most a faint hint of the gradient",
  d: "the sample turned a quarter turn (90 degrees) before cutting, so its bands or colour change run the other way across the logo (vertical where the other variants run horizontal, or the reverse); the logo itself stays upright and readable",
};

/** Tên vị trí cắt dùng trong dòng của ô: "cut position B". */
export function positionName(letter: VariantLetter): string {
  return `cut position ${letter.toUpperCase()}`;
}

/**
 * Lời dặn của nhóm VARIANT. `letters` là các chữ cái có mặt trong ảnh: chỉ tả những vị trí cắt thật sự dùng tới, để ảnh
 * chỉ có chất liệu 2 biến thể không phải mang lời tả của vị trí C và D.
 */
export function variantRules(letters: readonly VariantLetter[]): string {
  const used = [...new Set(letters)].sort();
  return [
    "Variants: some materials are drawn in several cells, marked variant a, b, c or d on their lines. The colour of such a material changes across its sheet, so the place the logo is cut from decides how the finished piece looks. All variants of one material use the same reference image, the same piece type, the same logo at the same size and the same flat look: ONLY the cut position differs, as named on each variant's line. Read every position off the sample itself: each colour, band and transition on a piece must really exist in the sample at that spot, never invented or blended. The variants of one material must look clearly different from each other at a glance. Never write a variant letter in the image.",
    ...used.map((l) => `Cut position ${l.toUpperCase()}: ${POSITION[l]}.`),
  ].join("\n");
}
