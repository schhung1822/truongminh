import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";
import { loadQuotingData } from "../data";
import { MachineCard } from "./machine-card";

export const metadata: Metadata = { title: "Thông số máy" };

export default async function QuotingMachinesPage() {
  await requireAdmin();
  const { techniques } = await loadQuotingData();

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
        Các số ở trang này (tốc độ cắt và khắc, chi phí máy mỗi giờ, nhân công, cài đặt, đổi tấm) <b>không còn dùng để tính giá</b>. Giá bây giờ = giá vật liệu + phí thời gian máy theo đơn giá phút (mục Đơn giá và mức phức tạp). Số liệu được giữ lại để làm báo cáo chi phí về sau; để trống cũng không ảnh hưởng báo giá.
      </p>
      <p className="max-w-3xl text-sm text-muted-foreground">Mỗi công nghệ một thẻ. Danh sách gồm các công nghệ đang bật trong danh mục chất liệu và những công nghệ mà chất liệu đang bật có dùng.</p>
      {techniques.length === 0 ? (
        <div className="rounded-xl border border-dashed py-14 text-center text-muted-foreground">Chưa có công nghệ nào. Thêm công nghệ ở Chất liệu &gt; Danh mục, rồi gán cho chất liệu.</div>
      ) : (
        techniques.map((t) => <MachineCard key={t.value} tech={t} />)
      )}
    </div>
  );
}
