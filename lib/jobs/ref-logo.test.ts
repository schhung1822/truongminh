import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("sharp", () => ({ default: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    logo: { findMany: vi.fn(), findUnique: vi.fn() },
    material: { findUnique: vi.fn() },
    consultSession: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn(async () => ({ imageModel: "m-anh", designResolution: "2K" })) }));
const exists = vi.fn(async () => true);
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ exists }) }));
vi.mock("./limits", () => ({ assertQuota: vi.fn(async () => null), todayKey: () => "2026-12-24" }));

import { db } from "@/lib/db";
import { assertQuota } from "./limits";
import { createRefLogoRestyleSetSession, rebuildRefLogoImage } from "./ref-logo";
import { getRefLogoOwnIds, type LayoutSnapshot } from "./snapshot";

const m = db as unknown as {
  logo: Record<"findMany" | "findUnique", ReturnType<typeof vi.fn>>;
  material: { findUnique: ReturnType<typeof vi.fn> };
  consultSession: { findUnique: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};
const user = { id: "u1", email: "a@x.test", name: "Admin", role: "ADMIN", mustChangePassword: false } as never;
const SAMPLE = "mockups/b1/refs/abcdefgh12345678.jpg";
const logos = [
  { id: "l1", brandId: "b1", width: 800, height: 400, brand: { name: "SEY ACTIVE", customerId: "k1" } },
  { id: "l2", brandId: "b2", width: 500, height: 500, brand: { name: "Lumen Coffee", customerId: "k1" } },
  { id: "l3", brandId: "b1", width: 300, height: 600, brand: { name: "SEY ACTIVE", customerId: "k1" } },
];

type Created = { promptUsed: string; aspectRatio: string; layoutSnapshot: LayoutSnapshot; sessionId: string };
let images: Created[];
let sessionData: Record<string, unknown>[];
let modes: unknown[];
let usage: number;

beforeEach(() => {
  vi.clearAllMocks();
  exists.mockResolvedValue(true);
  images = [];
  sessionData = [];
  modes = [];
  usage = 0;
  m.logo.findMany.mockResolvedValue(logos);
  m.$transaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) =>
    run({
      consultSession: {
        create: async ({ data }: { data: Record<string, unknown> }) => (sessionData.push(data), { id: "s1" }),
        update: async ({ data }: { data: { aiAnalysis: unknown } }) => void modes.push(data.aiAnalysis),
      },
      generatedImage: { create: async ({ data }: { data: Created }) => (images.push(data), { id: `i${images.length}` }) },
      usageLog: { create: async () => void usage++ },
    }),
  );
});

describe("createRefLogoRestyleSetSession (D205): mỗi logo một ảnh làm theo thiết kế của mẫu, chung một phiên", () => {
  it("một phiên gắn với logo đầu, mỗi logo một ảnh ghi đúng logo của nó, lời dặn kiểu biến tấu có tên thương hiệu của logo đó", async () => {
    // ảnh mẫu nằm trong kho ảnh mẫu của thương hiệu logo ĐẦU TIÊN (l2 thuộc b2)
    const SAMPLE = "mockups/b2/refs/abcdefgh12345678.jpg";
    const r = await createRefLogoRestyleSetSession(user, { logoIds: ["l2", "l1", "l3"], samplePath: SAMPLE, colorFrom: "logo" });
    expect(r).toEqual({ sessionId: "s1" });
    expect(sessionData).toHaveLength(1);
    expect(sessionData[0]).toMatchObject({ type: "DESIGN", logoId: "l2", variantsPerMaterial: 1 });
    expect(images).toHaveLength(3);
    expect(images.map((i) => getRefLogoOwnIds(i.layoutSnapshot))).toEqual([["l2"], ["l1"], ["l3"]]);
    expect(images.map((i) => i.layoutSnapshot.imageNumber)).toEqual([1, 2, 3]);
    for (const img of images) {
      expect(img.layoutSnapshot.design?.refLogo).toMatchObject({ samplePath: SAMPLE, colorFrom: "logo", restyle: true, sampleFirst: true });
      expect(img.promptUsed).toContain("IMAGE 1 = THE PIECE TO REWORK");
      expect(img.promptUsed).toContain("TWO IMAGES, TWO ROLES"); // mỗi ảnh chỉ gửi AI một logo và ảnh mẫu
      expect(img.aspectRatio).toBe("1:1"); // dáng tấm theo mẫu chứ không theo dáng logo
    }
    expect(images[0].promptUsed).toContain('Our file calls the brand "Lumen Coffee"');
    expect(images[1].promptUsed).toContain('Our file calls the brand "SEY ACTIVE"');
    // mỗi ảnh một lượt dùng, kiểm hạn mức cho đủ cả bộ
    expect(usage).toBe(3);
    expect(assertQuota).toHaveBeenCalledWith(user, 3);
    // phiên không mang dấu "ảnh gộp": mỗi ảnh một logo
    expect(modes[0]).toEqual({ refLogo: { samplePath: SAMPLE, colorFrom: "logo", batch: ["s1"] } });
  });

  it("D211: logo gốc thì AI viết đúng tên thương hiệu nó đại diện, không viết tên thư mục biến thể", async () => {
    m.logo.findMany.mockResolvedValueOnce([
      { ...logos[0], originalOfBrand: "Sey Active", brand: { name: "Sey Active chữ ký", customerId: "k1" } },
      logos[1],
    ]);
    await createRefLogoRestyleSetSession(user, { logoIds: ["l1", "l2"], samplePath: SAMPLE, colorFrom: "logo" });
    expect(images[0].promptUsed).toContain('Our file calls the brand "Sey Active":');
    expect(images[1].promptUsed).toContain('Our file calls the brand "Lumen Coffee":');
  });

  it("D211: biến thể cùng họ với logo gốc (người chỉ đích danh) cũng viết tên thương hiệu của logo gốc", async () => {
    m.logo.findMany
      .mockResolvedValueOnce([{ ...logos[0], brand: { name: "Sey Active chữ ký", customerId: "k1" } }, logos[1]])
      // các logo gốc của khách: bản ở thư mục "khiên" được đánh dấu là logo gốc của Sey Active
      .mockResolvedValueOnce([{ id: "l9", originalOfBrand: "Sey Active", brand: { name: "Sey Active khiên" } }]);
    await createRefLogoRestyleSetSession(user, { logoIds: ["l1", "l2"], samplePath: SAMPLE, colorFrom: "logo" });
    expect(images[0].promptUsed).toContain('Our file calls the brand "Sey Active":');
    expect(images[1].promptUsed).toContain('Our file calls the brand "Lumen Coffee":');
  });

  it("từ chối khi dưới hai logo, quá ba logo, logo khác khách, logo đã xóa, ảnh mẫu lạ hoặc chưa lưu, hết hạn mức", async () => {
    const run = (logoIds: string[], samplePath = SAMPLE) => createRefLogoRestyleSetSession(user, { logoIds, samplePath, colorFrom: "logo" });
    expect((await run(["l1", "l1"])).error).toMatch(/ít nhất hai logo/);
    expect((await run(["l1", "l2", "l3", "l4"])).error).toMatch(/tối đa 3 logo/);
    expect((await run(["l1", "l9"])).error).toMatch(/Không tìm thấy/);
    m.logo.findMany.mockResolvedValueOnce([logos[0], { ...logos[1], brand: { name: "Khác", customerId: "k2" } }]);
    expect((await run(["l1", "l2"])).error).toMatch(/cùng một khách/);
    expect((await run(["l1", "l2"], "mockups/b9/refs/abcdefgh12345678.jpg")).error).toMatch(/ảnh mẫu/);
    exists.mockResolvedValueOnce(false);
    expect((await run(["l1", "l2"])).error).toMatch(/chưa được lưu/);
    vi.mocked(assertQuota).mockResolvedValueOnce("Hết lượt hôm nay.");
    expect((await run(["l1", "l2"])).error).toBe("Hết lượt hôm nay.");
    expect(images).toHaveLength(0);
  });
});

describe("rebuildRefLogoImage với ảnh của bộ mỗi logo một ảnh (D205)", () => {
  const snapshot = (logoIds?: string[]): LayoutSnapshot =>
    ({ cols: 1, rows: 1, title: "Chất liệu theo mẫu", imageNumber: 2, cells: [], design: { productType: "", styleName: "Theo mẫu tham chiếu", note: "", refLogo: { samplePath: SAMPLE, colorFrom: "logo", restyle: true, ...(logoIds ? { logoIds } : {}) } } }) as LayoutSnapshot;
  const old = (logoIds?: string[]) => ({ sessionId: "s1", materialId: null, variantIndex: 0, layoutSnapshot: snapshot(logoIds) });

  beforeEach(() => {
    // logo của phiên là l2 (Lumen); ảnh thứ hai của bộ vẽ logo l1
    m.consultSession.findUnique.mockResolvedValue({ note: null, variantsPerMaterial: 1, logo: { width: 500, height: 500, brand: { name: "Lumen Coffee" } } });
    m.logo.findUnique.mockResolvedValue({ width: 800, height: 400, brand: { name: "SEY ACTIVE" } });
  });

  it("tạo lại đúng logo CỦA ẢNH (không phải logo của phiên), giữ kiểu biến tấu và dấu logo trong bản chụp", async () => {
    const r = await rebuildRefLogoImage(old(["l1"]));
    if ("error" in r) throw new Error(r.error);
    expect(m.logo.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "l1" } }));
    expect(r.data.promptUsed).toContain('Our file calls the brand "SEY ACTIVE"');
    expect(getRefLogoOwnIds(r.data.layoutSnapshot as never)).toEqual(["l1"]);
    // ảnh cũ (trước D211) không có cờ, tạo lại thì dùng lời dặn mới nên gửi ảnh mẫu trước
    expect((r.data.layoutSnapshot as unknown as LayoutSnapshot).design?.refLogo).toMatchObject({ restyle: true, sampleFirst: true });
  });

  it("logo của ảnh đã bị xóa thì báo lỗi, không lặng lẽ vẽ logo của phiên", async () => {
    m.logo.findUnique.mockResolvedValue(null);
    expect(await rebuildRefLogoImage(old(["l1"]))).toEqual({ error: "Logo của ảnh này đã bị xóa nên không tạo lại được." });
  });

  it("ảnh một logo thường (không ghi logo riêng) vẫn dùng logo của phiên như trước", async () => {
    const r = await rebuildRefLogoImage(old());
    if ("error" in r) throw new Error(r.error);
    expect(m.logo.findUnique).not.toHaveBeenCalled();
    expect(r.data.promptUsed).toContain('Our file calls the brand "Lumen Coffee"');
    expect(getRefLogoOwnIds(r.data.layoutSnapshot as never)).toBeNull();
  });
});
