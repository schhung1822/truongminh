/**
 * Board Pinterest nào được dùng cho việc gì, do quản trị viên bật/tắt ở Hệ thống > Kết nối > Pinterest. Dùng làm điều kiện
 * `where` của Prisma trên PinterestBoard (hoặc `board: ...` khi lọc PinterestPin). Board bị ẩn thì không dùng cho việc gì.
 */

/** Board hiện trong thư viện Mẫu Pinterest. */
export const VISIBLE_BOARD = { isHidden: false } as const;

/** Board được chọn làm ảnh phong cách / mẫu khi tạo ảnh thiết kế. */
export const DESIGN_BOARD = { isHidden: false, useForDesign: true } as const;

/** Board được AI lấy ảnh đính kèm khi lên kịch bản chăm sóc nhóm Zalo. */
export const CARE_BOARD = { isHidden: false, useForCare: true } as const;
