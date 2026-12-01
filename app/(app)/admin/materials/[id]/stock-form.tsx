"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDong, type StockFormValues } from "@/lib/materials/stock";
import { saveMaterialStockAction } from "../stock-actions";

const HISTORY_NOTE = "Mọi thay đổi được ghi ở Quản trị > Thiết lập báo giá > Lịch sử thay đổi.";

const same = (a: StockFormValues, b: StockFormValues) =>
  a.widthCm === b.widthCm && a.heightCm === b.heightCm && a.price === b.price && a.edgeMarginMm === b.edgeMarginMm && a.gapMm === b.gapMm && a.allowRotate === b.allowRotate;

/** Chỉ để xem trước số tiền đang gõ; máy chủ mới là nơi kiểm tra chính thức. */
function pricePreview(text: string): string | null {
  const s = text.trim();
  if (s === "" || (s.includes(",") && s.includes("."))) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? `${formatDong(n)} đồng` : null;
}

/**
 * Mục "Giá báo giá" của trang sửa chất liệu. Vật liệu của xưởng là CUỘN: khổ (cm) và giá 1 mét dài nhập ở Thiết lập báo giá >
 * Vật liệu, ở đây chỉ hiện tóm tắt và đường dẫn sang đó; lề, khe, cho xoay sửa được tại chỗ. Vật liệu dạng tấm (hiếm) thì có
 * thêm ô kích thước tấm và giá tấm. Lưu riêng bằng nút của mục này (qua saveMaterialStock ở máy chủ, có ghi lịch sử).
 */
export function MaterialStockForm({
  materialId,
  initial,
  roll,
}: {
  materialId: string;
  initial: StockFormValues;
  /** vật liệu cuộn: mã để dẫn sang bảng vật liệu và tóm tắt khổ, giá (null khi chưa có khổ nào); null = vật liệu dạng tấm */
  roll: { code: string; summary: string | null } | null;
}) {
  const [values, setValues] = useState<StockFormValues>(initial);
  const [saved, setSaved] = useState<StockFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = !same(values, saved);
  const preview = pricePreview(values.price);

  const set = <K extends keyof StockFormValues>(key: K, value: StockFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setError(null);
  };

  function save() {
    setError(null);
    startTransition(async () => {
      const r = await saveMaterialStockAction(materialId, values);
      if (r.error) {
        setError(r.error);
        return;
      }
      if (r.values) {
        setValues(r.values);
        setSaved(r.values);
      }
      toast.success(r.ok ?? "Đã lưu.");
    });
  }

  /** Enter trong một ô của mục này thì lưu mục này, không để nó gửi form "Lưu chất liệu" bao bên ngoài. */
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.target.type === "checkbox") return;
    e.preventDefault();
    if (dirty && !pending) save();
  }

  // Không dùng thẻ <form>: mục này nằm trong <form> của trang sửa chất liệu, mà form lồng form là HTML sai (trình duyệt bỏ thẻ
  // form bên trong khi đọc HTML của máy chủ, React báo lỗi hydration).
  return (
    <div role="group" onKeyDown={onKeyDown} className="flex flex-col gap-3" aria-labelledby="stock-title">
      <div>
        <h2 id="stock-title" className="sr-only">
          Giá báo giá
        </h2>
        <p className="text-xs text-muted-foreground">{HISTORY_NOTE}</p>
        <p className="text-xs text-muted-foreground">Mục này có nút lưu riêng bên dưới, không nằm trong nút &quot;Lưu chất liệu&quot; ở tab khác.</p>
      </div>

      {roll && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Vật liệu cuộn: giá tính theo 1 mét dài của từng khổ</p>
            <p className={roll.summary ? "text-sm tabular-nums" : "text-sm text-red-700 dark:text-red-400"}>{roll.summary ?? "Chưa nhập khổ và giá 1 mét: công cụ báo giá chưa ra giá cho chất liệu này."}</p>
          </div>
          <Link href={`/admin/quoting/materials?q=${encodeURIComponent(roll.code)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Nhập khổ và giá 1 mét
          </Link>
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!roll && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stockWidthCm">Rộng tấm (cm)</Label>
              <Input id="stockWidthCm" inputMode="decimal" autoComplete="off" placeholder="Chưa có" value={values.widthCm} onChange={(e) => set("widthCm", e.target.value)} className="h-10" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stockHeightCm">Cao tấm (cm)</Label>
              <Input id="stockHeightCm" inputMode="decimal" autoComplete="off" placeholder="Chưa có" value={values.heightCm} onChange={(e) => set("heightCm", e.target.value)} className="h-10" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="stockPrice">Giá một tấm (đồng)</Label>
              <Input id="stockPrice" inputMode="decimal" autoComplete="off" placeholder="Chưa có" value={values.price} onChange={(e) => set("price", e.target.value)} className="h-10" />
              <p className="text-xs text-muted-foreground">{preview ?? "Gõ số liền, không dấu chấm ngăn nghìn."}</p>
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="stockEdgeMarginMm">Lề từ mép tới logo (mm)</Label>
          <Input id="stockEdgeMarginMm" inputMode="decimal" autoComplete="off" placeholder="Dùng mặc định chung" value={values.edgeMarginMm} onChange={(e) => set("edgeMarginMm", e.target.value)} className="h-10" />
          <p className="text-xs text-muted-foreground">Phần chừa ở mép, không đặt logo vào. Để trống thì dùng lề mặc định chung.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="stockGapMm">Khe giữa hai logo (mm)</Label>
          <Input id="stockGapMm" inputMode="decimal" autoComplete="off" placeholder="Dùng mặc định chung" value={values.gapMm} onChange={(e) => set("gapMm", e.target.value)} className="h-10" />
          <p className="text-xs text-muted-foreground">Để trống thì dùng khe mặc định chung.</p>
        </div>
        <label className="flex items-center gap-2 self-center text-sm">
          <input type="checkbox" checked={values.allowRotate} onChange={(e) => set("allowRotate", e.target.checked)} className="size-4" />
          Cho phép xoay logo 90° khi xếp
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} className="h-10 px-5" disabled={pending || !dirty}>
          {pending && <Loader2Icon className="animate-spin" />}
          {pending ? "Đang lưu..." : roll ? "Lưu lề, khe, cho xoay" : "Lưu thông số tấm"}
        </Button>
        {dirty && !pending && <span className="text-xs text-amber-700">Có thay đổi chưa lưu.</span>}
      </div>
    </div>
  );
}
