"use client";

import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PIECES_PICK_MAX, type Piece } from "@/lib/design/pieces";
import { cn } from "@/lib/utils";

/**
 * Ảnh mẫu có nhiều thiết kế (D193): hiện cả tấm mẫu, mỗi thiết kế AI khoanh được là một ô đánh số, sale bấm để chọn. Số trên ô
 * đã chọn là thứ tự chọn, cũng là thứ tự các mẫu trong ảnh kết quả.
 */
export function SamplePieces({
  url,
  pieces,
  picked,
  whole,
  onToggle,
  onWhole,
}: {
  url: string;
  pieces: Piece[];
  picked: number[];
  /** true = bỏ qua việc tách, dùng cả tấm ảnh như một mẫu */
  whole: boolean;
  onToggle: (index: number) => void;
  onWhole: (whole: boolean) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>Ảnh mẫu có {pieces.length} thiết kế</span>
          {!whole && (
            <span className="text-sm font-normal text-muted-foreground">
              Đã chọn {picked.length}/{PIECES_PICK_MAX}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2.5">
        {!whole && (
          <>
            <p className="text-sm text-muted-foreground">
              Bấm vào mẫu khách muốn, tối đa {PIECES_PICK_MAX}. Chọn 1 mẫu: mỗi logo một ảnh theo mẫu đó. Chọn 2 mẫu: một ảnh, mỗi logo đủ cả 2 mẫu. Chọn {PIECES_PICK_MAX} mẫu: mỗi logo một ảnh gồm {PIECES_PICK_MAX} mẫu.
            </p>
            <div className="relative mx-auto w-fit max-w-full">
              <img src={url} alt="Bảng mẫu" className="block max-h-[34rem] max-w-full rounded-lg" />
              {pieces.map((p, i) => {
                const order = picked.indexOf(i);
                const on = order >= 0;
                const label = p.name || `Mẫu ${i + 1}`;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onToggle(i)}
                    aria-pressed={on}
                    aria-label={on ? `Bỏ chọn ${label}` : `Chọn ${label}`}
                    title={label}
                    className={cn("absolute rounded-md border-2 transition-colors", on ? "border-primary bg-primary/20 ring-2 ring-white" : "border-white/70 hover:border-primary hover:bg-primary/10")}
                    style={{ left: `${p.box[0] * 100}%`, top: `${p.box[1] * 100}%`, width: `${(p.box[2] - p.box[0]) * 100}%`, height: `${(p.box[3] - p.box[1]) * 100}%` }}
                  >
                    <span className={cn("absolute top-0 left-0 flex size-5 items-center justify-center rounded-br-md text-xs font-semibold", on ? "bg-primary text-primary-foreground" : "bg-black/65 text-white")}>
                      {on ? order + 1 : <CheckIcon className="size-3 opacity-40" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button type="button" variant="outline" size="sm" onClick={() => onWhole(!whole)}>
            {whole ? "Chọn từng mẫu trong ảnh" : "Dùng nguyên ảnh mẫu"}
          </Button>
          <span className="text-xs text-muted-foreground">
            {whole ? "Cả tấm ảnh được coi là một mẫu." : "Ô khoanh bị lệch thì cắt riêng mẫu đó rồi dán (Ctrl+V) làm ảnh mẫu."}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
