import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { OnProductForm } from "@/components/on-product/on-product-form";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getQuotaInfo } from "@/lib/jobs/limits";
import { loadOnProductOptions } from "@/lib/jobs/on-product-options";
import { readSessionMode } from "@/lib/jobs/session-mode";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Gắn logo lên sản phẩm" };

/**
 * Gắn hình lên sản phẩm (D146, mở rộng D194), mở từ một phiên ảnh: ảnh đã tạo của phiên là hình nguồn chính, kèm logo gốc, mẫu
 * Yêu thích và ảnh tải lên. `?i=id1,id2` là các ảnh chọn sẵn. Đang đứng ở một lượt gắn (phiên con) thì chuyển về trang này của
 * phiên gốc; lượt gắn mở thẳng từ logo thì về trang gắn từ logo.
 */
export default async function OnProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ i?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { i } = await searchParams;

  const session = await db.consultSession.findUnique({
    where: { id },
    select: { id: true, type: true, parentId: true, logoId: true, aiAnalysis: true, logo: { select: { brand: { select: { id: true, name: true, customerId: true, customer: { select: { name: true } } } } } } },
  });
  if (!session) notFound();
  const mode = readSessionMode(session.aiAnalysis);
  if (mode?.kind === "onProduct") redirect(session.parentId ? `/sessions/${session.parentId}/product` : `/sessions/product?logoId=${encodeURIComponent(session.logoId)}`);
  // phiên catalog (ảnh nhiều ô) không có hình để gắn: muốn gắn thì đi từ logo
  if (session.type !== "DESIGN") redirect(`/sessions/product?logoId=${encodeURIComponent(session.logoId)}`);

  const brand = session.logo.brand;
  const [quota, settings, options] = await Promise.all([getQuotaInfo(user), getSettings(), loadOnProductOptions({ brandId: brand.id, customerId: brand.customerId, sessionId: session.id })]);
  const wanted = new Set((i ?? "").split(",").filter(Boolean));
  const initialSelected = options.pieces.filter((p) => wanted.has(p.id)).map((p) => p.id);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href={`/sessions/${session.id}`} className="underline">
            ← Về phiên ảnh
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Gắn logo lên sản phẩm</h1>
        <p className="text-muted-foreground">
          {brand.name} · {brand.customer.name}. Chọn hình cần gắn (ảnh vừa tạo, logo gốc, ảnh bất kỳ), chọn sản phẩm (ảnh thật, mẫu Pinterest, hoặc để AI tự tạo) và chỉ chỗ gắn. AI giữ
          nguyên sản phẩm trong ảnh và gắn hình lên đúng chỗ.
        </p>
      </div>
      <OnProductForm
        parentSessionId={session.id}
        logoId={session.logoId}
        options={options}
        initialSelected={initialSelected.length > 0 ? initialSelected : options.pieces.length === 1 ? [options.pieces[0].id] : []}
        resolution={settings.designResolution}
        imageModel={settings.imageModel}
        quota={quota}
        showCost={getEnv().IMAGE_PROVIDER === "kie"}
      />
    </div>
  );
}
