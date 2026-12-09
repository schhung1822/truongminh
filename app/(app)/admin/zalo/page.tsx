import { redirect } from "next/navigation";

/** Trang cũ: Cài đặt Zalo đã gộp vào Hệ thống > Kết nối > Zalo (docs/DECISIONS.md D150). */
export default function ZaloOldRedirect() {
  redirect("/admin/connections/zalo/settings");
}
