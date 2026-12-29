import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn() }));
vi.mock("@/lib/imaging/finish-image", () => ({ finishImage: vi.fn() }));
vi.mock("@/lib/imaging/opaque", () => ({ opaqueAiImage: vi.fn() }));

import { sizedFooter } from "./finish";

describe("sizedFooter: câu ở chân ảnh catalog", () => {
  it("ảnh không theo cỡ: nguyên câu trong Cấu hình", () => {
    expect(sizedFooter(null, false, "Hình do AI tạo")).toBe("Hình do AI tạo");
  });

  it("ảnh đúng cỡ do AI vẽ (D227): giữ câu của Cấu hình và ghi thêm cỡ logo", () => {
    expect(sizedFooter("3 x 2 cm", false, "Hình do AI tạo ")).toBe("Hình do AI tạo • Logo khoảng 3 x 2 cm");
    expect(sizedFooter("3 x 2 cm", false, "")).toBe("Logo khoảng 3 x 2 cm");
  });

  it("ảnh đúng cỡ kiểu cũ, máy chủ tự ghép (D225): không nói là AI tạo", () => {
    expect(sizedFooter("3 x 2 cm", true, "Hình do AI tạo")).toBe("Ghép từ ảnh decal thật, logo khoảng 3 x 2 cm");
  });
});
