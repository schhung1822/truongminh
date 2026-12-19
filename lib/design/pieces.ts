/**
 * ẢNH MẪU CÓ NHIỀU THIẾT KẾ (D193): một pin hay một ảnh tham chiếu chụp cả bảng tem nhãn (10-20 mẫu) thì không đưa nguyên tấm
 * cho AI vẽ, vì model trộn kiểu hoặc chọn đại một mẫu. Thay vào đó: AI chat khoanh từng mẫu (lib/jobs/pieces.ts), cắt riêng ra
 * rồi vẽ logo của khách theo đúng các mẫu đó:
 * - bảng có ĐÚNG 2 mẫu: MỘT ảnh, mỗi logo đủ cả 2 mẫu (tối đa 3 logo = 6 tấm);
 * - bảng từ 3 mẫu: MỖI LOGO MỘT ẢNH gồm 3 mẫu hợp logo đó, các ảnh gửi chung một album.
 *
 * File này chỉ có phép tính thuần: lời hỏi AI, bộ đọc câu trả lời, chọn mẫu, khung cắt. Dùng được ở máy chủ lẫn trình duyệt.
 */

/** Số mẫu lấy cho một logo (và số mẫu tối đa sale chọn được trên web). */
export const PIECES_PICK_MAX = 3;
/** Số tấm tối đa trong một ảnh: 3 logo x 2 mẫu. */
export const MIX_PIECES_MAX = 6;
/** Số mẫu tối đa nhận từ câu trả lời của AI. */
export const PIECES_DETECT_MAX = 30;
/** Ghi chú của ảnh ghép nhiều kiểu và chữ phụ: ngắn để lời dặn còn dưới giới hạn độ dài của model ảnh. */
export const MIX_NOTE_MAX = 200;
export const EXTRA_TEXT_MAX = 80;

/** Khung của một mẫu trong ảnh: [trái, trên, phải, dưới], mỗi số từ 0 đến 1 theo bề ngang / bề cao ảnh. */
export type Box = [number, number, number, number];
export type Piece = {
  box: Box;
  /** các mẫu trông giống nhau (cùng bố cục, chỉ khác màu) mang cùng số nhóm, để lúc chọn tự động lấy các kiểu khác nhau */
  group: number;
  name: string;
};

/** Dấu hiệu ở đầu lời hệ thống để MockChat nhận ra lượt hỏi này. */
export const PIECES_MARKER = "[[TACH_MAU]]";

export function buildPieceMessages(): { system: string; user: string } {
  return {
    system: `${PIECES_MARKER} Bạn là thợ dựng mẫu của một xưởng làm tem nhãn, logo. Nhiệm vụ: xem một ảnh mẫu tham khảo và khoanh vùng từng THIẾT KẾ riêng trong ảnh. Chỉ trả về JSON hợp lệ, không thêm chữ nào khác.`,
    user: [
      "Ảnh đính kèm là một mẫu tham khảo.",
      "",
      "Nhiều khi đó là một BẢNG MẪU: nhiều tem, nhãn, miếng patch khác thiết kế đặt cạnh nhau. Khi đó khoanh TỪNG chiếc, đọc theo hàng từ trên xuống, trái sang phải.",
      "Chỉ có MỘT thiết kế thì trả đúng một mục: một chiếc chụp riêng hay đang gắn trên áo, quần, túi; nhiều chiếc giống hệt nhau (chỉ khác góc chụp); các phần chữ, hình thuộc cùng một chiếc. Không khoanh chữ chú thích, logo của trang web, đồ vật xung quanh.",
      "",
      "Mỗi mục gồm:",
      "- box: [trái, trên, phải, dưới], số nguyên từ 0 đến 1000 tính theo bề ngang và bề cao của ảnh, ôm sát mép ngoài của chiếc đó;",
      "- group: số nhóm; các chiếc cùng bố cục (chỉ khác màu hoặc chữ) mang cùng số, khác bố cục thì khác số;",
      "- name: tên gợi nhớ bằng tiếng Việt, tối đa 6 từ, tả bố cục và màu (không cần tên hãng).",
      "",
      "Chỉ trả về MỘT đối tượng JSON hợp lệ đúng dạng dưới đây: tên khóa đặt trong dấu nháy kép, không bọc trong thẻ, hàm (ví dụ JSON.stringify) hay khối mã.",
      '{"pieces":[{"box":[80,40,460,150],"group":1,"name":"nhãn đen ngang, chữ trắng"}]}',
    ].join("\n"),
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function toBox(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const n = v.map(Number);
  if (n.some((x) => !Number.isFinite(x))) return null;
  const [l, t, r, b] = n.map((x) => clamp01(x / 1000));
  // khung lộn ngược hoặc bé hơn 3% một cạnh: không phải một mẫu cắt ra dùng được
  return r - l >= 0.03 && b - t >= 0.03 ? [l, t, r, b] : null;
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter);
}

/**
 * Đọc câu trả lời của AI. Vớt từng cụm `box` + `group` + `name` thay vì JSON.parse cả câu, vì model chat hay bọc câu trả lời
 * trong thẻ hoặc viết tên khóa không nháy (D121). Đọc được mà không có mẫu nào dùng được thì trả mảng rỗng (coi như ảnh một
 * mẫu); không đọc được câu trả lời thì trả null để nơi gọi hỏi lại.
 */
export function parsePiecesResponse(text: string): Piece[] | null {
  const boxes = [...text.matchAll(/["']?box["']?\s*:\s*\[([^\]]*)\]/g)];
  const out: Piece[] = [];
  for (const [i, m] of boxes.entries()) {
    const box = toBox(m[1].split(",").map((s) => s.trim()));
    if (!box || out.some((p) => overlap(p.box, box) > 0.7)) continue;
    // phần chữ thuộc mục này: từ dấu mở ngoặc của nó tới mục kế tiếp
    const start = Math.max(0, text.lastIndexOf("{", m.index));
    const next = boxes[i + 1];
    const end = next ? text.lastIndexOf("{", next.index) : text.length;
    const item = text.slice(start, end > start ? end : text.length);
    const group = /["']?group["']?\s*:\s*["']?(\d+)/.exec(item);
    const name = /["']?name["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(item);
    out.push({ box, group: group ? Number(group[1]) : 1000 + i, name: (name?.[1] ?? name?.[2] ?? "").replace(/\\(["'\\])/g, "$1").trim().slice(0, 80) });
    if (out.length >= PIECES_DETECT_MAX) break;
  }
  if (out.length > 0) return out;
  return boxes.length > 0 || /["']?pieces["']?\s*:\s*\[\s*\]/.test(text) ? [] : null;
}

/** Kích thước tính bằng điểm ảnh của một khung trên ảnh `image`. */
export function boxSize(box: Box, image: { width: number; height: number }): { width: number; height: number } {
  return { width: (box[2] - box[0]) * image.width, height: (box[3] - box[1]) * image.height };
}

/**
 * Chọn tự động tối đa `max` mẫu cho các logo của khách: mẫu thứ i dành cho logo thứ i (xoay vòng), lấy mẫu có dáng gần với
 * logo đó nhất (logo dài đi với nhãn ngang, logo gọn đi với nhãn gọn), ưu tiên nhóm chưa lấy để khách thấy các kiểu khác nhau.
 * Trả về số thứ tự mẫu, đúng thứ tự vẽ.
 */
export function pickPieces(pieces: Piece[], image: { width: number; height: number }, logos: { width: number; height: number }[], max = PIECES_PICK_MAX): number[] {
  const ratio = (s: { width: number; height: number }) => (s.width > 0 && s.height > 0 ? s.width / s.height : 1);
  const picked: number[] = [];
  const groups = new Set<number>();
  while (picked.length < Math.min(max, pieces.length)) {
    const want = logos.length > 0 ? ratio(logos[picked.length % logos.length]) : 1;
    const left = pieces.map((p, i) => ({ p, i })).filter(({ i }) => !picked.includes(i));
    const fresh = left.filter(({ p }) => !groups.has(p.group));
    const score = ({ p }: { p: Piece }) => Math.abs(Math.log(ratio(boxSize(p.box, image)) / want));
    const best = (fresh.length > 0 ? fresh : left).sort((a, b) => score(a) - score(b) || a.i - b.i)[0];
    picked.push(best.i);
    groups.add(best.p.group);
  }
  return picked;
}

/**
 * Chọn mẫu cho TỪNG logo khi bảng có từ 3 mẫu: mỗi logo được `perLogo` mẫu khác nhau, ưu tiên theo thứ tự (1) khác bố cục với
 * các mẫu đã lấy cho chính logo đó, (2) mẫu logo trước chưa dùng, (3) bố cục logo trước chưa dùng, (4) dáng gần với logo. Nhờ
 * vậy bảng 14 mẫu cho ba logo ra 9 kiểu khác nhau; bảng đúng 3 mẫu thì logo nào cũng được cả 3.
 */
export function pickStylesPerLogo(pieces: Piece[], image: { width: number; height: number }, logos: { width: number; height: number }[], perLogo = PIECES_PICK_MAX): number[][] {
  const ratio = (s: { width: number; height: number }) => (s.width > 0 && s.height > 0 ? s.width / s.height : 1);
  const used = new Set<number>();
  const usedGroups = new Set<number>();
  return logos.map((logo) => {
    const mine: number[] = [];
    const myGroups = new Set<number>();
    while (mine.length < Math.min(perLogo, pieces.length)) {
      const rank = (i: number) => [
        myGroups.has(pieces[i].group) ? 1 : 0,
        used.has(i) ? 1 : 0,
        usedGroups.has(pieces[i].group) ? 1 : 0,
        Math.abs(Math.log(ratio(boxSize(pieces[i].box, image)) / ratio(logo))),
        i,
      ];
      const [best] = pieces
        .map((_, i) => i)
        .filter((i) => !mine.includes(i))
        .map((i) => ({ i, r: rank(i) }))
        .sort((a, b) => {
          const k = a.r.findIndex((v, n) => v !== b.r[n]);
          return k < 0 ? 0 : a.r[k] - b.r[k];
        });
      mine.push(best.i);
      myGroups.add(pieces[best.i].group);
    }
    for (const i of mine) {
      used.add(i);
      usedGroups.add(pieces[i].group);
    }
    return mine;
  });
}

/** Các tấm trong MỘT ảnh: mỗi logo đủ mọi mẫu của ảnh đó, xếp theo logo trước (L1-M1, L1-M2, L2-M1...). */
export function mixAssignments(logoCount: number, styleCount: number): { logo: number; style: number }[] {
  return Array.from({ length: logoCount * styleCount }, (_, i) => ({ logo: Math.floor(i / styleCount), style: i % styleCount }));
}

/** Khung cắt tính bằng điểm ảnh, nới thêm một viền nhỏ để không phạm vào mép mẫu khi AI khoanh hơi chật. */
export function cropRect(box: Box, image: { width: number; height: number }, pad = 0.03): { left: number; top: number; width: number; height: number } {
  const px = (box[2] - box[0]) * pad;
  const py = (box[3] - box[1]) * pad;
  const left = Math.round(clamp01(box[0] - px) * image.width);
  const top = Math.round(clamp01(box[1] - py) * image.height);
  const right = Math.round(clamp01(box[2] + px) * image.width);
  const bottom = Math.round(clamp01(box[3] + py) * image.height);
  return { left, top, width: Math.max(1, Math.min(image.width, right) - left), height: Math.max(1, Math.min(image.height, bottom) - top) };
}

/** Khung do trình duyệt gửi lại (số từ 0 đến 1): chỉ nhận khung hợp lệ, tối đa PIECES_PICK_MAX. */
export function cleanBoxes(value: unknown): Box[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, PIECES_PICK_MAX)
    .map((b) => (Array.isArray(b) ? toBox(b.map((x) => Number(x) * 1000)) : null))
    .filter((b): b is Box => !!b);
}
