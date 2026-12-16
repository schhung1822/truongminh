import { describe, expect, it, vi } from "vitest";
import type { WebJob, WebReply } from "./worker-web";

/**
 * Worker của trang Xếp hình decal: chạy thử bằng cách giả lập `self` rồi gửi một WebJob thật (ảnh RGBA nền trong suốt).
 */

/** Ảnh iw x ih: hình tròn đặc ở giữa, nền trong suốt. */
function disc(iw: number, ih: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(iw * ih * 4);
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const inside = (x - iw / 2) ** 2 + (y - ih / 2) ** 2 <= (Math.min(iw, ih) / 2 - 2) ** 2;
      const o = (y * iw + x) * 4;
      d[o] = 200;
      d[o + 1] = 40;
      d[o + 2] = 40;
      d[o + 3] = inside ? 255 : 0;
    }
  }
  return d;
}

async function runJob(job: WebJob): Promise<WebReply[]> {
  const replies: WebReply[] = [];
  const g = globalThis as unknown as { self: { onmessage: ((e: { data: WebJob }) => void) | null; postMessage(m: WebReply): void } };
  g.self = { onmessage: null, postMessage: (m) => replies.push(m) };
  vi.resetModules(); // mỗi lần nạp lại để module gắn onmessage vào đúng `self` giả vừa tạo
  await import("./worker-web");
  g.self.onmessage!({ data: job });
  return replies;
}

describe("worker-web", () => {
  it("dựng đường cắt, xếp hàng lối, rồi xếp theo viền thật: các tin nhắn đúng thứ tự", async () => {
    const iw = 200;
    const ih = 200;
    const job: WebJob = {
      logos: [{ rgba: disc(iw, ih), iw, ih, widthMm: 25, heightMm: 25, qty: 1 }],
      cutline: { offsetMm: 1.5, bridgeMm: 1, gapMm: 2, tolerance: 40 },
      spec: { widthMm: 200, heightMm: 150, marginMm: 5, gapMm: 2 },
      cellMm: 1,
      anglesDeg: [0],
      fill: true,
      budgetMs: 500,
    };
    const r = await runJob(job);
    const kinds = r.map((m) => m.kind);
    expect(kinds[0]).toBe("cutlines");
    expect(kinds[1]).toBe("grid");
    expect(kinds[kinds.length - 1]).toBe("done");
    expect(kinds.includes("error")).toBe(false);

    const cut = r[0] as Extract<WebReply, { kind: "cutlines" }>;
    expect(cut.cutlines).toHaveLength(1);
    expect(cut.cutlines[0].rings.length).toBeGreaterThan(0);
    // hình tròn đường kính 25 mm nới 1,5 mm mỗi phía: diện tích gần π x 14² ≈ 615 mm2
    expect(cut.cutlines[0].areaMm2).toBeGreaterThan(560);
    expect(cut.cutlines[0].areaMm2).toBeLessThan(680);

    const grid = r[1] as Extract<WebReply, { kind: "grid" }>;
    expect(grid.sheets[0].placements.length).toBe(24); // hàng lối: 6 cột x 4 hàng hình vuông 28 mm, khe 2 mm
    const done = r[r.length - 1] as Extract<WebReply, { kind: "done" }>;
    expect(done.out.verifyError).toBeNull();
    // ô lưới 1 mm và chỉ 0,5 giây thì hình tròn chưa chắc hơn hàng lối; chỉ cần xếp được nhiều hình và qua kiểm tra lại
    expect(done.out.sheets[0].placements.length).toBeGreaterThan(15);
  });

  it("chỉ chạy bộ xếp khi đã có đường cắt: không dựng lại, không trả đường cắt và hàng lối; hạt giống khác cho đường tìm khác", async () => {
    const iw = 200;
    const ih = 200;
    const first = await runJob({
      logos: [{ rgba: disc(iw, ih), iw, ih, widthMm: 25, heightMm: 25, qty: 30 }],
      cutline: { offsetMm: 1.5, bridgeMm: 1, gapMm: 2, tolerance: 40 },
      spec: { widthMm: 200, heightMm: 150, marginMm: 5, gapMm: 2 },
      cellMm: 1,
      anglesDeg: [0, 90],
      fill: false,
      budgetMs: 300,
      seed: 7,
    });
    const cut = (first[0] as Extract<WebReply, { kind: "cutlines" }>).cutlines[0];
    const firstDone = first[first.length - 1] as Extract<WebReply, { kind: "done" }>;

    const more = await runJob({
      logos: [{ cutline: cut, qty: 30 }],
      spec: { widthMm: 200, heightMm: 150, marginMm: 5, gapMm: 2 },
      cellMm: 1,
      anglesDeg: [0, 90],
      fill: false,
      budgetMs: 300,
      seed: 8,
      order: firstDone.out.order,
      engineOnly: true,
    });
    const kinds = more.map((m) => m.kind);
    expect(kinds).not.toContain("cutlines");
    expect(kinds).not.toContain("grid");
    expect(kinds).not.toContain("error");
    const done = more[more.length - 1] as Extract<WebReply, { kind: "done" }>;
    expect(done.kind).toBe("done");
    expect(done.out.verifyError).toBeNull();
    expect(done.out.unplaced).toBe(0);
    expect(done.out.order).toHaveLength(30);
  });

  it("ảnh không có nội dung thì báo lỗi bằng tiếng Việt, kèm số thứ tự logo", async () => {
    const iw = 40;
    const ih = 40;
    const job: WebJob = {
      logos: [{ rgba: new Uint8ClampedArray(iw * ih * 4), iw, ih, widthMm: 10, heightMm: 10, qty: 1 }],
      cutline: { offsetMm: 1.5, bridgeMm: 1, gapMm: 2, tolerance: 40 },
      spec: { widthMm: 100, heightMm: 100, marginMm: 5, gapMm: 2 },
      cellMm: 1,
      anglesDeg: [0],
      fill: false,
      budgetMs: 200,
    };
    const r = await runJob(job);
    const err = r.find((m) => m.kind === "error") as Extract<WebReply, { kind: "error" }> | undefined;
    expect(err).toBeDefined();
    expect(err!.logo).toBe(0);
    expect(err!.error).toMatch(/nền|viền|hình/);
  });
});
