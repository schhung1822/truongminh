"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { standaloneDesignLabel } from "@/lib/jobs/ai-state";
import { readSessionMode } from "@/lib/jobs/session-mode";
import { suggestOriginalName } from "@/lib/logos/original-name";
import { canEditCustomer } from "@/lib/permissions";
import { fileUrl } from "@/lib/storage";

export type CustomerOption = {
  id: string;
  name: string;
  phone: string | null;
  ownerName: string;
  editable: boolean;
  brandCount: number;
};
export type BrandOption = { id: string; name: string; logoCount: number };
export type LogoOption = {
  id: string;
  url: string;
  width: number;
  height: number;
  note: string | null;
  /** logo dạng huy hiệu/bảng (có nền + khung viền riêng): chất liệu khắc giữ nguyên hình bảng, xem docs/DECISIONS.md D113 */
  isBadge: boolean;
  /** LOGO GỐC của thương hiệu nào (D211); null = logo thường */
  originalOfBrand: string | null;
};
/** Một logo gốc trong thư mục "Logo gốc" của khách (D211), kèm thư mục thương hiệu đang chứa nó. */
export type OriginalLogoOption = LogoOption & { originalOfBrand: string; brandId: string; brandName: string };

const customerSchema = z.object({
  name: z.string().trim().min(1, "Vui lòng nhập tên khách hàng.").max(150),
  phone: z.string().trim().max(50).optional(),
  note: z.string().trim().max(2000).optional(),
});

export async function createCustomerAction(
  input: z.input<typeof customerSchema>,
): Promise<{ error?: string; customer?: CustomerOption }> {
  const user = await requireUser();
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const c = await db.customer.create({
    data: {
      name: parsed.data.name,
      phone: parsed.data.phone || null,
      note: parsed.data.note || null,
      ownerId: user.id,
      createdById: user.id,
    },
  });
  return { customer: { id: c.id, name: c.name, phone: c.phone, ownerName: user.name, editable: true, brandCount: 0 } };
}

/** Các thư mục thương hiệu của một khách, kèm số món trong thư mục Yêu thích (D190) và số logo gốc (D211) của khách đó. */
export async function listBrandsAction(customerId: string): Promise<{ error?: string; brands?: BrandOption[]; favoriteCount?: number; originalCount?: number }> {
  await requireUser();
  const [brands, favoriteCount, originalCount] = await Promise.all([
    db.brand.findMany({
      where: { customerId },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { logos: true } } },
    }),
    db.customerFavorite.count({ where: { customerId } }),
    db.logo.count({ where: { originalOfBrand: { not: null }, brand: { customerId } } }),
  ]);
  return { brands: brands.map((b) => ({ id: b.id, name: b.name, logoCount: b._count.logos })), favoriteCount, originalCount };
}

export async function createBrandAction(
  customerId: string,
  name: string,
): Promise<{ error?: string; brand?: BrandOption }> {
  const user = await requireUser();
  const parsed = z.string().trim().min(1, "Vui lòng nhập tên thương hiệu.").max(150).safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const customer = await db.customer.findUnique({ where: { id: customerId } });
  if (!customer) return { error: "Không tìm thấy khách hàng." };
  if (!canEditCustomer(user, customer)) {
    return { error: "Khách hàng này do người khác phụ trách, bạn không thêm thương hiệu được." };
  }
  const b = await db.brand.create({ data: { customerId, name: parsed.data, createdById: user.id } });
  return { brand: { id: b.id, name: b.name, logoCount: 0 } };
}

/**
 * Logo của một thư mục thương hiệu, logo gốc đứng đầu (D211). `originalName` = tên thương hiệu gợi ý khi đánh dấu logo gốc cho
 * một logo trong thư mục này (ví dụ thư mục "Gió Coffee khiên" cạnh "Gió Coffee chữ ký" → "Gió Coffee").
 */
export async function listLogosAction(brandId: string): Promise<{ error?: string; logos?: LogoOption[]; originalName?: string }> {
  await requireUser();
  const [logos, brand] = await Promise.all([
    db.logo.findMany({ where: { brandId }, orderBy: { createdAt: "desc" } }),
    db.brand.findUnique({ where: { id: brandId }, select: { name: true, customer: { select: { brands: { where: { id: { not: brandId } }, select: { name: true } } } } } }),
  ]);
  logos.sort((a, b) => Number(!!b.originalOfBrand) - Number(!!a.originalOfBrand));
  return {
    originalName: brand ? suggestOriginalName(brand.name, brand.customer.brands.map((b) => b.name).filter((n) => n !== brand.name)) : undefined,
    logos: logos.map((l) => ({
      id: l.id,
      url: fileUrl(l.normalizedPath)!,
      width: l.width,
      height: l.height,
      note: l.note,
      isBadge: l.isBadge,
      originalOfBrand: l.originalOfBrand,
    })),
  };
}

/**
 * Đánh dấu / bỏ đánh dấu "logo dạng huy hiệu/bảng" (D113). Quyền như tải logo: người phụ trách khách hàng hoặc admin.
 * Chỉ ảnh tạo SAU khi đổi mới theo giá trị mới; ảnh đã tạo giữ nguyên.
 */
export async function setLogoBadgeAction(logoId: string, isBadge: boolean): Promise<{ error?: string }> {
  const user = await requireUser();
  const logo = await db.logo.findUnique({ where: { id: logoId }, include: { brand: { include: { customer: true } } } });
  if (!logo) return { error: "Không tìm thấy logo." };
  if (!canEditCustomer(user, logo.brand.customer)) {
    return { error: "Khách hàng này do người khác phụ trách, bạn không sửa logo được." };
  }
  // người dùng chốt bằng tay: ghi mốc đã xét để AI không xét lại và đổi ngược (D191)
  await db.logo.update({ where: { id: logoId }, data: { isBadge: isBadge === true, badgeCheckedAt: new Date() } });
  return {};
}

export type LogoSessionOption = {
  id: string;
  createdAt: string;
  creatorName: string;
  done: number;
  failed: number;
  running: number;
  total: number;
  /** phiên thiết kế không có phiên cha (theo mẫu Pinterest D125, hoặc theo chất liệu chỉ định D129): loại sản phẩm; phiên ảnh chất liệu thì null */
  pinDesign: string | null;
  /** tên gọi của kiểu phiên thiết kế đó ("Thiết kế theo mẫu Pinterest"...); phiên ảnh chất liệu thì null */
  designLabel: string | null;
  /** phiên "logo theo mẫu tham chiếu" (D146): không có loại sản phẩm, hiện tên riêng ở danh sách phiên của logo */
  refLogo: boolean;
};

/** Phiên hiện ở danh sách: phiên ảnh chất liệu, và các phiên DESIGN không có phiên cha (thiết kế theo mẫu Pinterest, logo theo mẫu tham chiếu). */
const TOP_LEVEL_SESSION = { OR: [{ type: "CATALOG" as const }, { type: "DESIGN" as const, parentId: null }] };

/** Các phiên tư vấn đã tạo với một logo (mới nhất trước). */
export async function listLogoSessionsAction(logoId: string): Promise<{ sessions: LogoSessionOption[] }> {
  await requireUser();
  const sessions = await db.consultSession.findMany({
    where: { logoId, ...TOP_LEVEL_SESSION },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      createdBy: { select: { name: true } },
      images: { where: { retries: { none: {} } }, select: { status: true } },
    },
  });
  const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
  return {
    sessions: sessions.map((s) => {
      const done = s.images.filter((i) => i.status === "SUCCESS").length;
      const failed = s.images.filter((i) => i.status === "FAILED").length;
      return {
        id: s.id,
        createdAt: fmt.format(s.createdAt),
        creatorName: s.createdBy.name,
        done,
        failed,
        running: s.images.length - done - failed,
        total: s.images.length,
        pinDesign: s.type === "DESIGN" ? (s.productType ?? "Thiết kế") : null,
        designLabel: s.type === "DESIGN" ? standaloneDesignLabel(s.aiAnalysis) : null,
        refLogo: s.type === "DESIGN" && readSessionMode(s.aiAnalysis)?.kind === "refLogo",
      };
    }),
  };
}

export type LogoFavoritePinOption = { id: string; pinId: string; title: string | null; sourceImageUrl: string };

/** Pin Pinterest khách đã thích, lưu theo logo (xem docs/DECISIONS.md D98). */
export async function listLogoFavoritePinsAction(logoId: string): Promise<{ favorites: LogoFavoritePinOption[] }> {
  await requireUser();
  const favorites = await db.logoFavoritePin.findMany({
    where: { logoId },
    orderBy: { createdAt: "desc" },
    select: { id: true, pin: { select: { id: true, title: true, sourceImageUrl: true } } },
  });
  return { favorites: favorites.map((f) => ({ id: f.id, pinId: f.pin.id, title: f.pin.title, sourceImageUrl: f.pin.sourceImageUrl })) };
}

/** Bỏ lưu một pin thích của logo (nút "x" trong màn Khách hàng), không cần vào lại /pinterest. */
export async function removeLogoFavoritePinAction(favoriteId: string): Promise<{ error?: string }> {
  await requireUser();
  await db.logoFavoritePin.deleteMany({ where: { id: favoriteId } });
  return {};
}
