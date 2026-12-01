import type { Metadata } from "next";
import Link from "next/link";
import { ClockIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { listComplexitySamples } from "@/lib/quoting/samples";
import { countOpenMeasureRequests, getQuoteConfig } from "@/lib/quoting/store";
import { loadCustomerOptions, loadLogoContext } from "@/lib/wizard-data";
import { loadActiveMaterials } from "./data";
import { QuoteTool } from "./quote-tool";

export const metadata: Metadata = { title: "Báo giá sản xuất" };

export default async function QuotePage({
  searchParams,
}: {
  searchParams: Promise<{ logoId?: string; sessionId?: string; materialId?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const [customers, materials, samples, queue, { config }] = await Promise.all([loadCustomerOptions(user), loadActiveMaterials(), listComplexitySamples(), countOpenMeasureRequests(), getQuoteConfig()]);

  // phiên (nếu có) phải tồn tại; không có logoId thì lấy logo của phiên
  const session = sp.sessionId
    ? await db.consultSession.findUnique({ where: { id: sp.sessionId }, select: { id: true, logoId: true } })
    : null;
  const logoId = sp.logoId || session?.logoId || "";
  const sessionId = session && (!sp.logoId || sp.logoId === session.logoId) ? session.id : null;

  const initial = logoId ? await loadLogoContext(user, logoId, customers) : null;
  const initialMaterialId = sp.materialId && materials.some((m) => m.id === sp.materialId) ? sp.materialId : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Báo giá sản xuất</h1>
          <p className="text-muted-foreground">Chọn logo, chất liệu và kích thước để có giá theo từng mốc số lượng.</p>
        </div>
        <Link href="/quote/measure" className={buttonVariants({ variant: queue.overdue > 0 ? "destructive" : "outline" })}>
          <ClockIcon />
          Hàng chờ đo{queue.open > 0 ? ` (${queue.open}${queue.overdue > 0 ? `, ${queue.overdue} quá hạn` : ""})` : ""}
        </Link>
      </div>
      <QuoteTool
        customers={customers}
        materials={materials}
        samples={samples.map((s) => ({ id: s.id, level: s.level, url: s.url }))}
        standardQuantities={config.quantities}
        initial={initial}
        initialMaterialId={initialMaterialId}
        sessionId={sessionId}
      />
    </div>
  );
}
