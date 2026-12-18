"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { ExternalLinkIcon, FolderIcon, HeartIcon, HeartOffIcon, LayersIcon, Loader2Icon, PaletteIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { listFavoritesAction, removeFavoriteAction } from "@/app/(app)/customers/favorite-actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { FAVORITE_KIND_LABEL, FAVORITE_KINDS, favoriteCountText, type FavoriteKindValue } from "@/lib/favorites/keys";
import type { FavoriteView } from "@/lib/favorites/store";
import { cn } from "@/lib/utils";

/** Biểu tượng thư mục Yêu thích: thư mục hồng có trái tim, để phân biệt với thư mục thương hiệu màu vàng. */
export function FavoriteFolderIcon({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <FolderIcon className="size-full fill-rose-200 text-rose-400" strokeWidth={1.5} />
      <HeartIcon className="absolute top-[46%] left-1/2 size-[36%] -translate-x-1/2 -translate-y-1/2 fill-rose-500 text-rose-500" />
    </span>
  );
}

const SECTION: Record<FavoriteKindValue, { icon: React.ReactNode; empty: string }> = {
  STYLIZE: {
    icon: <SparklesIcon className="size-4" />,
    empty: 'Chưa có mẫu cách điệu nào. Thả tim ở số mẫu dưới ảnh cách điệu, hoặc nhắn trợ lý Zalo "thích mẫu 3" sau khi bot gửi ảnh.',
  },
  MATERIAL: {
    icon: <LayersIcon className="size-4" />,
    empty: "Chưa có chất liệu nào. Thả tim ở danh sách mẫu của phiên ảnh chất liệu, hoặc nhắn trợ lý Zalo số mẫu khách ưng.",
  },
  DESIGN: {
    icon: <PaletteIcon className="size-4" />,
    empty: "Chưa có thiết kế nào. Thả tim ở ảnh thiết kế (logo theo mẫu, gắn logo lên sản phẩm) trong trang phiên ảnh.",
  },
};

const dateFmt = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Thư mục YÊU THÍCH trong thư mục một khách hàng (docs/DECISIONS.md D190): các mẫu cách điệu, chất liệu và thiết kế khách ưng,
 * làm tư liệu cho nhân viên xem lại. Món được thêm từ trang phiên ảnh (thả tim) hoặc qua trợ lý Zalo ("thích mẫu 3").
 */
export function FavoritesFolder({ customerId, customerName, onCount }: { customerId: string; customerName: string; onCount?: (count: number) => void }) {
  const [items, setItems] = useState<FavoriteView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<FavoriteView | null>(null);
  const [removing, setRemoving] = useState<FavoriteView | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let alive = true;
    listFavoritesAction(customerId)
      .then((r) => {
        if (!alive) return;
        if (r.error || !r.favorites) return setError(r.error ?? "Không tải được thư mục Yêu thích.");
        setItems(r.favorites);
        onCount?.(r.favorites.length);
      })
      .catch(() => alive && setError("Mất kết nối tới máy chủ. Vui lòng thử lại."));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ nạp lại khi đổi khách
  }, [customerId]);

  function remove(item: FavoriteView) {
    startTransition(async () => {
      const r = await removeFavoriteAction(customerId, item.id);
      if (r.error) return void toast.error(r.error);
      const next = (items ?? []).filter((x) => x.id !== item.id);
      setItems(next);
      onCount?.(next.length);
      setRemoving(null);
      setZoom(null);
      toast.success("Đã bỏ khỏi thư mục Yêu thích.");
    });
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!items) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="aspect-square w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const counts = Object.fromEntries(FAVORITE_KINDS.map((k) => [k, items.filter((i) => i.kind === k).length])) as Record<FavoriteKindValue, number>;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        {items.length > 0 ? `${customerName} đang có ${favoriteCountText(counts)} trong thư mục Yêu thích. ` : `Thư mục Yêu thích của ${customerName} chưa có gì. `}
        Đây là tư liệu để nhân viên xem lại gu của khách; trợ lý Zalo và AI cũng đọc thư mục này khi tư vấn chất liệu và nghĩ kiểu cách điệu.
      </p>

      {FAVORITE_KINDS.map((kind) => {
        const list = items.filter((i) => i.kind === kind);
        return (
          <section key={kind} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 font-medium">
              {SECTION[kind].icon}
              {FAVORITE_KIND_LABEL[kind]} yêu thích
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{list.length}</span>
            </h3>
            {list.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{SECTION[kind].empty}</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {list.map((item) => (
                  <FavoriteCard key={item.id} item={item} onZoom={() => setZoom(item)} onRemove={() => setRemoving(item)} />
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <Dialog open={!!zoom} onOpenChange={(o) => !o && setZoom(null)}>
        <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle>{zoom ? headline(zoom) : ""}</DialogTitle>
          <DialogDescription>{zoom ? meta(zoom) : ""}</DialogDescription>
          {zoom?.detail && <p className="text-sm">{zoom.detail}</p>}
          {zoom && zoom.kind === "STYLIZE" && zoom.number != null && zoom.imageUrl && zoom.imageUrl !== zoom.fullUrl && (
            <img src={zoom.imageUrl} alt={zoom.title} className="mx-auto max-h-[50vh] rounded-lg border" />
          )}
          {zoom?.fullUrl ? (
            <img src={zoom.fullUrl} alt={zoom.title} className="w-full rounded-lg border" />
          ) : (
            zoom && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Ảnh nguồn của món này đã không còn trong hệ thống.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {zoom?.sessionId && (
              <Link href={`/sessions/${zoom.sessionId}`} className={buttonVariants({ variant: "outline", className: "h-10" })}>
                <ExternalLinkIcon /> Mở phiên ảnh
              </Link>
            )}
            {zoom && (
              <Button type="button" variant="ghost" className="h-10 text-red-600 hover:text-red-700" onClick={() => setRemoving(zoom)}>
                <HeartOffIcon /> Bỏ khỏi Yêu thích
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => !o && !pending && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bỏ khỏi thư mục Yêu thích?</DialogTitle>
            <DialogDescription>
              {removing ? `"${headline(removing)}" sẽ không còn trong thư mục Yêu thích của ${customerName}. ` : ""}
              Ảnh gốc và chất liệu không bị xóa; muốn thêm lại thì thả tim lần nữa.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRemoving(null)} disabled={pending}>
              Hủy
            </Button>
            <Button type="button" variant="destructive" onClick={() => removing && remove(removing)} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Bỏ khỏi Yêu thích
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Dòng tên của một món: "Mẫu 7: Viền may đôi", "ZY-12 - Da nâu". */
function headline(item: FavoriteView): string {
  if (item.kind === "STYLIZE" && item.number != null) return `Mẫu ${item.number}: ${item.title}`;
  return item.title;
}

/** Dòng phụ: thương hiệu, chất liệu, ai lưu, lưu qua đâu, lúc nào. */
function meta(item: FavoriteView): string {
  return [
    item.brandName,
    item.kind !== "MATERIAL" && item.material ? `Chất liệu ${item.material.code}` : null,
    `${item.createdByName} lưu${item.source === "ZALO" ? " qua Zalo" : ""} ${dateFmt.format(new Date(item.createdAt))}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function FavoriteCard({ item, onZoom, onRemove }: { item: FavoriteView; onZoom: () => void; onRemove: () => void }) {
  return (
    <li className="group/fav relative flex flex-col overflow-hidden rounded-xl border bg-card">
      <button type="button" onClick={onZoom} className="block w-full bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none" aria-label={`Xem lớn: ${headline(item)}`}>
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={item.title} loading="lazy" className={cn("aspect-square w-full", item.kind === "DESIGN" || (item.kind === "STYLIZE" && item.number == null) ? "object-contain" : "object-cover")} />
        ) : (
          <span className="flex aspect-square w-full items-center justify-center p-3 text-center text-xs text-muted-foreground">Ảnh không còn</span>
        )}
      </button>
      {item.kind === "STYLIZE" && item.number != null && (
        <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">Mẫu {item.number}</span>
      )}
      <button
        type="button"
        onClick={onRemove}
        title="Bỏ khỏi Yêu thích"
        aria-label={`Bỏ ${headline(item)} khỏi Yêu thích`}
        className="absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full bg-background/90 text-rose-500 shadow-sm transition-colors hover:bg-rose-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <HeartIcon className="size-4 fill-current" />
      </button>
      <div className="flex flex-1 flex-col gap-0.5 p-2.5">
        <p className="line-clamp-2 text-sm leading-tight font-medium" title={item.title}>
          {item.title}
        </p>
        {item.detail && (
          <p className="line-clamp-2 text-xs text-muted-foreground" title={item.detail}>
            {item.detail}
          </p>
        )}
        <p className="mt-auto pt-1 text-[11px] text-muted-foreground">{meta(item)}</p>
      </div>
    </li>
  );
}
