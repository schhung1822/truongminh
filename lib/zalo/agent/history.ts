import "server-only";
import { db } from "@/lib/db";
import { readSessionMode, type SessionMode } from "@/lib/jobs/session-mode";
import type { MaterialSignal } from "./plan";

/**
 * Lịch sử của một khách hàng mà trợ lý Zalo dùng để biết "khách từng ưng mẫu nào" (D129): các logo, các phiên ảnh gần đây,
 * chất liệu khách đã chọn làm thiết kế hoặc đã nhận/chốt báo giá, các mẫu Pinterest đã bấm thích, và thư mục Yêu thích của khách (D190).
 * Không trả về giá tiền hay nội dung báo giá: trợ lý có thể đang nói trong nhóm có khách.
 */

export type CustomerHistory = {
  customer: { id: string; name: string };
  /** mới nhất trước; logo gốc của thương hiệu (D211) luôn có mặt, `originalOfBrand` là tên thương hiệu của nó */
  logos: { id: string; brandName: string; originalOfBrand: string | null; note: string | null; createdAt: Date }[];
  /** `mode`: phiên "logo theo mẫu tham chiếu" hoặc "gắn logo lên sản phẩm" (D146); null = catalog hoặc thiết kế thường */
  sessions: { id: string; type: "CATALOG" | "DESIGN"; mode: SessionMode["kind"] | null; logoId: string; createdAt: Date; productType: string | null; images: number; materialCodes: string[] }[];
  signals: MaterialSignal[];
  /** mẫu Pinterest đã thích, của logo đang làm trước rồi tới các logo khác, mới nhất trước */
  favoritePins: { id: string; title: string; boardName: string; logoId: string }[];
  /** loại sản phẩm của lượt thiết kế gần nhất, ưu tiên đúng logo đang làm (để khỏi hỏi lại) */
  lastProductType: string | null;
  /** thư mục Yêu thích của khách (D190), mới nhất trước: các kiểu cách điệu, chất liệu và ảnh thiết kế khách đã ưng */
  favorites: CustomerFavorites;
};

export type CustomerFavorites = {
  total: number;
  /** từng mẫu cách điệu khách ưng: tên kiểu, ý tưởng, thương hiệu và mã chất liệu của mẫu */
  styles: { name: string; desc: string | null; brandName: string | null; materialCode: string | null }[];
  materials: { code: string; name: string }[];
  designs: { title: string; detail: string | null; brandName: string | null; materialCode: string | null }[];
};

const MAX_FAVORITES_READ = 200;
const MAX_FAVORITES_LISTED = 12;

/** Thư mục Yêu thích của khách: phần chữ để kể lại, và mỗi chất liệu có mặt trong đó một dấu vết "khách ưng". */
async function loadFavorites(customerId: string, focusLogoId?: string | null): Promise<{ favorites: CustomerFavorites; signals: MaterialSignal[] }> {
  const rows = await db.customerFavorite.findMany({
    where: { customerId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_FAVORITES_READ,
    select: {
      kind: true,
      panel: true,
      title: true,
      detail: true,
      logoId: true,
      createdAt: true,
      material: { select: { id: true, code: true, name: true, isActive: true, referencePath: true } },
      logo: { select: { brand: { select: { name: true } } } },
    },
  });
  const favorites: CustomerFavorites = { total: rows.length, styles: [], materials: [], designs: [] };
  const signals = new Map<string, MaterialSignal>();
  for (const r of rows) {
    const brandName = r.logo?.brand.name ?? null;
    const materialCode = r.material?.code ?? null;
    if (r.kind === "MATERIAL") {
      if (r.material && favorites.materials.length < MAX_FAVORITES_LISTED) favorites.materials.push({ code: r.material.code, name: r.material.name });
    } else if (r.kind === "STYLIZE") {
      // cả tấm ảnh cách điệu không nói lên kiểu nào: chỉ tính vào tổng
      if (r.panel != null && favorites.styles.length < MAX_FAVORITES_LISTED) favorites.styles.push({ name: r.title, desc: r.detail, brandName, materialCode });
    } else if (favorites.designs.length < MAX_FAVORITES_LISTED) {
      favorites.designs.push({ title: r.title, detail: r.detail, brandName, materialCode });
    }
    // khách ưng ba mẫu cách điệu trên cùng một chất liệu vẫn chỉ là MỘT dấu vết cho chất liệu đó (không cộng dồn theo số mẫu)
    if (r.material) {
      const sameLogo = !!focusLogoId && r.logoId === focusLogoId;
      const cur = signals.get(r.material.id);
      if (!cur) signals.set(r.material.id, { materialId: r.material.id, code: r.material.code, name: r.material.name, usable: r.material.isActive && !!r.material.referencePath, source: "favorite", sameLogo, at: r.createdAt.getTime() });
      else if (sameLogo) cur.sameLogo = true;
    }
  }
  return { favorites, signals: [...signals.values()] };
}

export async function loadCustomerHistory(customerId: string, focusLogoId?: string | null): Promise<CustomerHistory | null> {
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } });
  if (!customer) return null;
  const logoSelect = { id: true, note: true, createdAt: true, originalOfBrand: true, brand: { select: { name: true } } } as const;
  const [newestLogos, originalLogos] = await Promise.all([
    db.logo.findMany({ where: { brand: { customerId } }, orderBy: { createdAt: "desc" }, take: 60, select: logoSelect }),
    db.logo.findMany({ where: { brand: { customerId }, originalOfBrand: { not: null } }, select: logoSelect }),
  ]);
  const logos = [...newestLogos, ...originalLogos.filter((o) => !newestLogos.some((l) => l.id === o.id))];
  const logoIds = logos.map((l) => l.id);
  const liked = await loadFavorites(customerId, focusLogoId);
  if (logoIds.length === 0) return { customer, logos: [], sessions: [], signals: liked.signals, favoritePins: [], lastProductType: null, favorites: liked.favorites };

  const material = { select: { id: true, code: true, name: true, isActive: true, referencePath: true } } as const;
  const [sessions, selected, quotes, favorites] = await Promise.all([
    db.consultSession.findMany({
      where: { logoId: { in: logoIds } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        type: true,
        logoId: true,
        createdAt: true,
        productType: true,
        aiAnalysis: true,
        selectedMaterials: { select: { material: { select: { code: true } } }, take: 12 },
        _count: { select: { images: { where: { status: "SUCCESS", retries: { none: {} } } } } },
      },
    }),
    db.sessionSelectedMaterial.findMany({
      where: { session: { logoId: { in: logoIds }, type: "DESIGN" } },
      take: 600,
      select: { material, session: { select: { logoId: true, createdAt: true } } },
    }),
    db.quote.findMany({ where: { logoId: { in: logoIds }, status: { in: ["SENT", "WON"] } }, take: 200, select: { status: true, logoId: true, createdAt: true, material } }),
    db.logoFavoritePin.findMany({
      where: { logoId: { in: logoIds } },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { logoId: true, pin: { select: { id: true, title: true, altText: true, board: { select: { name: true } } } } },
    }),
  ]);

  // Loại sản phẩm để khỏi hỏi lại: lượt thiết kế gần nhất của ĐÚNG logo đang làm, chưa có thì của logo khác cùng khách
  // (khách làm móc khóa cho thương hiệu này không có nghĩa là thương hiệu kia cũng làm móc khóa).
  // Lượt "gắn logo lên sản phẩm" (D146) cũng là phiên DESIGN có ghi tên sản phẩm, nhưng đó là tên sản phẩm của khách ("áo khoác
  // gió") chứ không phải loại hàng xưởng làm ("móc khóa"): bỏ qua, lấy lượt thiết kế thường gần nhất.
  const designWithProduct = async (logoFilter: string | { in: string[] }) =>
    (
      await db.consultSession.findMany({
        where: { logoId: logoFilter, type: "DESIGN", productType: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { productType: true, aiAnalysis: true },
      })
    ).find((s) => !readSessionMode(s.aiAnalysis)) ?? null;
  const lastDesign = (focusLogoId ? await designWithProduct(focusLogoId) : null) ?? (await designWithProduct({ in: logoIds }));

  const usable = (m: { isActive: boolean; referencePath: string | null }) => m.isActive && !!m.referencePath;
  const signals: MaterialSignal[] = [
    ...selected.map((s) => ({ materialId: s.material.id, code: s.material.code, name: s.material.name, usable: usable(s.material), source: "design" as const, sameLogo: s.session.logoId === focusLogoId, at: s.session.createdAt.getTime() })),
    ...quotes.map((q) => ({ materialId: q.material.id, code: q.material.code, name: q.material.name, usable: usable(q.material), source: q.status === "WON" ? ("quote_won" as const) : ("quote_sent" as const), sameLogo: q.logoId === focusLogoId, at: q.createdAt.getTime() })),
    ...liked.signals,
  ];

  const seenPins = new Set<string>();
  const favoritePins = [...favorites.filter((f) => f.logoId === focusLogoId), ...favorites.filter((f) => f.logoId !== focusLogoId)]
    .filter((f) => (seenPins.has(f.pin.id) ? false : (seenPins.add(f.pin.id), true)))
    .map((f) => ({ id: f.pin.id, title: f.pin.title || f.pin.altText || "Mẫu Pinterest", boardName: f.pin.board.name, logoId: f.logoId }));

  return {
    customer,
    logos: logos.map((l) => ({ id: l.id, brandName: l.brand.name, originalOfBrand: l.originalOfBrand, note: l.note, createdAt: l.createdAt })),
    sessions: sessions.map((s) => ({
      id: s.id,
      type: s.type,
      mode: readSessionMode(s.aiAnalysis)?.kind ?? null,
      logoId: s.logoId,
      createdAt: s.createdAt,
      productType: s.productType,
      images: s._count.images,
      materialCodes: s.selectedMaterials.map((m) => m.material.code),
    })),
    signals,
    favoritePins,
    lastProductType: lastDesign?.productType ?? null,
    favorites: liked.favorites,
  };
}
