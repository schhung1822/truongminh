/**
 * Công tắc tạm đóng cả module Lead Facebook. Đang false: ẩn nhóm "Lead Facebook" trên menu, không hỏi số lead mới,
 * các trang /fb/* và /api/fb/* không mở được, ẩn mục Extension Facebook ở Hệ thống > Kết nối, và extension Chrome
 * bị từ chối khi gọi /api/ext/* (không quét, không gửi comment về). Dữ liệu cũ trong CSDL giữ nguyên.
 * Mở lại: đổi thành true rồi build, nạp lại máy chủ.
 *
 * File này không có "server-only" vì menu (component phía trình duyệt) cũng đọc nó.
 */
export const FB_LEAD_ENABLED = false;
