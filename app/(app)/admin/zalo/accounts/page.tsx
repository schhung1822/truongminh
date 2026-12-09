import { redirect } from "next/navigation";

/** Trang cũ: tài khoản Zalo cá nhân đã chuyển về Kết nối > Zalo (docs/DECISIONS.md D150). */
export default function ZaloOldRedirect() {
  redirect("/admin/connections/zalo/accounts");
}
