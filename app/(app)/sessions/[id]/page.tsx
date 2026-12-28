import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, CalculatorIcon, HeartIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BackButton } from "@/components/back-button";
import { FolderTile, TileGrid } from "@/components/folder-ui";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { favoriteKeys } from "@/lib/favorites/store";
import { readAiState, readPinIds, standaloneDesignLabel } from "@/lib/jobs/ai-state";
import { ON_PRODUCT_LABEL, readSessionMode, REF_LOGO_LABEL, sessionModeLabel } from "@/lib/jobs/session-mode";
import { STYLIZE_LABEL } from "@/lib/design/stylize";
import { loadSessionViews } from "@/lib/jobs/views";
import { canEditOwned } from "@/lib/permissions";
import { listQuotes } from "@/lib/quoting/store";
import { getSettings } from "@/lib/settings";
import { fileUrl } from "@/lib/storage";
import { fmtCm, fmtVnd } from "@/app/(app)/quote/format";
import { QuoteStatusBadge } from "@/app/(app)/quote/status-badge";
import { AiAnalysisStatus } from "./ai-analysis-status";
import { SessionResults } from "./session-results";

export const metadata: Metadata = { title: "Kết quả phiên tư vấn" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const session = await db.consultSession.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true } },
      logo: { include: { brand: { include: { customer: true } } } },
      // các lượt thiết kế (bước 2) của phiên catalog này
      children: {
        orderBy: { createdAt: "desc" },
        include: {
          createdBy: { select: { name: true } },
          images: { where: { retries: { none: {} } }, select: { status: true } },
        },
      },
    },
  });
  if (!session) notFound();

  // phiên thiết kế theo mẫu Pinterest (D125): các mẫu sale đã chọn, hiện lại ở đầu trang
  const samplePinIds = readPinIds(session.aiAnalysis);
  // hai kiểu phiên của D146: logo theo mẫu tham chiếu (phiên gốc) và gắn logo lên sản phẩm (phiên con của nó)
  const mode = readSessionMode(session.aiAnalysis);
  const refLogo = mode?.kind === "refLogo" ? mode : null;
  const onProduct = mode?.kind === "onProduct" ? mode : null;
  const productPinIds = onProduct?.pinIds ?? [];
  const batchIds = refLogo ? refLogo.batch.filter((x) => x !== session.id) : [];
  const [images, settings, quotes, samplePinRows, productPinRows, batchRows, favorites, productImageRows] = await Promise.all([
    loadSessionViews(session.id, user),
    getSettings(),
    listQuotes({ sessionId: session.id, limit: 5 }),
    samplePinIds.length > 0 ? db.pinterestPin.findMany({ where: { id: { in: samplePinIds } }, select: { id: true, title: true, sourceImageUrl: true } }) : [],
    productPinIds.length > 0 ? db.pinterestPin.findMany({ where: { id: { in: productPinIds } }, select: { id: true, title: true, sourceImageUrl: true } }) : [],
    // các logo khác làm trong cùng lượt "logo theo mẫu" (mỗi logo một phiên)
    batchIds.length > 0
      ? db.consultSession.findMany({
          where: { id: { in: batchIds } },
          select: { id: true, logo: { select: { normalizedPath: true } }, images: { where: { retries: { none: {} } }, select: { status: true } } },
        })
      : [],
    // thư mục Yêu thích của khách này (D190): để tô trái tim những mẫu đã lưu
    favoriteKeys(session.logo.brand.customerId),
    // ảnh sản phẩm AI đã tạo ở lượt trước được dùng lại làm sản phẩm của lượt này (D194)
    onProduct && onProduct.productImageIds.length > 0 ? db.generatedImage.findMany({ where: { id: { in: onProduct.productImageIds } }, select: { id: true, finalPath: true } }) : [],
  ]);
  const samplePins = samplePinIds.map((pinId) => samplePinRows.find((p) => p.id === pinId)).filter((p): p is NonNullable<typeof p> => !!p);
  const productPins = productPinIds.map((pinId) => productPinRows.find((p) => p.id === pinId)).filter((p): p is NonNullable<typeof p> => !!p);
  const batch = batchIds.map((bid) => batchRows.find((b) => b.id === bid)).filter((b): b is NonNullable<typeof b> => !!b);
  const { brand } = session.logo;
  const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
  const isDesign = session.type === "DESIGN";
  const catalogId = isDesign ? session.parentId : session.id;
  /** thiết kế theo mẫu Pinterest: phiên thiết kế đi thẳng từ logo, không qua phiên ảnh chất liệu */
  const pinDesign = isDesign && !session.parentId;
  /** nhãn cạnh tên thương hiệu */
  const stylize = mode?.kind === "stylize" ? mode : null;
  const typeLabel = !isDesign ? null : refLogo ? REF_LOGO_LABEL : onProduct ? ON_PRODUCT_LABEL : stylize ? STYLIZE_LABEL : pinDesign ? standaloneDesignLabel(session.aiAnalysis) : "Bước 2: thiết kế";
  /** các lượt con: thiết kế bước 2 của phiên catalog, hoặc các lượt gắn lên sản phẩm của phiên logo theo mẫu */
  const showChildren = (!isDesign || !!refLogo) && session.children.length > 0;
  // phiên do AI chọn chất liệu (D115): đang phân tích, phân tích hỏng, hoặc đã có nhận xét logo và lý do chọn từng chất liệu
  const aiState = readAiState(session.aiAnalysis);
  const ai = aiState.kind === "done" ? aiState.analysis : null;
  // AI chưa chọn xong (hoặc hỏng) và chưa có ảnh nào: hiện trạng thái đó thay cho bảng kết quả trống
  const aiWaiting = images.length === 0 && (aiState.kind === "analyzing" || aiState.kind === "failed") ? aiState : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Quay lại trang vừa xem (logo ở mục Khách hàng, Lịch sử, Trang chính...); mở thẳng bằng link thì về đúng logo này ở mục Khách hàng */}
      <div className="flex flex-wrap items-center gap-2">
        <BackButton fallbackHref={`/customers?logoId=${encodeURIComponent(session.logoId)}`} />
        {isDesign && catalogId && (
          <Link href={`/sessions/${catalogId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ArrowLeftIcon /> {onProduct ? "Về phiên gốc" : "Về phiên catalog"}
          </Link>
        )}
      </div>

      <div className="flex items-start gap-4">
        <div
          className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border"
          style={{
            backgroundColor: "#fff",
            backgroundImage:
              "linear-gradient(45deg,#e5e5e5 25%,transparent 25%),linear-gradient(-45deg,#e5e5e5 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e5e5 75%),linear-gradient(-45deg,transparent 75%,#e5e5e5 75%)",
            backgroundSize: "16px 16px",
            backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
          }}
        >
          <img src={fileUrl(session.logo.normalizedPath)!} alt="Logo" className="max-h-full max-w-full object-contain" />
        </div>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            {brand.name}
            {typeLabel && <Badge variant="secondary">{typeLabel}</Badge>}
          </h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
            <span>
              {brand.customer.name}
              {brand.customer.phone ? ` · ${brand.customer.phone}` : ""}
            </span>
            <Link href={`/customers?favorites=${encodeURIComponent(brand.customer.id)}`} className="inline-flex items-center gap-1 text-sm text-rose-600 underline-offset-4 hover:underline" title="Các mẫu cách điệu, chất liệu và thiết kế khách này đã ưng">
              <HeartIcon className="size-3.5 fill-current" /> Thư mục Yêu thích
            </Link>
          </p>
          <p className="text-xs text-muted-foreground">
            Tạo lúc {fmt.format(session.createdAt)} bởi {session.createdBy.name}
          </p>
          {isDesign && !mode && (
            <p className="mt-1 text-sm">
              Sản phẩm: <b>{session.productType}</b> · {session.variantsPerMaterial} phương án mỗi chất liệu
              {session.note ? ` · Ghi chú: ${session.note}` : ""}
            </p>
          )}
          {stylize && (
            <p className="mt-1 text-sm">
              Mỗi chất liệu một ảnh gồm <b>{stylize.count || "vài"} kiểu khắc / cắt</b> khác nhau của chính logo này. {stylize.inside ? "Đường viền ngoài giữ nguyên, chỉ đổi phần cắt xẻ bên trong." : stylize.plate ? "Logo đặt trên tấm nền, mỗi mẫu một dáng tấm." : "AI xem logo và chất liệu, tự nghĩ ý tưởng rồi mới vẽ."}
            </p>
          )}
          {mode && (session.productType || session.note) && (
            <p className="mt-1 text-sm">
              {session.productType && (
                <>
                  Sản phẩm: <b>{session.productType}</b>
                </>
              )}
              {session.note ? `${session.productType ? " · " : ""}Ghi chú: ${session.note}` : ""}
            </p>
          )}
          {refLogo && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Mẫu tham chiếu:</span>
              <a href={fileUrl(refLogo.samplePath)!} target="_blank" rel="noreferrer noopener" className="block size-14 overflow-hidden rounded-md border bg-muted" title="Mở ảnh mẫu tham chiếu">
                <img src={fileUrl(refLogo.samplePath)!} alt="Ảnh mẫu tham chiếu" className="size-full object-cover" />
              </a>
              <span className="text-muted-foreground">{images.some((i) => i.materialId) ? "Chất liệu của xưởng, kiểu dáng theo mẫu" : `Chất liệu theo mẫu, màu theo ${refLogo.colorFrom === "logo" ? "logo của khách" : "mẫu"}`}</span>
              {refLogo.logoIds.length > 1 && <span className="text-muted-foreground">· Ảnh gộp {refLogo.logoIds.length} logo của khách</span>}
              {refLogo.styles && <span className="text-muted-foreground">· Ghép {refLogo.styles} kiểu chọn từ ảnh mẫu</span>}
            </div>
          )}
          {onProduct && (onProduct.productPaths.length > 0 || productPins.length > 0 || productImageRows.length > 0 || onProduct.generated.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Sản phẩm:</span>
              {onProduct.productPaths.map((key) => (
                <a key={key} href={fileUrl(key)!} target="_blank" rel="noreferrer noopener" className="block size-14 overflow-hidden rounded-md border bg-muted" title="Mở ảnh sản phẩm">
                  <img src={fileUrl(key)!} alt="Ảnh sản phẩm" className="size-full object-cover" />
                </a>
              ))}
              {productPins.map((p) => (
                <a key={p.id} href={p.sourceImageUrl} target="_blank" rel="noreferrer noopener" className="block size-14 overflow-hidden rounded-md border" title={p.title ?? "Mở ảnh mẫu"}>
                  <PinThumb src={p.sourceImageUrl} alt={p.title ?? "Mẫu Pinterest"} className="size-full object-cover" loading="lazy" />
                </a>
              ))}
              {productImageRows.map((img) =>
                img.finalPath ? (
                  <a key={img.id} href={fileUrl(img.finalPath)!} target="_blank" rel="noreferrer noopener" className="block size-14 overflow-hidden rounded-md border bg-muted" title="Ảnh sản phẩm AI đã tạo ở lượt trước">
                    <img src={fileUrl(img.finalPath)!} alt="Ảnh sản phẩm AI đã tạo" className="size-full object-cover" />
                  </a>
                ) : null,
              )}
              {onProduct.generated.map((desc, n) => (
                <span key={n} className="rounded-md border bg-muted px-2 py-1 text-xs" title="AI vẽ sản phẩm theo mô tả này và gắn logo trong cùng một ảnh">
                  AI tạo: {desc}
                </span>
              ))}
            </div>
          )}
          {samplePins.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{aiState.kind === "none" ? "Mẫu Pinterest làm phong cách:" : "Mẫu Pinterest đã chọn:"}</span>
              {samplePins.map((p) => (
                <a key={p.id} href={p.sourceImageUrl} target="_blank" rel="noreferrer noopener" className="block size-12 overflow-hidden rounded-md border" title={p.title ?? "Mở ảnh mẫu"}>
                  <PinThumb src={p.sourceImageUrl} alt={p.title ?? "Mẫu Pinterest"} className="size-full object-cover" loading="lazy" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      {aiWaiting ? (
        <AiAnalysisStatus
          sessionId={session.id}
          logoId={session.logoId}
          state={aiWaiting.kind}
          error={aiWaiting.kind === "failed" ? aiWaiting.error : undefined}
          startedAt={aiWaiting.kind === "analyzing" ? aiWaiting.startedAt : undefined}
          requested={aiWaiting.requested}
          pinDesign={pinDesign}
          canRetry={canEditOwned(user, session.createdById)}
        />
      ) : (
        <SessionResults
          sessionId={session.id}
          initialImages={images}
          canRefinish={canEditOwned(user, session.createdById)}
          designHref={catalogId && (!mode || mode.kind === "stylize") ? `/sessions/${catalogId}/design` : undefined}
          productHref={
            onProduct
              ? session.parentId
                ? `/sessions/${session.parentId}/product`
                : `/sessions/product?logoId=${encodeURIComponent(session.logoId)}`
              : isDesign
                ? `/sessions/${session.id}/product`
                : undefined
          }
          isDesign={isDesign}
          labelMode={settings.labelMode}
          defaultLabelPos={settings.labelPos}
          initialFavorites={favorites}
        />
      )}

      {ai && ai.picks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>AI chọn {ai.picks.length} chất liệu cho logo này</CardTitle>
            <CardDescription>{ai.summary || "AI đã xem logo và chọn các chất liệu hợp nhất trong danh mục đang bật."}</CardDescription>
          </CardHeader>
          <CardContent>
            <details>
              <summary className="cursor-pointer text-sm font-medium">Xem lý do chọn từng chất liệu</summary>
              <ol className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                {ai.picks.map((p, i) => (
                  <li key={p.materialId} className="flex gap-2">
                    <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">{i + 1}.</span>
                    <span className="min-w-0">
                      <span className="font-medium">
                        {p.code} - {p.name}
                      </span>
                      {p.reason && <span className="text-muted-foreground">: {p.reason}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </details>
          </CardContent>
        </Card>
      )}

      {batch.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Các logo khác làm cùng lượt</CardTitle>
            <CardDescription>Mỗi logo có một phiên kết quả riêng, cùng dùng ảnh mẫu tham chiếu này.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-3">
              {batch.map((b) => {
                const done = b.images.filter((i) => i.status === "SUCCESS").length;
                const failed = b.images.filter((i) => i.status === "FAILED").length;
                const running = b.images.length - done - failed;
                return (
                  <li key={b.id}>
                    <Link href={`/sessions/${b.id}`} className="flex w-36 flex-col items-center gap-1.5 rounded-xl border bg-card p-2 text-center no-underline transition-colors hover:border-primary">
                      <span className="flex size-20 items-center justify-center overflow-hidden rounded-md border bg-white">
                        <img src={fileUrl(b.logo.normalizedPath)!} alt="Logo" className="max-h-full max-w-full object-contain" />
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {running > 0 ? `${running} đang tạo · ${done}/${b.images.length} xong` : failed > 0 ? `${failed} lỗi · ${done}/${b.images.length} xong` : `${done}/${b.images.length} ảnh xong`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {showChildren && (
        <Card>
          <CardHeader>
            <CardTitle>{refLogo ? "Các lượt gắn lên sản phẩm" : "Các lượt thiết kế (bước 2)"}</CardTitle>
            <CardDescription>{refLogo ? "Mỗi lượt là một lần gắn các ảnh logo đã tạo lên sản phẩm." : "Mỗi lượt là một lần cách điệu (hoặc thiết kế lên sản phẩm) theo chất liệu khách chọn."}</CardDescription>
          </CardHeader>
          <CardContent>
            <TileGrid>
              {session.children.map((c) => {
                const done = c.images.filter((i) => i.status === "SUCCESS").length;
                const failed = c.images.filter((i) => i.status === "FAILED").length;
                const running = c.images.length - done - failed;
                return (
                  <FolderTile
                    key={c.id}
                    href={`/sessions/${c.id}`}
                    name={c.productType ?? (refLogo ? "Gắn lên sản phẩm" : (sessionModeLabel(c.aiAnalysis) ?? "Thiết kế"))}
                    subtitle={`${fmt.format(c.createdAt)} · ${c.createdBy.name}`}
                    footer={
                      running > 0
                        ? `${running} đang tạo · ${done}/${c.images.length} xong`
                        : failed > 0
                          ? `${failed} lỗi · ${done}/${c.images.length} xong`
                          : `${done}/${c.images.length} ảnh xong`
                    }
                    tone={running > 0 ? "busy" : failed > 0 ? "error" : "default"}
                  />
                );
              })}
            </TileGrid>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Báo giá sản xuất</CardTitle>
          <CardDescription>Xếp logo lên tấm chất liệu và tính giá theo số lượng.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div>
            <Link
              href={`/quote?logoId=${encodeURIComponent(session.logoId)}&sessionId=${encodeURIComponent(session.id)}`}
              className={buttonVariants({ className: "h-10" })}
            >
              <CalculatorIcon /> Lập báo giá cho logo này
            </Link>
          </div>
          {quotes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Phiên này chưa có báo giá nào.</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-lg border">
              {quotes.map((q) => (
                <li key={q.id}>
                  <Link href={`/quote/${q.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-sm no-underline transition-colors hover:bg-muted/50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{q.materialLabel}</span>
                      <span className="block text-xs text-muted-foreground">
                        Logo {fmtCm(q.logoWidthMm)} cm · {q.form === "ROLL" ? "cuộn" : `${q.perSheet} logo/tấm`}
                        {q.firstUnitPrice !== null ? ` · ${fmtVnd(q.firstUnitPrice)}/cái ở mốc đầu` : ""}
                      </span>
                    </span>
                    <QuoteStatusBadge status={q.status} />
                    <span className="text-xs text-muted-foreground">
                      {q.createdByName} · {fmt.format(q.createdAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
