"use client";

import { useEffect, useState, useTransition } from "react";
import { FolderIcon, ImagePlusIcon, Loader2Icon, StarIcon, StarOffIcon } from "lucide-react";
import { toast } from "sonner";
import { clearOriginalLogoAction, listOriginalLogosAction } from "@/app/(app)/customers/original-actions";
import type { OriginalLogoOption } from "@/app/(app)/sessions/new/actions";
import { CHECKERBOARD, TileGrid } from "@/components/folder-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Biểu tượng thư mục Logo gốc: thư mục xanh có ngôi sao, để phân biệt với thư mục thương hiệu màu vàng. */
export function OriginalFolderIcon({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <FolderIcon className="size-full fill-sky-200 text-sky-400" strokeWidth={1.5} />
      <StarIcon className="absolute top-[47%] left-1/2 size-[38%] -translate-x-1/2 -translate-y-1/2 fill-sky-600 text-sky-600" />
    </span>
  );
}

/**
 * Thư mục LOGO GỐC trong thư mục một khách hàng (docs/DECISIONS.md D211): logo chính của từng thương hiệu. Lệnh làm theo mẫu nói
 * tới thương hiệu thì dùng logo này. Thêm bằng cách tải lên ở đây, đánh dấu một logo có sẵn trong thư mục thương hiệu, hoặc nhắn
 * trợ lý Zalo "đây là logo gốc của ...". Bấm vào một logo thì mở thư mục đang chứa nó để tạo ảnh như thường.
 */
export function OriginalsFolder({
  customerId,
  customerName,
  canEdit,
  brandNames,
  onOpen,
  onCount,
}: {
  customerId: string;
  customerName: string;
  canEdit: boolean;
  /** tên các thư mục thương hiệu đang có, để gợi ý khi gõ tên */
  brandNames: string[];
  onOpen: (logo: OriginalLogoOption) => void;
  onCount?: (count: number) => void;
}) {
  const [items, setItems] = useState<OriginalLogoOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  /** tăng lên để nạp lại danh sách (sau khi tải lên hoặc bỏ đánh dấu) */
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let alive = true;
    listOriginalLogosAction(customerId)
      .then((r) => {
        if (!alive) return;
        if (r.error || !r.originals) return setError(r.error ?? "Không tải được thư mục Logo gốc.");
        setItems(r.originals);
        onCount?.(r.originals.length);
      })
      .catch(() => alive && setError("Mất kết nối tới máy chủ. Vui lòng thử lại."));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ nạp lại khi đổi khách hoặc khi danh sách vừa đổi
  }, [customerId, version]);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    setWarning(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.set("customerId", customerId);
      fd.set("originalOfBrand", name);
      fd.set("file", file);
      const res = await fetch("/api/uploads/logo", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { error?: string; logo?: { originalOfBrand: string | null }; replaced?: string | null; warning?: string | null };
      if (!res.ok || !body.logo) return setError(body.error ?? "Không tải được logo. Vui lòng thử lại.");
      setWarning(body.warning ?? null);
      setName("");
      toast.success(`Đã tải lên làm logo gốc của ${body.logo.originalOfBrand ?? name}.${body.replaced ? ` Logo gốc cũ ở thư mục ${body.replaced} vẫn còn, chỉ bỏ dấu.` : ""}`);
      reload();
    } catch {
      setError("Mất kết nối tới máy chủ. Vui lòng thử lại.");
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

  function unmark(item: OriginalLogoOption) {
    startTransition(async () => {
      const r = await clearOriginalLogoAction(item.id);
      if (r.error) return void toast.error(r.error);
      toast.success(`Đã bỏ đánh dấu logo gốc của ${item.originalOfBrand}. Logo vẫn nằm trong thư mục ${item.brandName}.`);
      reload();
    });
  }

  if (!items) {
    return error ? (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    ) : (
      <TileGrid>
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <Skeleton className="h-36 w-full rounded-xl" />
          </li>
        ))}
      </TileGrid>
    );
  }

  const ready = !!name.trim() && !uploading;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {warning && (
        <Alert>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}

      {canEdit && (
        <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-4">
          <Label htmlFor="o-brand">Thêm logo gốc cho thương hiệu</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id="o-brand" list="o-brand-names" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} placeholder="Tên thương hiệu" className="h-10 sm:max-w-sm" />
            <datalist id="o-brand-names">
              {brandNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <label aria-disabled={!ready} className={cn(buttonVariants(), "h-10 cursor-pointer", !ready && "pointer-events-none opacity-50")}>
              {uploading ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
              {uploading ? "Đang tải..." : "Chọn file logo gốc"}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" onChange={upload} disabled={!ready} className="sr-only" aria-label="File logo gốc" />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Mỗi thương hiệu một logo gốc; tải logo khác cho cùng tên thì logo mới thay logo cũ. PNG, JPG, WEBP hoặc SVG, tối đa 15MB.</p>
        </div>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Thư mục Logo gốc của {customerName} chưa có gì. Tải lên ở ô trên, hoặc mở thư mục thương hiệu, bấm vào logo rồi chọn &quot;Đặt làm logo gốc&quot;, hoặc nhắn trợ lý
          Zalo &quot;đây là logo gốc của (tên thương hiệu)&quot;.
        </p>
      ) : (
        <TileGrid>
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-1.5 rounded-xl border bg-card p-2">
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                style={CHECKERBOARD}
                aria-label={`Mở logo gốc của ${item.originalOfBrand}`}
              >
                <img src={item.url} alt={`Logo gốc ${item.originalOfBrand}`} className="max-h-full max-w-full object-contain" />
              </button>
              <p className="flex items-center gap-1 px-0.5 text-sm font-medium">
                <StarIcon className="size-3.5 shrink-0 fill-sky-600 text-sky-600" />
                <span className="truncate" title={item.originalOfBrand}>
                  {item.originalOfBrand}
                </span>
              </p>
              <p className="truncate px-0.5 text-xs text-muted-foreground" title={`Thư mục ${item.brandName}`}>
                Thư mục {item.brandName}
              </p>
              {canEdit && (
                <Button type="button" variant="ghost" size="sm" className="mt-auto justify-start text-muted-foreground" onClick={() => unmark(item)} disabled={pending}>
                  <StarOffIcon /> Bỏ đánh dấu
                </Button>
              )}
            </li>
          ))}
        </TileGrid>
      )}
    </div>
  );
}
