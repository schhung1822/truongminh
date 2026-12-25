"use server";

import { z } from "zod";
import type { OriginalLogoOption } from "@/app/(app)/sessions/new/actions";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { clearOriginalLogo, listOriginalLogos, setOriginalLogo } from "@/lib/logos/original";
import { canEditCustomer } from "@/lib/permissions";
import { fileUrl } from "@/lib/storage";

/**
 * LOGO GỐC của thương hiệu trên web (docs/DECISIONS.md D211): xem thư mục "Logo gốc" của một khách, đánh dấu và bỏ đánh dấu.
 * Quyền đánh dấu như quyền tải logo vào thư mục khách (canEditCustomer). Trợ lý Zalo làm cùng việc này qua lệnh dat_logo_goc,
 * cùng gọi lib/logos/original.ts.
 */

const idSchema = z.string().trim().min(1).max(191);

export async function listOriginalLogosAction(customerId: string): Promise<{ error?: string; originals?: OriginalLogoOption[] }> {
  await requireUser();
  const id = idSchema.safeParse(customerId);
  if (!id.success) return { error: "Không tìm thấy khách hàng." };
  const rows = await listOriginalLogos(id.data);
  return {
    originals: rows.map((l) => ({
      id: l.id,
      url: fileUrl(l.normalizedPath)!,
      width: l.width,
      height: l.height,
      note: l.note,
      isBadge: l.isBadge,
      originalOfBrand: l.originalOfBrand,
      brandId: l.brandId,
      brandName: l.brandName,
    })),
  };
}

/** Logo này có sửa được không (người phụ trách khách hoặc quản trị viên); trả câu báo lỗi, hoặc null nếu được. */
async function cannotEdit(logoId: string): Promise<string | null> {
  const user = await requireUser();
  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { brand: { select: { customer: { select: { ownerId: true, createdById: true } } } } } });
  if (!logo) return "Không tìm thấy logo.";
  return canEditCustomer(user, logo.brand.customer) ? null : "Khách hàng này do người khác phụ trách, bạn không sửa logo được.";
}

/** Đánh dấu logo gốc của thương hiệu `name` (bỏ trống = gợi ý theo tên thư mục). `replaced` = tên thư mục của logo gốc cũ vừa bị thay. */
export async function setOriginalLogoAction(logoId: string, name: string): Promise<{ error?: string; name?: string; replaced?: string | null }> {
  const id = idSchema.safeParse(logoId);
  if (!id.success) return { error: "Không tìm thấy logo." };
  const denied = await cannotEdit(id.data);
  if (denied) return { error: denied };
  const set = await setOriginalLogo(id.data, typeof name === "string" ? name : "");
  return set.ok ? { name: set.name, replaced: set.replaced } : { error: set.error };
}

export async function clearOriginalLogoAction(logoId: string): Promise<{ error?: string }> {
  const id = idSchema.safeParse(logoId);
  if (!id.success) return { error: "Không tìm thấy logo." };
  const denied = await cannotEdit(id.data);
  if (denied) return { error: denied };
  await clearOriginalLogo(id.data);
  return {};
}
