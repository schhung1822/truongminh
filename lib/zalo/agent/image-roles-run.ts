import "server-only";
import sharp from "sharp";
import { getChatProvider, type ChatPart } from "@/lib/ai/chat";
import { shared } from "@/lib/jobs/throttle";
import { getProvider } from "@/lib/providers";
import { getStorage } from "@/lib/storage";
import { parseSentBack, sentBackPrompt, type SentBack } from "./continue-from";
import { parseRoles, ROLE_IMAGES_MAX, rolesPrompt, type ImageRole } from "./image-roles";
import { parseSampleWay, sampleWayPrompt, type SampleWay } from "./sample-way";

/**
 * Nhờ AI nhìn một hoặc hai ảnh vừa gửi trong cuộc chat và nói ảnh nào là HÌNH CẦN GẮN, ảnh nào là SẢN PHẨM (D195). Tốn một lượt
 * chat có ảnh (vài nghìn token), chỉ gọi khi lệnh gắn logo có ảnh mà vai chưa rõ (hai ảnh gửi cùng lúc, hoặc AI tự bật "tự vẽ sản
 * phẩm" trong khi có ảnh vừa gửi). Lỗi gì cũng trả null: nơi gọi làm theo cách cũ, không dừng việc.
 */

const ASK_TIMEOUT_MS = 60_000;
const IMAGE_SIDE = 1024;
/** Ảnh chụp màn hình điện thoại dài và hẹp: phải giữ to hơn thì mới đọc được số in ở góc từng ô (D220). */
const READ_SIDE = 2000;

/** Ảnh Zalo nằm ở kho riêng tư nên không đưa thẳng cho AI được: thu nhỏ, đặt lên nền trắng rồi đưa lên kho của nhà cung cấp AI. */
function uploadChatImages(paths: readonly string[], name: string, side = IMAGE_SIDE): Promise<string[]> {
  return Promise.all(
    paths.map(async (path, i) => {
      const jpeg = await sharp(await getStorage().get(path))
        .rotate()
        .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 85 })
        .toBuffer();
      return (await shared().uploadLimit(() => getProvider().uploadReference({ buffer: jpeg, fileName: `${name}-${i + 1}.jpg`, contentType: "image/jpeg" }))).url;
    }),
  );
}

/** Ảnh mẫu khách gửi khoe phần cắt khắc bên trong hình hay tấm nền quanh hình (D219). null = không rõ, hoặc AI lỗi: nơi gọi hỏi lại. */
export async function readSampleWay(input: { mediaPaths: string[]; model: string }): Promise<SampleWay | null> {
  if (input.mediaPaths.length === 0) return null;
  try {
    const urls = await uploadChatImages(input.mediaPaths, "anh-mau");
    const { system, user } = sampleWayPrompt(urls.length);
    const r = await getChatProvider().complete({
      model: input.model,
      messages: [
        { role: "system", content: [{ type: "text", text: system }] },
        { role: "user", content: [...urls.map((url): ChatPart => ({ type: "image_url", image_url: { url } })), { type: "text", text: user }] },
      ],
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    return parseSampleWay(r.text);
  } catch (e) {
    console.error("Zalo agent: không xem được ảnh mẫu khách gửi:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Ảnh họ gửi rồi bảo làm tiếp là ảnh cách điệu của em (đọc số được khoanh) hay ảnh mẫu của nơi khác (D220). null = không rõ, hoặc AI lỗi. */
export async function readSentBack(input: { mediaPath: string; numbers: readonly number[]; model: string }): Promise<SentBack | null> {
  try {
    const [url] = await uploadChatImages([input.mediaPath], "anh-gui-lai", READ_SIDE);
    const { system, user } = sentBackPrompt(input.numbers);
    const r = await getChatProvider().complete({
      model: input.model,
      messages: [
        { role: "system", content: [{ type: "text", text: system }] },
        { role: "user", content: [{ type: "image_url", image_url: { url } }, { type: "text", text: user }] },
      ],
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    return parseSentBack(r.text);
  } catch (e) {
    console.error("Zalo agent: không đọc được số trên ảnh khách gửi lại:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function readImageRoles(input: { mediaPaths: string[]; command: string; model: string }): Promise<ImageRole[] | null> {
  const paths = input.mediaPaths.slice(0, ROLE_IMAGES_MAX);
  if (paths.length === 0) return null;
  try {
    const urls = await uploadChatImages(paths, "anh-phan-vai");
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
