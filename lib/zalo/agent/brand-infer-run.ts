import "server-only";
import sharp from "sharp";
import { getChatProvider } from "@/lib/ai/chat";
import { shared } from "@/lib/jobs/throttle";
import { getProvider } from "@/lib/providers";
import { getStorage } from "@/lib/storage";
import { brandPrompt, matchExistingBrand, parseBrandAnswer } from "./brand-infer";

/**
 * Nhờ AI đọc tên thương hiệu từ ảnh logo và vài tin gần đây của nhóm (D171). Tốn một lượt chat có ảnh (vài nghìn token), chỉ gọi khi
 * lệnh tạo logo mới mà người ra lệnh không nói tên thương hiệu. Lỗi gì cũng trả null (hệ thống chuyển sang hỏi lại người ra lệnh).
 */

const ASK_TIMEOUT_MS = 60_000;
const IMAGE_SIDE = 1024;

export async function inferBrandName(input: {
  mediaPath: string;
  messages: string | null;
  folderName: string;
  existingBrands: string[];
  model: string;
}): Promise<string | null> {
  try {
    // ảnh Zalo nằm ở kho riêng tư nên không đưa thẳng cho AI được: thu nhỏ, đặt lên nền trắng rồi đưa lên kho của nhà cung cấp AI
    const jpeg = await sharp(await getStorage().get(input.mediaPath))
      .rotate()
      .resize({ width: IMAGE_SIDE, height: IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer();
    const up = await shared().uploadLimit(() => getProvider().uploadReference({ buffer: jpeg, fileName: "logo-doc-ten.jpg", contentType: "image/jpeg" }));
    const { system, user } = brandPrompt({ folderName: input.folderName, messages: input.messages, existingBrands: input.existingBrands });
    const r = await getChatProvider().complete({
      model: input.model,
      messages: [
        { role: "system", content: [{ type: "text", text: system }] },
        { role: "user", content: [{ type: "text", text: user }, { type: "image_url", image_url: { url: up.url } }] },
      ],
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    const name = parseBrandAnswer(r.text);
    return name ? matchExistingBrand(name, input.existingBrands) : null;
  } catch (e) {
    console.error("Zalo agent: không đọc được tên thương hiệu từ ảnh:", e instanceof Error ? e.message : e);
    return null;
  }
}
