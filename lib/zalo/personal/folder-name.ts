import { fold } from "../text";

/**
 * Tên THƯ MỤC KHÁCH của một nhóm Zalo (D171): thư mục là một khách hàng mang đúng tên nhóm. Phần thuần, có test.
 */

/** Tên khách dài tối đa (bằng độ dài tên hội thoại nên tên nhóm nào cũng vừa). */
export const FOLDER_NAME_MAX = 150;

/**
 * Tên tạm hệ thống tự đặt khi chưa tra được tên thật của nhóm ("Nhóm 123456" ở ingest.ts, "Nhóm mới ..." ở bot): không đủ
 * tốt để làm tên thư mục, đợi lần tra sau có tên thật.
 */
export function isPlaceholderGroupName(name: string | null | undefined): boolean {
  const t = (name ?? "").replace(/\s+/g, " ").trim();
  if (!t) return true;
  return /^nhóm \d{4,}$/i.test(t) || /^nhóm mới/i.test(t);
}

/** Tên thư mục từ tên nhóm: gọn khoảng trắng, cắt độ dài; null nếu chưa có tên thật. */
export function folderNameOf(groupName: string | null | undefined): string | null {
  if (isPlaceholderGroupName(groupName)) return null;
  const t = (groupName ?? "").replace(/\s+/g, " ").trim().slice(0, FOLDER_NAME_MAX).trim();
  return t || null;
}

/** Hai tên có là một không (không phân biệt hoa thường, dấu, khoảng trắng thừa). */
export function sameFolderName(a: string, b: string): boolean {
  const key = (s: string) => fold(s).replace(/\s+/g, " ").trim();
  return key(a) === key(b);
}
