import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getQuotaInfo } from "@/lib/jobs/limits";
import { compareSessionImages } from "@/lib/jobs/order";
import { readSessionMode } from "@/lib/jobs/session-mode";
import type { LayoutSnapshot } from "@/lib/jobs/snapshot";
import { getSettings } from "@/lib/settings";
import { fileUrl } from "@/lib/storage";
import { OnProductForm, type PieceOption } from "./on-product-form";

export const metadata: Metadata = { title: "Gắn logo lên sản phẩm" };

/**
 * Gắn logo đã tạo lên sản phẩm (D146), mở từ một phiên "logo theo mẫu tham chiếu". `?i=id1,id2` là các ảnh logo chọn sẵn.
 * Đang đứng ở một lượt gắn (phiên con) thì chuyển về trang này của phiên logo gốc để gắn thêm sản phẩm khác.
 */
export default async function OnProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ i?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { i } = await searchParams;

  const session = await db.consultSession.findUnique({
    where: { id },
    include: {
      logo: { include: { brand: { include: { customer: true } } } },
      images: {
        where: { status: "SUCCESS", originalPath: { not: null }, retries: { none: {} } },
        select: { id: true, layoutSnapshot: true, createdAt: true, finalPath: true, materialId: true, variantIndex: true, sheet: { select: { sortOrder: true } } },
      },
    },
  });
  if (!session) notFound();
  const mode = readSessionMode(session.aiAnalysis);
  if (mode?.kind === "onProduct" && session.parentId) redirect(`/sessions/${session.parentId}/product`);
  if (session.type !== "DESIGN" || mode?.kind !== "refLogo") notFound();

  const [quota, settings] = await Promise.all([getQuotaInfo(user), getSettings()]);
  const pieces: PieceOption[] = [...session.images]
    .sort(compareSessionImages)
    .filter((img) => !!img.finalPath)
    .map((img, n) => {
      const snap = img.layoutSnapshot as unknown as LayoutSnapshot;
      return { id: img.id, label: `Ảnh ${snap.imageNumber ?? n + 1} · ${snap.title}`, url: fileUrl(img.finalPath)! };
    });
  const wanted = new Set((i ?? "").split(",").filter(Boolean));
  const initialSelected = pieces.filter((p) => wanted.has(p.id)).map((p) => p.id);

  const brand = session.logo.brand;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href={`/sessions/${session.id}`} className="underline">
            ← Về phiên logo theo mẫu
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Gắn logo lên sản phẩm</h1>
        <p className="text-muted-foreground">
          {brand.name} · {brand.customer.name}. Chọn ảnh logo vừa tạo, rồi tải ảnh sản phẩm lên hoặc chọn mẫu sản phẩm có sẵn trong kho Pinterest. AI giữ nguyên sản phẩm trong ảnh
          và gắn tấm logo lên.
        </p>
      </div>

      {pieces.length === 0 ? (
        <Alert>
          <AlertDescription>
            Phiên này chưa có ảnh logo nào hoàn thành nên chưa gắn lên sản phẩm được.{" "}
            <Link href={`/sessions/${session.id}`} className="underline">
              Quay lại phiên
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : (
        <OnProductForm
          parentSessionId={session.id}
          logoId={session.logoId}
          pieces={pieces}
          initialSelected={initialSelected.length > 0 ? initialSelected : pieces.length === 1 ? [pieces[0].id] : []}
          resolution={settings.designResolution}
          imageModel={settings.imageModel}
          quota={quota}
          showCost={getEnv().IMAGE_PROVIDER === "kie"}
        />
      )}
    </div>
  );
}
