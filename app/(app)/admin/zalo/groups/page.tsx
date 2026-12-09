import { redirect } from "next/navigation";

/** Trang cũ: danh sách nhóm đã chuyển về Kết nối > Zalo > Nhóm (docs/DECISIONS.md D150). */
export default function ZaloOldRedirect() {
  redirect("/admin/connections/zalo/groups");
}
