"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { materialFavKey } from "@/lib/favorites/keys";
import { itemOfImage, type FavoriteItem } from "@/lib/favorites/pick";
import { addFavorites, itemKeyOf, listFavorites, loadFavImage, removeFavorites, type FavoriteView } from "@/lib/favorites/store";

/**
 * Thư mục YÊU THÍCH của khách hàng trên web (docs/DECISIONS.md D190): xem, thả tim, bỏ tim. Mọi tài khoản đăng nhập đều làm
 * được, giống các thao tác khác trên thư mục khách. Trợ lý Zalo làm cùng việc này qua lệnh luu_yeu_thich, cùng gọi
 * lib/favorites/store.ts.
 */

const idSchema = z.string().trim().min(1).max(191);

export async function listFavoritesAction(customerId: string): Promise<{ error?: string; favorites?: FavoriteView[] }> {
  await requireUser();
  const id = idSchema.safeParse(customerId);
  if (!id.success) return { error: "Không tìm thấy khách hàng." };
  return { favorites: await listFavorites(id.data) };
}

const toggleSchema = z.union([
  // một ảnh thiết kế, cả tấm ảnh cách điệu, hoặc một mẫu (ô thứ `panel`, tính từ 0) của ảnh cách điệu
  z.object({ imageId: idSchema, panel: z.number().int().min(0).max(63).nullable().optional(), on: z.boolean() }),
  // một chất liệu trong phiên catalog: khách là khách của phiên đó; `number` là số in trên ảnh
  z.object({ sessionId: idSchema, materialId: idSchema, number: z.number().int().min(1).max(9999).nullable().optional(), on: z.boolean() }),
]);

export type ToggleFavoriteInput = z.input<typeof toggleSchema>;

/** Thả tim hoặc bỏ tim một món. Trả khóa của món để giao diện cập nhật đúng ô. */
export async function toggleFavoriteAction(input: ToggleFavoriteInput): Promise<{ error?: string; itemKey?: string; on?: boolean }> {
  const user = await requireUser();
  const parsed = toggleSchema.safeParse(input);
  if (!parsed.success) return { error: "Yêu cầu không hợp lệ." };
  const data = parsed.data;

  let customerId: string;
  let item: FavoriteItem;
  if ("imageId" in data) {
    const image = await loadFavImage(data.imageId);
    if (!image) return { error: "Ảnh này chưa xong hoặc đã được tạo lại. Vui lòng tải lại trang." };
    const found = itemOfImage(image, data.panel ?? null);
    if (!found) return { error: "Không tìm thấy mẫu này trên ảnh." };
    customerId = image.customerId;
    item = found;
  } else {
    const [session, material] = await Promise.all([
      db.consultSession.findUnique({ where: { id: data.sessionId }, select: { logo: { select: { brand: { select: { customerId: true } } } } } }),
      db.material.findUnique({ where: { id: data.materialId }, select: { id: true, code: true, name: true } }),
    ]);
    if (!session) return { error: "Không tìm thấy phiên ảnh này." };
    customerId = session.logo.brand.customerId;
    if (!material) {
      // chất liệu đã bị xóa khỏi danh mục: không thêm mới được, nhưng vẫn bỏ tim được
      if (data.on) return { error: "Chất liệu này đã bị xóa khỏi danh mục nên không thêm vào Yêu thích được." };
      await removeFavorites({ customerId, itemKeys: [materialFavKey(data.materialId)] });
      return { itemKey: materialFavKey(data.materialId), on: false };
    }
    item = { kind: "MATERIAL", material, number: data.number ?? null };
  }

  const itemKey = itemKeyOf(item);
  if (data.on) await addFavorites({ customerId, items: [item], userId: user.id, source: "WEB" });
  else await removeFavorites({ customerId, itemKeys: [itemKey] });
  return { itemKey, on: data.on };
}

/** Bỏ một món khỏi thư mục Yêu thích (nút bỏ trong thư mục). Món đã không còn thì coi như xong. */
export async function removeFavoriteAction(customerId: string, favoriteId: string): Promise<{ error?: string }> {
  await requireUser();
  const c = idSchema.safeParse(customerId);
  const f = idSchema.safeParse(favoriteId);
  if (!c.success || !f.success) return { error: "Yêu cầu không hợp lệ." };
  await removeFavorites({ customerId: c.data, ids: [f.data] });
  return {};
}
