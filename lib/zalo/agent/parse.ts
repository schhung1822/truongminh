/**
 * Phần thuần (không đụng CSDL/mạng) dùng chung của trợ lý Zalo: nhận ra @tag, lấy khối JSON trong câu trả lời của AI,
 * đổi "ảnh 2 số 3, 5" thành chất liệu thật. Có test. Quy ước nói chuyện với AI nằm ở protocol.ts.
 */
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

export type CatalogImageCells = { imageNumber: number; cells: { materialId: string; code: string; name: string }[] };

export const MAX_DESIGN_MATERIALS = 10;

/**
 * Đổi các lựa chọn "ảnh N số M" (số ô tính từ 1 theo chiều đọc, trùng số in trên ảnh) và mã chất liệu thành danh sách chất liệu.
 * Trả về lỗi tiếng Việt dễ hiểu để bot hỏi lại nhân viên.
 */
export function resolvePicks(
  images: CatalogImageCells[],
  picks: CatalogPick[],
  codes: string[],
): { ok: true; materials: { materialId: string; code: string; name: string }[] } | { ok: false; error: string } {
  const chosen = new Map<string, { materialId: string; code: string; name: string }>();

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
      chosen.set(cell.materialId, cell);
    }
  }

  const all = images.flatMap((i) => i.cells);
  for (const code of codes) {
    const hit = all.find((c) => fold(c.code) === fold(code));
    if (!hit) return { ok: false, error: `Em không thấy chất liệu mã ${code} trong phiên catalog gần nhất.` };
    chosen.set(hit.materialId, hit);
  }

  if (chosen.size === 0) return { ok: false, error: 'Anh/chị muốn thiết kế chất liệu nào ạ? Nói theo số trên ảnh, ví dụ "ảnh 1 số 3 và 5".' };
  if (chosen.size > MAX_DESIGN_MATERIALS) return { ok: false, error: `Mỗi lần thiết kế tối đa ${MAX_DESIGN_MATERIALS} chất liệu, anh/chị chọn ít lại giúp em.` };
  return { ok: true, materials: [...chosen.values()] };
}
