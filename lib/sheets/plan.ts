import { MAX_GROUPS_PER_TASK, groupsOf, type PromptGroup } from "@/lib/prompts/groups";
import { QUALITY_TILE_CELLS } from "@/lib/image-options";
import { normalizeVariantCount, variantLetter, type VariantLetter } from "@/lib/materials/variants";
import { materialsPerImage } from "./split";

/**
 * Bộ chia ảnh catalog theo NHÓM prompt và biến thể (docs/DECISIONS.md D170). Phép tính thuần.
 *
 * Quy tắc xếp ô, theo thứ tự ưu tiên:
 * 1. Mỗi lần gửi AI (một ảnh thường, hoặc một mảnh 2 x 2 của ảnh chất lượng cao) có tối đa MAX_GROUPS_PER_TASK nhóm prompt,
 *    xem lib/prompts/groups.ts. Chất liệu thường chỉ có một nhóm (khắc hoặc cắt); chất liệu có biến thể có thêm nhóm VARIANT.
 * 2. Các biến thể của một chất liệu luôn nằm CÙNG một lần gửi AI, liền nhau (a, b, c, d), để AI vẽ chúng cạnh nhau và vẽ khác nhau.
 * 3. Giữ thứ tự của danh sách đưa vào càng nhiều càng tốt: ô nào xếp được vào ảnh đang mở thì lấy theo thứ tự, ô không xếp
 *    được (vì vượt số nhóm hoặc hết chỗ) để dành cho ảnh sau.
 * Danh sách không có chất liệu nào có biến thể và chỉ gồm hàng khắc / cắt thì kết quả đúng bằng cắt đều từng đoạn như trước
 * (splitIntoImages), nên các ảnh cũ không đổi cách chia.
 */

export type PlanSource = { technique?: string | null; printTech?: string | null; variantCount?: number | null };

/** Một ô của ảnh: chất liệu, kèm chữ cái biến thể nếu chất liệu được vẽ nhiều biến thể. */
export type PlannedCell<T> = { material: T; variant?: VariantLetter };

/**
 * Một ảnh đã chia. `tiles` là số ô của từng lần gửi AI theo thứ tự ô: ảnh thường chỉ một số (cả ảnh), ảnh chất lượng cao mỗi
 * mảnh một số (4, hoặc 2 / 1 / 3 ở mảnh cuối). Ranh giới mảnh KHÔNG phải lúc nào cũng cách nhau 4 ô, vì biến thể của một
 * chất liệu không được bị cắt đôi giữa hai mảnh.
 */
export type PlannedImage<T> = { cells: PlannedCell<T>[]; tiles: number[] };

type Item<T> = { material: T; size: number; groups: PromptGroup[]; /** vị trí trong danh sách đưa vào */ index: number };

/** Số ô của một chất liệu trong một lần gửi AI có sức chứa `capacity`: số biến thể, nhưng không quá sức chứa. */
function cellCount(m: PlanSource, capacity: number): number {
  return Math.max(1, Math.min(normalizeVariantCount(m.variantCount), capacity));
}

function unionSize(a: Set<PromptGroup>, b: PromptGroup[]): number {
  let n = a.size;
  for (const g of b) if (!a.has(g)) n++;
  return n;
}

/**
 * Xếp các chất liệu vào các lần gửi AI có sức chứa `capacity` ô: lần lượt mở một lần gửi mới bằng chất liệu đầu danh sách
 * còn lại, rồi nhặt theo thứ tự mọi chất liệu còn vừa chỗ và không làm vượt số nhóm.
 */
function pack<T>(items: Item<T>[], capacity: number): Item<T>[][] {
  const left = [...items];
  const bins: Item<T>[][] = [];
  while (left.length > 0) {
    const first = left.shift()!;
    const bin = [first];
    const groups = new Set<PromptGroup>(first.groups);
    let used = first.size;
    for (let i = 0; i < left.length && used < capacity; ) {
      const it = left[i];
      if (used + it.size <= capacity && unionSize(groups, it.groups) <= MAX_GROUPS_PER_TASK) {
        bin.push(it);
        used += it.size;
        for (const g of it.groups) groups.add(g);
        left.splice(i, 1);
      } else {
        i++;
      }
    }
    bins.push(bin);
  }
  return bins;
}

/** Đưa kết quả xếp về thứ tự gốc: trong mỗi lần gửi các chất liệu theo vị trí ban đầu, các lần gửi theo chất liệu đầu tiên của nó. */
function inOriginalOrder<T>(bins: Item<T>[][]): Item<T>[][] {
  return bins.map((b) => [...b].sort((x, y) => x.index - y.index)).sort((a, b) => a[0].index - b[0].index);
}

/** Các thứ tự thử xếp: lần lượt đổi thứ ưu tiên giữa các tổ hợp nhóm (khắc, cắt, cắt + biến thể...), có và không đưa ô to lên trước. */
function candidateOrders<T>(items: Item<T>[]): Item<T>[][] {
  const sigOf = (it: Item<T>) => it.groups.join("+");
  const sigs = [...new Set(items.map(sigOf))];
  if (sigs.length < 2 && items.every((it) => it.size === 1)) return []; // một kiểu, toàn ô đơn: xếp theo thứ tự gốc đã là tối ưu
  const perms = (xs: string[]): string[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
  const out: Item<T>[][] = [];
  for (const order of perms(sigs)) {
    const rank = new Map(order.map((sg, i) => [sg, i]));
    for (const bigFirst of [false, true]) {
      out.push([...items].sort((a, b) => rank.get(sigOf(a))! - rank.get(sigOf(b))! || (bigFirst ? b.size - a.size : 0) || a.index - b.index));
    }
  }
  out.push([...items].sort((a, b) => b.size - a.size || a.index - b.index));
  return out;
}

/**
 * Xếp ít lần gửi AI nhất có thể. Cách xếp theo đúng thứ tự gốc (pack) là mặc định; chỉ khi một thứ tự thử khác cho ÍT hơn
 * (lần gửi, rồi ảnh) mới đổi sang nó, nên danh sách không có gì để gộp thì kết quả giữ nguyên thứ tự gốc. Mỗi lần gửi vẫn
 * không vượt số nhóm, và các biến thể của một chất liệu vẫn đi cùng nhau. Mỗi lần gửi AI là một lượt tính tiền, nên một lần
 * gửi thừa cho vài ô lẻ ở cuối là phí thật.
 */
function packFewest<T>(items: Item<T>[], capacity: number, imagesOf: (bins: Item<T>[][]) => number): Item<T>[][] {
  let best = pack(items, capacity);
  let bestScore: [number, number] = [best.length, imagesOf(best)];
  for (const order of candidateOrders(items)) {
    const bins = inOriginalOrder(pack(order, capacity));
    const score: [number, number] = [bins.length, imagesOf(bins)];
    if (score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
      best = bins;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Ghép các lần gửi (mảnh 2 x 2) của chế độ chất lượng cao thành ảnh: ảnh đóng khi mảnh có số ô lẻ hoặc khi thêm mảnh nữa
 * thì vượt số ô của ảnh. Trả về số ô của từng lần gửi, theo từng ảnh.
 */
function assembleTiles(sizes: number[], cap: number): number[][] {
  const images: number[][] = [];
  let current: number[] = [];
  let used = 0;
  let closed = false; // mảnh lẻ vừa thêm: ảnh này không nhận thêm mảnh nào nữa
  for (const n of sizes) {
    if (current.length > 0 && (closed || used + n > cap)) {
      images.push(current);
      current = [];
      used = 0;
      closed = false;
    }
    current.push(n);
    used += n;
    if (n % 2 === 1) closed = true;
  }
  if (current.length > 0) images.push(current);
  return images;
}

/** Trải các chất liệu của một lần gửi AI thành các ô; chất liệu có biến thể chiếm nhiều ô liền nhau, mang chữ a, b, c, d. */
function toCells<T extends PlanSource>(bin: Item<T>[]): PlannedCell<T>[] {
  const cells: PlannedCell<T>[] = [];
  for (const it of bin) {
    const variants = it.size >= 2 && normalizeVariantCount(it.material.variantCount) >= 2;
    for (let k = 0; k < it.size; k++) cells.push(variants ? { material: it.material, variant: variantLetter(k) } : { material: it.material });
  }
  return cells;
}

/**
 * Chia danh sách chất liệu thành các ảnh. `cols`/`rows` là bố cục của trang mẫu (số ô của một ảnh, tối đa MAX_MATERIALS_PER_IMAGE).
 * `quality` = chế độ chất lượng cao (D120): mỗi ảnh gồm các mảnh 2 x 2 ghép dọc, nên mỗi mảnh (4 ô) mới là một lần gửi AI.
 * Ở chế độ đó chỉ mảnh có số ô chẵn (4 hoặc 2) được nằm giữa ảnh, vì mảnh 1 hoặc 3 ô để lại một ô trống giữa các hàng sau khi
 * ghép: mảnh lẻ luôn là mảnh cuối của ảnh của nó.
 */
export function planImages<T extends PlanSource>(
  materials: readonly T[],
  opts: { cols: number; rows: number; quality: boolean },
): PlannedImage<T>[] {
  const cap = materialsPerImage(opts.cols, opts.rows);
  const capacity = opts.quality ? Math.min(QUALITY_TILE_CELLS, cap) : cap;
  const items: Item<T>[] = materials.map((material, index) => ({ material, size: cellCount(material, capacity), groups: groupsOf(material), index }));
  const sizesOf = (bins: Item<T>[][]) => bins.map((b) => b.reduce((n, it) => n + it.size, 0));
  const bins = packFewest(items, capacity, (b) => (opts.quality ? assembleTiles(sizesOf(b), cap).length : b.length));

  if (!opts.quality) {
    return bins.map((bin) => {
      const cells = toCells(bin);
      return { cells, tiles: [cells.length] };
    });
  }

  // chế độ chất lượng cao: ghép các lần gửi thành ảnh (lần gửi nào vào ảnh nào đã do assembleTiles quyết)
  const images: PlannedImage<T>[] = [];
  let next = 0;
  for (const tileSizes of assembleTiles(sizesOf(bins), cap)) {
    const cells = tileSizes.flatMap((_, k) => toCells(bins[next + k]));
    next += tileSizes.length;
    images.push({ cells, tiles: tileSizes });
  }
  return images;
}

/** Số tác vụ AI (= số lượt tính vào hạn mức) của một kế hoạch chia ảnh. */
export function planTasks<T>(images: PlannedImage<T>[]): number {
  return images.reduce((n, img) => n + img.tiles.length, 0);
}
