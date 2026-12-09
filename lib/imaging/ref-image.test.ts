import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { finishImage } from "./finish-image";
import { MIN_REF_EDGE, normalizeRefImage } from "./ref-image";

const image = (w: number, h: number, format: "png" | "jpeg" | "webp" | "gif" = "png", alpha = false) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 30, g: 120, b: 200, alpha: alpha ? 0 : 1 } } })
    .toFormat(format)
    .toBuffer();

describe("normalizeRefImage", () => {
  it("xuất JPEG, thu ảnh lớn về cạnh dài 2048 và giữ tỉ lệ", async () => {
    const r = await normalizeRefImage(await image(4000, 2000));
    expect((await sharp(r.jpeg).metadata()).format).toBe("jpeg");
    expect(r.width).toBe(2048);
    expect(r.height).toBe(1024);
  });

  it("không phóng to ảnh vừa và nhận cả WEBP", async () => {
    const r = await normalizeRefImage(await image(800, 600, "webp"));
    expect([r.width, r.height]).toEqual([800, 600]);
  });

  it("ảnh nền trong suốt được đặt lên nền trắng", async () => {
    const r = await normalizeRefImage(await image(400, 400, "png", true));
    const { data } = await sharp(r.jpeg).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(245);
    expect(data[1]).toBeGreaterThan(245);
    expect(data[2]).toBeGreaterThan(245);
  });

  it("từ chối file rỗng, file không phải ảnh, định dạng lạ và ảnh quá nhỏ", async () => {
    await expect(normalizeRefImage(Buffer.alloc(0))).rejects.toThrow("rỗng");
    await expect(normalizeRefImage(Buffer.from("không phải ảnh"))).rejects.toThrow("không phải ảnh hợp lệ");
    await expect(normalizeRefImage(await image(600, 600, "gif"))).rejects.toThrow("JPG, PNG hoặc WEBP");
    await expect(normalizeRefImage(await image(MIN_REF_EDGE - 1, 100))).rejects.toThrow("quá nhỏ");
  });
});

describe("ảnh hoàn thiện của logo không dùng chất liệu của xưởng", () => {
  it("vẽ được ảnh không có ô chất liệu nào (không nhãn) ở mọi kiểu nhãn", async () => {
    const original = await image(600, 600);
    for (const labelMode of ["overlay", "compact", "legend", "none"] as const) {
      const out = await finishImage({ original, brandName: "Cà phê Ánh Dương", imageLabel: "Ảnh 1", cols: 1, rows: 1, cells: [], labelMode, workshopName: "Xưởng in Trường Minh", footerNote: "" });
      const meta = await sharp(out).metadata();
      expect(meta.width).toBe(600);
      expect(meta.height).toBeGreaterThan(600); // có thêm đầu trang và chân trang
    }
  });
});
