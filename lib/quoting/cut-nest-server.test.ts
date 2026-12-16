import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundsOfRings } from "@/lib/nesting/cut/rings";
import { gridEntry, gridSpecFor } from "@/lib/nesting/cut/quote-nest";

const store = vi.hoisted(() => ({ get: vi.fn<(path: string) => Promise<Buffer>>() }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ get: store.get }) }));

import { CUT_OFFSET_MM } from "./cut-nest";
import { loadCutline } from "./cut-nest-server";

/** Đường cắt thật cho báo giá: đọc ảnh logo giả (hình chữ nhật bo góc trên nền trong suốt) qua kho ảnh giả. */

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="20" y="10" width="160" height="80" rx="30" fill="#c00"/></svg>`;
let logoPng: Buffer;
let n = 0;
const args = (over: Partial<Parameters<typeof loadCutline>[0]> = {}) => ({ logoId: `logo-${++n}`, normalizedPath: "logos/x.png", widthMm: 80, heightMm: 40, mode: "run" as const, ...over });

beforeEach(async () => {
  logoPng ??= await sharp(Buffer.from(svg)).png().toBuffer();
  store.get.mockReset();
  store.get.mockResolvedValue(logoPng);
});
afterEach(() => {
  delete process.env.QUOTE_CUT_NEST;
});

describe("loadCutline", () => {
  it("mode cached: chưa có thì báo pending và không đọc ảnh; mode run dựng đường cắt; lần sau lấy từ bộ nhớ", async () => {
    const a = args();
    expect(await loadCutline({ ...a, mode: "cached" })).toEqual({ cutline: null, state: "pending" });
    expect(store.get).not.toHaveBeenCalled();

    const r = await loadCutline(a);
    expect(r.state).toBe("done");
    expect(store.get).toHaveBeenCalledTimes(1);
    const c = r.cutline!;
    expect(c).toMatchObject({ widthMm: 80, heightMm: 40, offsetMm: CUT_OFFSET_MM });
    expect(c.rings.length).toBeGreaterThan(0);
    expect(c.crop[0]).toBeCloseTo(0.1, 1);
    expect(c.crop[1]).toBeCloseTo(0.1, 1);
    expect(c.crop[2]).toBeCloseTo(0.9, 1);
    expect(c.crop[3]).toBeCloseTo(0.9, 1);

    const again = await loadCutline({ ...a, mode: "cached" });
    expect(again.state).toBe("done");
    expect(again.cutline).toBe(c);
    expect(store.get).toHaveBeenCalledTimes(1);
  });

  it("khung bao của đường cắt = khung logo nới 1,5 mm mỗi phía, nên xếp hàng lối ra đúng số ô 83 x 43", async () => {
    const r = await loadCutline(args());
    const b = boundsOfRings(r.cutline!.rings)!;
    expect(b.x1 - b.x0).toBeCloseTo(80 + 2 * CUT_OFFSET_MM, 0);
    expect(b.y1 - b.y0).toBeCloseTo(40 + 2 * CUT_OFFSET_MM, 0);
    // vùng 450 x 450, lề 5, khe 5, vùng dùng 440: hàng ngang 5 ô (5 x 88 - 5 = 435), hàng dọc 9 ô (9 x 48 - 5 = 427); xoay thì 9 x 4 + dư hàng ngang
    const e = gridEntry(r.cutline!, gridSpecFor({ widthMm: 450, heightMm: 450 }, 5, 5), true)!;
    expect(e.placements.length).toBeGreaterThanOrEqual(45);
    expect(e.placements.length).toBeLessThanOrEqual(48);
  });

  it("hai người hỏi cùng lúc thì chỉ đọc ảnh một lần", async () => {
    const a = args();
    const [x, y] = await Promise.all([loadCutline(a), loadCutline(a)]);
    expect(x.cutline).toBe(y.cutline);
    expect(store.get).toHaveBeenCalledTimes(1);
  });

  it("QUOTE_CUT_NEST=off: tắt hẳn, không đọc ảnh", async () => {
    process.env.QUOTE_CUT_NEST = "off";
    expect(await loadCutline(args())).toEqual({ cutline: null, state: "off" });
    expect(store.get).not.toHaveBeenCalled();
  });

  it("logo quá lớn thì không dựng đường cắt thật (báo giá đếm bằng khung chữ nhật)", async () => {
    expect(await loadCutline(args({ widthMm: 400, heightMm: 100 }))).toEqual({ cutline: null, state: "none" });
    expect(store.get).not.toHaveBeenCalled();
  });

  it("ảnh không tách được hình khỏi nền: failed kèm lời giải thích, nhớ kết quả để khỏi đọc lại", async () => {
    store.get.mockResolvedValue(await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
    const a = args();
    const r = await loadCutline(a);
    expect(r.state).toBe("failed");
    expect(r.cutline).toBeNull();
    expect(r.message).toBeTruthy();
    await loadCutline(a);
    expect(store.get).toHaveBeenCalledTimes(1);
  });

  it("lỗi đọc kho ảnh: failed với lời chung, không nhớ để lần sau thử lại", async () => {
    store.get.mockRejectedValue(new Error("kho ảnh lỗi"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = args();
    const r = await loadCutline(a);
    expect(r).toEqual({ cutline: null, state: "failed", message: "Lỗi không rõ." });
    store.get.mockResolvedValue(logoPng);
    expect((await loadCutline(a)).state).toBe("done");
    spy.mockRestore();
  });
});
