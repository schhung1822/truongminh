import { requireUser } from "@/lib/auth/dal";
import { canManageFb } from "@/lib/fb/access";
import { FB_LEAD_ENABLED } from "@/lib/fb/feature";
import { ConnectionsTabs } from "./connections-tabs";

/**
 * Khu Hệ thống > Kết nối: mọi kết nối của hệ thống với dịch vụ bên ngoài nằm ở một chỗ (docs/DECISIONS.md D116).
 * Quản trị viên thấy tất cả. Mọi vai trò vào được mục Zalo để tự thêm và quản lý bot của mình (D150); Marketing có thêm mục
 * Extension Facebook cho nick và mã kết nối của mình. Từng trang con tự kiểm tra quyền lại, khung này chỉ lọc thanh chọn mục.
 */
export default async function ConnectionsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  const fb = FB_LEAD_ENABLED && canManageFb(user.role);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Kết nối</h1>
        <p className="max-w-3xl text-muted-foreground">
          {isAdmin
            ? FB_LEAD_ENABLED
              ? "Nơi quản lý mọi kết nối của hệ thống với dịch vụ bên ngoài: extension Chrome quét Facebook, Pinterest, kie.ai, Claude (Anthropic) và Zalo."
              : "Nơi quản lý mọi kết nối của hệ thống với dịch vụ bên ngoài: Pinterest, kie.ai, Claude (Anthropic) và Zalo."
            : fb
              ? "Bot Zalo của bạn, nick Facebook và mã kết nối extension của bạn."
              : "Bot Zalo của bạn: tự thêm bot, ghép nối và quản lý các nhóm bot đang ở."}
        </p>
      </div>
      <ConnectionsTabs isAdmin={isAdmin} fb={fb} />
      {children}
    </div>
  );
}
