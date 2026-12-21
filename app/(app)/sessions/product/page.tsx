import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { OnProductForm } from "@/components/on-product/on-product-form";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getQuotaInfo } from "@/lib/jobs/limits";
import { loadOnProductOptions } from "@/lib/jobs/on-product-options";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Gắn logo lên sản phẩm" };

/**
 * Gắn hình lên sản phẩm mở thẳng từ một logo (D194), nút "Gắn lên sản phẩm" ở khung logo: `?logoId=`. Không có phiên cha; hình
 * nguồn là logo gốc, mẫu Yêu thích của khách, hoặc ảnh tải lên.
 */
export default async function OnProductFromLogoPage({ searchParams }: { searchParams: Promise<{ logoId?: string }> }) {
  const user = await requireUser();
  const { logoId } = await searchParams;
  if (!logoId) redirect("/");

  const logo = await db.logo.findUnique({
    where: { id: logoId.slice(0, 191) },
    select: { id: true, brand: { select: { id: true, name: true, customerId: true, customer: { select: { name: true } } } } },
  });
  if (!logo) notFound();

  const brand = logo.brand;
  const [quota, settings, options] = await Promise.all([getQuotaInfo(user), getSettings(), loadOnProductOptions({ brandId: brand.id, customerId: brand.customerId })]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <BackButton fallbackHref={`/?logoId=${encodeURIComponent(logo.id)}&browse=1`} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold sm:text-2xl">Gắn logo lên sản phẩm</h1>
          <p className="text-sm text-muted-foreground">
            {brand.name} · {brand.customer.name}. Chọn hình cần gắn (logo gốc, mẫu Yêu thích, ảnh bất kỳ), chọn sản phẩm (ảnh thật, mẫu Pinterest, hoặc để AI tự tạo) và chỉ chỗ gắn.
          </p>
        </div>
      </div>
      <OnProductForm
        parentSessionId={null}
        logoId={logo.id}
        options={options}
        initialSelected={[]}
        resolution={settings.designResolution}
        imageModel={settings.imageModel}
        quota={quota}
        showCost={getEnv().IMAGE_PROVIDER === "kie"}
      />
    </div>
  );
}
