import { NAVIGATION_START_EVENT } from "@/lib/navigation-events";

/**
 * Next gọi hàm này ngay lúc BẮT ĐẦU một lượt chuyển trang trong ứng dụng: bấm link, router.push/replace, tìm kiếm bằng
 * <Form>, nút lùi/tiến của trình duyệt. Ta chỉ báo tin cho thanh "đang chuyển trang" (components/navigation-progress.tsx).
 *
 * Phải phát sự kiện ĐỒNG BỘ ngay trong hàm này: Next gọi nó bên trong lượt chuyển tiếp (transition) của React cho lần
 * chuyển trang đó, và thanh báo dựa vào chính lượt ấy để tự tắt khi trang mới hiện ra. Đừng bọc trong setTimeout hay await.
 */
export function onRouterTransitionStart() {
  window.dispatchEvent(new Event(NAVIGATION_START_EVENT));
}
