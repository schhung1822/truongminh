"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CheckIcon, CrosshairIcon, Loader2Icon, PlusIcon, SparklesIcon, UploadIcon, WandSparklesIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { createOnProductSessionAction } from "@/app/(app)/sessions/actions";
import type { PickerPin } from "@/app/(app)/sessions/[id]/design/pinterest-actions";
import type { QuotaInfo } from "@/app/(app)/sessions/new/sheets-steps";
import { PinLibraryBrowser, usePinLibrary } from "@/components/pinterest/pin-library";
import { CHECKER_STYLE, uploadRefImage } from "@/components/ref-upload";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { countOnProductImages, ON_PRODUCT_MAX_SOURCES, PRODUCT_DESCRIPTION_MAX, type OnProductProduct, type OnProductSource } from "@/lib/design/on-product";
import { placementLabel, type LogoPlacement } from "@/lib/design/placement";
import { ON_PRODUCT_MAX_PRODUCTS, validateOnProductRequest } from "@/lib/design/reference";
import { estimateCost, formatCostLabel } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { PlacementEditor } from "./placement-editor";

/** Những gì đã có trong kho để chọn (lib/jobs/on-product-options.ts nạp). */
export type OnProductOptions = {
  /**
   * ảnh đã tạo xong của phiên đang mở (trang mở từ logo thì rỗng); `isPiece` = ảnh logo thành phẩm của phiên logo theo mẫu.
   * Ảnh cách điệu nhiều mẫu có `panels`: chọn từng mẫu (ô), `box` = khung của ô theo tỉ lệ ảnh [trái, trên, phải, dưới]; `url` là ảnh gốc AI.
   */
  pieces: { id: string; label: string; url: string; isPiece: boolean; panels?: { panel: number; number: number; name: string; box: [number, number, number, number] }[] }[];
  /** logo gốc của thương hiệu */
  logos: { id: string; url: string; note: string | null }[];
  /** mẫu đã cắt riêng trong thư mục Yêu thích của khách (D190) */
  favorites: { id: string; path: string; url: string; label: string }[];
  /** ảnh sản phẩm trơn AI đã tạo ở các lượt trước, dùng lại được làm sản phẩm */
  productImages: { id: string; url: string; label: string; sessionId: string }[];
};

/** Một hình nguồn đang chọn, kèm ảnh để hiện. */
type SourceItem = { key: string; source: OnProductSource; url: string; label: string; /** chỉ hiện một ô của ảnh (mẫu cách điệu): [trái, trên, phải, dưới] theo tỉ lệ ảnh */ crop?: [number, number, number, number] };
/** Một sản phẩm đang chọn; `url` trống khi AI tự tạo. */
type ProductItem = { key: string; product: OnProductProduct; url?: string; label: string };

const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const sourceKey = (s: OnProductSource) => JSON.stringify(s);

/** Ô ảnh bấm để chọn / bỏ chọn một hình nguồn. Đặt ngoài form để không bị dựng lại mỗi lần form đổi dữ liệu. */
function SourceTile({ item, on, onToggle, checker }: { item: SourceItem; on: boolean; onToggle: (item: SourceItem) => void; checker?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onToggle(item)}
      aria-pressed={on}
      className={cn("relative flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors", on ? "border-primary ring-2 ring-primary" : "hover:border-primary")}
    >
      {item.crop ? (
        // một ô của ảnh cách điệu: phóng ảnh gốc lên và dịch sao cho ô đó lấp đầy khung vuông
        <span className="relative block aspect-square w-full overflow-hidden bg-muted">
          <img
            src={item.url}
            alt={item.label}
            className="absolute max-w-none"
            style={{
              width: `${100 / (item.crop[2] - item.crop[0])}%`,
              height: `${100 / (item.crop[3] - item.crop[1])}%`,
              left: `${(-item.crop[0] / (item.crop[2] - item.crop[0])) * 100}%`,
              top: `${(-item.crop[1] / (item.crop[3] - item.crop[1])) * 100}%`,
            }}
            loading="lazy"
          />
        </span>
      ) : (
        <img src={item.url} alt={item.label} className="aspect-square w-full bg-muted object-contain" style={checker ? CHECKER_STYLE : undefined} loading="lazy" />
      )}
      <span className="truncate px-2 py-1.5 text-xs" title={item.label}>
        {item.label}
      </span>
      {on && (
        <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <CheckIcon className="size-3.5" />
        </span>
      )}
    </button>
  );
}

/**
 * Form "Gắn logo lên sản phẩm" (D146, mở rộng D194): 1. chọn HÌNH NGUỒN (ảnh của phiên, logo gốc, mẫu Yêu thích, ảnh tải lên),
 * 2. chọn SẢN PHẨM (ảnh tải lên, mẫu Pinterest, ảnh sản phẩm AI đã tạo, hoặc mô tả để AI tự tạo) và chỗ gắn cho từng sản phẩm,
 * 3. xác nhận. Mỗi (hình x sản phẩm) ra một ảnh; sản phẩm AI tự tạo tốn thêm một ảnh.
 */
export function OnProductForm({
  parentSessionId,
  logoId,
  options,
  initialSelected,
  resolution,
  imageModel,
  quota,
  showCost,
}: {
  parentSessionId: string | null;
  /** logo đang làm: để tải ảnh vào đúng thương hiệu, gợi ý pin khách đã thích, và làm logo của phiên khi không có phiên cha */
  logoId: string;
  options: OnProductOptions;
  /** mã ảnh của phiên được tick sẵn (`?i=`) */
  initialSelected: string[];
  resolution: string;
  imageModel: string;
  quota: QuotaInfo;
  showCost: boolean;
}) {
  const router = useRouter();
  const [sources, setSources] = useState<SourceItem[]>(() =>
    options.pieces.filter((p) => initialSelected.includes(p.id)).map((p) => ({ key: sourceKey({ kind: "image", imageId: p.id }), source: { kind: "image", imageId: p.id }, url: p.url, label: p.label })),
  );
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [sourceUploads, setSourceUploads] = useState<SourceItem[]>([]);
  const [uploading, setUploading] = useState<"source" | "product" | null>(null);
  const [genText, setGenText] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [productName, setProductName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sourceInput = useRef<HTMLInputElement>(null);
  const productInput = useRef<HTMLInputElement>(null);
  const lib = usePinLibrary(logoId);

  useEffect(() => {
    lib.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ nạp kho mẫu một lần lúc mở trang
  }, []);

  const count = countOnProductImages(
    sources.length,
    products.map((p) => p.product),
  );
  const problem = sources.length > 0 && products.length > 0 ? validateOnProductRequest({ sourceCount: sources.length, productCount: products.length, generatedCount: count.generated }) : null;
  const overQuota = quota !== null && count.total > quota.left;
  const cost = estimateCost(imageModel, Array<string>(count.total).fill(resolution));
  const canStart = sources.length > 0 && products.length > 0 && !problem && !overQuota && !pending && !uploading;
  const pins = products.flatMap((p) => (p.product.kind === "pin" ? [{ id: p.product.pinId, title: p.label, sourceImageUrl: p.url! } satisfies PickerPin] : []));
  const editingItem = products.find((p) => p.key === editing) ?? null;

  function toggleSource(item: SourceItem) {
    setSources((cur) => {
      if (cur.some((s) => s.key === item.key)) return cur.filter((s) => s.key !== item.key);
      if (cur.length >= ON_PRODUCT_MAX_SOURCES) {
        toast.warning(`Một lượt gắn tối đa ${ON_PRODUCT_MAX_SOURCES} hình.`);
        return cur;
      }
      return [...cur, item];
    });
  }
  const isOn = (source: OnProductSource) => sources.some((s) => s.key === sourceKey(source));

  function addProduct(item: ProductItem) {
    setProducts((cur) => {
      if (cur.length >= ON_PRODUCT_MAX_PRODUCTS) {
        toast.warning(`Một lượt gắn tối đa ${ON_PRODUCT_MAX_PRODUCTS} sản phẩm.`);
        return cur;
      }
      return [...cur, item];
    });
  }
  function removeProduct(key: string) {
    setProducts((cur) => cur.filter((p) => p.key !== key));
    if (editing === key) setEditing(null);
  }
  function setPlacement(key: string, placement: LogoPlacement | undefined) {
    setProducts((cur) => cur.map((p) => (p.key === key ? { ...p, product: { ...p.product, ...(placement ? { placement } : { placement: undefined }) } } : p)));
  }

  function togglePin(pin: PickerPin) {
    const existing = products.find((p) => p.product.kind === "pin" && p.product.pinId === pin.id);
    if (existing) removeProduct(existing.key);
    else addProduct({ key: `pin:${pin.id}`, product: { kind: "pin", pinId: pin.id }, url: pin.sourceImageUrl, label: pin.title ?? "Mẫu Pinterest" });
  }

  function toggleProductImage(img: OnProductOptions["productImages"][number]) {
    const existing = products.find((p) => p.product.kind === "image" && p.product.imageId === img.id);
    if (existing) removeProduct(existing.key);
    else addProduct({ key: `image:${img.id}`, product: { kind: "image", imageId: img.id }, url: img.url, label: img.label });
  }

  function addGenerate() {
    const description = genText.trim().slice(0, PRODUCT_DESCRIPTION_MAX);
    if (!description) return;
    addProduct({ key: `gen:${Date.now()}`, product: { kind: "generate", description }, label: `AI tạo: ${description}` });
    setGenText("");
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>, kind: "source" | "product") {
    const input = e.target;
    const room = kind === "source" ? ON_PRODUCT_MAX_SOURCES - sources.length : ON_PRODUCT_MAX_PRODUCTS - products.length;
    const files = [...(input.files ?? [])];
    if (files.length === 0) return;
    setError(null);
    if (files.length > room) toast.warning(`Chỉ nhận thêm ${Math.max(0, room)} ảnh.`);
    setUploading(kind);
    for (const file of files.slice(0, Math.max(0, room))) {
      const r = await uploadRefImage(logoId, file);
      if ("error" in r) {
        setError(`${file.name}: ${r.error}`);
        continue;
      }
      if (kind === "source") {
        const item: SourceItem = { key: sourceKey({ kind: "path", path: r.image.key }), source: { kind: "path", path: r.image.key }, url: r.image.url, label: file.name };
        setSourceUploads((cur) => [...cur, item]);
        setSources((cur) => (cur.length < ON_PRODUCT_MAX_SOURCES ? [...cur, item] : cur));
      } else {
        addProduct({ key: `upload:${r.image.key}`, product: { kind: "upload", path: r.image.key }, url: r.image.url, label: file.name });
      }
    }
    setUploading(null);
    input.value = "";
  }

  function start() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createOnProductSessionAction({
          parentSessionId,
          logoId,
          sources: sources.map((s) => s.source),
          products: products.map((p) => p.product),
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

  const tile = (item: SourceItem, checker?: boolean) => <SourceTile item={item} on={isOn(item.source)} onToggle={toggleSource} checker={checker} />;

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>1. Hình cần gắn lên sản phẩm</CardTitle>
          <CardDescription>
            Tick các hình muốn gắn: ảnh logo đã tạo, logo gốc của khách, mẫu trong Yêu thích, hoặc một ảnh bất kỳ tải lên. Mỗi hình sẽ được gắn lên từng sản phẩm ở bước 2 (tối đa{" "}
            {ON_PRODUCT_MAX_SOURCES} hình).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {options.pieces.length > 0 && (
            <section className="flex flex-col gap-2" aria-label="Ảnh đã tạo trong phiên này">
              <h3 className="font-medium">Ảnh đã tạo trong phiên này</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {options.pieces.flatMap((p) =>
                  p.panels
                    ? // ảnh cách điệu nhiều mẫu: mỗi mẫu một ô, chọn mẫu nào thì chỉ mẫu đó được cắt ra gắn
                      p.panels.map((pn) => {
                        const source: OnProductSource = { kind: "panel", imageId: p.id, panel: pn.panel };
                        return <li key={`${p.id}:${pn.panel}`}>{tile({ key: sourceKey(source), source, url: p.url, label: `Mẫu ${pn.number} · ${pn.name}`, crop: pn.box })}</li>;
                      })
                    : [<li key={p.id}>{tile({ key: sourceKey({ kind: "image", imageId: p.id }), source: { kind: "image", imageId: p.id }, url: p.url, label: p.label })}</li>],
                )}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2" aria-label="Logo gốc của khách">
            <h3 className="font-medium">Logo gốc của khách</h3>
            <p className="text-sm text-muted-foreground">AI in, thêu hoặc khắc hình logo lên sản phẩm theo đúng chất liệu bạn ghi ở phần ghi chú (không ghi thì AI tự chọn cách hợp với sản phẩm).</p>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
              {options.logos.map((l, n) => (
                <li key={l.id}>
                  {tile({ key: sourceKey({ kind: "logo", logoId: l.id }), source: { kind: "logo", logoId: l.id }, url: l.url, label: l.note || (l.id === logoId ? "Logo đang chọn" : `Logo ${n + 1}`) }, true)}
                </li>
              ))}
            </ul>
          </section>

          {options.favorites.length > 0 && (
            <section className="flex flex-col gap-2" aria-label="Mẫu trong Yêu thích của khách">
              <h3 className="font-medium">Mẫu trong Yêu thích của khách</h3>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
                {options.favorites.map((f) => (
                  <li key={f.id}>
                    {tile({ key: sourceKey({ kind: "path", path: f.path }), source: { kind: "path", path: f.path }, url: f.url, label: f.label })}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2" aria-label="Ảnh khác tải lên">
            <h3 className="font-medium">Ảnh khác tải lên</h3>
            <input ref={sourceInput} type="file" accept={IMAGE_TYPES} multiple className="sr-only" onChange={(e) => upload(e, "source")} aria-label="Chọn hình cần gắn" />
            <div className="flex flex-wrap items-center gap-3">
              {sourceUploads.map((u) => (
                <div key={u.key} className="w-24">
                  {tile(u)}
                </div>
              ))}
              <Button type="button" variant="outline" className="h-10" onClick={() => sourceInput.current?.click()} disabled={!!uploading || pending || sources.length >= ON_PRODUCT_MAX_SOURCES}>
                {uploading === "source" ? <Loader2Icon className="animate-spin" /> : <UploadIcon />}
                {uploading === "source" ? "Đang tải lên..." : "Tải hình lên"}
              </Button>
              <span className="text-sm text-muted-foreground">Nhãn, hình in, ảnh logo khách gửi... JPG, PNG, WEBP, tối đa 15MB.</span>
            </div>
          </section>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Sản phẩm và chỗ gắn</CardTitle>
          <CardDescription>
            Thêm sản phẩm bằng ảnh tải lên, mẫu trong kho Pinterest, ảnh sản phẩm AI đã tạo, hoặc để AI tự tạo ảnh sản phẩm theo mô tả (tối đa {ON_PRODUCT_MAX_PRODUCTS} sản phẩm). Với
            mỗi sản phẩm, bấm <b>Chỗ gắn</b> để vẽ khung trên ảnh hoặc chọn vùng; không chọn thì AI tự đặt ở chỗ nhãn hiệu hay nằm.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {products.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Sản phẩm đã chọn">
              {products.map((p, n) => {
                const place = placementLabel(p.product.placement);
                return (
                  <li key={p.key} className="relative flex flex-col overflow-hidden rounded-lg border ring-2 ring-primary">
                    {p.url ? (
                      <img src={p.url} alt={p.label} className="aspect-square w-full bg-muted object-cover" />
                    ) : (
                      <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 bg-muted p-3 text-center text-sm">
                        <WandSparklesIcon className="size-6 text-muted-foreground" />
                        <span className="line-clamp-4">{p.label}</span>
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5 p-2">
                      <span className="truncate text-xs text-muted-foreground" title={p.label}>
                        Sản phẩm {n + 1}
                        {p.product.kind === "generate" ? " · AI tự tạo" : ""}
                      </span>
                      <Button type="button" variant={place ? "default" : "outline"} size="sm" className="h-8 justify-start" onClick={() => setEditing(p.key)}>
                        <CrosshairIcon /> {place ? `Chỗ gắn: ${place}` : "Chỗ gắn: AI tự chọn"}
                      </Button>
                    </div>
                    <Button type="button" variant="destructive" size="icon" className="absolute top-1 right-1 size-6" title="Bỏ sản phẩm này" aria-label="Bỏ sản phẩm này" onClick={() => removeProduct(p.key)}>
                      <XIcon className="size-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}

          <section className="flex flex-col gap-2" aria-label="Ảnh sản phẩm tải lên">
            <h3 className="font-medium">Ảnh sản phẩm tải lên</h3>
            <input ref={productInput} type="file" accept={IMAGE_TYPES} multiple className="sr-only" onChange={(e) => upload(e, "product")} aria-label="Chọn ảnh sản phẩm" />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" className="h-10" onClick={() => productInput.current?.click()} disabled={!!uploading || pending || products.length >= ON_PRODUCT_MAX_PRODUCTS}>
                {uploading === "product" ? <Loader2Icon className="animate-spin" /> : <UploadIcon />}
                {uploading === "product" ? "Đang tải lên..." : "Tải ảnh sản phẩm"}
              </Button>
              <span className="text-sm text-muted-foreground">Ảnh sản phẩm thật của khách. JPG, PNG, WEBP, tối đa 15MB mỗi ảnh.</span>
            </div>
          </section>

          <section className="flex flex-col gap-2" aria-label="AI tự tạo ảnh sản phẩm">
            <h3 className="font-medium">Chưa có ảnh sản phẩm? Để AI tự tạo</h3>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={genText}
                onChange={(e) => setGenText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addGenerate();
                  }
                }}
                maxLength={PRODUCT_DESCRIPTION_MAX}
                placeholder="Mô tả sản phẩm, ví dụ: áo thun trắng cổ tròn chụp mặt trước trên nền xám"
                className="h-10 max-w-xl flex-1"
                aria-label="Mô tả sản phẩm để AI tạo"
              />
              <Button type="button" variant="outline" className="h-10" onClick={addGenerate} disabled={!genText.trim() || pending || products.length >= ON_PRODUCT_MAX_PRODUCTS}>
                <PlusIcon /> Thêm sản phẩm AI tạo
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">AI tạo một ảnh sản phẩm trơn trước (tốn thêm một ảnh), rồi gắn các hình đã chọn lên đúng vùng bạn chọn. Ảnh sản phẩm đó dùng lại được ở lượt sau.</p>
          </section>

          {options.productImages.length > 0 && (
            <section className="flex flex-col gap-2" aria-label="Ảnh sản phẩm AI đã tạo">
              <h3 className="font-medium">Ảnh sản phẩm AI đã tạo ở lượt trước</h3>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
                {options.productImages.map((img) => {
                  const on = products.some((p) => p.product.kind === "image" && p.product.imageId === img.id);
                  return (
                    <li key={img.id}>
                      <button
                        type="button"
                        onClick={() => toggleProductImage(img)}
                        aria-pressed={on}
                        className={cn("relative flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors", on ? "border-primary ring-2 ring-primary" : "hover:border-primary")}
                      >
                        <img src={img.url} alt={img.label} className="aspect-square w-full bg-muted object-cover" loading="lazy" />
                        <span className="truncate px-2 py-1.5 text-xs" title={img.label}>
                          {img.label}
                        </span>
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
            </section>
          )}

          <section className="flex flex-col gap-2" aria-label="Mẫu sản phẩm trong kho Pinterest">
            <h3 className="font-medium">Mẫu sản phẩm trong kho Pinterest</h3>
            <div className="max-h-96 overflow-y-auto rounded-lg border p-2">
              <PinLibraryBrowser lib={lib} selected={pins} max={Math.max(0, ON_PRODUCT_MAX_PRODUCTS - products.length + pins.length)} onToggle={togglePin} gridClassName="sm:grid-cols-5 lg:grid-cols-6" hideCount />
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
              <Label htmlFor="product-note">Ghi chú thêm cho AI (không bắt buộc)</Label>
              <Textarea id="product-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Ví dụ: thêu chỉ nổi, rộng khoảng 6 cm, giữ nguyên màu logo" />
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
            <b>{sources.length}</b> hình × <b>{products.length}</b> sản phẩm = <b>{count.composites}</b> ảnh
            {count.generated > 0 && (
              <>
                {" "}
                + <b>{count.generated}</b> ảnh sản phẩm AI tạo = <b>{count.total}</b> ảnh
              </>
            )}
            {showCost && count.total > 0 && <span className="text-amber-700"> · {formatCostLabel(cost)}</span>}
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
                Bạn còn {quota!.left} lượt nhưng cần {count.total} lượt. Hãy chọn ít hình hoặc ít sản phẩm hơn.
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="h-12 px-6 text-base" onClick={start} disabled={!canStart}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
              {pending ? "Đang bắt đầu..." : "Bắt đầu gắn"}
            </Button>
            {!canStart && !pending && (
              <span className="text-sm text-muted-foreground">
                {sources.length === 0 ? "Hãy chọn ít nhất một hình ở bước 1." : products.length === 0 ? "Hãy thêm ít nhất một sản phẩm ở bước 2." : ""}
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

      <Dialog open={!!editingItem} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Chỗ gắn logo</DialogTitle>
            <DialogDescription>{editingItem?.label}</DialogDescription>
          </DialogHeader>
          {editingItem && <PlacementEditor imageUrl={editingItem.url} value={editingItem.product.placement} onChange={(p) => setPlacement(editingItem.key, p)} />}
          <div className="flex justify-end">
            <Button type="button" onClick={() => setEditing(null)}>
              Xong
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
