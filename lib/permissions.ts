import type { SessionUser } from "@/lib/auth/dal";

/**
 * Quy tắc: ai cũng XEM được dữ liệu của người khác. Thêm vào thư mục khách hàng (thương hiệu, logo) và tạo ảnh/thiết kế
 * thì mọi tài khoản đăng nhập đều làm được, kể cả trong thư mục do người khác tạo; chỉ sửa/tạo lại phiên và ảnh thì
 * vẫn của người tạo hoặc ADMIN (xem canEditOwned).
 */
export function canEditCustomer(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  user: Pick<SessionUser, "id" | "role">,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  customer: { ownerId: string; createdById: string },
): boolean {
  return true;
}

/** Sửa phiên/ảnh: chỉ người tạo hoặc admin. */
export function canEditOwned(user: Pick<SessionUser, "id" | "role">, createdById: string): boolean {
  return user.role === "ADMIN" || createdById === user.id;
}
