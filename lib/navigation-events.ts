/**
 * Tên sự kiện phát trên `window` ngay lúc bắt đầu một lượt chuyển trang trong ứng dụng. Nơi phát: instrumentation-client.ts
 * (Next gọi mỗi lần chuyển trang). Nơi nghe: components/navigation-progress.tsx (thanh báo đang chuyển trang).
 */
export const NAVIGATION_START_EVENT = "app:navigation-start";
