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
vi.mock("@/lib/providers", () => ({ getProvider: () => ({ name: "mock", createTask }) }));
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
vi.mock("./finish", () => ({ renderFinal: vi.fn() }));
vi.mock("./ref-logo", () => ({ refLogoBrandLabel: vi.fn() }));
vi.mock("./on-product", () => ({ PRODUCT_WAIT_MS: 1000 }));
vi.mock("./pinterest-reference", () => ({ ensurePinterestPinUrl: vi.fn(), PinterestReferenceError: class extends Error {} }));

import { db } from "@/lib/db";
import { submitImage } from "./process";

const m = db as unknown as { generatedImage: { findUnique: ReturnType<typeof vi.fn> }; logo: { findMany: ReturnType<typeof vi.fn> } };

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
