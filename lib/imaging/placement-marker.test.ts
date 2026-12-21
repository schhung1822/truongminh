import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { drawPlacementMarker } from "./placement-marker";

const grey = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 200, b: 200 } } }).png().toBuffer();

async function pixel(buf: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}

describe("drawPlacementMarker", () => {
  it("giữ kích thước ảnh, ra JPEG, vùng trong khung ngả đỏ còn ngoài khung giữ nguyên màu", async () => {
    const out = await drawPlacementMarker(await grey(400, 300), [0.5, 0.5, 0.9, 0.9]);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([400, 300]);
    const inside = await pixel(out, 280, 210); // giữa khung: phủ đỏ mờ
    expect(inside[0]).toBeGreaterThan(inside[1] + 20);
    const outside = await pixel(out, 40, 40); // ngoài khung: xám như cũ
    expect(Math.abs(outside[0] - outside[1])).toBeLessThan(6);
    expect(outside[0]).toBeGreaterThan(190);
  });

  it("khung sát mép vẫn vẽ được", async () => {
    const out = await drawPlacementMarker(await grey(120, 120), [0, 0, 1, 1]);
    expect((await sharp(out).metadata()).width).toBe(120);
  });
});
