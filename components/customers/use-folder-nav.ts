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

/**
 * Trạng thái đứng ở đâu trong cây Khách hàng > Thương hiệu > Logo, dùng chung cho Trang chính và trang Khách hàng.
 * Trong thư mục khách còn có thư mục "Yêu thích" (D190), nằm cùng cấp các thư mục thương hiệu: `favorites` = đang mở nó.
 * `initialFavorites` = mở thẳng thư mục Yêu thích của khách này (trang Khách hàng được gọi với ?favorites=).
 */
export function useFolderNav(initialCustomers: CustomerOption[], initial: FolderNavInitial | null, initialFavorites: CustomerOption | null = null) {
  const [customers, setCustomers] = useState(initialCustomers);
  const [customer, setCustomer] = useState<CustomerOption | null>(initial?.customer ?? initialFavorites ?? null);
  const [favorites, setFavorites] = useState(!initial && !!initialFavorites);
  /** số món trong thư mục Yêu thích của khách đang mở; null = chưa biết */
  const [favoriteCount, setFavoriteCount] = useState<number | null>(null);
  const [brand, setBrand] = useState<BrandOption | null>(initial?.brand ?? null);
  const [logo, setLogo] = useState<LogoOption | null>(initial?.logo ?? null);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [logos, setLogos] = useState<LogoOption[]>([]);
  const [loading, startLoading] = useTransition();

  function loadBrands(customerId: string) {
    startLoading(async () => {
      const r = await listBrandsAction(customerId);
      setBrands(r.brands ?? []);
      setFavoriteCount(r.favoriteCount ?? 0);
    });
  }

  function openRoot() {
    setCustomer(null);
    setBrand(null);
    setLogo(null);
    setFavorites(false);
  }

  function openCustomer(c: CustomerOption) {
    setCustomer(c);
    setBrand(null);
    setLogo(null);
    setFavorites(false);
    if (c.id !== customer?.id) setFavoriteCount(null);
    loadBrands(c.id);
  }

  /** Mở thư mục Yêu thích của khách đang đứng. */
  function openFavorites() {
    setBrand(null);
    setLogo(null);
    setFavorites(true);
  }

  function openBrand(b: BrandOption) {
    setBrand(b);
    setLogo(null);
    setFavorites(false);
    startLoading(async () => setLogos((await listLogosAction(b.id)).logos ?? []));
  }

  /** Nạp lại danh sách ở chỗ đang đứng (sau khi quay lại từ bước khác). */
  function reload() {
    if (brand) startLoading(async () => setLogos((await listLogosAction(brand.id)).logos ?? []));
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
    setLogo,
    openRoot,
    openCustomer,
    openFavorites,
    openBrand,
    reload,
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
    },
    onBrandCreated(b: BrandOption) {
      setBrands((prev) => [b, ...prev]);
      openBrand(b);
    },
    onLogoUploaded(l: LogoOption) {
      setLogos((prev) => [l, ...prev]);
      setLogo(l);
    },
    onLogoUpdated(l: LogoOption) {
      setLogos((prev) => prev.map((x) => (x.id === l.id ? l : x)));
      setLogo((cur) => (cur?.id === l.id ? l : cur));
    },
  };
}

export type FolderNav = ReturnType<typeof useFolderNav>;
