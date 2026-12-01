import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/dal";
import { PROCESSES } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { loadQuotingData } from "./data";
import { formatDateTime } from "./format";
import { configChecks, MATERIAL_MISSING_CODES, MATERIAL_MISSING_SHORT, rateChecks, type ConfigCheck } from "./status";
import { StateIcon } from "./status-bits";

export const metadata: Metadata = { title: "Tình trạng thông số báo giá" };

const MISSING_LONG: Record<string, string> = {
  stockWidthMm: "Vật liệu tấm chưa có rộng tấm",
  stockHeightMm: "Vật liệu tấm chưa có cao tấm",
  stockPrice: "Vật liệu tấm chưa có giá tấm",
  rollWidths: "Chưa nhập khổ cuộn và giá 1 mét",
  rollPrice: "Có khổ chưa có giá 1 mét",
  processes: "Chưa xác định được công đoạn (chưa có công nghệ, chưa đặt riêng)",
};

function GoLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
      {children} <ArrowRightIcon className="size-3.5" />
    </Link>
  );
}

function CheckList({ checks }: { checks: ConfigCheck[] }) {
  return (
    <ul className="divide-y">
      {checks.map((c) => (
        <li key={c.code} className="flex items-start gap-3 py-2">
          <StateIcon state={c.state} className="mt-0.5" />
          <div className="flex flex-col sm:flex-row sm:gap-3">
            <span className="text-sm font-medium">{c.label}</span>
            <span className={cn("text-sm", c.state === "missing" ? "text-red-700 dark:text-red-400" : c.state === "warn" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{c.detail}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function QuotingOverviewPage() {
  await requireAdmin();
  const data = await loadQuotingData();
  const { rows, config } = data;

  const sheets = rows.filter((r) => r.form === "SHEET").length;
  const rolls = rows.length - sheets;
  const checks = configChecks(config, sheets);
  const configMissing = checks.filter((c) => c.state === "missing").length;

  const usedProcesses = PROCESSES.filter((p) => rows.some((r) => r.processes?.includes(p)));
  const rates = rateChecks(data.rates, data.table, usedProcesses);
  const ratesMissing = rates.filter((c) => c.state === "missing").length;
  const ratesWarn = rates.filter((c) => c.state === "warn").length;

  const complete = rows.filter((r) => r.missing.length === 0).length;
  const missingRows = rows.length - complete;
  const missCount = (code: string) => rows.filter((r) => r.missing.includes(code)).length;

  const blocked = rows.length === 0 || configMissing > 0 || ratesMissing > 0 || complete === 0;
  const level: "ok" | "warn" | "missing" = blocked ? "missing" : missingRows > 0 || ratesWarn > 0 ? "warn" : "ok";
  const headline =
    rows.length === 0
      ? "Chưa có chất liệu nào đang bật nên chưa có gì để báo giá."
      : configMissing > 0 || ratesMissing > 0
        ? "Chưa đủ thông số chung: công cụ báo giá chưa ra giá."
        : complete === 0
          ? "Chưa có vật liệu nào có giá: nhập giá 1 mét cho từng khổ cuộn ở mục Vật liệu."
          : missingRows > 0
            ? `Báo giá được ${complete}/${rows.length} vật liệu đang bật; ${missingRows} vật liệu còn thiếu giá.`
            : ratesWarn > 0
              ? "Đã báo giá được mọi vật liệu đang bật; một số mức phức tạp chưa có số nên sẽ phải chờ đo."
              : "Đã đủ thông số để báo giá cho mọi vật liệu đang bật.";

  return (
    <div className="flex flex-col gap-6">
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4",
          level === "ok" && "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40",
          level === "warn" && "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40",
          level === "missing" && "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40",
        )}
      >
        <p className="flex items-center gap-2 font-medium">
          <StateIcon state={level} className="size-5" />
          {headline}
        </p>
        <p className="text-sm text-muted-foreground">
          Phiên bản thông số: <b className="text-foreground tabular-nums">{data.configVersion}</b>
          {" · "}
          {data.updatedAt ? <>cập nhật gần nhất {formatDateTime(data.updatedAt)}</> : "chưa có thay đổi nào được lưu"}
        </p>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Công thức của xưởng: <b>Giá = giá vật liệu + phí thời gian máy</b>. Phí mỗi công đoạn = giây/cái × số lượng ÷ 60 × đơn giá 1 phút. Giây/cái lấy từ số đo của chính báo giá, rồi lịch sử đo của logo, rồi bảng mức phức tạp (giá tạm tính); chưa có thì báo giá chờ đo.
      </p>
      {data.truncated && <p className="text-sm text-amber-700 dark:text-amber-400">Có hơn {rows.length} chất liệu đang bật; chỉ kiểm tra {rows.length} chất liệu đầu tiên.</p>}

      <Card>
        <CardHeader>
          <CardTitle>1. Cấu hình chung</CardTitle>
          <CardDescription>
            {configMissing === 0 ? "Đã đủ." : `Còn ${configMissing} mục chưa có.`} <GoLink href="/admin/quoting/settings">Mở Cấu hình giá</GoLink>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CheckList checks={checks} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Đơn giá phút và bảng mức phức tạp</CardTitle>
          <CardDescription>
            Chỉ kiểm tra công đoạn mà vật liệu đang bật có dùng. <GoLink href="/admin/quoting/rates">Mở Đơn giá và mức phức tạp</GoLink>
          </CardDescription>
        </CardHeader>
        <CardContent>{rates.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có vật liệu đang bật nào có công đoạn máy.</p> : <CheckList checks={rates} />}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Vật liệu đang bật</CardTitle>
          <CardDescription>
            {rows.length === 0 ? "Chưa có chất liệu đang bật." : `${complete}/${rows.length} vật liệu đã đủ thông số (${rolls} cuộn, ${sheets} tấm).`} <GoLink href="/admin/quoting/materials">Mở Vật liệu</GoLink>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {MATERIAL_MISSING_CODES.every((c) => missCount(c) === 0) ? (
            <p className="text-sm text-muted-foreground">Không có vật liệu nào còn thiếu thông số.</p>
          ) : (
            <ul className="divide-y">
              {MATERIAL_MISSING_CODES.filter((c) => missCount(c) > 0).map((c) => (
                <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex items-center gap-2 text-sm">
                    <StateIcon state="missing" />
                    {MISSING_LONG[c] ?? `Thiếu ${MATERIAL_MISSING_SHORT[c]}`}: <b className="tabular-nums">{missCount(c)}</b> vật liệu
                  </span>
                  <GoLink href={`/admin/quoting/materials?miss=${c}`}>Xem các vật liệu này</GoLink>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
