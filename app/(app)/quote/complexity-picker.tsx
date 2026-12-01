"use client";

import { useState } from "react";
import { CheckIcon, ImagesIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { COMPLEXITY_LABEL, COMPLEXITY_LEVELS, type ComplexityLevel } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";

export type ComplexitySampleView = { id: string; level: ComplexityLevel; url: string };

/** Mô tả ngắn của từng mức, để chọn được cả khi xưởng chưa có ảnh mẫu. */
export const COMPLEXITY_HINT: Record<ComplexityLevel, string> = {
  DON_GIAN: "ít nét, hình khối lớn, ít chữ",
  VUA: "vài chữ và một biểu tượng",
  PHUC_TAP: "nhiều chữ nhỏ, nhiều nét rời, họa tiết",
  RAT_PHUC_TAP: "chi tiết dày đặc, nét mảnh, hoa văn",
};

/** Số ảnh mẫu nhỏ hiện ngay dưới hàng nút (của mức đang chọn); muốn xem hết và xem to thì mở popup. */
const INLINE_SAMPLES = 6;

function Thumb({ url, alt, className }: { url: string; alt: string; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white", className)}>
      <img src={url} alt={alt} className="max-h-full max-w-full object-contain" loading="lazy" />
    </span>
  );
}

/**
 * Chọn mức phức tạp của logo (mặc định Vừa): một hàng bốn nút, bên dưới là mô tả và vài ảnh mẫu của mức đang chọn.
 * Có ảnh mẫu thì có thêm nút mở popup xem ảnh mẫu của cả bốn mức cạnh nhau, ảnh to, để so với logo của khách.
 * Mức này quyết định giây/cái tạm tính khi logo chưa có số đo; mức Rất phức tạp luôn kèm yêu cầu đo.
 */
export function ComplexityPicker({ value, onChange, samples }: { value: ComplexityLevel; onChange: (v: ComplexityLevel) => void; samples: ComplexitySampleView[] }) {
  const [open, setOpen] = useState(false);
  const mine = samples.filter((s) => s.level === value);

  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Mức phức tạp của logo" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
        {COMPLEXITY_LEVELS.map((l) => {
          const active = l === value;
          return (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={active}
              title={`${COMPLEXITY_LABEL[l]}: ${COMPLEXITY_HINT[l]}`}
              onClick={() => onChange(l)}
              className={cn(
                "flex min-h-8 items-center justify-center rounded-md px-1 py-1 text-center text-xs leading-tight font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                active ? "bg-background text-foreground shadow-sm ring-1 ring-foreground/10" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {COMPLEXITY_LABEL[l]}
            </button>
          );
        })}
      </div>

      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{COMPLEXITY_LABEL[value]}:</span> {COMPLEXITY_HINT[value]}.
        </p>
        {samples.length > 0 && (
          <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary underline underline-offset-2">
            <ImagesIcon className="size-3.5" aria-hidden />
            So với ảnh mẫu
          </button>
        )}
      </div>

      {mine.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {mine.slice(0, INLINE_SAMPLES).map((s) => (
            <Thumb key={s.id} url={s.url} alt={`Ảnh mẫu mức ${COMPLEXITY_LABEL[value]}`} className="size-9" />
          ))}
        </div>
      )}

      {samples.length > 0 && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="flex max-h-[92svh] flex-col gap-3 overflow-hidden sm:max-w-5xl">
            <DialogHeader className="pr-8">
              <DialogTitle>Ảnh mẫu của từng mức phức tạp</DialogTitle>
              <DialogDescription>So logo của khách với ảnh mẫu rồi bấm vào mức gần nhất.</DialogDescription>
            </DialogHeader>
            <ul className="-m-1 grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-1 sm:grid-cols-2 lg:grid-cols-4">
              {COMPLEXITY_LEVELS.map((l) => {
                const active = l === value;
                const list = samples.filter((s) => s.level === l);
                return (
                  <li key={l} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChange(l);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex h-full w-full flex-col gap-2 rounded-xl border p-3 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                        active && "border-primary ring-2 ring-primary",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{COMPLEXITY_LABEL[l]}</span>
                        {active && (
                          <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <CheckIcon className="size-3.5" />
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground first-letter:uppercase">{COMPLEXITY_HINT[l]}</span>
                      {list.length > 0 ? (
                        <span className="grid grid-cols-2 gap-1.5">
                          {list.map((s) => (
                            <Thumb key={s.id} url={s.url} alt={`Ảnh mẫu mức ${COMPLEXITY_LABEL[l]}`} className="aspect-square w-full rounded-lg" />
                          ))}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground italic">Chưa có ảnh mẫu</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
