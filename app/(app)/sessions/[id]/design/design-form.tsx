"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Loader2Icon, PackageIcon, ScissorsIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_VARIANTS, MAX_VARIANTS, MIN_VARIANTS, validateDesignRequest } from "@/lib/design/assign";
import { PRODUCT_TYPE_SUGGESTIONS } from "@/lib/design/product-types";
import { DEFAULT_STYLES, MAX_STYLES, MIN_STYLES, PANELS_PER_IMAGE, splitStyles, validateStylizeRequest, type StylizeWay } from "@/lib/design/stylize";
import { estimateCost, formatCostLabel } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import type { QuotaInfo } from "../../new/sheets-steps";
import { createDesignSessionAction } from "../../actions";
import { ImagePicker, type CatalogImage } from "./image-picker";
import { PinterestStylePicker } from "./pinterest-picker";
import type { PickerPin } from "./pinterest-actions";

const WAY_HINT: Record<StylizeWay, string> = {
  free: "Logo gốc giữ nguyên, phần lớn không có khuôn. Mỗi mẫu thêm một ý đơn giản, cắt khắc và ép lên áo được: vài nét to bên trong, viền theo dáng, một điểm nhấn hoặc một hình nhỏ bên ngoài.",
  inside: "Đường viền ngoài và chữ của logo giữ nguyên, không thêm tấm nền.",
  plate: "Hình logo giữ nguyên, mỗi mẫu một dáng tấm.",
};

export function DesignForm({
  parentSessionId,
  logoId,
  images,
  initialSelected = [],
  styleNames,
  resolution,
  aspectRatio,
  imageModel,
  quota,
  showCost,
  isAdmin,
}: {
  parentSessionId: string;
  /** logo của phiên catalog gốc: dùng để gợi ý pin khách đã thích và lưu thêm pin thích mới */
  logoId: string;
  /** các ảnh catalog đã xong của phiên, chọn chất liệu ngay trên ảnh */
  images: CatalogImage[];
  /** chất liệu đã chọn sẵn từ trang kết quả */
  initialSelected?: string[];
  styleNames: string[];
  resolution: string;
  aspectRatio: string;
  /** model tạo ảnh đang cấu hình, dùng để tra đúng bảng giá (lib/providers/kie-models.ts) */
  imageModel: string;
  quota: QuotaInfo;
  showCost: boolean;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(initialSelected);
  // mặc định là CÁCH ĐIỆU (D154): mỗi chất liệu một ảnh gồm vài kiểu khắc / cắt; "product" là cách cũ, đặt logo lên sản phẩm
  const [mode, setMode] = useState<"stylize" | "product">("stylize");
  const [styles, setStyles] = useState(DEFAULT_STYLES);
  // cách điệu kiểu nào: giữ logo, mỗi mẫu thêm một ý (mặc định, D222, D223), chỉ đổi phần cắt khắc bên trong (D219), hay đặt logo trên tấm
  const [way, setWay] = useState<StylizeWay>("free");
  const [productType, setProductType] = useState("");
  const [variants, setVariants] = useState(DEFAULT_VARIANTS);
  const [note, setNote] = useState("");
  const [styleRefPins, setStyleRefPins] = useState<PickerPin[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const stylize = mode === "stylize";
  // cách điệu: mỗi ảnh (một lượt) chứa tối đa 4 mẫu, nên 20 mẫu của một chất liệu là 5 ảnh
  const imagesPerMaterial = splitStyles(styles).length;
  const total = selected.length * (stylize ? imagesPerMaterial : variants);
  const preferredTechniques = useMemo(() => {
    const set = new Set<string>();
    for (const img of images) {
      for (const c of img.cells) {
        if (selected.includes(c.materialId) && c.technique) set.add(c.technique);
      }
    }
    return [...set];
  }, [images, selected]);
  const problem = useMemo(
    () =>
      selected.length === 0
        ? null
        : stylize
          ? validateStylizeRequest({ materialCount: selected.length, count: styles })
          : validateDesignRequest({ materialCount: selected.length, variants, productType: "x" }),
    [selected.length, variants, stylize, styles],
  );
  const cost = estimateCost(imageModel, Array(total).fill(resolution));
  const overQuota = quota !== null && total > quota.left;
  // "kiểu thiết kế" do quản trị viên quản lý chỉ dùng cho cách đặt lên sản phẩm
  const noStyles = !stylize && styleNames.length === 0;
  const canStart = selected.length > 0 && (stylize || productType.trim().length > 0) && !problem && !overQuota && !noStyles && !pending;

  function start() {
    setError(null);
    startTransition(async () => {
      try {
        const r = await createDesignSessionAction({
          parentSessionId,
          materialIds: selected,
          mode,
          styles,
          way,
          productType,
          variants,
          note,
          styleRefPinIds: stylize ? [] : styleRefPins.map((p) => p.id),
        });
        if (r.error || !r.sessionId) return setError(r.error ?? "Không tạo được lượt thiết kế.");
        toast.success(stylize ? "Đã bắt đầu. AI đang phân tích mẫu rồi sẽ vẽ các kiểu cách điệu..." : "Đã bắt đầu thiết kế. Đang chuyển sang màn hình theo dõi tiến độ...");
        router.push(`/sessions/${r.sessionId}`);
      } catch (e) {
        console.error("Bắt đầu thiết kế thất bại:", e);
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
          <CardTitle>1. Chất liệu khách ưng ý</CardTitle>
          <CardDescription>
            Bấm vào một ảnh catalog, rồi bấm vào số của chất liệu khách chọn (một hoặc nhiều số, ở nhiều ảnh cũng được). Mỗi
            chất liệu được chọn sẽ ra vài mẫu cách điệu khác nhau.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ImagePicker images={images} selected={selected} onChange={setSelected} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Cách làm</CardTitle>
          <CardDescription>
            Mặc định là cách điệu: giữ nguyên hình logo và chất liệu khách chọn, chỉ đổi kiểu khắc / cắt. Muốn xem logo trên một món đồ thì chọn <b>Đặt lên sản phẩm</b>.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Cách làm">
            {(
              [
                { value: "stylize", icon: ScissorsIcon, title: "Cách điệu logo", hint: "AI xem logo, ngành hàng và chất liệu, nghĩ nhiều kiểu khắc / cắt khác nhau, vẽ tối đa 4 mẫu trên một ảnh." },
                { value: "product", icon: PackageIcon, title: "Đặt lên sản phẩm", hint: "Cách cũ: tấm logo gắn lên một loại sản phẩm (móc khóa, ví, túi...), mỗi phương án một ảnh." },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={mode === o.value}
                onClick={() => setMode(o.value)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted",
                  mode === o.value && "border-primary bg-primary/5 ring-1 ring-primary hover:bg-primary/5",
                )}
              >
                <o.icon className={cn("mt-0.5 size-5 shrink-0", mode === o.value ? "text-primary" : "text-muted-foreground")} />
                <span className="min-w-0">
                  <span className="block font-medium">{o.title}</span>
                  <span className="block text-sm text-muted-foreground">{o.hint}</span>
                </span>
              </button>
            ))}
          </div>

          {stylize && (
            <div className="flex flex-col gap-1.5 sm:max-w-md">
              <Label htmlFor="stylize-way">Cách làm</Label>
              <NativeSelect id="stylize-way" value={way} onChange={(e) => setWay(e.target.value as StylizeWay)}>
                <option value="free">Giữ logo gốc, mỗi mẫu thêm một ý khác nhau</option>
                <option value="inside">Giữ nguyên dáng logo, chỉ đổi cắt xẻ bên trong</option>
                <option value="plate">Đặt logo trên tấm nền, nhãn, khung</option>
              </NativeSelect>
            </div>
          )}

          {!stylize && (
            <>
              <div className="flex flex-col gap-1.5 sm:max-w-md">
                <Label htmlFor="product-type">Loại sản phẩm</Label>
                <Input
                  id="product-type"
                  value={productType}
                  onChange={(e) => setProductType(e.target.value)}
                  maxLength={200}
                  list="product-type-options"
                  placeholder="Ví dụ: móc khóa"
                  className="h-10"
                />
                <datalist id="product-type-options">
                  {PRODUCT_TYPE_SUGGESTIONS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRODUCT_TYPE_SUGGESTIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProductType(p)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted",
                      productType === p && "border-primary bg-primary text-primary-foreground hover:bg-primary",
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            {stylize ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="styles">Số mẫu mỗi chất liệu</Label>
                <NativeSelect id="styles" value={styles} onChange={(e) => setStyles(Number(e.target.value))}>
                  {Array.from({ length: MAX_STYLES - MIN_STYLES + 1 }, (_, i) => MIN_STYLES + i).map((n) => (
                    <option key={n} value={n}>
                      {n} mẫu
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="variants">Số phương án mỗi chất liệu</Label>
                <NativeSelect id="variants" value={variants} onChange={(e) => setVariants(Number(e.target.value))}>
                  {Array.from({ length: MAX_VARIANTS - MIN_VARIANTS + 1 }, (_, i) => MIN_VARIANTS + i).map((n) => (
                    <option key={n} value={n}>
                      {n} phương án
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="design-note">Ghi chú thêm (không bắt buộc)</Label>
              <Textarea
                id="design-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={1000}
                placeholder={stylize ? "Mặc định thiết kế cho ngành thời trang may mặc. Ngành khác thì ghi ở đây, ví dụ: thương hiệu cà phê, khách thích tối giản" : "Ví dụ: khách thích tông màu trầm, logo đặt chính giữa, cần ảnh chụp trên nền gỗ"}
              />
            </div>
          </div>

          {!stylize && (
            <div className="flex flex-col gap-1.5">
              <Label>Ảnh phong cách tham khảo (không bắt buộc)</Label>
              <p className="text-xs text-muted-foreground">
                Chọn một hoặc vài ảnh đã lưu trên Pinterest để AI tham khảo màu sắc, không khí, bối cảnh — logo và chất liệu vẫn vẽ đúng như đã chọn ở trên.
              </p>
              <PinterestStylePicker selected={styleRefPins} onSelect={setStyleRefPins} logoId={logoId} preferredTechniques={preferredTechniques} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Xác nhận</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {noStyles ? (
            <Alert variant="destructive">
              <AlertDescription>
                Chưa có kiểu thiết kế nào đang bật.{" "}
                {isAdmin ? (
                  <Link href="/admin/design-styles" className="underline">
                    Thêm ở Quản trị &gt; Kiểu thiết kế
                  </Link>
                ) : (
                  "Nhờ quản trị viên thêm kiểu thiết kế."
                )}
              </AlertDescription>
            </Alert>
          ) : stylize ? (
            <p className="text-sm text-muted-foreground">
              Với mỗi chất liệu, AI xem logo và ảnh chất liệu rồi tự nghĩ <b>{styles} ý tưởng khắc / cắt</b> riêng cho logo này, không lặp lại ý đã làm, vẽ tối đa {PANELS_PER_IMAGE} mẫu
              trên một ảnh, đánh số liên tục. {WAY_HINT[way]} Ảnh {resolution}, khung tự chọn theo hình dáng logo.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Có {styleNames.length} kiểu thiết kế đang bật: <b>{styleNames.join(", ")}</b>. Các phương án của cùng một chất
              liệu dùng kiểu khác nhau. Ảnh {aspectRatio}, {resolution}.
            </p>
          )}

          <p className="text-base">
            {stylize ? (
              <>
                <b>{selected.length}</b> chất liệu × <b>{styles}</b> mẫu = <b>{selected.length * styles}</b> mẫu trong <b>{total}</b> ảnh
              </>
            ) : (
              <>
                <b>{selected.length}</b> chất liệu × <b>{variants}</b> phương án = <b>{total}</b> ảnh
              </>
            )}
            {showCost && total > 0 && (
              <span className="text-amber-700">
                {" "}
                · {formatCostLabel(cost)}
              </span>
            )}
            {quota && <span className="text-muted-foreground"> · còn {quota.left} lượt hôm nay</span>}
            {!stylize && styleRefPins.length > 0 && <span className="text-muted-foreground"> · {styleRefPins.length} ảnh phong cách tham khảo</span>}
          </p>

          {problem && (
            <Alert variant="destructive">
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          )}
          {overQuota && (
            <Alert variant="destructive">
              <AlertDescription>Bạn còn {quota!.left} lượt nhưng cần {total} lượt. Hãy chọn ít ảnh hơn.</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" className="h-12 px-6 text-base" onClick={start} disabled={!canStart}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
              {pending ? "Đang bắt đầu..." : stylize ? "Bắt đầu cách điệu" : "Bắt đầu thiết kế"}
            </Button>
            {!canStart && !pending && (
              <span className="text-sm text-muted-foreground">
                {selected.length === 0 ? "Hãy chọn ít nhất một chất liệu." : !stylize && !productType.trim() ? "Hãy nhập loại sản phẩm." : ""}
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
