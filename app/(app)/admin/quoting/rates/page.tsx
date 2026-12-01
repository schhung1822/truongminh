import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";
import { listComplexitySamples, MAX_SAMPLES_PER_LEVEL } from "@/lib/quoting/samples";
import { loadPricingTables } from "@/lib/quoting/store";
import { complexityToRaw, ratesToRaw } from "../pricing-form";
import { ComplexitySamplesCard, ComplexityTableCard, MinuteRatesCard } from "./rates-form";

export const metadata: Metadata = { title: "Đơn giá và mức phức tạp" };

export default async function QuotingRatesPage() {
  await requireAdmin();
  const [tables, samples] = await Promise.all([loadPricingTables(), listComplexitySamples()]);
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Giá = giá vật liệu + phí thời gian máy. Trang này giữ hai bảng của phần phí máy: đơn giá 1 phút và giây/cái theo mức phức tạp. Mọi thay đổi được ghi ở Lịch sử thay đổi; báo giá đã lưu giữ nguyên số lúc báo.
      </p>
      <MinuteRatesCard initial={ratesToRaw(tables.rates)} />
      <ComplexityTableCard initial={complexityToRaw(tables.table)} />
      <ComplexitySamplesCard samples={samples} maxPerLevel={MAX_SAMPLES_PER_LEVEL} />
    </div>
  );
}
