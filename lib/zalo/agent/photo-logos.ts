/**
 * Phép tính thuần của lệnh "catalog từ ảnh chụp" (docs/DECISIONS.md D202): một lệnh làm catalog cho NHIỀU logo nằm trong các ảnh
 * chụp gửi vào nhóm, mỗi logo một catalog, một album. Không đụng CSDL, có test.
 */
import { fold } from "../text";

/** Số logo tối đa trong một lệnh: mỗi logo là một lượt vẽ lại và cả một catalog, quá nhiều thì nhóm ngập ảnh và hết hạn mức. */
export const PHOTO_LOGOS_MAX = 8;

const NAME_MAX = 140;

/**
 * Tên các logo trong một lệnh không được trùng nhau: mỗi tên thành một thương hiệu và một album gửi vào nhóm, trùng tên thì hai logo
 * khác nhau nhập chung một thương hiệu. Tên trùng (không kể hoa thường, dấu) được thêm số thứ tự; tên trống thành "Logo".
 */
export function distinctNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  const key = (s: string) => fold(s).toLowerCase();
  return names.map((raw) => {
    const base = raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || "Logo";
    let name = base;
    for (let n = 2; taken.has(key(name)); n++) name = `${base} (${n})`;
    taken.add(key(name));
    return name;
  });
}

/** Các catalog làm cách catalog gần nhất không quá ngần này thì coi là CÙNG ĐỢT với nó. */
export const CATALOG_BATCH_MS = 20 * 60_000;

/**
 * Trong các catalog gần đây (MỚI NHẤT TRƯỚC, mỗi logo một dòng), lấy những catalog cùng đợt với catalog gần nhất, kể cả nó. Một
 * lệnh "catalog từ ảnh chụp" lên mỗi logo một catalog, mỗi catalog đánh số mẫu riêng: kết quả có từ hai phần tử thì "số 3" không
 * biết là của logo nào và phải hỏi lại.
 */
export function catalogBatch<T extends { task: { createdAt: Date } }>(recent: readonly T[]): T[] {
  if (recent.length === 0) return [];
  const newest = recent[0].task.createdAt.getTime();
  return recent.filter((c) => newest - c.task.createdAt.getTime() <= CATALOG_BATCH_MS);
}
