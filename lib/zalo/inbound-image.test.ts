import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { fetchInboundImage, jpegTwinUrl, MAX_INBOUND_BYTES, sniffImage } from "./inbound-image";

const picture = (width: number, height: number, format: "jpeg" | "png" | "webp" | "gif", channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: channels === 4 ? { r: 200, g: 20, b: 20, alpha: 0.5 } : "#c81414" } })
    [format]()
    .toBuffer();

/** Phần đầu của một file JPEG XL (dạng trần và dạng đóng hộp). */
const JXL_BARE = Buffer.from([0xff, 0x0a, 0x00, 0x10, 0x00, 0x00, 0x00, 0x00]);
const JXL_BOXED = Buffer.from([0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]);

type Answer = { status?: number; body?: Buffer; type?: string } | Error;
/** Máy chủ ảnh giả: trả lời theo địa chỉ, ghi lại các địa chỉ đã được gọi. */
function server(answers: Record<string, Answer | Answer[]>) {
  const asked: string[] = [];
  const fetcher = vi.fn(async (input: unknown) => {
    const url = String(input);
    asked.push(url);
    const entry = answers[url];
    const next = Array.isArray(entry) ? entry.shift() : entry;
    if (next instanceof Error) throw next;
    if (!next) return new Response("không có", { status: 404 });
    return new Response(next.body ? new Uint8Array(next.body) : null, { status: next.status ?? 200, headers: next.type ? { "content-type": next.type } : {} });
  });
  return { fetcher: fetcher as unknown as typeof fetch, asked };
}

describe("sniffImage", () => {
  it("nhận ra loại ảnh từ các byte đầu", async () => {
    expect(sniffImage(await picture(8, 8, "jpeg"))).toBe("jpg");
    expect(sniffImage(await picture(8, 8, "png"))).toBe("png");
    expect(sniffImage(await picture(8, 8, "webp"))).toBe("webp");
    expect(sniffImage(await picture(8, 8, "gif"))).toBe("gif");
    expect(sniffImage(JXL_BARE)).toBe("jxl");
    expect(sniffImage(JXL_BOXED)).toBe("jxl");
    expect(sniffImage(Buffer.from("<html>lỗi</html>"))).toBe("unknown");
    expect(sniffImage(Buffer.alloc(0))).toBe("unknown");
  });
});

describe("jpegTwinUrl", () => {
  it("đổi bản JPEG XL của Zalo sang bản JPEG nằm cạnh", () => {
    expect(jpegTwinUrl("https://photo.zdn.vn/hd/jxl/abc/def.jxl")).toBe("https://photo.zdn.vn/hd/jpg/abc/def.jpg");
    expect(jpegTwinUrl("https://photo.zdn.vn/gr/jxl/abc.jxl?jxlstatus=1&k=Ab_c")).toBe("https://photo.zdn.vn/gr/jpg/abc.jpg?k=Ab_c");
    expect(jpegTwinUrl("https://photo.zdn.vn/x/abc.JXL")).toBe("https://photo.zdn.vn/x/abc.jpg");
  });
  it("link không phải JPEG XL thì không có bản khác", () => {
    expect(jpegTwinUrl("https://photo.zdn.vn/gr/jpg/abc.jpg")).toBeNull();
    expect(jpegTwinUrl("https://photo.zdn.vn/abc?type=jxl")).toBeNull();
    expect(jpegTwinUrl("không phải link")).toBeNull();
  });
});

describe("fetchInboundImage", () => {
  it("lấy được ảnh dù máy chủ báo loại lạ", async () => {
    const jpg = await picture(60, 40, "jpeg");
    const { fetcher } = server({ "https://z/a": { body: jpg, type: "application/octet-stream" } });
    const got = await fetchInboundImage("https://z/a", fetcher);
    expect(got).toEqual({ ok: true, data: jpg, ext: "jpg" });
  });

  it("ảnh HD dạng JPEG XL: lấy bản JPEG nằm cạnh, không cần tải bản JXL", async () => {
    const jpg = await picture(60, 40, "jpeg");
    const { fetcher, asked } = server({ "https://z/hd/jpg/a.jpg": { body: jpg }, "https://z/hd/jxl/a.jxl": { body: JXL_BARE, type: "image/jpeg" } });
    const got = await fetchInboundImage("https://z/hd/jxl/a.jxl", fetcher);
    expect(got.ok && got.ext).toBe("jpg");
    expect(asked).toEqual(["https://z/hd/jpg/a.jpg"]);
  });

  it("không có bản JPEG và file là JPEG XL: báo lý do rõ, không nhận bừa", async () => {
    const { fetcher } = server({ "https://z/hd/jxl/a.jxl": { body: JXL_BARE, type: "image/jpeg" } });
    const got = await fetchInboundImage("https://z/hd/jxl/a.jxl", fetcher);
    expect(got.ok).toBe(false);
    if (!got.ok) {
      expect(got.reason).toContain("bản JPG");
      expect(got.reason).toContain("HTTP 404");
      expect(got.reason).toContain("JPEG XL");
    }
  });

  it("lỗi mạng hoặc máy chủ trục trặc thì thử lại một lần", async () => {
    const jpg = await picture(20, 20, "jpeg");
    const flaky = server({ "https://z/a": [new Error("đứt mạng"), { body: jpg }] });
    expect((await fetchInboundImage("https://z/a", flaky.fetcher)).ok).toBe(true);
    expect(flaky.asked).toHaveLength(2);
    const down = server({ "https://z/a": [{ status: 503 }, { status: 503 }] });
    const got = await fetchInboundImage("https://z/a", down.fetcher);
    expect(!got.ok && got.reason).toContain("HTTP 503");
    expect(down.asked).toHaveLength(2);
  });

  it("bị từ chối (4xx) thì không thử lại; link không phải https thì không tải", async () => {
    const gone = server({});
    expect((await fetchInboundImage("https://z/a", gone.fetcher)).ok).toBe(false);
    expect(gone.asked).toHaveLength(1);
    const http = server({});
    expect((await fetchInboundImage("http://z/a", http.fetcher)).ok).toBe(false);
    expect(http.asked).toHaveLength(0);
  });

  it("ảnh to quá cỡ được thu nhỏ thay vì bỏ; ảnh có nền trong suốt vẫn giữ PNG", async () => {
    const wide = server({ "https://z/a": { body: await picture(6000, 1000, "jpeg") } });
    const a = await fetchInboundImage("https://z/a", wide.fetcher);
    expect(a.ok && a.ext).toBe("jpg");
    if (a.ok) expect((await sharp(a.data).metadata()).width).toBe(4096);
    const clear = server({ "https://z/b": { body: await picture(5000, 500, "png", 4) } });
    const b = await fetchInboundImage("https://z/b", clear.fetcher);
    expect(b.ok && b.ext).toBe("png");
    if (b.ok) expect((await sharp(b.data).metadata()).hasAlpha).toBe(true);
  });

  it("GIF được đổi sang dạng dùng được", async () => {
    const { fetcher } = server({ "https://z/a": { body: await picture(30, 30, "gif") } });
    const got = await fetchInboundImage("https://z/a", fetcher);
    expect(got.ok).toBe(true);
    if (got.ok) expect(["jpg", "png"]).toContain(got.ext);
  });

  it("file không phải ảnh, rỗng, hoặc quá nặng: báo lý do", async () => {
    const html = server({ "https://z/a": { body: Buffer.from("<html>hết hạn</html>"), type: "text/html" } });
    const a = await fetchInboundImage("https://z/a", html.fetcher);
    expect(!a.ok && a.reason).toContain("không đọc được file ảnh");
    expect(!a.ok && a.reason).toContain("text/html");
    const empty = server({ "https://z/a": [{ body: Buffer.alloc(0) }, { body: Buffer.alloc(0) }] });
    const b = await fetchInboundImage("https://z/a", empty.fetcher);
    expect(!b.ok && b.reason).toContain("rỗng");
    const huge = server({ "https://z/a": { body: Buffer.alloc(MAX_INBOUND_BYTES + 1) } });
    const c = await fetchInboundImage("https://z/a", huge.fetcher);
    expect(!c.ok && c.reason).toContain("quá giới hạn");
  });
});
