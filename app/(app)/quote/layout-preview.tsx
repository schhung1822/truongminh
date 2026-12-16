import type { Placement } from "@/lib/nesting";
import { ringsToPath } from "@/lib/nesting/cut/rings";
import type { CutPayload } from "@/lib/nesting/types";
import { cn } from "@/lib/utils";
import { fmtCm } from "./format";
import type { QuoteLayoutStock } from "./layout-svg";

/** Mã ngắn từ chuỗi, để đặt id cho clipPath mà không cần hook (hai hình khác nhau không trùng id). */
function hashId(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Phép đặt của một hình xếp theo viền thật lên tấm: dời rồi xoay quanh gốc của đường cắt (cùng chiều với rotate() của SVG). */
const cutTransform = (i: { deg: number; tx: number; ty: number }): string => `translate(${Math.round(i.tx * 100) / 100} ${Math.round(i.ty * 100) / 100})${i.deg % 360 === 0 ? "" : ` rotate(${Math.round(i.deg * 100) / 100})`}`;

/** Quá số logo này thì không vẽ ảnh thật bên trong từng ô (nặng máy), chỉ vẽ khung chữ nhật. */
export const MAX_IMAGE_PLACEMENTS = 150;
/** Quá số logo này thì không ghi số thứ tự trong ô (chữ quá nhỏ, không đọc được). */
const MAX_NUMBERED = 80;

/**
 * Hình xem trước bố cục xếp logo trên tấm (SVG, đơn vị mm, gốc ở góc trên-trái của tấm).
 * Thuần trình bày: không trạng thái, không gọi máy chủ. Ô xanh = xếp thẳng, ô cam = xoay 90 độ.
 * Ảnh logo thật chỉ là hình minh họa gần đúng (ảnh có thể có viền trong suốt quanh phần nội dung).
 */
export function LayoutPreview({
  stock,
  placements,
  logoUrl,
  showImages = false,
  cut,
  segment = false,
  className,
}: {
  stock: QuoteLayoutStock | null;
  placements: Placement[];
  logoUrl?: string | null;
  showImages?: boolean;
  /** xếp theo viền thật: vẽ đường cắt thật của từng logo thay cho khung chữ nhật */
  cut?: CutPayload;
  /** cuộn cắt từng đoạn: hình là MỘT đoạn cuộn, không phải cả tấm */
  segment?: boolean;
  className?: string;
}) {
  if (!stock || !(stock.widthMm > 0) || !(stock.heightMm > 0)) {
    return (
      <p className={cn("rounded-lg border border-dashed p-4 text-sm text-muted-foreground", className)}>
        Báo giá này không lưu kích thước tấm nên không vẽ được hình xem trước.
      </p>
    );
  }

  const W = stock.widthMm;
  const H = stock.heightMm;
  const big = Math.max(W, H);
  const fs = big / 32; // cỡ chữ nhãn (mm của hệ tọa độ vẽ)
  const padL = fs * 2.3;
  const padT = fs * 2.3;
  const pad = fs * 0.6;
  const margin = Math.max(0, stock.edgeMarginMm);
  const items = placements.filter((p) => [p.x, p.y, p.width, p.height].every((v) => Number.isFinite(v)));
  // xếp theo viền thật: số logo xoay đếm theo góc thật (có cả 180°, 270°), không theo khung chữ nhật
  const cutItems = cut ? cut.items.filter((c) => [c.deg, c.tx, c.ty].every((v) => Number.isFinite(v))) : null;
  const rotated = cutItems ? cutItems.filter((c) => c.deg % 360 !== 0).length : items.filter((p) => p.rotation === 90).length;
  const total = cutItems ? cutItems.length : items.length;
  const withImages = !!logoUrl && showImages && total <= MAX_IMAGE_PLACEMENTS;
  const numbered = !withImages && !cutItems && items.length <= MAX_NUMBERED;
  const cutPath = cut && cutItems ? ringsToPath(cut.rings) : null;
  const clipId = cutPath ? `cutclip-${hashId(cutPath)}` : null;

  return (
    <figure className={cn("flex flex-col gap-2", className)}>
      <svg
        viewBox={`${-padL} ${-padT} ${W + padL + pad} ${H + padT + pad}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Bố cục xếp ${total} logo trên tấm ${fmtCm(W)} x ${fmtCm(H)} cm`}
        className="mx-auto block h-auto max-h-[70vh] w-full rounded-lg border bg-card"
      >
        <text x={W / 2} y={-fs * 0.7} fontSize={fs} textAnchor="middle" className="fill-muted-foreground">
          {fmtCm(W)} cm
        </text>
        <text transform={`translate(${-fs * 0.7} ${H / 2}) rotate(-90)`} fontSize={fs} textAnchor="middle" className="fill-muted-foreground">
          {fmtCm(H)} cm
        </text>

        <rect x={0} y={0} width={W} height={H} className="fill-muted/40 stroke-foreground/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {margin > 0 && W - margin * 2 > 0 && H - margin * 2 > 0 && (
          <rect
            x={margin}
            y={margin}
            width={W - margin * 2}
            height={H - margin * 2}
            fill="none"
            className="stroke-muted-foreground"
            strokeWidth={1}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {cut && cutItems && cutPath && clipId && (
          <>
            {withImages && (
              <defs>
                <clipPath id={clipId}>
                  <path d={cutPath} />
                </clipPath>
              </defs>
            )}
            {cutItems.map((c, i) => {
              const isRot = c.deg % 360 !== 0;
              const [x0, y0, x1, y1] = cut.crop;
              // ảnh gốc phủ cả phần trống quanh logo: đặt sao cho khung bao nội dung [x0,y0,x1,y1] của ảnh trùng khung (0,0)-(w,h) của đường cắt
              const iw = cut.widthMm / Math.max(1e-6, x1 - x0);
              const ih = cut.heightMm / Math.max(1e-6, y1 - y0);
              return (
                <g key={i} transform={cutTransform(c)}>
                  <path
                    d={cutPath}
                    className={isRot ? "fill-orange-100 stroke-orange-500 dark:fill-orange-950 dark:stroke-orange-400" : "fill-sky-100 stroke-sky-600 dark:fill-sky-950 dark:stroke-sky-400"}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                  />
                  {withImages && (
                    <g clipPath={`url(#${clipId})`}>
                      <image href={logoUrl!} x={-x0 * iw} y={-y0 * ih} width={iw} height={ih} preserveAspectRatio="none" />
                    </g>
                  )}
                </g>
              );
            })}
          </>
        )}

        {!cutItems && items.map((p, i) => {
          const isRot = p.rotation === 90;
          const cx = p.x + p.width / 2;
          const cy = p.y + p.height / 2;
          const nfs = Math.max(1, Math.min(fs, Math.min(p.width, p.height) * 0.4));
          return (
            <g key={i}>
              <rect
                x={p.x}
                y={p.y}
                width={p.width}
                height={p.height}
                className={
                  isRot
                    ? "fill-orange-100 stroke-orange-500 dark:fill-orange-950 dark:stroke-orange-400"
                    : "fill-sky-100 stroke-sky-600 dark:fill-sky-950 dark:stroke-sky-400"
                }
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              {withImages &&
                (isRot ? (
                  // logo xoay 90 độ: vẽ ảnh theo kích thước chưa xoay (dài/ngắn đổi chỗ) rồi xoay quanh tâm ô
                  <image
                    href={logoUrl!}
                    x={cx - p.height / 2}
                    y={cy - p.width / 2}
                    width={p.height}
                    height={p.width}
                    preserveAspectRatio="xMidYMid meet"
                    transform={`rotate(90 ${cx} ${cy})`}
                  />
                ) : (
                  <image href={logoUrl!} x={p.x} y={p.y} width={p.width} height={p.height} preserveAspectRatio="xMidYMid meet" />
                ))}
              {numbered && (
                <text x={cx} y={cy + nfs * 0.35} fontSize={nfs} textAnchor="middle" className="fill-foreground/80">
                  {i + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {segment ? "Đoạn" : "Tấm"} {fmtCm(W)} x {fmtCm(H)} cm · {total} logo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-sm border border-sky-600 bg-sky-100 dark:bg-sky-950" aria-hidden />
          Xếp thẳng ({total - rotated})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-sm border border-orange-500 bg-orange-100 dark:bg-orange-950" aria-hidden />
          {cut ? "Xoay" : "Xoay 90°"} ({rotated})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0 w-4 border-t border-dashed border-muted-foreground" aria-hidden />
          Lề tấm {fmtCm(margin, true)} cm
        </span>
      </figcaption>
    </figure>
  );
}
