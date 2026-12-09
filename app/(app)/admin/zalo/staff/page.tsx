import { redirect } from "next/navigation";

/** Trang cũ: nhân viên và quyền đã chuyển về Kết nối > Zalo (docs/DECISIONS.md D150). */
export default function ZaloOldRedirect() {
  redirect("/admin/connections/zalo/people");
}
