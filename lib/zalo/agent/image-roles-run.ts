import "server-only";
import sharp from "sharp";
import { getChatProvider, type ChatPart } from "@/lib/ai/chat";
import { shared } from "@/lib/jobs/throttle";
import { getProvider } from "@/lib/providers";
import { getStorage } from "@/lib/storage";
import { parseRoles, ROLE_IMAGES_MAX, rolesPrompt, type ImageRole } from "./image-roles";

/**
 * Nhờ AI nhìn một hoặc hai ảnh vừa gửi trong cuộc chat và nói ảnh nào là HÌNH CẦN GẮN, ảnh nào là SẢN PHẨM (D195). Tốn một lượt
 * chat có ảnh (vài nghìn token), chỉ gọi khi lệnh gắn logo có ảnh mà vai chưa rõ (hai ảnh gửi cùng lúc, hoặc AI tự bật "tự vẽ sản
 * phẩm" trong khi có ảnh vừa gửi). Lỗi gì cũng trả null: nơi gọi làm theo cách cũ, không dừng việc.
 */

const ASK_TIMEOUT_MS = 60_000;
const IMAGE_SIDE = 1024;

export async function readImageRoles(input: { mediaPaths: string[]; command: string; model: string }): Promise<ImageRole[] | null> {
  const paths = input.mediaPaths.slice(0, ROLE_IMAGES_MAX);
  if (paths.length === 0) return null;
  try {
    // ảnh Zalo nằm ở kho riêng tư nên không đưa thẳng cho AI được: thu nhỏ, đặt lên nền trắng rồi đưa lên kho của nhà cung cấp AI
    const urls = await Promise.all(
      paths.map(async (path, i) => {
        const jpeg = await sharp(await getStorage().get(path))
          .rotate()
          .resize({ width: IMAGE_SIDE, height: IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#ffffff" })
          .jpeg({ quality: 85 })
          .toBuffer();
        return (await shared().uploadLimit(() => getProvider().uploadReference({ buffer: jpeg, fileName: `anh-phan-vai-${i + 1}.jpg`, contentType: "image/jpeg" }))).url;
      }),
    );
    const { system, user } = rolesPrompt({ count: urls.length, command: input.command });
    // mỗi ảnh đi sau nhãn số của nó, để "1", "2" trong câu trả lời chắc chắn chỉ đúng ảnh
    const parts: ChatPart[] = urls.flatMap((url, i): ChatPart[] => [
      { type: "text", text: `Ảnh ${i + 1}:` },
      { type: "image_url", image_url: { url } },
    ]);
    const r = await getChatProvider().complete({
      model: input.model,
      messages: [
        { role: "system", content: [{ type: "text", text: system }] },
        { role: "user", content: [...parts, { type: "text", text: user }] },
      ],
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    const roles = parseRoles(r.text, urls.length);
    if (!roles) console.error("Zalo agent: không đọc được vai của ảnh từ câu trả lời:", r.text.slice(0, 300));
    return roles;
  } catch (e) {
    console.error("Zalo agent: không phân vai được ảnh gửi trong cuộc chat:", e instanceof Error ? e.message : e);
    return null;
  }
}
