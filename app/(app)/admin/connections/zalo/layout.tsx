import { requireUser } from "@/lib/auth/dal";
import { ZaloSubTabs } from "./zalo-subtabs";

/** Khung chung của Kết nối > Zalo: thanh mục con (quản lý) và đường dẫn tới trang hướng dẫn. Từng trang con tự kiểm quyền. */
export default async function ZaloConnectionLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="flex flex-col gap-6">
      <ZaloSubTabs isAdmin={user.role === "ADMIN"} />
      {children}
    </div>
  );
}
