/**
 * Chọn món đưa vào thư mục Yêu thích theo SỐ IN TRÊN ẢNH (docs/DECISIONS.md D190). Phần thuần, có test; dùng cho trợ lý Zalo
 * ("thích mẫu 3 và 5") và cho trang phiên ảnh trên web (thả tim một ô, một ảnh).
 *
 * Ảnh nào hệ thống gửi đi cũng có số, và số đó nói lên món được chọn:
 *  - ảnh catalog: mỗi ô một số mẫu, liên tục cả phiên (D155); số ứng với một CHẤT LIỆU;
 *  - ảnh cách điệu: mỗi ô một số mẫu, liên tục cả phiên (D160); số ứng với một MẪU CÁCH ĐIỆU (một kiểu khắc / cắt);
 *  - ảnh thiết kế khác (đặt lên sản phẩm, logo theo mẫu, gắn logo lên sản phẩm): cả ảnh một số, là số thứ tự ảnh trong phiên
 *    (D156); số ứng với cả tấm ẢNH THIẾT KẾ đó.
 */
import type { Approach } from "@/lib/design/stylize-approaches";
import { cellLabels } from "@/lib/imaging/cell-labels";
import { favoriteCountText, type FavoriteKindValue } from "./keys";

/** Phần của bản chụp bố cục (LayoutSnapshot) mà việc chọn món cần đọc. */
export type FavSnapshot = {
  title?: string;
  imageNumber?: number;
  firstNumber?: number;
  cells?: { materialId: string; code: string; name: string; variant?: string | null }[];
  design?: {
    productType?: string;
    styleName?: string;
    note?: string;
    stylize?: { count?: number; cols: number; rows: number; first?: number; inside?: boolean; plate?: boolean; fix?: boolean; ideas?: { name: string; desc: string; prompt: string; approach?: Approach }[]; batch?: { sizes: number[] } };
  };
};

export type FavImage = {
  id: string;
  kind: "SHEET" | "DESIGN";
  /** thương hiệu của logo trong ảnh: lượt "mẫu mới" làm nhiều thương hiệu, mỗi thương hiệu một ảnh cùng mang số 1 */
  brandName: string;
  logoId: string | null;
  snapshot: FavSnapshot;
  /** số thứ tự ảnh trong phiên theo thứ tự hiển thị (1, 2, 3...), dùng khi ảnh cũ không lưu imageNumber */
  order: number;
};

export type FavMaterial = { id: string; code: string; name: string };

export type FavoriteItem =
  | {
      kind: "STYLIZE";
      imageId: string;
      /** ô thứ mấy (từ 0); null = cả tấm ảnh cách điệu */
      panel: number | null;
      number: number | null;
      title: string;
      detail: string | null;
      recipe: string | null;
      material: FavMaterial | null;
      logoId: string | null;
      brandName: string;
    }
  | { kind: "DESIGN"; imageId: string; number: number | null; title: string; detail: string | null; material: FavMaterial | null; logoId: string | null; brandName: string }
  | { kind: "MATERIAL"; material: FavMaterial; number: number | null };

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const oneLine = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Bỏ dấu và chữ hoa để so tên thương hiệu người ra lệnh nói với tên trong hệ thống. */
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function materialOf(snap: FavSnapshot): FavMaterial | null {
  const c = snap.cells?.[0];
  return c ? { id: c.materialId, code: c.code, name: c.name } : null;
}

const stylizeIdeas = (snap: FavSnapshot) => snap.design?.stylize?.ideas ?? [];

/** Ảnh này có phải ảnh cách điệu đã có các kiểu không. */
export function isStylizeImage(img: Pick<FavImage, "kind" | "snapshot">): boolean {
  return img.kind === "DESIGN" && !!img.snapshot.design?.stylize;
}

/**
 * Món ứng với MỘT ảnh thiết kế hoặc một ô của ảnh cách điệu, để thả tim trên web. `panel` = ô thứ mấy (từ 0) của ảnh cách điệu;
 * bỏ trống = cả tấm ảnh. Ảnh catalog không thả tim cả ảnh được (chọn chất liệu thay vào đó): trả null. Ô ngoài lưới: null.
 */
export function itemOfImage(img: FavImage, panel?: number | null): FavoriteItem | null {
  if (img.kind !== "DESIGN") return null;
  const snap = img.snapshot;
  const material = materialOf(snap);
  const base = { imageId: img.id, material, logoId: img.logoId, brandName: img.brandName };
  if (snap.design?.stylize) {
    const ideas = stylizeIdeas(snap);
    const first = snap.design.stylize.first && snap.design.stylize.first > 0 ? snap.design.stylize.first : 1;
    if (panel == null) {
      const names = ideas.map((i) => oneLine(i.name)).filter(Boolean);
      return { kind: "STYLIZE", ...base, panel: null, number: null, title: clip(oneLine(snap.title) || "Ảnh cách điệu", 200), detail: names.length ? clip(`Các kiểu: ${names.join(", ")}`, 1000) : null, recipe: null };
    }
    const idea = ideas[panel];
    if (!idea || !Number.isInteger(panel) || panel < 0) return null;
    return { kind: "STYLIZE", ...base, panel, number: first + panel, title: clip(oneLine(idea.name) || `Mẫu ${first + panel}`, 200), detail: oneLine(idea.desc) || null, recipe: oneLine(idea.prompt) || null };
  }
  if (panel != null) return null;
  const product = oneLine(snap.design?.productType);
  const style = oneLine(snap.design?.styleName);
  const title = [oneLine(snap.title), style].filter(Boolean).join(" · ") || "Ảnh thiết kế";
  return { kind: "DESIGN", ...base, number: snap.imageNumber ?? img.order, title: clip(title, 200), detail: product || null };
}

type Numbered = { number: number; item: FavoriteItem; key: string };

/** Mọi món có số của một ảnh, theo đúng số in trên ảnh. */
function numberedOf(img: FavImage): Numbered[] {
  const snap = img.snapshot;
  if (img.kind === "SHEET") {
    const cells = snap.cells ?? [];
    const seen = new Set<string>();
    const out: Numbered[] = [];
    cellLabels(cells, snap.firstNumber).forEach((l, i) => {
      const c = cells[i];
      // chất liệu vẽ nhiều biến thể (14a-14d) chiếm nhiều ô nhưng là một số, một chất liệu (D170)
      const id = `${l.number}:${c.materialId}`;
      if (seen.has(id)) return;
      seen.add(id);
      out.push({ number: l.number, key: `M:${c.materialId}`, item: { kind: "MATERIAL", material: { id: c.materialId, code: c.code, name: c.name }, number: l.number } });
    });
    return out;
  }
  if (snap.design?.stylize) {
    return stylizeIdeas(snap).flatMap((_, panel) => {
      const item = itemOfImage(img, panel);
      return item && item.number != null ? [{ number: item.number, key: `S:${img.id}:${panel}`, item }] : [];
    });
  }
  const item = itemOfImage(img);
  return item && item.number != null ? [{ number: item.number, key: `D:${img.id}`, item }] : [];
}

/**
 * Lượt ảnh này có những gì để chọn theo số, viết thành một cụm cho lời dặn AI và câu trả lời: "mẫu cách điệu số 1 đến 8".
 * Không có món nào đánh số: null.
 */
export function batchSummary(batch: FavImage[]): string | null {
  const numbers = batch.flatMap(numberedOf).map((x) => x.number);
  return numbers.length > 0 ? `${batchWhat(batch)} số ${numberRanges(numbers)}` : null;
}

/** "1 đến 8", "1 đến 4 và 9 đến 12": các khoảng số đang có, viết cho người đọc. */
export function numberRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    ranges.push(i === j ? String(sorted[i]) : `${sorted[i]} đến ${sorted[j]}`);
    i = j + 1;
  }
  return ranges.length <= 1 ? (ranges[0] ?? "") : `${ranges.slice(0, -1).join(", ")} và ${ranges[ranges.length - 1]}`;
}

/** Lượt ảnh gồm những loại món nào, viết cho người đọc ("mẫu cách điệu", "chất liệu trên catalog", "ảnh thiết kế"). */
export function batchWhat(batch: FavImage[]): string {
  if (batch.some((i) => i.kind === "SHEET")) return "mẫu chất liệu trên catalog";
  if (batch.some(isStylizeImage)) return "mẫu cách điệu";
  return "ảnh thiết kế";
}

export type PickResult = { ok: true; items: FavoriteItem[] } | { ok: false; error: string };

/**
 * Các món ứng với những số người ra lệnh nói, trong MỘT lượt ảnh (các ảnh bot vừa gửi vào cuộc chat). Không nói số nào mà lượt
 * ảnh chỉ có đúng một món thì lấy món đó ("thích mẫu này"). `brand` = tên thương hiệu họ nói kèm, để chọn giữa các ảnh cùng số
 * của nhiều thương hiệu. Số không có, số trùng ở nhiều ảnh: trả câu nói thẳng với người ra lệnh, không đoán.
 */
export function pickFavorites(batch: FavImage[], numbers: number[], brand?: string | null): PickResult {
  const want = brand ? plain(brand) : "";
  const brands = [...new Set(batch.map((i) => i.brandName).filter(Boolean))];
  let images = batch;
  if (want) {
    images = batch.filter((i) => plain(i.brandName) === want);
    if (images.length === 0) images = batch.filter((i) => plain(i.brandName).includes(want) || want.includes(plain(i.brandName)));
    if (images.length === 0) return { ok: false, error: `Lượt ảnh gần nhất em gửi không có ảnh nào của thương hiệu "${clip(oneLine(brand), 60)}"${brands.length ? ` (đang có: ${brands.slice(0, 6).join(", ")})` : ""}. Anh/chị nói lại giúp em ạ.` };
  }
  const all = images.flatMap(numberedOf);
  const what = batchWhat(images);
  if (all.length === 0) return { ok: false, error: "Lượt ảnh gần nhất em gửi chưa có mẫu nào đánh số để chọn ạ." };
  const range = numberRanges(all.map((x) => x.number));

  const wanted = [...new Set(numbers.filter((n) => Number.isInteger(n)))];
  if (wanted.length === 0) {
    const distinct = new Map(all.map((x) => [x.key, x]));
    if (distinct.size === 1) return { ok: true, items: [all[0].item] };
    return { ok: false, error: `Anh/chị ưng mẫu số mấy ạ? Lượt ảnh gần nhất có các ${what} số ${range}; anh/chị nhắn số mẫu giúp em, ví dụ "thích mẫu ${all[0].number}".` };
  }

  const out = new Map<string, FavoriteItem>();
  for (const n of wanted) {
    const hits = new Map(all.filter((x) => x.number === n).map((x) => [x.key, x]));
    if (hits.size === 0) return { ok: false, error: `Lượt ảnh gần nhất em gửi không có mẫu số ${n} (đang có các ${what} số ${range}). Anh/chị xem lại số in trên ảnh giúp em ạ.` };
    if (hits.size > 1) {
      const owners = [...new Set([...hits.values()].map((x) => ("brandName" in x.item ? x.item.brandName : "")).filter(Boolean))];
      return {
        ok: false,
        error:
          owners.length > 1
            ? `Số ${n} có ở ảnh của ${owners.length} thương hiệu: ${owners.slice(0, 6).join(", ")}. Anh/chị nói kèm tên thương hiệu giúp em, ví dụ "thích mẫu ${n} của ${owners[0]}".`
            : `Số ${n} có ở nhiều ảnh của lượt này (lượt ảnh cũ đánh số riêng từng ảnh) nên em chưa biết là mẫu nào. Anh/chị thả tim mẫu đó ở trang phiên ảnh trên web giúp em ạ.`,
      };
    }
    const [hit] = hits.values();
    out.set(hit.key, hit.item);
  }
  return { ok: true, items: [...out.values()] };
}

/** Tên một món viết cho người đọc, dùng trong câu bot báo lại: "mẫu 3 (chất liệu ZY-12)". Mẫu cách điệu không kể tên kiểu (D212). */
export function describeItem(item: FavoriteItem): string {
  if (item.kind === "MATERIAL") {
    const name = `chất liệu ${item.material.code} ${item.material.name}`.trim();
    return item.number != null ? `mẫu ${item.number} (${name})` : name;
  }
  const mat = item.material ? `chất liệu ${item.material.code}` : "";
  if (item.kind === "STYLIZE") {
    const head = item.number != null ? `mẫu ${item.number}` : "cả ảnh cách điệu";
    return mat ? `${head} (${mat})` : head;
  }
  const head = item.number != null ? `ảnh ${item.number}` : "ảnh thiết kế";
  const inside = [item.detail ?? "", mat].filter(Boolean).join(", ");
  return inside ? `${head} (${inside})` : head;
}

/**
 * Câu trợ lý Zalo báo lại sau khi lưu vào thư mục Yêu thích. Do máy chủ viết (không để AI tự kể) để tên mẫu, mã chất liệu và
 * con số luôn đúng với thứ vừa lưu.
 */
export function favoriteSavedText(input: { customerName: string; added: FavoriteItem[]; existed: FavoriteItem[]; counts: Partial<Record<FavoriteKindValue, number>> }): string {
  const { added, existed } = input;
  const parts: string[] = [];
  if (added.length > 0) parts.push(`Dạ, em đã lưu vào thư mục Yêu thích của ${input.customerName}: ${added.map(describeItem).join("; ")}.`);
  if (existed.length > 0) {
    const names = existed.map(describeItem).join("; ");
    parts.push(added.length > 0 ? `Riêng ${names} đã có sẵn trong thư mục từ trước.` : `Dạ, ${names} đã có sẵn trong thư mục Yêu thích của ${input.customerName} rồi ạ.`);
  }
  const total = favoriteCountText(input.counts);
  if (total) parts.push(`Thư mục hiện có ${total}.`);
  return parts.join(" ");
}

/** Câu báo lại sau khi BỎ món khỏi thư mục Yêu thích. `missing` = các món vốn không có trong thư mục. */
export function favoriteRemovedText(input: { customerName: string; removed: FavoriteItem[]; missing: FavoriteItem[] }): string {
  const { removed, missing } = input;
  if (removed.length === 0) return `Dạ, ${missing.map(describeItem).join("; ")} chưa có trong thư mục Yêu thích của ${input.customerName} nên em không bỏ gì ạ.`;
  const tail = missing.length > 0 ? ` Riêng ${missing.map(describeItem).join("; ")} vốn chưa có trong thư mục.` : "";
  return `Dạ, em đã bỏ khỏi thư mục Yêu thích của ${input.customerName}: ${removed.map(describeItem).join("; ")}.${tail}`;
}
