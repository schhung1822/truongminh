import { redirect } from "next/navigation";

/** Trang cũ: cài đặt trợ lý AI đã chuyển về Kết nối > Zalo > Cài đặt chung (docs/DECISIONS.md D150). */
export default function ZaloOldRedirect() {
  redirect("/admin/connections/zalo/settings?muc=tro-ly");
}
