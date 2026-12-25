import "server-only";
import { db } from "@/lib/db";
import { ensureGroupFolder } from "../personal/folder";
import { loadCustomerHistory } from "./history";
import type { FolderInfo } from "./folder-text";
import { rankMaterials } from "./plan";
import { refFor } from "./protocol";
import type { Thread } from "./thread";

/**
 * Nạp THƯ MỤC KHÁCH của nhóm cho một lượt lệnh (D171): bảo đảm nhóm có thư mục (nhóm bật từ trước khi có tính năng này, hoặc lúc bật chưa
 * có tên thật, thì lập ở lệnh đầu tiên, người phụ trách là người ra lệnh), rồi gom hồ sơ cho AI đọc. Mỗi logo được cấp mã L… trong
 * mạch hội thoại để AI gọi lệnh theo mã. Lỗi CSDL thì trả null: lệnh vẫn chạy như nhóm chưa có thư mục, không chặn việc của người dùng.
 */

export type LoadedFolder = { customerId: string; name: string; info: FolderInfo };

export async function loadGroupFolder(input: {
  /** hội thoại của nhóm (zalo_contacts) */
  chat: { id: string; customerId: string | null; learnedInsight: string | null };
  actor: { id: string };
  thread: Thread;
}): Promise<LoadedFolder | null> {
  try {
    let customerId = input.chat.customerId;
    if (!customerId || !(await db.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) {
      customerId = (await ensureGroupFolder(input.chat.id, input.actor))?.customerId ?? null;
    }
    if (!customerId) return null;

    const logoSelect = { id: true, note: true, createdAt: true, originalOfBrand: true, _count: { select: { sessions: true } }, sessions: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } } as const;
    const [customer, newest, originals, history] = await Promise.all([
      db.customer.findUnique({ where: { id: customerId }, select: { name: true, note: true } }),
      db.brand.findMany({
        where: { customerId },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, name: true, logos: { orderBy: { createdAt: "desc" }, take: 4, select: logoSelect } },
      }),
      // logo gốc của thương hiệu (D211) luôn có trong hồ sơ, kể cả khi đã cũ hơn phần được liệt kê
      db.logo.findMany({ where: { brand: { customerId }, originalOfBrand: { not: null } }, orderBy: { createdAt: "desc" }, take: 12, select: { ...logoSelect, brand: { select: { id: true, name: true } } } }),
      loadCustomerHistory(customerId),
    ]);
    if (!customer) return null;

    const brands = newest.map((b) => ({ id: b.id, name: b.name, logos: [...b.logos] }));
    for (const { brand, ...logo } of originals) {
      const has = brands.find((b) => b.id === brand.id);
      if (!has) brands.push({ id: brand.id, name: brand.name, logos: [logo] });
      else if (!has.logos.some((l) => l.id === logo.id)) has.logos.push(logo);
    }

    const ranked = history ? rankMaterials(history.signals) : [];
    const info: FolderInfo = {
      name: customer.name,
      note: customer.note,
      brands: brands
        .filter((b) => b.logos.length > 0)
        .map((b) => ({
          name: b.name,
          logos: b.logos.map((l) => ({ code: refFor(input.thread.state, "L", l.id, l.originalOfBrand ? `logo gốc ${l.originalOfBrand}` : `logo ${b.name}`), sessions: l._count.sessions, lastAt: l.sessions[0]?.createdAt ?? null, note: l.note, original: l.originalOfBrand })),
        })),
      materials: ranked.slice(0, 4).map((m) => ({ code: m.code, name: m.name })),
      likedPins: history?.favoritePins.length ?? 0,
      sessions: history?.sessions.length ?? 0,
      lastSessionAt: history?.sessions[0]?.createdAt ?? null,
      lastProduct: history?.lastProductType ?? null,
      insight: input.chat.learnedInsight,
      favorites: history && history.favorites.total > 0 ? { total: history.favorites.total, styles: history.favorites.styles.map((s) => s.name), materials: history.favorites.materials.length, designs: history.favorites.designs.length } : null,
    };
    return { customerId, name: customer.name, info };
  } catch (e) {
    console.error("Zalo agent: không nạp được thư mục khách của nhóm:", e instanceof Error ? e.message : e);
    return null;
  }
}
