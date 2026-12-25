import "server-only";
import { db } from "@/lib/db";
import { originalKey, suggestOriginalName, type NamedLogo } from "./original-name";

/**
 * Đánh dấu / bỏ đánh dấu LOGO GỐC của thương hiệu (docs/DECISIONS.md D211), dùng chung cho web và trợ lý Zalo. Không kiểm quyền:
 * nơi gọi kiểm (canEditCustomer, như khi tải logo).
 */

export const ORIGINAL_NAME_MAX = 150;

/** Một logo gốc của khách, đủ để hiện và để chọn. */
export type OriginalLogoRow = NamedLogo & {
  originalOfBrand: string;
  brandId: string;
  normalizedPath: string;
  width: number;
  height: number;
  note: string | null;
  isBadge: boolean;
  createdAt: Date;
};

/** Các logo gốc của một khách, xếp theo tên thương hiệu. */
export async function listOriginalLogos(customerId: string): Promise<OriginalLogoRow[]> {
  const rows = await db.logo.findMany({
    where: { originalOfBrand: { not: null }, brand: { customerId } },
    orderBy: [{ originalOfBrand: "asc" }, { createdAt: "desc" }],
    select: { id: true, originalOfBrand: true, brandId: true, normalizedPath: true, width: true, height: true, note: true, isBadge: true, createdAt: true, brand: { select: { name: true } } },
  });
  return rows.map(({ brand, originalOfBrand, ...l }) => ({ ...l, originalOfBrand: originalOfBrand!, brandName: brand.name }));
}

export type SetOriginalResult =
  | { ok: true; name: string; brandName: string; customerName: string; /** logo gốc cũ cùng tên vừa được thay: tên thư mục của nó */ replaced: string | null; unchanged: boolean }
  | { ok: false; error: string };

/**
 * Đánh dấu `logoId` là logo gốc của thương hiệu `name` (bỏ trống = gợi ý từ tên thư mục thương hiệu của logo, xem
 * suggestOriginalName). Mỗi khách, mỗi tên thương hiệu chỉ một logo gốc: logo gốc cũ cùng tên được bỏ dấu trong cùng giao dịch.
 */
export async function setOriginalLogo(logoId: string, name?: string | null): Promise<SetOriginalResult> {
  const logo = await db.logo.findUnique({
    where: { id: logoId },
    select: { id: true, originalOfBrand: true, brand: { select: { name: true, customerId: true, customer: { select: { name: true } } } } },
  });
  if (!logo) return { ok: false, error: "Logo này không còn trong hệ thống." };
  const { customerId } = logo.brand;
  let family = name?.trim().replace(/\s+/g, " ").slice(0, ORIGINAL_NAME_MAX) ?? "";
  if (!originalKey(family)) {
    // đã là logo gốc thì giữ tên đang có, không thì gợi ý từ tên các thư mục thương hiệu của khách
    const siblings = await db.brand.findMany({ where: { customerId }, select: { name: true } });
    family = logo.originalOfBrand ?? suggestOriginalName(logo.brand.name, siblings.map((b) => b.name).filter((n) => n !== logo.brand.name));
  }
  const key = originalKey(family);
  if (!key) return { ok: false, error: "Tên thương hiệu trống." };
  const others = (await listOriginalLogos(customerId)).filter((o) => o.id !== logo.id && originalKey(o.originalOfBrand) === key);
  const unchanged = logo.originalOfBrand === family && others.length === 0;
  if (!unchanged) {
    await db.$transaction([
      ...(others.length > 0 ? [db.logo.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { originalOfBrand: null } })] : []),
      db.logo.update({ where: { id: logo.id }, data: { originalOfBrand: family } }),
    ]);
  }
  return { ok: true, name: family, brandName: logo.brand.name, customerName: logo.brand.customer.name, replaced: others[0]?.brandName ?? null, unchanged };
}

/** Bỏ đánh dấu logo gốc. Trả tên thương hiệu đã bỏ; null = logo này không phải logo gốc (hoặc không còn). */
export async function clearOriginalLogo(logoId: string): Promise<string | null> {
  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { originalOfBrand: true } });
  if (!logo?.originalOfBrand) return null;
  await db.logo.update({ where: { id: logoId }, data: { originalOfBrand: null } });
  return logo.originalOfBrand;
}
