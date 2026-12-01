import { describe, expect, it } from "vitest";
import { isPinterestImageUrl, pinThumbUrl } from "./image-url";

describe("isPinterestImageUrl", () => {
  it("chỉ nhận HTTPS từ CDN pinimg chính thức", () => {
    expect(isPinterestImageUrl("https://i.pinimg.com/1200x/aa/bb/image.jpg")).toBe(true);
    expect(isPinterestImageUrl("https://images.pinimg.com/image.webp")).toBe(true);
    expect(isPinterestImageUrl("http://i.pinimg.com/image.jpg")).toBe(false);
    expect(isPinterestImageUrl("https://pinimg.com.evil.example/image.jpg")).toBe(false);
    expect(isPinterestImageUrl("https://127.0.0.1/internal")).toBe(false);
    expect(isPinterestImageUrl("not-a-url")).toBe(false);
  });
});

describe("pinThumbUrl", () => {
  const path = "/d5/3b/01/d53b014d86a6b6761bf649a0ed813c2b.jpg";

  it("đổi đoạn cỡ ảnh sang bản thu nhỏ, giữ nguyên phần còn lại", () => {
    expect(pinThumbUrl(`https://i.pinimg.com/1200x${path}`)).toBe(`https://i.pinimg.com/236x${path}`);
    expect(pinThumbUrl(`https://i.pinimg.com/1200x${path}`, "474x")).toBe(`https://i.pinimg.com/474x${path}`);
    expect(pinThumbUrl(`https://i.pinimg.com/600x${path}`)).toBe(`https://i.pinimg.com/236x${path}`);
  });

  it("nhận cả cỡ bị cắt mà Pinterest trả về (400x300, 150x150)", () => {
    expect(pinThumbUrl(`https://i.pinimg.com/400x300${path}`)).toBe(`https://i.pinimg.com/236x${path}`);
    expect(pinThumbUrl(`https://i.pinimg.com/150x150${path}`, "474x")).toBe(`https://i.pinimg.com/474x${path}`);
  });

  it("địa chỉ không đúng dạng thì trả lại nguyên vẹn", () => {
    const untouched = [
      `https://i.pinimg.com/originals${path}`, // ảnh gốc có thể là png/gif, bản thu nhỏ lại mang đuôi khác
      `https://evil.example/1200x${path}`,
      `http://i.pinimg.com/1200x${path}`,
      "https://i.pinimg.com/1200x/aa/bb/image.jpg",
      `https://i.pinimg.com/1200x${path}?x=1`,
      "not-a-url",
      "",
    ];
    for (const url of untouched) expect(pinThumbUrl(url)).toBe(url);
  });
});
