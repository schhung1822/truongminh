"use client";

import { useState, useTransition } from "react";
import {
  listBrandsAction,
  listLogosAction,
  type BrandOption,
  type CustomerOption,
  type LogoOption,
} from "@/app/(app)/sessions/new/actions";

export type FolderNavInitial = { customer: CustomerOption; brand: BrandOption; logo: LogoOption };

/** Logo gốc đứng đầu (D211), còn lại giữ nguyên thứ tự. */
const originalsFirst = (logos: LogoOption[]) => [...logos].sort((a, b) => Number(!!b.originalOfBrand) - Number(!!a.originalOfBrand));

/**
 * Trạng thái đứng ở đâu trong cây Khách hàng > Thương hiệu > Logo, dùng chung cho Trang chính và trang Khách hàng.
 * Trong thư mục khách còn có hai thư mục riêng, nằm cùng cấp các thư mục thương hiệu: "Yêu thích" (D190, `favorites` = đang mở
 * nó) và "Logo gốc" (D211, `originals`).
 * `initialFavorites` = mở thẳng thư mục Yêu thích của khách này (trang Khách hàng được gọi với ?favorites=).
 */
export function useFolderNav(initialCustomers: CustomerOption[], initial: FolderNavInitial | null, initialFavorites: CustomerOption | null = null) {
  const [customers, setCustomers] = useState(initialCustomers);
  const [customer, setCustomer] = useState<CustomerOption | null>(initial?.customer ?? initialFavorites ?? null);
  const [favorites, setFavorites] = useState(!initial && !!initialFavorites);
  /** số món trong thư mục Yêu thích của khách đang mở; null = chưa biết */
  const [favoriteCount, setFavoriteCount] = useState<number | null>(null);
  const [originals, setOriginals] = useState(false);
  /** số logo gốc của khách đang mở; null = chưa biết */
  const [originalCount, setOriginalCount] = useState<number | null>(null);
  const [brand, setBrand] = useState<BrandOption | null>(initial?.brand ?? null);
  const [logo, setLogo] = useState<LogoOption | null>(initial?.logo ?? null);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [logos, setLogos] = useState<LogoOption[]>([]);
  /** tên thương hiệu gợi ý khi đánh dấu logo gốc trong thư mục thương hiệu đang mở */
  const [originalName, setOriginalName] = useState("");
  const [loading, startLoading] = useTransition();

  function loadBrands(customerId: string) {
    startLoading(async () => {
      const r = await listBrandsAction(customerId);
      setBrands(r.brands ?? []);
      setFavoriteCount(r.favoriteCount ?? 0);
      setOriginalCount(r.originalCount ?? 0);
    });
  }

  async function fetchLogos(brandId: string) {
    const r = await listLogosAction(brandId);
    const list = r.logos ?? [];
    setLogos(list);
    setOriginalName(r.originalName ?? "");
    // logo đang chọn: lấy lại bản mới (dấu logo gốc có thể vừa đổi)
    setLogo((cur) => (cur ? (list.find((l) => l.id === cur.id) ?? cur) : cur));
  }

  function loadLogos(brandId: string) {
    startLoading(() => fetchLogos(brandId));
  }

  function openRoot() {
    setCustomer(null);
    setBrand(null);
    setLogo(null);
    setFavorites(false);
    setOriginals(false);
  }

  function openCustomer(c: CustomerOption) {
    setCustomer(c);
    setBrand(null);
    setLogo(null);
    setFavorites(false);
    setOriginals(false);
    if (c.id !== customer?.id) {
      setFavoriteCount(null);
      setOriginalCount(null);
    }
    loadBrands(c.id);
  }

  /** Mở thư mục Yêu thích của khách đang đứng. */
  function openFavorites() {
    setBrand(null);
    setLogo(null);
    setOriginals(false);
    setFavorites(true);
  }

  /** Mở thư mục Logo gốc của khách đang đứng. */
  function openOriginals() {
    setBrand(null);
    setLogo(null);
    setFavorites(false);
    setOriginals(true);
  }

  /** Mở một thư mục thương hiệu; `selected` = chọn sẵn logo này (bấm từ thư mục Logo gốc). */
  function openBrand(b: BrandOption, selected: LogoOption | null = null) {
    setBrand(b);
    setLogo(selected);
    setFavorites(false);
    setOriginals(false);
    setOriginalName("");
    loadLogos(b.id);
  }

  /** Nạp lại danh sách ở chỗ đang đứng (sau khi quay lại từ bước khác). */
  function reload() {
    if (brand) loadLogos(brand.id);
    else if (customer) loadBrands(customer.id);
  }

  return {
    customers,
    customer,
    brand,
    logo,
    brands,
    logos,
    loading,
    favorites,
    favoriteCount,
    setFavoriteCount,
    originals,
    originalCount,
    setOriginalCount,
    originalName,
    setLogo,
    openRoot,
    openCustomer,
    openFavorites,
    openOriginals,
    openBrand,
    reload,
    /** vừa đánh dấu hoặc bỏ đánh dấu logo gốc: nạp lại logo của thư mục đang mở mà không che cả lưới */
    async refreshLogos() {
      if (brand) await fetchLogos(brand.id);
    },
    onCustomerCreated(c: CustomerOption) {
      setCustomers((prev) => [c, ...prev]);
      openCustomer(c);
    },
    onCustomerRenamed(id: string, name: string) {
      setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
    },
    onCustomerDeleted(id: string) {
      setCustomers((prev) => prev.filter((c) => c.id !== id));
    },
    onBrandRenamed(id: string, name: string) {
      setBrands((prev) => prev.map((b) => (b.id === id ? { ...b, name } : b)));
    },
    onBrandDeleted(id: string) {
      setBrands((prev) => prev.filter((b) => b.id !== id));
      // thư mục vừa xóa có thể đang chứa logo gốc: đếm lại, không che lưới
      if (customer) void listBrandsAction(customer.id).then((r) => setOriginalCount(r.originalCount ?? 0));
    },
    onBrandCreated(b: BrandOption) {
      setBrands((prev) => [b, ...prev]);
      openBrand(b);
    },
    onLogoUploaded(l: LogoOption) {
      setLogos((prev) => originalsFirst([l, ...prev]));
      setLogo(l);
    },
    onLogoUpdated(l: LogoOption) {
      setLogos((prev) => prev.map((x) => (x.id === l.id ? l : x)));
      setLogo((cur) => (cur?.id === l.id ? l : cur));
    },
  };
}

export type FolderNav = ReturnType<typeof useFolderNav>;
