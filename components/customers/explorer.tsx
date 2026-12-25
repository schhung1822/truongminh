"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { FolderPlusIcon, ImagePlusIcon, Loader2Icon, SearchIcon, StarIcon, StarOffIcon } from "lucide-react";
import { toast } from "sonner";
import { clearOriginalLogoAction, setOriginalLogoAction } from "@/app/(app)/customers/original-actions";
import { autoCatalogSessionAction } from "@/app/(app)/sessions/actions";
import { setLogoBadgeAction } from "@/app/(app)/sessions/new/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { FolderTile, ImageTile, NewTile, PathBar, TileGrid } from "@/components/folder-ui";
import {
  createBrandAction,
  createCustomerAction,
  type BrandOption,
  type CustomerOption,
  type LogoOption,
} from "@/app/(app)/sessions/new/actions";
import { FavoriteFolderIcon, FavoritesFolder } from "./favorites-folder";
import { FolderActions } from "./folder-actions";
import { OriginalFolderIcon, OriginalsFolder } from "./originals-folder";
import type { FolderNav } from "./use-folder-nav";

/**
 * Duyệt cây thư mục Khách hàng > Thương hiệu > Logo. Dùng ở Trang chính (chọn logo để tạo phiên)
 * và ở trang Khách hàng (quản lý). `logoFooter` là phần hiện bên dưới các logo (nút tiếp tục, danh sách phiên...).
 * Trong thư mục mỗi khách, cạnh các thư mục thương hiệu, có thư mục "Logo gốc" (D211) và thư mục "Yêu thích" (D190).
 */
export function Explorer({
  nav,
  stepPrefix = "",
  logoFooter,
  autoCreate = false,
}: {
  nav: FolderNav;
  /** tiền tố tiêu đề, ví dụ "Bước 1: " */
  stepPrefix?: string;
  logoFooter?: React.ReactNode;
  /** true = có ô tick "tải lên xong thì AI tự chọn chất liệu hợp và tạo ảnh mẫu ngay" (D115); ô này mặc định không tick (D128) */
  autoCreate?: boolean;
}) {
  const { customer, brand } = nav;
  // AI đang phân tích logo vừa tải lên: tạm ẩn các nút tạo phiên bên dưới để không bấm trùng thành hai phiên
  const [analysing, setAnalysing] = useState(false);
  const inFavorites = !!customer && !brand && nav.favorites;
  const inOriginals = !!customer && !brand && nav.originals;
  const crumbs = [
    { label: "Khách hàng", onClick: customer ? nav.openRoot : undefined },
    ...(customer ? [{ label: customer.name, onClick: brand || inFavorites || inOriginals ? () => nav.openCustomer(customer) : undefined }] : []),
    ...(brand ? [{ label: brand.name }] : []),
    ...(inFavorites ? [{ label: "Yêu thích" }] : []),
    ...(inOriginals ? [{ label: "Logo gốc" }] : []),
  ];

  const level = brand ? "logo" : inFavorites ? "favorites" : inOriginals ? "originals" : customer ? "brand" : "customer";
  const title =
    level === "customer"
      ? `${stepPrefix}Mở thư mục khách hàng`
      : level === "brand"
        ? `${stepPrefix}Mở thư mục thương hiệu của ${customer!.name}`
        : level === "favorites"
          ? `Thư mục Yêu thích của ${customer!.name}`
          : level === "originals"
            ? `Thư mục Logo gốc của ${customer!.name}`
            : `${stepPrefix}Chọn logo của ${brand!.name}`;
  const hint =
    level === "customer"
      ? "Mỗi khách hàng là một thư mục, bên trong là các thương hiệu, bên trong thương hiệu là các logo."
      : level === "brand"
        ? "Mở thư mục thương hiệu để xem các logo, hoặc tạo thư mục thương hiệu mới. Thư mục Logo gốc giữ logo chính của từng thương hiệu; thư mục Yêu thích giữ các mẫu khách đã ưng."
        : level === "favorites"
          ? "Ảnh cách điệu, chất liệu và thiết kế khách đã ưng. Bấm vào một món để xem lớn, bấm trái tim để bỏ."
          : level === "originals"
            ? "Logo chính của từng thương hiệu: trợ lý Zalo ưu tiên lấy logo này khi làm theo mẫu. Bấm vào một logo để mở thư mục của nó và tạo ảnh."
            : "Bấm vào logo để chọn, hoặc tải logo mới lên thư mục này. Tải xong thì chọn cách tạo ảnh ở các nút bên dưới.";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{hint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <PathBar crumbs={crumbs} />

        {level === "customer" && (
          <CustomerFolders
            customers={nav.customers}
            onOpen={nav.openCustomer}
            onCreated={nav.onCustomerCreated}
            onRenamed={nav.onCustomerRenamed}
            onDeleted={nav.onCustomerDeleted}
          />
        )}
        {level === "brand" && (
          <BrandFolders
            customer={customer!}
            brands={nav.brands}
            loading={nav.loading}
            favoriteCount={nav.favoriteCount}
            onOpenFavorites={nav.openFavorites}
            originalCount={nav.originalCount}
            onOpenOriginals={nav.openOriginals}
            onOpen={nav.openBrand}
            onCreated={nav.onBrandCreated}
            onRenamed={nav.onBrandRenamed}
            onDeleted={nav.onBrandDeleted}
          />
        )}
        {level === "favorites" && <FavoritesFolder key={customer!.id} customerId={customer!.id} customerName={customer!.name} onCount={nav.setFavoriteCount} />}
        {level === "originals" && (
          <OriginalsFolder
            key={customer!.id}
            customerId={customer!.id}
            customerName={customer!.name}
            canEdit={customer!.editable}
            brandNames={nav.brands.map((b) => b.name)}
            onCount={nav.setOriginalCount}
            onOpen={({ brandId, brandName, ...logo }) => nav.openBrand({ id: brandId, name: brandName, logoCount: 0 }, logo)}
          />
        )}
        {level === "logo" && (
          <LogoFiles
            brand={brand!}
            canUpload={customer?.editable ?? false}
            logos={nav.logos}
            loading={nav.loading}
            selected={nav.logo}
            onSelect={nav.setLogo}
            onUploaded={nav.onLogoUploaded}
            onUpdated={nav.onLogoUpdated}
            originalName={nav.originalName}
            onOriginalChanged={nav.refreshLogos}
            autoCreate={autoCreate}
            analysing={analysing}
            onAnalysing={setAnalysing}
          />
        )}

        {level === "logo" && !analysing && logoFooter}
      </CardContent>
    </Card>
  );
}

function FolderSkeletons() {
  return (
    <TileGrid>
      {[0, 1, 2, 3].map((i) => (
        <li key={i}>
          <Skeleton className="h-36 w-full rounded-xl" />
        </li>
      ))}
    </TileGrid>
  );
}

/* ---------- Cấp 1: thư mục khách hàng ---------- */

function CustomerFolders({
  customers,
  onOpen,
  onCreated,
  onRenamed,
  onDeleted,
}: {
  customers: CustomerOption[];
  onOpen: (c: CustomerOption) => void;
  onCreated: (c: CustomerOption) => void;
  onRenamed: (id: string, name: string) => void;
  onDeleted: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [showNew, setShowNew] = useState(customers.length === 0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s
      ? customers.filter((c) => c.name.toLowerCase().includes(s) || (c.phone ?? "").toLowerCase().includes(s))
      : customers;
    return list.slice(0, 120);
  }, [customers, q]);

  function create() {
    setError(null);
    startTransition(async () => {
      const r = await createCustomerAction({ name, phone, note });
      if (r.error) return setError(r.error);
      toast.success("Đã tạo thư mục khách hàng.");
      onCreated(r.customer!);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {customers.length > 0 && (
        <div className="relative sm:max-w-md">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Tìm theo tên hoặc số điện thoại/Zalo"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-10 pl-9"
            aria-label="Tìm khách hàng"
          />
        </div>
      )}

      {showNew && (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
          <p className="font-medium">Thư mục khách hàng mới</p>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c-name">Tên khách hàng</Label>
              <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className="h-10" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="c-phone">Số điện thoại hoặc Zalo</Label>
              <Input id="c-phone" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={50} className="h-10" />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="c-note">Ghi chú</Label>
            <Input id="c-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className="h-10" />
          </div>
          <div className="flex gap-2">
            <Button type="button" className="h-10" onClick={create} disabled={pending || !name.trim()}>
              {pending && <Loader2Icon className="animate-spin" />}
              Tạo và mở thư mục
            </Button>
            {customers.length > 0 && (
              <Button type="button" variant="ghost" className="h-10" onClick={() => setShowNew(false)}>
                Hủy
              </Button>
            )}
          </div>
        </div>
      )}

      <TileGrid>
        {!showNew && <NewTile label="Khách hàng mới" icon={<FolderPlusIcon />} onClick={() => setShowNew(true)} />}
        {filtered.map((c) => (
          <FolderTile
            key={c.id}
            name={c.name}
            subtitle={c.phone ? `${c.phone}` : `Sale: ${c.ownerName}`}
            count={c.brandCount}
            countLabel="thương hiệu"
            onClick={() => onOpen(c)}
            actions={
              <FolderActions
                kind="customer"
                id={c.id}
                name={c.name}
                onRenamed={(n) => onRenamed(c.id, n)}
                onDeleted={() => onDeleted(c.id)}
              />
            }
          />
        ))}
      </TileGrid>
      {customers.length > 0 && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">Không thấy khách nào khớp &quot;{q}&quot;.</p>
      )}
    </div>
  );
}

/* ---------- Cấp 2: thư mục thương hiệu ---------- */

function BrandFolders({
  customer,
  brands,
  loading,
  favoriteCount,
  onOpenFavorites,
  originalCount,
  onOpenOriginals,
  onOpen,
  onCreated,
  onRenamed,
  onDeleted,
}: {
  customer: CustomerOption;
  brands: BrandOption[];
  loading: boolean;
  /** số món trong thư mục Yêu thích của khách này; null = chưa biết */
  favoriteCount: number | null;
  onOpenFavorites: () => void;
  /** số logo gốc của khách này; null = chưa biết */
  originalCount: number | null;
  onOpenOriginals: () => void;
  onOpen: (b: BrandOption) => void;
  onCreated: (b: BrandOption) => void;
  onRenamed: (id: string, name: string) => void;
  onDeleted: (id: string) => void;
}) {
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function create() {
    setError(null);
    startTransition(async () => {
      const r = await createBrandAction(customer.id, name);
      if (r.error) return setError(r.error);
      toast.success("Đã tạo thư mục thương hiệu.");
      setName("");
      setShowNew(false);
      onCreated(r.brand!);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {showNew && customer.editable && (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
          <p className="font-medium">Thư mục thương hiệu mới</p>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-1.5 sm:max-w-sm">
            <Label htmlFor="b-name">Tên thương hiệu</Label>
            <Input id="b-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className="h-10" />
          </div>
          <div className="flex gap-2">
            <Button type="button" className="h-10" onClick={create} disabled={pending || !name.trim()}>
              {pending && <Loader2Icon className="animate-spin" />}
              Tạo và mở thư mục
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setShowNew(false)}>
              Hủy
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <FolderSkeletons />
      ) : (
        <TileGrid>
          {customer.editable && !showNew && (
            <NewTile label="Thương hiệu mới" icon={<FolderPlusIcon />} onClick={() => setShowNew(true)} />
          )}
          {/* thư mục Logo gốc (D211): luôn có, để biết chỗ đặt logo chính của từng thương hiệu */}
          <FolderTile
            name="Logo gốc"
            subtitle="Logo chính của thương hiệu"
            icon={<OriginalFolderIcon className="size-14 transition-transform group-hover:scale-105" />}
            count={originalCount ?? undefined}
            countLabel="logo"
            onClick={onOpenOriginals}
          />
          {/* thư mục Yêu thích của khách (D190): luôn có, kể cả khi còn trống, để nhân viên biết chỗ xem lại mẫu khách ưng */}
          <FolderTile
            name="Yêu thích"
            subtitle="Mẫu khách đã ưng"
            icon={<FavoriteFolderIcon className="size-14 transition-transform group-hover:scale-105" />}
            count={favoriteCount ?? undefined}
            countLabel="món"
            onClick={onOpenFavorites}
          />
          {brands.map((b) => (
            <FolderTile
              key={b.id}
              name={b.name}
              count={b.logoCount}
              countLabel="logo"
              onClick={() => onOpen(b)}
              actions={
                <FolderActions
                  kind="brand"
                  id={b.id}
                  name={b.name}
                  onRenamed={(n) => onRenamed(b.id, n)}
                  onDeleted={() => onDeleted(b.id)}
                />
              }
            />
          ))}
        </TileGrid>
      )}

      {!loading && brands.length === 0 && (
        <p className="text-sm text-muted-foreground">Khách này chưa có thương hiệu nào.</p>
      )}
      {!customer.editable && (
        <Alert>
          <AlertDescription>
            Khách hàng này do {customer.ownerName} phụ trách nên bạn không thêm thương hiệu mới được, nhưng vẫn dùng
            được các thương hiệu có sẵn.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/* ---------- Cấp 3: các tệp logo ---------- */

/** Đánh dấu / bỏ đánh dấu logo đang chọn là LOGO GỐC của thương hiệu (D211). */
function OriginalMark({ logo, suggestedName, onChanged }: { logo: LogoOption; suggestedName: string; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(suggestedName);
  const [pending, startTransition] = useTransition();

  function mark() {
    startTransition(async () => {
      const r = await setOriginalLogoAction(logo.id, name);
      if (r.error) return void toast.error(r.error);
      toast.success(`Đã đặt làm logo gốc của ${r.name}.${r.replaced ? ` Logo gốc cũ ở thư mục ${r.replaced} vẫn còn, chỉ bỏ dấu.` : ""}`);
      await onChanged();
    });
  }

  function unmark() {
    startTransition(async () => {
      const r = await clearOriginalLogoAction(logo.id);
      if (r.error) return void toast.error(r.error);
      toast.success("Đã bỏ đánh dấu logo gốc.");
      await onChanged();
    });
  }

  if (logo.originalOfBrand) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm sm:max-w-xl">
        <StarIcon className="size-4 shrink-0 fill-sky-600 text-sky-600" />
        <span className="min-w-0 flex-1">
          Logo đang chọn là <b>logo gốc</b> của thương hiệu <b>{logo.originalOfBrand}</b>. Lệnh làm theo mẫu cho thương hiệu này ưu tiên dùng nó.
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={unmark} disabled={pending}>
          {pending ? <Loader2Icon className="animate-spin" /> : <StarOffIcon />} Bỏ đánh dấu
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 sm:max-w-xl">
      <Label htmlFor="l-original">Đặt logo đang chọn làm logo gốc của thương hiệu</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input id="l-original" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className="h-10" />
        <Button type="button" variant="outline" className="h-10 shrink-0" onClick={mark} disabled={pending || !name.trim()}>
          {pending ? <Loader2Icon className="animate-spin" /> : <StarIcon />} Đặt làm logo gốc
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Mỗi thương hiệu một logo gốc (trợ lý Zalo ưu tiên lấy nó khi làm theo mẫu); đặt logo khác cùng tên thì logo gốc cũ được thay.</p>
    </div>
  );
}

function LogoFiles({
  brand,
  canUpload,
  logos,
  loading,
  selected,
  onSelect,
  onUploaded,
  onUpdated,
  originalName,
  onOriginalChanged,
  autoCreate,
  analysing,
  onAnalysing,
}: {
  brand: BrandOption;
  canUpload: boolean;
  logos: LogoOption[];
  loading: boolean;
  selected: LogoOption | null;
  onSelect: (l: LogoOption) => void;
  onUploaded: (l: LogoOption) => void;
  onUpdated: (l: LogoOption) => void;
  /** tên thương hiệu gợi ý khi đánh dấu logo gốc (D211) */
  originalName: string;
  /** vừa đánh dấu hoặc bỏ đánh dấu logo gốc: nạp lại danh sách */
  onOriginalChanged: () => Promise<void>;
  autoCreate: boolean;
  analysing: boolean;
  onAnalysing: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const [badge, setBadge] = useState(false);
  // Mặc định TẮT (D128): tải logo lên chỉ lưu logo, người dùng tự bấm nút tạo ảnh mình muốn. Tick ô trong "Tùy chọn khi tải
  // logo mới" thì tải xong AI chọn chất liệu và tạo ảnh mẫu luôn.
  const [autoRun, setAutoRun] = useState(false);
  const [savingBadge, startSavingBadge] = useTransition();

  /** Sửa tay "logo dạng nhãn / huy hiệu" của logo đang chọn (D191): AI tự xét lúc tạo ảnh lần đầu, ô này để chốt lại khi AI xét sai. */
  function toggleBadge(logo: LogoOption, isBadge: boolean) {
    setError(null);
    startSavingBadge(async () => {
      const r = await setLogoBadgeAction(logo.id, isBadge);
      if (r.error) {
        setError(r.error);
        return;
      }
      onUpdated({ ...logo, isBadge });
      toast.success(isBadge ? "Đã đánh dấu logo dạng nhãn: ảnh tạo từ giờ giữ nguyên hình tấm nền." : "Đã bỏ đánh dấu: ảnh tạo từ giờ cắt ôm theo chữ và biểu tượng.");
    });
  }

  /** Logo vừa tải lên: AI chọn chất liệu hợp rồi tạo ảnh mẫu, xong thì sang trang kết quả. Lỗi thì ở lại để tự bấm nút tạo ảnh. */
  async function runAuto(logo: LogoOption) {
    onAnalysing(true);
    try {
      const r = await autoCatalogSessionAction(logo.id);
      if (r.error || !r.sessionId) {
        setError(r.error ?? "Không tạo được ảnh mẫu tự động. Hãy bấm một nút tạo ảnh bên dưới.");
        return;
      }
      toast.success("AI đang xem logo và chọn chất liệu. Ảnh mẫu sẽ tự hiện ở trang phiên.");
      router.push(`/sessions/${r.sessionId}`);
    } catch {
      setError("Không gửi được yêu cầu phân tích logo. Logo đã lưu, hãy bấm \"AI chọn chất liệu\" bên dưới để thử lại.");
    } finally {
      onAnalysing(false);
    }
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    setWarning(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.set("brandId", brand.id);
      fd.set("note", note);
      fd.set("isBadge", String(badge));
      fd.set("file", file);
      const res = await fetch("/api/uploads/logo", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { error?: string; logo?: LogoOption; warning?: string | null };
      if (!res.ok || !body.logo) {
        setError(body.error ?? "Không tải được logo. Vui lòng thử lại.");
        return;
      }
      setWarning(body.warning ?? null);
      setNote("");
      setBadge(false);
      toast.success("Đã tải logo lên.");
      onUploaded(body.logo);
      if (autoCreate && autoRun) void runAuto(body.logo);
    } catch {
      setError("Mất kết nối tới máy chủ. Vui lòng thử lại.");
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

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
      {analysing && (
        <Alert role="status">
          <AlertDescription className="flex items-center gap-2">
            <Loader2Icon className="size-4 shrink-0 animate-spin" />
            Đang bắt đầu để AI xem logo và chọn chất liệu, sẽ chuyển sang trang phiên ngay.
          </AlertDescription>
        </Alert>
      )}

      {loading ? (
        <FolderSkeletons />
      ) : (
        <TileGrid>
          {canUpload && (
            <NewTile
              label={uploading ? "Đang tải..." : "Tải logo mới"}
              icon={uploading ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
            >
              <input
                id="l-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                onChange={upload}
                disabled={uploading || analysing}
                className="sr-only"
                aria-label="File logo"
              />
            </NewTile>
          )}
          {logos.map((l) => (
            <ImageTile
              key={l.id}
              src={l.url}
              caption={`${l.originalOfBrand ? "★ Logo gốc · " : ""}${l.width}x${l.height}px${l.isBadge ? " · Dạng nhãn" : ""}${l.note ? ` · ${l.note}` : ""}`}
              selected={selected?.id === l.id}
              onClick={() => onSelect(l)}
            />
          ))}
        </TileGrid>
      )}

      {!loading && logos.length === 0 && <p className="text-sm text-muted-foreground">Thư mục này chưa có logo nào.</p>}

      {!loading && selected && canUpload && (
        <OriginalMark key={`${selected.id}:${originalName}`} logo={selected} suggestedName={originalName || brand.name} onChanged={onOriginalChanged} />
      )}

      {/* AI tự xét logo có phải dạng nhãn không ở lần tạo ảnh đầu (D191); ô này để người phụ trách chốt lại khi AI xét sai */}
      {!loading && selected && canUpload && (
        <label className="flex items-start gap-2 text-sm sm:max-w-xl">
          <input type="checkbox" checked={selected.isBadge} disabled={savingBadge} onChange={(e) => toggleBadge(selected, e.target.checked)} className="mt-0.5 size-4 shrink-0" />
          <span>
            Logo đang chọn là dạng nhãn / huy hiệu
            <span className="block text-xs text-muted-foreground">
              Logo có tấm nền riêng (chữ nhật, tròn, khiên...) thì ảnh mẫu giữ nguyên hình tấm đó; không tick thì ảnh mẫu cắt ôm theo chữ và biểu tượng. AI tự nhận ở lần
              tạo ảnh đầu tiên, tick hoặc bỏ tick để sửa. Chỉ ảnh tạo sau khi đổi mới theo.
            </span>
          </span>
        </label>
      )}

      {/* Tùy chọn tải lên ít khi cần đổi nên thu gọn, bấm mới mở. */}
      {canUpload ? (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Tùy chọn khi tải logo mới</summary>
          <div className="mt-2 flex flex-col gap-1.5 sm:max-w-md">
            <Label htmlFor="l-note">Ghi chú cho logo sắp tải lên (không bắt buộc)</Label>
            <Input id="l-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="h-10" />
            {autoCreate && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} className="size-4" />
                Tải lên xong thì AI tự chọn chất liệu hợp và tạo ảnh mẫu ngay
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={badge} onChange={(e) => setBadge(e.target.checked)} className="size-4" />
              Logo sắp tải lên là dạng nhãn / huy hiệu (có tấm nền riêng)
            </label>
            <p className="text-xs text-muted-foreground">
              PNG, JPG, WEBP hoặc SVG, tối đa 15MB.
              {" Không tick ô dạng nhãn thì AI tự xem logo có phải dạng nhãn không khi tạo ảnh lần đầu."}
            </p>
          </div>
        </details>
      ) : (
        <Alert>
          <AlertDescription>
            Khách hàng này do người khác phụ trách nên bạn không tải thêm logo được, nhưng vẫn dùng được logo có sẵn.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
