import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { CUTOUT_BACKGROUND, opaqueAiImage } from "./opaque";

const W = 240;
const H = 160;
type Rgba = [number, number, number, number];

/** Ảnh RGBA dựng bằng tay: mỗi điểm do `at` quyết định. */
async function picture(at: (x: number, y: number) => Rgba): Promise<Buffer> {
  const data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(at(x, y), (y * W + x) * 4);
  return sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

async function pixels(buf: Buffer) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  return { channels: info.channels, at: (x: number, y: number) => [...data.subarray((y * W + x) * info.channels, (y * W + x) * info.channels + 3)] };
}

const inside = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;

describe("opaqueAiImage", () => {
  it("ảnh không có kênh trong suốt thì trả đúng buffer đưa vào", async () => {
    const src = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#336699" } }).png().toBuffer();
    expect(await opaqueAiImage(src)).toBe(src);
  });

  it("cảnh đầy đủ dính kênh trong suốt lốm đốm: bỏ kênh, giữ nguyên màu cảnh thay vì loang trắng", async () => {
    // nền xanh đậm khắp ảnh, kênh trong suốt lúc 255 lúc 120 theo ô bàn cờ
    const src = await picture((x, y) => [30, 60, 90, ((x >> 4) + (y >> 4)) % 2 ? 255 : 120]);
    const out = await pixels(await opaqueAiImage(src));
    expect(out.channels).toBe(3);
    for (const [x, y] of [[8, 8], [24, 8], [120, 80], [230, 150]]) expect(out.at(x, y)).toEqual([30, 60, 90]);
  });

  it("cảnh đầy đủ có vài mảng trong suốt hẳn với màu rác bên dưới: lấp bằng màu nền xung quanh", async () => {
    // góc trên trái (dưới 10% ảnh) trong suốt hẳn, màu bên dưới là đen
    const src = await picture((x, y) => (inside(x, y, 0, 0, 50, 40) ? [0, 0, 0, 0] : [200, 150, 100, 255]));
    const out = await pixels(await opaqueAiImage(src));
    for (const [x, y] of [[5, 5], [25, 20], [45, 35]]) {
      const [r, g, b] = out.at(x, y);
      expect(Math.abs(r - 200) + Math.abs(g - 150) + Math.abs(b - 100)).toBeLessThan(24);
    }
  });

  it("ảnh bị tách nền: vật thể giữ nguyên, quầng mờ và hạt loang bị bỏ, nền thành xám nhạt đều", async () => {
    const src = await picture((x, y) => {
      if (inside(x, y, 70, 40, 170, 120)) return [20, 20, 20, 252]; // vật thể
      if (inside(x, y, 55, 25, 185, 135)) return [90, 90, 90, 200]; // quầng mờ quanh vật thể
      if (inside(x, y, 200, 20, 215, 32)) return [90, 90, 90, 240]; // hạt loang rời, đục gần bằng vật thể
      return [0, 0, 0, 0];
    });
    const out = await pixels(await opaqueAiImage(src));
    const bg = [CUTOUT_BACKGROUND, CUTOUT_BACKGROUND, CUTOUT_BACKGROUND];
    expect(out.at(120, 80)).toEqual([20, 20, 20]);
    expect(out.at(75, 45)).toEqual([20, 20, 20]);
    expect(out.at(62, 80)).toEqual(bg); // quầng mờ bên trái
    expect(out.at(120, 30)).toEqual(bg); // quầng mờ phía trên
    expect(out.at(207, 26)).toEqual(bg); // hạt loang
    expect(out.at(5, 5)).toEqual(bg);
  });

  it("ảnh có kênh alpha nhưng đục hoàn toàn: màu không đổi", async () => {
    const src = await picture(() => [12, 200, 90, 255]);
    const out = await pixels(await opaqueAiImage(src));
    expect(out.channels).toBe(3);
    expect(out.at(100, 100)).toEqual([12, 200, 90]);
  });

  it("đọc được cả WebP có kênh trong suốt (ảnh gốc đang lưu trong kho)", async () => {
    const png = await picture((x, y) => [40, 80, 120, ((x >> 4) + (y >> 4)) % 2 ? 255 : 150]);
    const webp = await sharp(png).webp({ quality: 82 }).toBuffer();
    const out = await sharp(await opaqueAiImage(webp)).metadata();
    expect([out.channels, out.width, out.height]).toEqual([3, W, H]);
  });
});
