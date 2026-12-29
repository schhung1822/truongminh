import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    generatedImage: { updateMany: vi.fn(async () => ({ count: 1 })), findUnique: vi.fn() },
    material: { findMany: vi.fn(async () => []) },
    logo: { findMany: vi.fn() },
  },
}));
const createTask = vi.fn(async () => ({ taskId: "t1" }));
const uploadReference = vi.fn(async (f: { fileName: string }) => ({ url: `up:${f.fileName}` }));
vi.mock("@/lib/providers", () => ({ getProvider: () => ({ name: "mock", createTask, uploadReference }) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ KIE_CALLBACK_ENABLED: false, APP_URL: "http://localhost" }) }));
vi.mock("./references", () => ({
  ensureLogoUrl: vi.fn(async (logo: { id: string }) => `logo:${logo.id}`),
  ensureMaterialUrl: vi.fn(),
  ensureTaggedMaterialUrl: vi.fn(),
  MissingReferenceFileError: class extends Error {},
  missingReferenceMessage: () => "",
  NoReferenceError: class extends Error {},
}));
vi.mock("./extra-refs", () => ({ ensureStoredImageUrl: vi.fn(async (key: string) => `sample:${key}`), InputImageError: class extends Error {} }));
vi.mock("./stylize", () => ({ ensureStylizeAnalysis: vi.fn(async () => null) }));
vi.mock("./sized", () => ({ composeSizedImage: vi.fn(), sizedGuide: vi.fn(async () => ({ guide: Buffer.from("anh-dan"), prompt: "loi-dan-dung-co" })) }));
vi.mock("./finish", () => ({ renderFinal: vi.fn() }));
vi.mock("./ref-logo", () => ({ refLogoBrandLabel: vi.fn() }));
vi.mock("./on-product", () => ({ PRODUCT_WAIT_MS: 1000 }));
vi.mock("./pinterest-reference", () => ({ ensurePinterestPinUrl: vi.fn(), PinterestReferenceError: class extends Error {} }));

import { db } from "@/lib/db";
import { submitImage } from "./process";
import { ensureTaggedMaterialUrl } from "./references";
import { composeSizedImage, sizedGuide } from "./sized";

const m = db as unknown as { generatedImage: { findUnique: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> }; logo: { findMany: ReturnType<typeof vi.fn> }; material: { findMany: ReturnType<typeof vi.fn> } };

/** Ảnh "logo theo mẫu" đang chờ gửi, với phần refLogo của bản chụp như cho vào. */
const pending = (refLogo: Record<string, unknown>) => ({
  id: "i1",
  kind: "DESIGN",
  model: "m-anh",
  aspectRatio: "1:1",
  resolution: "1K",
  attempt: 0,
  tiles: null,
  promptUsed: "p",
  layoutSnapshot: { cols: 1, rows: 1, title: "x", imageNumber: 1, cells: [], design: { productType: "", styleName: "x", note: "", refLogo: { samplePath: "mockups/b1/refs/a.jpg", colorFrom: "logo", ...refLogo } } },
  session: { logo: { id: "l1" } },
});
const sent = () => (createTask.mock.calls[0] as unknown as [{ inputUrls: string[] }])[0].inputUrls;

beforeEach(() => {
  vi.clearAllMocks();
  m.logo.findMany.mockResolvedValue([{ id: "l2" }]);
});

describe("submitImage: thứ tự ảnh tham chiếu của logo theo mẫu phải khớp cách đánh số trong lời dặn đã lưu", () => {
  it("kiểu biến tấu (D211): ảnh mẫu trước, logo sau", async () => {
    m.generatedImage.findUnique.mockResolvedValue(pending({ restyle: true, sampleFirst: true }));
    await submitImage("i1");
    expect(sent()).toEqual(["sample:mockups/b1/refs/a.jpg", "logo:l1"]);
  });

  it("bộ mỗi logo một ảnh: gửi ảnh mẫu rồi đúng logo của ảnh đó", async () => {
    m.generatedImage.findUnique.mockResolvedValue(pending({ restyle: true, sampleFirst: true, logoIds: ["l2"] }));
    await submitImage("i1");
    expect(sent()).toEqual(["sample:mockups/b1/refs/a.jpg", "logo:l2"]);
  });

  it("ảnh biến tấu tạo trước D211 và ảnh giữ nguyên logo: vẫn logo trước, mẫu sau", async () => {
    for (const refLogo of [{ restyle: true }, {}]) {
      createTask.mockClear();
      m.generatedImage.findUnique.mockResolvedValue(pending(refLogo));
      await submitImage("i1");
      expect(sent()).toEqual(["logo:l1", "sample:mockups/b1/refs/a.jpg"]);
    }
  });
});

describe("submitImage: ảnh catalog đúng cỡ (D227)", () => {
  /** Ảnh catalog 3 ô: chất liệu m1 có hai biến thể (dùng chung một ảnh), rồi m2. */
  const sheet = (over: Record<string, unknown> = {}, snap: Record<string, unknown> = {}) => ({
    id: "i1",
    kind: "SHEET",
    model: "m-anh",
    aspectRatio: "16:9",
    resolution: "2K",
    attempt: 0,
    tiles: null,
    promptUsed: "cho-ghep",
    layoutSnapshot: {
      cols: 3,
      rows: 1,
      title: "x",
      imageNumber: 1,
      logoSize: { w: 3, h: 2 },
      cells: [
        { materialId: "m1", code: "A", variant: "a" },
        { materialId: "m1", code: "A", variant: "b" },
        { materialId: "m2", code: "B" },
      ],
      ...snap,
    },
    session: { logo: { id: "l1" } },
    ...over,
  });
  const task = () => (createTask.mock.calls[0] as unknown as [{ inputUrls: string[]; prompt: string; model: string }])[0];

  beforeEach(() => {
    m.material.findMany.mockResolvedValue([{ id: "m1" }, { id: "m2" }]);
    vi.mocked(ensureTaggedMaterialUrl).mockImplementation(async (mat: { id: string }, cell: number) => `mat:${mat.id}:${cell}`);
  });

  it("AI vẽ theo ảnh dẫn: logo, ảnh dẫn bố cục, rồi ảnh từng chất liệu theo thứ tự ô; lời dặn riêng được ghi lại", async () => {
    m.generatedImage.findUnique.mockResolvedValue(sheet());
    await submitImage("i1");
    expect(uploadReference).toHaveBeenCalledWith(expect.objectContaining({ fileName: "guide-i1.jpg", contentType: "image/jpeg" }));
    expect(task()).toMatchObject({ model: "m-anh", prompt: "loi-dan-dung-co", inputUrls: ["logo:l1", "up:guide-i1.jpg", "mat:m1:1", "mat:m2:3"] });
    expect(m.generatedImage.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSING", promptUsed: "loi-dan-dung-co" }) }));
    expect(composeSizedImage).not.toHaveBeenCalled();
  });

  it("ảnh catalog không ghi cỡ: không có ảnh dẫn, lời dặn đã lưu giữ nguyên", async () => {
    m.generatedImage.findUnique.mockResolvedValue(sheet({ promptUsed: "loi-dan-thuong" }, { logoSize: undefined }));
    await submitImage("i1");
    expect(sizedGuide).not.toHaveBeenCalled();
    expect(uploadReference).not.toHaveBeenCalled();
    expect(task()).toMatchObject({ prompt: "loi-dan-thuong", inputUrls: ["logo:l1", "mat:m1:1", "mat:m2:3"] });
  });
});
