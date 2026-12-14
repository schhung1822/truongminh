/**
 * Phần thuần (không đụng CSDL/mạng) dùng chung của trợ lý Zalo: nhận ra @tag, lấy khối JSON trong câu trả lời của AI,
 * đổi "ảnh 2 số 3, 5" thành chất liệu thật. Có test. Quy ước nói chuyện với AI nằm ở protocol.ts.
 */
import { cellLabels, numberCount } from "@/lib/imaging/cell-labels";
import { fold } from "../text";

/* ---------- @tag ---------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Tách ô tên bot trên Zalo (ô của từng bot, và ô tên gọi chung ở Cài đặt chung) thành từng tên. Xưởng chạy nhiều bot thì mỗi bot một tên hiển thị, ghi cách nhau
 * bằng dấu phẩy, chấm phẩy hoặc xuống dòng (D149).
 */
export function tagNames(setting: string): string[] {
  return [...new Set(setting.split(/[,;\n|]+/).map((s) => s.trim().replace(/^@\s*/, "").trim()).filter(Boolean))];
}

/** Bỏ dấu từng ký tự và nhớ vị trí của nó trong chuỗi gốc, để tìm trên chuỗi đã bỏ dấu rồi cắt đúng đoạn ở chuỗi gốc. */
function foldWithMap(s: string): { folded: string; at: number[] } {
  let folded = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; ) {
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) at.push(i);
    folded += f;
    i += ch.length;
  }
  at.push(s.length);
  return { folded, at };
}

/**
 * Kiểm tra tin có gọi bot không và bỏ chữ "@Tên bot" khỏi nội dung. So khớp không phân biệt hoa thường và dấu.
 * - `tagName`: (các) tên bot trên Zalo do quản trị viên điền. Có tên thì chỉ tin nhắc tới một trong các tên đó mới là lệnh
 *   (Zalo đưa cho bot cả tin TRẢ LỜI tin của bot, ví dụ nhân viên trả lời ảnh bot gửi để nói với khách: tin đó không phải
 *   lệnh). Chưa điền tên nào thì mọi tin đều tính là lệnh.
 * - `aliases`: tên khác của chính bot đang nhận tin (tên gợi nhớ đặt ở Kết nối > Zalo). Chỉ tính khi viết liền sau dấu @
 *   ("@Bot chat Công ..."), vì tên gợi nhớ có thể là một chữ thường gặp trong câu nói. Nhờ vậy đổi bot hay thêm bot mà quên
 *   sửa ô tên thì bot vẫn nhận lệnh, không im lặng (D149).
 * Tin chỉ có mỗi chữ tag thì `text` rỗng (nơi gọi hiện hướng dẫn, hoặc ghi nhận ảnh vừa gửi).
 */
export function stripTag(text: string, tagName: string | string[], aliases: string[] = []): { mentioned: boolean; text: string } {
  const t = text.trim();
  const names = Array.isArray(tagName) ? tagName.map((n) => n.trim()).filter(Boolean) : tagNames(tagName);
  const { folded, at } = foldWithMap(t);
  const pattern = (name: string, needAt: boolean) => `${needAt ? "@" : "@?"}\\s*${escapeRe(fold(name.trim())).replace(/\s+/g, "\\s+")}`;
  // tên dài xét trước để "Bot chat Công 2" không bị cắt dở bởi "Bot chat Công"
  const patterns = [...names.map((n) => pattern(n, false)), ...aliases.filter((a) => a.trim()).map((a) => pattern(a, true))].sort((a, b) => b.length - a.length);

  const cuts: [number, number][] = [];
  for (const p of patterns) {
    for (const m of folded.matchAll(new RegExp(p, "g"))) {
      if (m[0].length > 0) cuts.push([at[m.index], at[m.index + m[0].length]]);
    }
  }
  if (cuts.length === 0) return { mentioned: names.length === 0, text: t };

  cuts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [from, to] of cuts) {
    if (from < pos) continue; // trùng với đoạn đã cắt
    out += `${t.slice(pos, from)} `;
    pos = to;
  }
  out += t.slice(pos);
  return { mentioned: true, text: out.replace(/\s+/g, " ").trim() };
}

/** Tin mở đầu bằng một chữ tag ("@Ai đó ...")? Dùng để nhận ra nhân viên có tag mà bot không biết tên đó. */
export function startsWithTag(text: string): boolean {
  return /^@\S/.test(text.trim());
}

/* ---------- Đọc JSON trong câu trả lời của AI ---------- */

/** Lấy khối JSON đầu tiên trong câu trả lời của AI (AI đôi khi bọc trong ```json hoặc thêm chữ giải thích). */
export function extractJson(raw: string): unknown | null {
  const start = raw.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < raw.length; i++) {
    const c = raw[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(raw.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/* ---------- Chọn chất liệu trên ảnh catalog ---------- */

/** "ảnh 2 chọn số 3, 5" -> { image: 2, cells: [3, 5] }; không nói ảnh nào thì image = null */
export type CatalogPick = { image?: number | null; cells: number[] };

/**
 * Một ảnh catalog và các ô của nó. `firstNumber` = số in trên ô đầu tiên khi catalog đánh số mẫu LIÊN TỤC qua mọi ảnh (D155);
 * không có = catalog cũ, mỗi ảnh đánh số riêng từ 1.
 */
export type CatalogImageCells = { imageNumber: number; firstNumber?: number; cells: { materialId: string; code: string; name: string; variant?: string }[] };

/** Một mẫu đã chọn; `number` là số in trên ảnh (chỉ có khi chọn theo số, không có khi chọn theo mã). */
export type PickedMaterial = { materialId: string; code: string; name: string; number?: number };

export const MAX_DESIGN_MATERIALS = 10;

/**
 * Chất liệu vẽ nhiều biến thể (D170) chiếm nhiều ô nhưng chỉ một số mẫu (14a, 14b -> mẫu 14): số mẫu của ảnh là số chất liệu,
 * không phải số ô.
 */
function sampleCount(img: CatalogImageCells): number {
  return numberCount(img.cells);
}

/** Catalog đánh số mẫu liên tục cả phiên (D155): mọi ảnh đều có firstNumber. */
export function isContinuous(images: CatalogImageCells[]): boolean {
  return images.length > 0 && images.every((i) => !!i.firstNumber && i.firstNumber > 0);
}

/** Các khoảng số mẫu đang có trên catalog, để nói lại khi người ra lệnh đọc một số không tồn tại: "1-8, 9-16". */
export function sampleRanges(images: CatalogImageCells[]): string {
  return images
    .filter((i) => i.cells.length > 0)
    .map((i) => (sampleCount(i) === 1 ? `${i.firstNumber}` : `${i.firstNumber}-${i.firstNumber! + sampleCount(i) - 1}`))
    .join(", ");
}

/**
 * Đổi các lựa chọn theo số in trên ảnh, và mã chất liệu, thành danh sách chất liệu. Trả về lỗi tiếng Việt dễ hiểu để bot hỏi
 * lại nhân viên.
 * - Catalog đánh số LIÊN TỤC (D155): chỉ cần số mẫu, "số 14", "mẫu 14", "ảnh 14" đều là mẫu 14. Số ảnh đi kèm (nếu AI vẫn
 *   điền) bị bỏ qua; lựa chọn chỉ có số ảnh mà không có số ô thì chính số đó là số mẫu.
 * - Catalog cũ (mỗi ảnh đánh số riêng từ 1): "ảnh N số M" như trước; không nói ảnh nào thì chỉ nhận khi catalog có một ảnh.
 */
export function resolvePicks(
  images: CatalogImageCells[],
  picks: CatalogPick[],
  codes: string[],
): { ok: true; materials: PickedMaterial[] } | { ok: false; error: string } {
  const chosen = new Map<string, PickedMaterial>();

  if (isContinuous(images)) {
    const byNumber = new Map<number, PickedMaterial>();
    // "mẫu 14" và "14b" đều là chất liệu số 14: lấy ô đầu tiên mang số đó
    for (const img of images) {
      const labels = cellLabels(img.cells, img.firstNumber);
      img.cells.forEach((c, k) => {
        if (!byNumber.has(labels[k].number)) byNumber.set(labels[k].number, { materialId: c.materialId, code: c.code, name: c.name, number: labels[k].number });
      });
    }
    for (const p of picks) {
      const numbers = p.cells.length > 0 ? p.cells : p.image != null ? [p.image] : [];
      for (const n of numbers) {
        const hit = byNumber.get(n);
        if (!hit) return { ok: false, error: `Catalog gần nhất không có mẫu số ${n} ạ (đang có các mẫu ${sampleRanges(images)}). Anh/chị xem lại số in trên ảnh giúp em.` };
        if (!chosen.has(hit.materialId)) chosen.set(hit.materialId, hit);
      }
    }
  } else {
    for (const p of picks) {
      let img: CatalogImageCells | undefined;
      if (p.image == null) {
        if (images.length !== 1) {
          return { ok: false, error: `Số ${p.cells.join(", ")} nằm ở ảnh nào ạ? Phiên catalog có ${images.length} ảnh, anh/chị nói rõ "ảnh 2 số 3" giúp em.` };
        }
        img = images[0];
      } else {
        img = images.find((i) => i.imageNumber === p.image);
        if (!img) return { ok: false, error: `Em không thấy ảnh ${p.image} trong phiên catalog gần nhất (có ảnh ${images.map((i) => i.imageNumber).join(", ")}).` };
      }
      for (const n of p.cells) {
        const cell = img.cells[n - 1];
        if (n < 1 || !cell) return { ok: false, error: `Ảnh ${img.imageNumber} không có ô số ${n} (chỉ có ${img.cells.length} ô).` };
        if (!chosen.has(cell.materialId)) chosen.set(cell.materialId, { ...cell, number: n });
      }
    }
  }

  const all = images.flatMap((i) => i.cells);
  for (const code of codes) {
    const hit = all.find((c) => fold(c.code) === fold(code));
    if (!hit) return { ok: false, error: `Em không thấy chất liệu mã ${code} trong phiên catalog gần nhất.` };
    if (!chosen.has(hit.materialId)) chosen.set(hit.materialId, hit);
  }

  if (chosen.size === 0) {
    return { ok: false, error: isContinuous(images) ? 'Anh/chị muốn làm mẫu nào ạ? Nói theo số in trên ảnh, ví dụ "số 3 và 14".' : 'Anh/chị muốn thiết kế chất liệu nào ạ? Nói theo số trên ảnh, ví dụ "ảnh 1 số 3 và 5".' };
  }
  if (chosen.size > MAX_DESIGN_MATERIALS) return { ok: false, error: `Mỗi lần thiết kế tối đa ${MAX_DESIGN_MATERIALS} chất liệu, anh/chị chọn ít lại giúp em.` };
  return { ok: true, materials: [...chosen.values()] };
}
