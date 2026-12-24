import { describe, expect, it } from "vitest";
import { cropBox, readRegion, REGION_MARGIN } from "./region";

describe("readRegion: đọc vùng logo do AI chỉ ra", () => {
  it("bốn số phần trăm [trái, trên, phải, dưới] thì giữ nguyên", () => {
    expect(readRegion([10, 20, 60, 80])).toEqual([10, 20, 60, 80]);
  });

  it("nhận cả số viết thành chữ và tỉ lệ 0..1", () => {
    expect(readRegion(["10", "20", "60", "80"])).toEqual([10, 20, 60, 80]);
    expect(readRegion([0.1, 0.2, 0.6, 0.8])).toEqual([10, 20, 60, 80]);
  });

  it("gò số lố ra ngoài ảnh vào 0..100", () => {
    expect(readRegion([-5, 10, 120, 90])).toEqual([0, 10, 100, 90]);
  });

  it("viết hỏng thì null (dùng cả ảnh): thiếu số, không phải số, không phải mảng, vùng lộn ngược hoặc quá nhỏ", () => {
    expect(readRegion(undefined)).toBeNull();
    expect(readRegion("10,20,60,80")).toBeNull();
    expect(readRegion([10, 20, 60])).toBeNull();
    expect(readRegion([10, 20, "x", 80])).toBeNull();
    expect(readRegion([10, 20, Infinity, 80])).toBeNull();
    expect(readRegion([60, 20, 10, 80])).toBeNull();
    expect(readRegion([10, 20, 12, 80])).toBeNull();
    expect(readRegion([10, "", 60, 80])).toBeNull();
  });
});

describe("cropBox: ô cắt quanh một logo", () => {
  it("nới lề mỗi phía theo cạnh dài của vùng", () => {
    // vùng 400 x 200 trên ảnh 1000 x 1000: lề = 400 x 15% = 60
    const box = cropBox(1000, 1000, [30, 40, 70, 60])!;
    const pad = 400 * REGION_MARGIN;
    expect(box).toEqual({ left: 300 - pad, top: 400 - pad, width: 400 + 2 * pad, height: 200 + 2 * pad });
  });

  it("lề không vượt ra ngoài ảnh", () => {
    const box = cropBox(1000, 500, [0, 0, 40, 60])!;
    expect(box.left).toBe(0);
    expect(box.top).toBe(0);
    expect(box.left + box.width).toBeLessThanOrEqual(1000);
    expect(box.top + box.height).toBeLessThanOrEqual(500);
  });

  it("hai logo nằm cạnh nhau trong một ảnh cho hai ô cắt khác nhau, mỗi ô chứa trọn vùng của logo mình", () => {
    const left = cropBox(2000, 1500, [4, 18, 48, 88])!;
    const right = cropBox(2000, 1500, [52, 14, 96, 90])!;
    expect(left.left).toBeLessThan(right.left);
    expect(left.left).toBeLessThanOrEqual(80);
    expect(left.left + left.width).toBeGreaterThanOrEqual(960);
    expect(right.left).toBeLessThanOrEqual(1040);
    expect(right.left + right.width).toBeGreaterThanOrEqual(1920);
  });

  it("không cắt khi không có vùng, khi vùng đã gần bằng cả ảnh, hoặc khi kích thước ảnh không hợp lệ", () => {
    expect(cropBox(1000, 1000, null)).toBeNull();
    expect(cropBox(1000, 1000, undefined)).toBeNull();
    expect(cropBox(1000, 1000, [5, 5, 95, 95])).toBeNull();
    expect(cropBox(0, 1000, [10, 10, 50, 50])).toBeNull();
  });

  it("ảnh quá nhỏ tới mức ô cắt không còn gì thì không cắt", () => {
    expect(cropBox(20, 20, [10, 10, 30, 30])).toBeNull();
  });
});
