import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "./inbox-view";
import { prepareOutgoingImage } from "./outgoing-image";

const solid = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: channels === 4 ? { r: 0, g: 0, b: 0, alpha: 0 } : "#336699" } });

describe("prepareOutgoingImage", () => {
  it("thu ảnh lớn về cạnh dài 2560px và trả JPEG kèm kích thước", async () => {
    const out = await prepareOutgoingImage(await solid(4000, 3000).jpeg().toBuffer());
    expect([out.width, out.height]).toEqual([2560, 1920]);
    expect((await sharp(out.data).metadata()).format).toBe("jpeg");
  });

  it("giữ nguyên cỡ ảnh nhỏ, nền trong suốt thành trắng", async () => {
    const out = await prepareOutgoingImage(await solid(40, 30, 4).png().toBuffer());
    expect([out.width, out.height]).toEqual([40, 30]);
    const pixel = await sharp(out.data).raw().toBuffer();
    expect([...pixel.subarray(0, 3)]).toEqual([255, 255, 255]);
  });

  it("xoay theo EXIF như ảnh chụp bằng điện thoại", async () => {
    const out = await prepareOutgoingImage(await solid(80, 40).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    expect([out.width, out.height]).toEqual([40, 80]);
  });

  it("từ chối file rỗng, quá lớn, không phải ảnh hoặc định dạng lạ", async () => {
    await expect(prepareOutgoingImage(Buffer.alloc(0))).rejects.toThrow("rỗng");
    await expect(prepareOutgoingImage(Buffer.alloc(MAX_UPLOAD_BYTES + 1))).rejects.toThrow("quá lớn");
    await expect(prepareOutgoingImage(Buffer.from("không phải ảnh"))).rejects.toThrow("không phải ảnh");
    await expect(prepareOutgoingImage(await solid(10, 10).gif().toBuffer())).rejects.toThrow("JPG, PNG hoặc WEBP");
  });
});
