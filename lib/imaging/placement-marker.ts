import sharp from "sharp";
import type { Box } from "@/lib/design/pieces";

/**
 * Vẽ KHUNG ĐỎ NÉT ĐỨT lên bản sao của ảnh sản phẩm, đúng chỗ người dùng đã vẽ (D194). Bản này gửi cho AI làm ảnh tham chiếu
 * số 2 thay cho ảnh sản phẩm gốc; lời dặn (lib/design/placement.ts, placementWords) nói rõ khung chỉ là chỉ dẫn, không được
 * hiện trong ảnh kết quả. Chỉ vẽ khung, không viết chữ lên ảnh: chữ dễ bị model chép lại.
 *
 * Kết quả là JPEG cùng kích thước ảnh vào. Nét khung dày theo cạnh dài của ảnh để ảnh to nhỏ đều thấy rõ.
 */
export const MARKER_COLOR = "#ff2d2d";

export async function drawPlacementMarker(image: Buffer, box: Box): Promise<Buffer> {
  const meta = await sharp(image).metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  if (!(W > 0 && H > 0)) throw new Error("Ảnh sản phẩm không đọc được kích thước.");
  const [l, t, r, b] = box;
  const x = Math.round(l * W);
  const y = Math.round(t * H);
  const w = Math.max(2, Math.round((r - l) * W));
  const h = Math.max(2, Math.round((b - t) * H));
  const stroke = Math.max(3, Math.round(Math.max(W, H) * 0.006));
  const dash = stroke * 4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${MARKER_COLOR}" fill-opacity="0.14" stroke="none"/>
  <rect x="${x + stroke / 2}" y="${y + stroke / 2}" width="${Math.max(1, w - stroke)}" height="${Math.max(1, h - stroke)}" fill="none" stroke="${MARKER_COLOR}" stroke-width="${stroke}" stroke-dasharray="${dash} ${Math.round(dash * 0.6)}"/>
</svg>`;
  return sharp(image)
    .rotate()
    .flatten({ background: "#ffffff" })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 90 })
    .toBuffer();
}
