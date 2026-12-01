/** Chỉ cho máy chủ tải ảnh từ CDN chính thức của Pinterest, không biến đường copy ảnh thành proxy tùy ý (SSRF). */
export function isPinterestImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && (url.hostname === "i.pinimg.com" || url.hostname.endsWith(".pinimg.com"));
  } catch {
    return false;
  }
}

/** Bề ngang bản thu nhỏ mà CDN của Pinterest có sẵn cho mọi pin (giữ nguyên tỉ lệ ảnh, không cắt). */
export type PinThumbSize = "236x" | "474x";

// https://i.pinimg.com/<cỡ>/<aa>/<bb>/<cc>/<mã 32 ký tự>.<đuôi>; cỡ dạng "1200x", "600x", "400x300"... (không đụng "originals")
const SIZED_PIN_IMAGE = /^(https:\/\/i\.pinimg\.com\/)\d+x\d*(\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32}\.[a-z0-9]+)$/;

/**
 * Địa chỉ bản thu nhỏ của một ảnh pin, để các ô ảnh nhỏ khỏi phải tải bản 1200px (đo thử: bản 1200px nặng trung bình
 * 108 KB, bản 236px chỉ 11 KB). CDN của Pinterest lưu mọi cỡ của một ảnh dưới cùng một đường dẫn, chỉ khác đoạn cỡ ở đầu,
 * nên chỉ việc đổi đoạn đó. Địa chỉ không đúng dạng này thì trả lại nguyên vẹn; nơi hiển thị vẫn nên quay về ảnh gốc khi
 * bản thu nhỏ tải lỗi (xem components/pinterest/pin-thumb.tsx).
 */
export function pinThumbUrl(sourceImageUrl: string, size: PinThumbSize = "236x"): string {
  const match = SIZED_PIN_IMAGE.exec(sourceImageUrl);
  return match ? `${match[1]}${size}${match[2]}` : sourceImageUrl;
}
