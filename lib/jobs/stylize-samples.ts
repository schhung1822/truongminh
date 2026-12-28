import "server-only";
import sharp from "sharp";
import { MAX_SAMPLES } from "@/lib/design/stylize";
import { itemOfImage } from "@/lib/favorites/pick";
import { cropStylizePanel, loadFavImage } from "@/lib/favorites/store";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import type { LayoutSnapshot } from "./snapshot";

/**
 * "Phát triển tiếp từ mẫu 1 và 8" (docs/DECISIONS.md D218): khách chọn vài mẫu trên ảnh cách điệu đã gửi rồi xin thêm ý tưởng từ
 * chính các mẫu đó. Mỗi mẫu được cắt riêng từ ảnh gốc AI vẽ và lưu vào kho, để AI chat NHÌN THẤY mẫu lúc nghĩ ý tưởng mới (trước đây
 * AI chỉ biết tên kiểu nên không phát triển được gì).
 */

/** Một mẫu khách chọn: ô thứ mấy (từ 0) của ảnh cách điệu nào. */
export type StylizeSampleRef = { imageId: string; panel: number };
export type StoredSample = NonNullable<NonNullable<NonNullable<LayoutSnapshot["design"]>["stylize"]>["from"]>[number];

/** Cắt và lưu ảnh từng mẫu. Mẫu phải thuộc đúng thương hiệu của logo đang làm. Mẫu nào không còn ảnh gốc thì báo lỗi nói rõ số. */
export async function storeSamples(refs: readonly StylizeSampleRef[], brandId: string): Promise<{ error: string } | { samples: StoredSample[] }> {
  if (refs.length > MAX_SAMPLES) return { error: `Một lần chỉ phát triển từ tối đa ${MAX_SAMPLES} mẫu.` };
  const images = new Map(await Promise.all([...new Set(refs.map((r) => r.imageId))].map(async (id) => [id, await loadFavImage(id)] as const)));
  const samples: StoredSample[] = [];
  for (const ref of refs) {
    const image = images.get(ref.imageId);
    const item = image ? itemOfImage(image, ref.panel) : null;
    if (!image || image.brandId !== brandId || item?.kind !== "STYLIZE" || item.number == null) return { error: "Có mẫu đã chọn không còn trong hệ thống. Hãy chọn lại mẫu." };
    const crop = await cropStylizePanel(image, ref.panel);
    if (!crop) return { error: `Mẫu ${item.number} không còn ảnh gốc nên chưa phát triển tiếp được.` };
    const path = refImageKey(brandId);
    await getStorage().put(path, await sharp(crop).jpeg({ quality: 92 }).toBuffer(), { contentType: "image/jpeg" });
    const approach = image.snapshot.design?.stylize?.ideas?.[ref.panel]?.approach;
    samples.push({ path, number: item.number, name: item.title, desc: item.detail ?? "", prompt: item.recipe ?? item.detail ?? item.title, ...(approach ? { approach } : {}) });
  }
  return { samples };
}
