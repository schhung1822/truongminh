"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CheckIcon, Loader2Icon, SparklesIcon, UploadIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { PinLibraryBrowser, usePinLibrary } from "@/components/pinterest/pin-library";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { uploadRefImage, type UploadedRef } from "@/components/ref-upload";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ON_PRODUCT_MAX_PRODUCTS, validateOnProductRequest } from "@/lib/design/reference";
import { estimateCost, formatCostLabel } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { createOnProductSessionAction } from "../../actions";
import type { QuotaInfo } from "../../new/sheets-steps";
import type { PickerPin } from "../design/pinterest-actions";

/** Một ảnh logo đã tạo xong của phiên logo theo mẫu. */
export type PieceOption = { id: string; label: string; url: string };

const IMAGE_TYPES = "image/jpeg,image/png,image/webp";

/**
 * Form "Gắn logo lên sản phẩm" (D146): 1. chọn ảnh logo đã tạo, 2. sản phẩm (ảnh tải lên và/hoặc mẫu trong kho Pinterest),
 * 3. xác nhận. Mỗi (ảnh logo x sản phẩm) ra một ảnh.
 */
export function OnProductForm({
  parentSessionId,
  logoId,
  pieces,
  initialSelected,
  resolution,
  imageModel,
  quota,
  showCost,
}: {
  parentSessionId: string;
  /** logo của phiên: để tải ảnh sản phẩm vào đúng thương hiệu và gợi ý pin khách đã thích */
  logoId: string;
  pieces: PieceOption[];
  initialSelected: string[];
  resolution: string;
  imageModel: string;
  quota: QuotaInfo;
  showCost: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(initialSelected);
  const [uploads, setUploads] = useState<UploadedRef[]>([]);
  const [uploading, setUploading] = useState(false);
  const [pins, setPins] = useState<PickerPin[]>([]);
  const [productName, setProductName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const lib = usePinLibrary(logoId);

  useEffect(() => {
    lib.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ nạp kho mẫu một lần lúc mở trang
  }, []);

  const productCount = uploads.length + pins.length;
  const total = selected.length * productCount;
  const problem = selected.length > 0 && productCount > 0 ? validateOnProductRequest({ sourceCount: selected.length, productCount }) : null;
  const overQuota = quota !== null && total > quota.left;
  const cost = estimateCost(imageModel, Array<string>(total).fill(resolution));
  const canStart = selected.length > 0 && productCount > 0 && !problem && !overQuota && !pending && !uploading;

  function togglePiece(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function togglePin(pin: PickerPin) {
    setPins((cur) => (cur.some((p) => p.id === pin.id) ? cur.filter((p) => p.id !== pin.id) : cur.length + uploads.length < ON_PRODUCT_MAX_PRODUCTS ? [...cur, pin] : cur));
  }

  async function addUploads(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const room = ON_PRODUCT_MAX_PRODUCTS - productCount;
    const files = [...(input.files ?? [])];
    if (files.length === 0) return;
    setError(null);
    if (files.length > room) toast.warning(`Một lượt gắn tối đa ${ON_PRODUCT_MAX_PRODUCTS} sản phẩm, chỉ nhận ${Math.max(0, room)} ảnh đầu.`);
    setUploading(true);
    for (const file of files.slice(0, Math.max(0, room))) {
      const r = await uploadRefImage(logoId, file);
      if ("error" in r) setError(`${file.name}: ${r.error}`);
      else setUploads((cur) => [...cur, r.image]);
    }
    setUploading(false);
    input.value = "";
  }

  function start() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createOnProductSessionAction({
          parentSessionId,
          sourceImageIds: selected,
          productPaths: uploads.map((u) => u.key),
          pinIds: pins.map((p) => p.id),
          productName,
          note,
        });
        if (r.error || !r.sessionId) return setError(r.error ?? "Không tạo được lượt gắn logo.");
        toast.success("Đã bắt đầu gắn logo lên sản phẩm. Đang chuyển sang màn hình theo dõi tiến độ...");
        router.push(`/sessions/${r.sessionId}`);
      } catch (e) {
        console.error("Bắt đầu gắn logo lên sản phẩm thất bại:", e);
        setError("Không gọi được máy chủ: có thể mất mạng, máy chủ đang khởi động lại, hoặc trang này mở từ trước một bản cập nhật. Hãy tải lại trang (F5) rồi bấm lại.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>1. Ảnh logo đã tạo</CardTitle>
          <CardDescription>Tick các ảnh logo muốn gắn lên sản phẩm. Mỗi ảnh logo sẽ được gắn lên từng sản phẩm bạn chọn ở bước 2.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {pieces.map((p) => {
              const on = selected.includes(p.id);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => togglePiece(p.id)}
                    aria-pressed={on}
                    className={cn("relative flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors", on ? "border-primary ring-2 ring-primary" : "hover:border-primary")}
                  >
                    <img src={p.url} alt={p.label} className="aspect-square w-full bg-muted object-contain" loading="lazy" />
                    <span className="truncate px-2 py-1.5 text-xs">{p.label}</span>
                    {on && (
                      <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <CheckIcon className="size-3.5" />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Sản phẩm cần gắn logo</CardTitle>
          <CardDescription>
            Tải ảnh sản phẩm của khách lên, hoặc chọn mẫu sản phẩm có sẵn trong kho Pinterest, hoặc cả hai (tối đa {ON_PRODUCT_MAX_PRODUCTS} sản phẩm). AI giữ nguyên sản phẩm và
            khung cảnh trong ảnh, chỉ gắn thêm tấm logo.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <section className="flex flex-col gap-2" aria-label="Ảnh sản phẩm tải lên">
            <h3 className="font-medium">Ảnh sản phẩm tải lên</h3>
            <input ref={fileInput} type="file" accept={IMAGE_TYPES} multiple className="sr-only" onChange={addUploads} aria-label="Chọn ảnh sản phẩm" />
            <div className="flex flex-wrap items-center gap-3">
              {uploads.map((u) => (
                <div key={u.key} className="relative size-24 overflow-hidden rounded-lg border bg-muted ring-2 ring-primary">
                  <img src={u.url} alt="Ảnh sản phẩm đã tải lên" className="size-full object-cover" />
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    className="absolute top-0.5 right-0.5 size-6"
                    title="Bỏ ảnh này"
                    aria-label="Bỏ ảnh sản phẩm này"
                    onClick={() => setUploads((cur) => cur.filter((x) => x.key !== u.key))}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" className="h-10" onClick={() => fileInput.current?.click()} disabled={uploading || pending || productCount >= ON_PRODUCT_MAX_PRODUCTS}>
                {uploading ? <Loader2Icon className="animate-spin" /> : <UploadIcon />}
                {uploading ? "Đang tải lên..." : "Tải ảnh sản phẩm"}
              </Button>
              <span className="text-sm text-muted-foreground">JPG, PNG, WEBP, tối đa 15MB mỗi ảnh.</span>
            </div>
          </section>

          <section className="flex flex-col gap-2" aria-label="Mẫu sản phẩm trong kho Pinterest">
            <h3 className="font-medium">Mẫu sản phẩm trong kho Pinterest</h3>
            {pins.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Mẫu đã chọn">
                {pins.map((pin) => (
                  <div key={pin.id} className="relative size-16 overflow-hidden rounded-lg border ring-2 ring-primary">
                    <PinThumb src={pin.sourceImageUrl} alt={pin.title ?? "Mẫu đã chọn"} className="size-full object-cover" />
                    <Button type="button" variant="destructive" size="icon" className="absolute top-0.5 right-0.5 size-5" title="Bỏ mẫu này" aria-label="Bỏ mẫu này" onClick={() => togglePin(pin)}>
                      <XIcon className="size-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="max-h-96 overflow-y-auto rounded-lg border p-2">
              <PinLibraryBrowser lib={lib} selected={pins} max={Math.max(0, ON_PRODUCT_MAX_PRODUCTS - uploads.length)} onToggle={togglePin} gridClassName="sm:grid-cols-5 lg:grid-cols-6" hideCount />
            </div>
            <p className="text-sm text-muted-foreground">
              Cần tìm kiếm hoặc lọc theo phong cách?{" "}
              <Link href="/pinterest" className="underline underline-offset-4" target="_blank">
                Mở kho mẫu đầy đủ
              </Link>{" "}
              để xem trước, rồi quay lại đây chọn.
            </p>
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product-name">Tên sản phẩm (không bắt buộc)</Label>
              <Input id="product-name" value={productName} onChange={(e) => setProductName(e.target.value)} maxLength={200} placeholder="Ví dụ: áo khoác gió, túi vải, mũ lưỡi trai" className="h-10" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="product-note">Vị trí gắn, ghi chú thêm (không bắt buộc)</Label>
              <Textarea id="product-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Ví dụ: gắn ở ngực trái, rộng khoảng 6 cm" />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Xác nhận</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-base">
            <b>{selected.length}</b> ảnh logo × <b>{productCount}</b> sản phẩm = <b>{total}</b> ảnh
            {showCost && total > 0 && <span className="text-amber-700"> · {formatCostLabel(cost)}</span>}
            {quota && <span className="text-muted-foreground"> · còn {quota.left} lượt hôm nay</span>}
          </p>
          {problem && (
            <Alert variant="destructive">
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          )}
          {overQuota && (
            <Alert variant="destructive">
              <AlertDescription>
                Bạn còn {quota!.left} lượt nhưng cần {total} lượt. Hãy chọn ít ảnh logo hoặc ít sản phẩm hơn.
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="h-12 px-6 text-base" onClick={start} disabled={!canStart}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
              {pending ? "Đang bắt đầu..." : "Bắt đầu gắn logo"}
            </Button>
            {!canStart && !pending && (
              <span className="text-sm text-muted-foreground">
                {selected.length === 0 ? "Hãy chọn ít nhất một ảnh logo." : productCount === 0 ? "Hãy tải ảnh sản phẩm lên hoặc chọn mẫu trong kho Pinterest." : ""}
              </span>
            )}
          </div>
          {pending && (
            <div className="relative h-2.5 w-full max-w-md overflow-hidden rounded-full bg-muted" role="status" aria-label="Đang gửi yêu cầu">
              <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
