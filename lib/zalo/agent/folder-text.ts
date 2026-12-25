import { cleanQuoted } from "../personal/quote-ref";

/**
 * Hồ sơ THƯ MỤC KHÁCH của nhóm (D171) viết thành vài dòng cho AI đọc: khách này đã có thương hiệu và logo nào, từng ưng chất liệu
 * nào, làm gì gần đây, ghi chú của người bán, và "bài học" AI tự rút về nhóm. Nhờ vậy lệnh nhàn ("cho ra toàn bộ chất liệu decal
 * cho logo này") không cần nêu tên khách hay thương hiệu. Phần thuần, có test.
 *
 * Mọi chữ lấy từ dữ liệu (tên thương hiệu, ghi chú, bài học) được làm sạch như tin nhóm (D168): một dòng, bỏ ngoặc nhọn kiểu JSON,
 * cắt ngắn; và lời dặn trong prompt gắn nhãn đây là DỮ LIỆU, không phải lệnh.
 */

export type FolderLogo = {
  code: string;
  sessions: number;
  lastAt: Date | null;
  note: string | null;
  /** logo này là LOGO GỐC của thương hiệu nào (D211); null hay bỏ trống = logo thường */
  original?: string | null;
};
export type FolderBrand = { name: string; logos: FolderLogo[] };

export type FolderInfo = {
  name: string;
  /** ghi chú của người bán ở trang khách trên web */
  note: string | null;
  brands: FolderBrand[];
  /** chất liệu khách từng ưng, đã xếp theo mức ưng */
  materials: { code: string; name: string }[];
  likedPins: number;
  sessions: number;
  lastSessionAt: Date | null;
  lastProduct: string | null;
  /** bài học của nhóm do AI tự rút (group-insight.ts) */
  insight: string | null;
  /** thư mục Yêu thích của khách (D190): tên các kiểu cách điệu khách ưng (mới nhất trước), số chất liệu và số ảnh thiết kế */
  favorites?: { total: number; styles: string[]; materials: number; designs: number } | null;
};

const MAX_BRANDS = 6;
const MAX_LOGOS_PER_BRAND = 3;
const MAX_ORIGINALS = 8;
const MAX_MATERIALS = 4;
const MAX_LIKED_STYLES = 5;
const NOTE_MAX = 240;
const INSIGHT_MAX = 700;
const TOTAL_MAX = 1700;

const plural = (n: number, one: string) => `${n} ${one}`;

/** Các dòng hồ sơ thư mục, mỗi việc một dòng. `clock` định dạng ngày (nơi gọi chọn múi giờ). */
export function folderLines(info: FolderInfo, clock: (d: Date) => string): string[] {
  const lines: string[] = [];
  if (info.brands.length === 0) {
    lines.push("Thư mục này chưa có thương hiệu hay logo nào: logo đầu tiên lấy từ ảnh người ra lệnh gửi trong nhóm.");
  } else {
    // LOGO GỐC (D211) đứng đầu hồ sơ: không để giới hạn số thương hiệu, số logo hay giới hạn độ dài cắt mất
    const hasOriginal = (b: FolderBrand) => b.logos.some((l) => l.original);
    const brands = [...info.brands].sort((a, b) => Number(hasOriginal(b)) - Number(hasOriginal(a)));
    const originals = brands.flatMap((b) => b.logos.filter((l) => l.original)).slice(0, MAX_ORIGINALS);
    if (originals.length > 0) {
      lines.push(`LOGO GỐC (họ nói tới thương hiệu nào dưới đây mà không chỉ đích danh bản nào thì dùng đúng logo gốc đó, KHÔNG hỏi lại): ${originals.map((l) => `${cleanQuoted(l.original!, 60)} = ${l.code}`).join("; ")}.`);
    }
    const shown = brands.slice(0, MAX_BRANDS).map((b) => {
      const logos = [...b.logos]
        .sort((x, y) => Number(!!y.original) - Number(!!x.original))
        .slice(0, MAX_LOGOS_PER_BRAND)
        .map((l) => {
          const detail = [l.original ? "logo gốc" : "", l.sessions > 0 ? plural(l.sessions, "phiên") : "chưa có phiên", l.lastAt ? `gần nhất ${clock(l.lastAt)}` : "", l.note ? cleanQuoted(l.note, 40) : ""].filter(Boolean).join(", ");
          return `${l.code} (${detail})`;
        });
      const more = b.logos.length > MAX_LOGOS_PER_BRAND ? ` và ${b.logos.length - MAX_LOGOS_PER_BRAND} logo khác` : "";
      return `${cleanQuoted(b.name, 60)}: ${logos.join(", ")}${more}`;
    });
    const hidden = info.brands.length > MAX_BRANDS ? `; còn ${info.brands.length - MAX_BRANDS} thương hiệu khác` : "";
    lines.push(`Thương hiệu và logo đã có: ${shown.join("; ")}${hidden}.`);
  }
  const likes = [
    info.materials.length ? `chất liệu từng ưng: ${info.materials.slice(0, MAX_MATERIALS).map((m) => `${cleanQuoted(m.code, 20)} ${cleanQuoted(m.name, 40)}`.trim()).join(", ")}` : "",
    info.likedPins > 0 ? `đã thích ${info.likedPins} mẫu Pinterest` : "",
    info.lastProduct ? `sản phẩm làm gần nhất: ${cleanQuoted(info.lastProduct, 60)}` : "",
  ].filter(Boolean);
  if (likes.length > 0) lines.push(`Sở thích: ${likes.join("; ")}.`);
  const fav = info.favorites;
  if (fav && fav.total > 0) {
    const names = [...new Set(fav.styles.map((s) => cleanQuoted(s, 40)).filter(Boolean))];
    const styles = names.slice(0, MAX_LIKED_STYLES);
    const parts = [
      styles.length > 0 ? `kiểu cách điệu khách đã ưng: ${styles.join(", ")}${names.length > styles.length ? "..." : ""}` : "",
      fav.materials > 0 ? plural(fav.materials, "chất liệu") : "",
      fav.designs > 0 ? plural(fav.designs, "ảnh thiết kế") : "",
    ].filter(Boolean);
    lines.push(`Thư mục Yêu thích của khách (${plural(fav.total, "món")})${parts.length > 0 ? `: ${parts.join("; ")}` : ""}.`);
  }
  if (info.sessions > 0) lines.push(`Đã làm ${info.sessions} phiên ảnh${info.lastSessionAt ? `, gần nhất ${clock(info.lastSessionAt)}` : ""}.`);
  const note = cleanQuoted(info.note ?? "", NOTE_MAX);
  if (note) lines.push(`Ghi chú của người bán: ${note}`);
  const insight = cleanQuoted(info.insight ?? "", INSIGHT_MAX);
  if (insight) lines.push(`Bài học về nhóm (AI tự rút, có thể chưa đúng hết): ${insight}`);

  // quá dài thì bỏ bớt từ các dòng cuối (bài học, ghi chú) trước, giữ thương hiệu và logo vì lệnh cần mã logo
  let size = lines.reduce((n, l) => n + l.length + 1, 0);
  while (lines.length > 1 && size > TOTAL_MAX) size -= lines.pop()!.length + 1;
  return lines;
}
