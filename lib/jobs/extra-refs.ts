import "server-only";
import { getProvider } from "@/lib/providers";
import { getPublicUrl, getStorage, usesPublicStorage } from "@/lib/storage";
import { contentTypeOf, isPublicKey } from "@/lib/storage/keys";
import { StorageNotFoundError } from "@/lib/storage/types";
import { once, shared } from "./throttle";

/**
 * Ảnh đầu vào của một lượt "logo theo mẫu" / "gắn logo lên sản phẩm" (D146) không còn dùng được: ảnh mẫu hay ảnh sản phẩm
 * người dùng tải lên đã mất khỏi kho, hoặc ảnh logo nguồn không còn. Thử lại không tự hết, nên không tự thử lại.
 * Câu lỗi phải có một trong các cụm mà lib/stats/failure-causes.ts nhận ra (nguyên nhân "input_image").
 */
export class InputImageError extends Error {}

/**
 * Địa chỉ để nhà cung cấp AI đọc một ảnh đang nằm trong kho của hệ thống (ảnh mẫu tham chiếu, ảnh sản phẩm tải lên, ảnh
 * gốc AI của một logo đã tạo). Kho công khai (R2): đưa thẳng địa chỉ công khai sau khi kiểm tra file còn đó. Kho không
 * công khai: tải lên kho của nhà cung cấp mỗi lần cần (các ảnh này chỉ dùng cho vài ảnh của một lượt nên không lưu đệm).
 * `what` là tên gọi của ảnh trong câu báo lỗi, ví dụ "Ảnh mẫu tham chiếu".
 */
export async function ensureStoredImageUrl(key: string, what: string): Promise<string> {
  const gone = () => new InputImageError(`${what} của lượt này không tìm thấy trong kho. Hãy tạo lượt mới và tải ảnh lên lại.`);
  const storage = getStorage();
  if (usesPublicStorage() && isPublicKey(key)) {
    if (!(await storage.exists(key))) throw gone();
    return getPublicUrl(key);
  }
  // nhiều ảnh cùng lượt cần chung một ảnh đầu vào: chỉ upload một lần, số upload cùng lúc toàn hệ thống cũng bị giới hạn
  return once(`stored:${key}`, () =>
    shared().uploadLimit(async () => {
      let buffer: Buffer;
      try {
        buffer = await storage.get(key);
      } catch (e) {
        if (e instanceof StorageNotFoundError) throw gone();
        throw e;
      }
      const up = await getProvider().uploadReference({ buffer, fileName: key.slice(key.lastIndexOf("/") + 1), contentType: contentTypeOf(key) });
      return up.url;
    }),
  );
}
