import "server-only";
import type { StaticImageData } from "next/image";

/**
 * Ảnh minh họa của hai trang hướng dẫn công khai (/huong-dan/quan-tri, /huong-dan/sale).
 *
 * Cách bổ sung ảnh: bỏ file (png, jpg, jpeg, webp) vào thư mục public/huong-dan/anh/ với đúng TÊN mà ô ảnh trên trang ghi.
 * Không phải sửa mã: khi chạy dev trang nhận ngay, trên máy chủ thì có sau lần build kế tiếp. Ô nào chưa có file: khi chạy
 * dev hiện khung ghi tên file cần bổ sung, trên bản đã build thì ẩn hẳn để người đọc không thấy khung trống.
 *
 * MỌI FILE TRONG THƯ MỤC NÀY ĐỀU CÔNG KHAI (ai có link cũng tải được, không cần đăng nhập). Trước khi bỏ ảnh vào phải che
 * token của bot, mã ghép nối, email đăng nhập. Ảnh gốc chưa che để ở backups/ (thư mục đó không lên git).
 *
 * Vì sao dùng require.context thay vì đọc file lúc dựng trang: (1) trình đóng gói tự biết rộng x cao của từng ảnh nên trang
 * không giật khi ảnh tải xong, và ảnh được phục vụ ở /_next/static/media với tên có mã băm (lưu đệm lâu được); (2) đọc file
 * bằng fs lúc dựng trang làm bản dev báo "unstable value Date.now() while prerendering": lớp theo dõi file của Next
 * (watchpack, graceful-fs) vá fs.closeSync và gọi Date.now() trong đó (gặp ngày 04/12/2026).
 */
type ImageContext = { keys(): string[]; (id: string): { default: StaticImageData } };

const context = (require as unknown as { context(dir: string, deep: boolean, filter: RegExp): ImageContext }).context("../../public/huong-dan/anh", false, /\.(png|jpe?g|webp)$/);

export type GuideImage = { src: string; width: number; height: number };

/** Đường dẫn (tính từ gốc dự án) nơi đặt ảnh, để ghi trong khung chờ ảnh. */
export const GUIDE_IMAGE_FOLDER = "public/huong-dan/anh";

/** Ảnh có tên `name` (không kèm đuôi) trong thư mục ảnh hướng dẫn, hoặc null nếu chưa có. */
export function findGuideImage(name: string): GuideImage | null {
  const key = context.keys().find((k) => k.replace(/^\.\//, "").replace(/\.[a-z]+$/i, "") === name);
  if (!key) return null;
  const image = context(key).default;
  return { src: image.src, width: image.width, height: image.height };
}
