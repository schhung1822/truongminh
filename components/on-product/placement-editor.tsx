"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Box } from "@/lib/design/pieces";
import {
  boxOfZone,
  cleanBox,
  PLACEMENT_SIZES,
  PLACEMENT_ZONES,
  SIZE_LABELS,
  ZONE_LABELS,
  zoneOfBox,
  type LogoPlacement,
  type PlacementSize,
  type PlacementZone,
} from "@/lib/design/placement";
import { cn } from "@/lib/utils";

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/**
 * Chọn chỗ gắn logo trên một sản phẩm (D194). Có ảnh sản phẩm: kéo chuột (hoặc ngón tay) trên ảnh để vẽ khung, hoặc bấm một
 * trong 9 vùng và chọn cỡ. Chưa có ảnh (AI tự tạo sản phẩm): chỉ chọn vùng và cỡ. Khung vẽ được ưu tiên hơn vùng.
 */
export function PlacementEditor({ imageUrl, value, onChange }: { imageUrl?: string; value?: LogoPlacement; onChange: (p: LogoPlacement | undefined) => void }) {
  const area = useRef<HTMLDivElement>(null);
  const start = useRef<[number, number] | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);

  const shown: Box | null = draft ?? value?.box ?? (value?.zone ? boxOfZone(value.zone, value.size ?? "s") : null);
  const ghost = !draft && !value?.box && !!value?.zone;

  function point(e: React.PointerEvent): [number, number] {
    const r = area.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }
  function boxFrom(a: [number, number], b: [number, number]): Box {
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }

  function down(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = point(e);
    setDraft(boxFrom(start.current, start.current));
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    setDraft(boxFrom(start.current, point(e)));
  }
  function up(e: React.PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const box = cleanBox(boxFrom(start.current, point(e)));
    start.current = null;
    setDraft(null);
    // khung quá bé là bấm nhầm: giữ nguyên lựa chọn cũ
    if (box) onChange({ box });
  }

  function pickZone(zone: PlacementZone) {
    onChange({ zone, size: value?.size ?? "s" });
  }
  function pickSize(size: PlacementSize) {
    const zone = value?.zone ?? (value?.box ? zoneOfBox(value.box) : "mc");
    onChange({ zone, size });
  }

  const curZone = value?.box ? null : value?.zone;
  return (
    <div className="flex flex-col gap-4 sm:flex-row">
      {imageUrl && (
        <div className="flex flex-col gap-1.5">
          <div className="relative inline-block max-w-full self-start">
            <img src={imageUrl} alt="Ảnh sản phẩm" className="block max-h-80 max-w-full rounded-md border bg-muted select-none" draggable={false} />
            <div
              ref={area}
              role="application"
              aria-label="Kéo trên ảnh để vẽ khung chỗ gắn logo"
              className="absolute inset-0 cursor-crosshair touch-none rounded-md"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => {
                start.current = null;
                setDraft(null);
              }}
            >
              {shown && (
                <div
                  className={cn("pointer-events-none absolute border-2 border-dashed border-red-500", ghost ? "bg-red-500/5 opacity-70" : "bg-red-500/15")}
                  style={{ left: pct(shown[0]), top: pct(shown[1]), width: pct(shown[2] - shown[0]), height: pct(shown[3] - shown[1]) }}
                />
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Kéo trên ảnh để vẽ khung chỗ gắn logo (chính xác nhất). Khung đỏ chỉ để chỉ chỗ, không hiện trong ảnh kết quả.</p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{imageUrl ? "Hoặc chọn vùng trong ảnh" : "Vùng gắn (trong ảnh sản phẩm AI sẽ tạo)"}</span>
          <div className="grid w-fit grid-cols-3 gap-1" role="group" aria-label="Vùng gắn logo">
            {PLACEMENT_ZONES.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => pickZone(z)}
                aria-pressed={curZone === z}
                title={ZONE_LABELS[z]}
                className={cn("h-9 w-20 rounded-md border text-xs transition-colors hover:border-primary", curZone === z ? "border-primary bg-primary text-primary-foreground" : "bg-background")}
              >
                {ZONE_LABELS[z]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Cỡ logo</span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Cỡ logo">
            {PLACEMENT_SIZES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => pickSize(s)}
                aria-pressed={!value?.box && value?.size === s}
                disabled={!!value?.box}
                className={cn(
                  "h-9 rounded-md border px-3 text-xs transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-50",
                  !value?.box && value?.size === s ? "border-primary bg-primary text-primary-foreground" : "bg-background",
                )}
              >
                {SIZE_LABELS[s]}
              </button>
            ))}
          </div>
          {value?.box && <p className="text-xs text-muted-foreground">Đã vẽ khung: cỡ logo lấy theo khung.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)} disabled={!value}>
            Bỏ vị trí, để AI tự chọn
          </Button>
        </div>
      </div>
    </div>
  );
}
