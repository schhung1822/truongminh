import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/back-button";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getQuotaInfo } from "@/lib/jobs/limits";
import { getSettings } from "@/lib/settings";
import { fileUrl } from "@/lib/storage";
import { RefLogoForm, type RefLogoOption, type RefMaterialOption } from "./ref-logo-form";

export const metadata: Metadata = { title: "Logo theo mẫu tham chiếu" };

/**
 * Làm logo theo mẫu tham chiếu (D146), mở từ nút "Logo theo mẫu" ở khung logo: `?logoId=` là logo đang chọn. Trang cho tải
 * một ảnh mẫu, tick thêm các logo khác của cùng thương hiệu (hoặc tải thêm logo), chọn chất liệu của xưởng nếu muốn.
 */
export default async function RefLogoPage({ searchParams }: { searchParams: Promise<{ logoId?: string }> }) {
  const user = await requireUser();
  const { logoId } = await searchParams;
  if (!logoId) redirect("/");

  const logo = await db.logo.findUnique({
    where: { id: logoId.slice(0, 191) },
    select: { id: true, brand: { select: { id: true, name: true, customer: { select: { name: true } }, logos: { orderBy: { createdAt: "desc" }, take: 60 } } } },
  });
  if (!logo) notFound();

  const [materialRows, quota, settings] = await Promise.all([
    db.material.findMany({
      where: { isActive: true, referencePath: { not: null } },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, groupName: true, printTech: true, layer1Path: true, referencePath: true },
    }),
    getQuotaInfo(user),
    getSettings(),
  ]);

  const logos: RefLogoOption[] = logo.brand.logos.map((l) => ({ id: l.id, url: fileUrl(l.normalizedPath)!, note: l.note, width: l.width, height: l.height }));
  const materials: RefMaterialOption[] = materialRows.map((m) => ({
    id: m.id,
    code: m.code,
    name: m.name,
    groupName: m.groupName,
    printTech: m.printTech,
    imageUrl: fileUrl(m.layer1Path ?? m.referencePath),
  }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <BackButton fallbackHref={`/?logoId=${encodeURIComponent(logo.id)}&browse=1`} />
        <div className="min-w-0">
          <h1 className="text-xl font-semibold sm:text-2xl">Làm logo theo mẫu tham chiếu</h1>
          <p className="text-sm text-muted-foreground">
            {logo.brand.name} · {logo.brand.customer.name}. AI vẽ logo của khách thành tấm logo thành phẩm đúng kiểu của ảnh mẫu; xong thì gắn tiếp lên sản phẩm ở trang kết quả.
          </p>
        </div>
      </div>
      <RefLogoForm
        logoId={logo.id}
        brandId={logo.brand.id}
        logos={logos}
        materials={materials}
        resolution={settings.designResolution}
        imageModel={settings.imageModel}
        quota={quota}
        showCost={getEnv().IMAGE_PROVIDER === "kie"}
      />
    </div>
  );
}
