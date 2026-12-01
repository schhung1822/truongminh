"use client";

import { useCallback, useState } from "react";
import { pinThumbUrl } from "@/lib/pinterest/image-url";

type Props = {
  /** Địa chỉ ảnh gốc của pin (PinterestPin.sourceImageUrl). */
  src: string;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  /**
   * Bề ngang ô ảnh theo cú pháp `sizes` của <img>. Truyền vào thì trình duyệt tự chọn giữa bản 236px và 474px theo
   * màn hình (màn nét gấp đôi lấy bản lớn hơn). Bỏ trống thì luôn dùng bản 236px, đủ cho ô nhỏ hơn khoảng 120px.
   */
  sizes?: string;
  onLoad?: () => void;
};

/**
 * Ảnh pin cho các ô nhỏ: tải bản thu nhỏ từ CDN của Pinterest thay vì ảnh gốc 1200px. Bản thu nhỏ tải lỗi thì tự quay về
 * ảnh gốc, nên không có ô nào bị vỡ ảnh chỉ vì Pinterest thiếu một cỡ.
 */
export function PinThumb({ src, alt, className, loading, sizes, onLoad }: Props) {
  // Ghi địa chỉ đã lỗi (chứ không phải cờ đúng/sai) để ô ảnh được dùng lại cho pin khác thì thử bản thu nhỏ lại từ đầu.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const thumb = pinThumbUrl(src);
  const useThumb = thumb !== src && failedSrc !== src;

  // Ảnh có thể tải xong hoặc lỗi TRƯỚC khi React gắn onLoad/onError (trang vừa tải lại, ảnh nằm sẵn trong bộ nhớ đệm của
  // trình duyệt): lúc gắn vào phải tự xem trạng thái, nếu không ô ảnh kẹt mãi ở khung chờ hoặc ở ảnh vỡ.
  const attach = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img?.complete) return;
      if (img.naturalWidth > 0) onLoad?.();
      else if (pinThumbUrl(src) !== src) setFailedSrc(src);
    },
    [src, onLoad],
  );

  return (
    <img
      ref={attach}
      src={useThumb ? thumb : src}
      srcSet={useThumb && sizes ? `${thumb} 236w, ${pinThumbUrl(src, "474x")} 474w` : undefined}
      sizes={useThumb ? sizes : undefined}
      alt={alt}
      className={className}
      loading={loading}
      decoding="async"
      onLoad={onLoad}
      onError={useThumb ? () => setFailedSrc(src) : undefined}
    />
  );
}
