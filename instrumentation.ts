/**
 * Chạy một lần khi máy chủ Next khởi động: tự kết nối lại các tài khoản Zalo cá nhân đã đăng nhập (bằng cookie đã lưu),
 * để tin khách nhắn vào các số đó được nhận ngay cả khi chưa ai mở trang web. Cũng bật các việc chạy nền khác của tiến trình.
 * Không chờ kết nối xong (register phải trả về nhanh thì máy chủ mới nhận yêu cầu).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // File .env sai thì MỌI trang và mọi thao tác đều báo lỗi hệ thống mà không nói vì sao: ghi lý do thật rõ vào nhật ký máy
  // chủ ngay lúc khởi động (xem bằng `pm2 logs truongminh`), và khỏi bật các việc chạy nền vốn cũng sẽ hỏng theo (D148).
  try {
    (await import("@/lib/env")).getEnv();
  } catch (e) {
    console.error(`\n========== FILE .env CHƯA ĐÚNG: WEB SẼ BÁO LỖI Ở MỌI TRANG CHO TỚI KHI SỬA ==========\n${e instanceof Error ? e.message : String(e)}\nSửa file .env rồi khởi động lại web (pm2 restart truongminh).\n==========\n`);
    return;
  }
  const { startAllPersonalAccounts } = await import("@/lib/zalo/personal/manager");
  void startAllPersonalAccounts();
  // nhặt lại các việc nhân viên đã giao cho bot trong nhóm Zalo mà máy chủ chưa kịp gửi kết quả
  const { resumeBotTasks } = await import("@/lib/zalo/agent/tasks");
  void resumeBotTasks();
  // vòng theo dõi pin mới trên Pinterest để bot gửi vào nhóm Zalo (chỉ gọi Pinterest khi có board đang được theo dõi)
  const { startPinFeedWatcher } = await import("@/lib/pinterest/zalo-feed");
  startPinFeedWatcher();
  // cảnh báo cho quản lý qua Zalo (D187): token kie.ai thấp, Zalo cá nhân mất kết nối, kie.ai lỗi nhiều, máy chủ có vấn đề. Mặc định tắt.
  const { startAlertWatcher } = await import("@/lib/zalo/alerts/watcher");
  startAlertWatcher();
  // mỗi giờ ghi một mẫu dung lượng ổ đĩa và CSDL để thẻ Máy chủ (Hệ thống > Cấu hình) thấy được xu hướng tăng (D198)
  const { startCapacitySampler } = await import("@/lib/system/capacity-log");
  startCapacitySampler();
  // trí nhớ dài hạn của trợ lý (D214): cứ 10 phút đọc tin mới của các nhóm Zalo cá nhân đã bật trợ lý rồi ghi nhớ
  const { startMemoryLearner } = await import("@/lib/zalo/agent/memory-run");
  startMemoryLearner();
}
