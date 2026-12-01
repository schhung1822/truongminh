import "server-only";
import { listMaterialChoices } from "@/lib/quoting/store";
import { fileUrl } from "@/lib/storage";
import type { MaterialOption } from "./material-info";

/**
 * Chất liệu ĐANG BẬT để chọn khi báo giá, kèm ảnh mẫu, độ dày, công đoạn (chỉ cắt hay khắc + cắt) và giá vật liệu.
 * Việc đọc giá vẫn chỉ nằm trong lib/quoting/store.ts (listMaterialChoices); ở đây chỉ đổi key ảnh thành địa chỉ xem được.
 */
export async function loadActiveMaterials(): Promise<MaterialOption[]> {
  const rows = await listMaterialChoices();
  return rows.map(({ imagePath, ...m }) => ({ ...m, imageUrl: fileUrl(imagePath) }));
}
