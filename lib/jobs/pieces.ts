import "server-only";
import sharp from "sharp";
import { getChatProvider, text } from "@/lib/ai/chat";
import { buildPieceMessages, cropRect, parsePiecesResponse, type Box, type Piece } from "@/lib/design/pieces";
import { getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";
import { getZaloSettings } from "@/lib/zalo/settings";
import { ensureStoredImageUrl } from "./extra-refs";

/** Tách mẫu trong một ảnh tham chiếu đã lưu trong kho, và cắt riêng từng mẫu (D193). Phần tính toán ở lib/design/pieces.ts. */

const DETECT_TIMEOUT_MS = 60_000;
/** AI trả lời không đọc được thì hỏi lại thêm một lần (D121). */
const MAX_ATTEMPTS = 2;
/** Cạnh dài của ảnh một mẫu sau khi cắt: mẫu trong bảng chỉ vài trăm điểm ảnh, phóng lên cho model ảnh nhìn rõ chi tiết. */
const CROP_EDGE = 1024;

export type SamplePieces = { pieces: Piece[]; width: number; height: number };

/**
 * Khoanh các mẫu trong ảnh ở `key`. Ảnh chỉ có một thiết kế thì ra một mục (hoặc không mục nào). Trả về null khi AI hỏng hoặc
 * trả lời không đọc được: trang web khi đó dùng nguyên ảnh; "mẫu mới" tự gửi thì KHÔNG gửi (khách đọc, không ai duyệt).
 */
export async function detectPieces(key: string): Promise<SamplePieces | null> {
  try {
    const [buffer, url, zalo] = await Promise.all([getStorage().get(key), ensureStoredImageUrl(key, "Ảnh mẫu tham chiếu"), getZaloSettings()]);
    const { width, height } = await sharp(buffer).metadata();
    if (!width || !height) return null;
    const { system, user } = buildPieceMessages();
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const r = await getChatProvider().complete({
        model: zalo.chatModel,
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), { type: "image_url", image_url: { url } }] },
        ],
        signal: AbortSignal.timeout(DETECT_TIMEOUT_MS),
      });
      const pieces = parsePiecesResponse(r.text);
      if (pieces) return { pieces, width, height };
      console.error(`AI tách mẫu (model ${zalo.chatModel}, lần ${attempt}/${MAX_ATTEMPTS}): không đọc được câu trả lời:`, r.text.slice(0, 1000));
    }
  } catch (e) {
    console.error(`AI tách mẫu của ảnh ${key} lỗi:`, e);
  }
  return null;
}

/** Cắt riêng từng mẫu khỏi ảnh ở `key`, lưu vào kho ảnh mẫu của thương hiệu. Trả về key theo đúng thứ tự khung. */
export async function saveCrops(key: string, brandId: string, boxes: Box[]): Promise<string[]> {
  const storage = getStorage();
  const source = await storage.get(key);
  const { width, height } = await sharp(source).metadata();
  if (!width || !height) throw new Error(`Không đọc được kích thước ảnh mẫu ${key}.`);
  const keys: string[] = [];
  for (const box of boxes) {
    const jpeg = await sharp(source)
      .extract(cropRect(box, { width, height }))
      .resize({ width: CROP_EDGE, height: CROP_EDGE, fit: "inside", kernel: "lanczos3" })
      .jpeg({ quality: 92 })
      .toBuffer();
    const out = refImageKey(brandId);
    await storage.put(out, jpeg, { contentType: "image/jpeg" });
    keys.push(out);
  }
  return keys;
}
