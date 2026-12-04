import { ImagePlusIcon } from "lucide-react";
import { findGuideImage, GUIDE_IMAGE_FOLDER } from "@/lib/guide/images";
import { cn } from "@/lib/utils";

/** Số đánh dấu đặt lên ảnh; x, y tính theo phần trăm của khung ảnh (0-100), tâm vòng tròn nằm đúng điểm đó. */
export type FigureMark = { n: number; x: number; y: number };

/** Độ rộng tối đa của hình: ảnh chụp màn hình máy tính (đầy cột), ảnh chụp điện thoại, hoặc một hộp thoại nhỏ. */
const SIZE = {
  full: "",
  phone: "mx-auto w-full max-w-[17rem]",
  dialog: "mx-auto w-full max-w-md",
} as const;

/**
 * Một ô ảnh chụp màn hình của trang hướng dẫn. Ảnh lấy theo TÊN trong thư mục public/huong-dan/anh (xem lib/guide/images.ts):
 * có file thì hiện ảnh (kèm các số đánh dấu nếu có), chưa có file thì:
 *   - có `fallback` (ví dụ hình minh họa chat vẽ sẵn): hiện fallback, khi chạy dev ghi thêm tên file có thể thay vào;
 *   - không có `fallback`: khi chạy dev hiện khung ghi rõ cần ảnh gì và tên file, trên bản đã build thì không hiện gì.
 */
export function Figure({
  name,
  caption,
  need,
  marks = [],
  fallback,
  size = "full",
}: {
  name: string;
  caption: string;
  /** cần ảnh chụp cái gì, ghi trong khung chờ ảnh */
  need: string;
  marks?: FigureMark[];
  fallback?: React.ReactNode;
  size?: keyof typeof SIZE;
}) {
  const image = findGuideImage(name);
  const dev = process.env.NODE_ENV !== "production";
  const file = `${GUIDE_IMAGE_FOLDER}/${name}.png`;

  if (!image && fallback) {
    return (
      <div>
        {fallback}
        {dev && (
          <p className="mt-1.5 text-xs leading-5 text-neutral-400">
            Chỉ hiện khi chạy dev: có ảnh thật ({need}) thì đặt vào <code className="text-neutral-500">{file}</code> để thay hình minh họa này.
          </p>
        )}
      </div>
    );
  }

  if (!image) {
    if (!dev) return null;
    return (
      <figure className={SIZE[size]}>
        <div className="flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-5 py-6 text-center">
          <ImagePlusIcon className="size-6 text-neutral-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#d21628]">Chỗ để ảnh (chưa có file)</p>
          <p className="text-sm leading-5 text-neutral-600">{need}</p>
          <code className="rounded bg-white px-1.5 py-0.5 text-xs break-all text-neutral-500 ring-1 ring-neutral-200">{file}</code>
          <p className="text-xs leading-5 text-neutral-400">Khung này chỉ hiện khi chạy dev. Ảnh bỏ vào đây là công khai: che token, mã ghép nối, email trước.</p>
        </div>
        <figcaption className="mt-2 text-[13px] leading-5 text-neutral-500">{caption}</figcaption>
      </figure>
    );
  }

  return (
    <figure className={SIZE[size]}>
      <div className={cn("relative overflow-hidden border border-neutral-300 bg-neutral-100 shadow-sm", size === "phone" ? "rounded-2xl" : "rounded-xl")}>
        {/* Bấm vào ảnh là mở ảnh cỡ thật ở thẻ mới: ảnh chụp cả màn hình thu về bề ngang cột thì chữ nhỏ, cần xem lớn. */}
        <a href={image.src} target="_blank" rel="noopener" title="Bấm để xem ảnh cỡ lớn" className="block cursor-zoom-in">
          <img src={image.src} width={image.width} height={image.height} alt={caption} loading="lazy" decoding="async" className="block h-auto w-full" />
        </a>
        {marks.map((m) => (
          <span
            key={m.n}
            aria-hidden="true"
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
            className="absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#d21628] text-sm font-bold text-white shadow-md"
          >
            {m.n}
          </span>
        ))}
      </div>
      <figcaption className="mt-2 text-[13px] leading-5 text-neutral-500">{caption}</figcaption>
    </figure>
  );
}
