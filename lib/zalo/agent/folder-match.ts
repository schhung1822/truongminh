import { fold } from "../text";

/**
 * Tìm logo của thư mục khách theo chữ người ra lệnh/AI đưa (D171): tên thương hiệu của thư mục (đúng hẳn, rồi gần đúng), hoặc chính tên
 * thư mục (= mọi logo của khách). Chỉ tìm TRONG thư mục: không tra khách khác. Phần thuần, có test.
 */

const key = (s: string) => fold(s).replace(/\s+/g, " ").trim();

/** Các logo khớp với `raw`; rỗng = không logo nào của thư mục mang tên đó. Khớp đúng tên thương hiệu thì chỉ lấy các logo đó. */
export function matchFolderLogos<T extends { brand: { name: string } }>(logos: T[], raw: string, folderName: string): T[] {
  const q = key(raw);
  if (!q) return [];
  const exact = logos.filter((l) => key(l.brand.name) === q);
  if (exact.length > 0) return exact;
  const near = logos.filter((l) => {
    const b = key(l.brand.name);
    return q.length >= 2 && b.length >= 2 && (b.includes(q) || q.includes(b));
  });
  if (near.length > 0) return near;
  return q === key(folderName) ? logos : [];
}
