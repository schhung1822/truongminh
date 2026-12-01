"use client";

import { useCallback, useState } from "react";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Bề ngang một ô ảnh của lưới ở từng cỡ màn hình (2, 3, 4 rồi 6 cột, trừ menu bên trái và lề trang), để trình duyệt chọn
 * bản 236px hay 474px. Sửa số cột của lưới ở page.tsx thì sửa cả dòng này.
 */
const GRID_SIZES =
  "(min-width: 1280px) 220px, (min-width: 1024px) calc(25vw - 85px), (min-width: 768px) calc(33vw - 109px), (min-width: 640px) calc(33vw - 19px), calc(50vw - 22px)";

/**
 * Ảnh pin kiểu Pinterest: không ép tỉ lệ vuông, hiện đúng tỉ lệ ảnh gốc (masonry) sau khi tải xong.
 * Trong lúc chờ tải, giữ một khung tạm 3:4 có hiệu ứng skeleton để lưới không bị giật khi ảnh về.
 * Lưới chỉ tải bản thu nhỏ; bấm vào ảnh mới mở ảnh gốc (link bọc ngoài ở page.tsx).
 */
export function PinImage({ src, alt, isNew }: { src: string; alt: string; isNew?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const markLoaded = useCallback(() => setLoaded(true), []);

  return (
    <div className={cn("relative w-full overflow-hidden bg-muted", !loaded && "aspect-[3/4]")}>
      {isNew && <Badge className="absolute top-1.5 left-1.5 z-10">Mới</Badge>}
      {!loaded && <div className="absolute inset-0 animate-pulse bg-muted" />}
      <PinThumb
        src={src}
        alt={alt}
        sizes={GRID_SIZES}
        loading="lazy"
        onLoad={markLoaded}
        className={cn(
          "w-full transition-all duration-300 group-hover:scale-105",
          loaded ? "h-auto opacity-100" : "absolute inset-0 h-full object-cover opacity-0",
        )}
      />
    </div>
  );
}
