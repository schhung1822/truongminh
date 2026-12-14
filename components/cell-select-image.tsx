"use client";

import { useState } from "react";
import { CheckIcon } from "lucide-react";
import { cellRegions } from "@/lib/imaging/geometry";
import { cn } from "@/lib/utils";

/**
 * Một ô (chất liệu) trong ảnh catalog. `number` là số mẫu in trên ô. Chất liệu vẽ nhiều biến thể (D170) chiếm nhiều ô dùng chung
 * `number`, mỗi ô một `suffix` ("a".."d"): chữ in trên ô là "14b"; bấm ô nào cũng chọn chung chất liệu đó.
 */
export type SelectableCell = {
  number: number;
  suffix?: string;
  materialId: string;
  code: string;
  name: string;
  /** false: chất liệu đã bị xóa hoặc chưa có ảnh tham chiếu nên không chọn được (mặc định true) */
  usable?: boolean;
};

/**
 * Ảnh catalog có phủ vùng bấm lên từng ô, mỗi ô có một số: bấm để chọn hoặc bỏ chọn chất liệu của ô đó.
 * Vùng bấm đặt theo hình học ảnh thành phẩm (xem lib/imaging/geometry.ts).
 * Đặt `key` theo ảnh ở nơi dùng để kích thước được đo lại khi đổi ảnh.
 */
export function CellSelectImage<T extends SelectableCell>({
  url,
  alt,
  aspectRatio,
  cols,
  rows,
  cells,
  headerRatio,
  selected,
  onToggle,
  showNumbers = true,
}: {
  url: string;
  alt: string;
  aspectRatio: string;
  cols: number;
  rows: number;
  cells: T[];
  /** chiều cao đầu trang của ảnh này so với chiều rộng (ảnh vẽ bằng khung cũ có đầu trang cao hơn); bỏ trống = khung hiện tại */
  headerRatio?: number;
  /** id các chất liệu đang được chọn */
  selected: string[];
  onToggle: (cell: T) => void;
  /** false: ẩn số để xem ảnh rõ, vẫn bấm chọn được */
  showNumbers?: boolean;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const regions = size
    ? cellRegions({ finalWidth: size.w, finalHeight: size.h, aspectRatio, cols, rows, count: cells.length, headerRatio })
    : [];

  return (
    <div className="relative overflow-hidden rounded-lg border bg-white">
      <img
        src={url}
        alt={alt}
        className="block w-full"
        onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      />
      {regions.map((r) => {
        const cell = cells[r.index];
        const usable = cell.usable !== false;
        const on = selected.includes(cell.materialId);
        return (
          <button
            key={r.index}
            type="button"
            onClick={() => onToggle(cell)}
            disabled={!usable}
            aria-pressed={on}
            aria-label={`Số ${cell.number}${cell.suffix ?? ""}: ${cell.code} - ${cell.name}`}
            title={`${cell.number}${cell.suffix ?? ""}. ${cell.code} - ${cell.name}`}
            style={{ left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}
            className={cn(
              "absolute flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-primary",
              usable ? "hover:bg-primary/10" : "cursor-not-allowed bg-white/60",
              on && "bg-primary/20 ring-4 ring-primary ring-inset",
            )}
          >
            {(showNumbers || on) && (
              <span
                className={cn(
                  "flex h-[2.6rem] min-w-[2.6rem] items-center justify-center rounded-full px-1.5 text-lg font-bold shadow-md",
                  on ? "bg-primary text-primary-foreground" : "bg-black/60 text-white",
                  !usable && "bg-muted-foreground/60",
                )}
              >
                {on ? <CheckIcon className="size-6" /> : `${cell.number}${cell.suffix ?? ""}`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
