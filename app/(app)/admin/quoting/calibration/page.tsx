import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { MIN_SAMPLES } from "@/lib/quoting/calibration";
import { calibrationFor, complexityCalibration } from "@/lib/quoting/store";
import { CALIBRATION_KEYS, roundSuggestion } from "../calibration-form";
import { loadTechniqueChoices } from "../data";
import { CalibrationPanel, type CalibrationRowData } from "./calibration-panel";
import { ComplexityPanel, type ComplexityCell } from "./complexity-panel";

export const metadata: Metadata = { title: "Hiệu chỉnh" };

/** Mỗi mức nên có ít nhất chừng này lần đo trước khi thay số trong bảng (chỉ để nhắc, không chặn). */
const MIN_CELL_SAMPLES = 5;

type Params = { technique?: string };

export default async function QuotingCalibrationPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const technique = (params.technique ?? "").trim().slice(0, 60);

  const [report, choices, counts] = await Promise.all([complexityCalibration(), loadTechniqueChoices(), db.machineTimeLog.groupBy({ by: ["technique"], _count: { _all: true } })]);
  const cells: ComplexityCell[] = report.cells.map((c) => ({
    process: c.process,
    sizeClass: c.sizeClass,
    level: c.complexity,
    n: c.n,
    current: c.current,
    suggested: c.median === null ? null : roundSuggestion(c.median),
    errorPct: c.errorPct,
  }));

  const countBy = new Map(counts.map((c) => [c.technique, c._count._all]));
  const chosen = technique ? choices.find((c) => c.value === technique) : undefined;
  const view = technique ? await calibrationFor(technique) : null;
  const rows: CalibrationRowData[] = view
    ? CALIBRATION_KEYS.map((key) => {
        const s = view.result.suggested[key];
        return { key, current: view.current?.[key] ?? null, suggested: s === null || s === undefined ? null : roundSuggestion(s) };
      })
    : [];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Bảng mức phức tạp so với số đo thật</CardTitle>
          <CardDescription>
            Từ {report.samples} lần đo đã ghi (đo nhanh, file thiết kế, sản xuất, logo mẫu): mỗi ô hiện trung vị giây mỗi cái thật và sai số của số đang dùng. Chọn các ô muốn thay rồi bấm Áp dụng; bảng <b>chỉ đổi khi bạn bấm</b>. Báo giá đã lưu không tự tính lại.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ComplexityPanel cells={cells} minSamples={MIN_CELL_SAMPLES} />
        </CardContent>
      </Card>

      <details className="group rounded-lg border bg-card">
        <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm font-medium marker:content-none">
          <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>
            ▸
          </span>
          Tốc độ cắt và khắc theo chu vi, diện tích
          <span className="text-xs font-normal text-muted-foreground">(số liệu cũ, không ảnh hưởng giá)</span>
        </summary>
        <div className="flex flex-col gap-4 border-t px-4 py-4">
          <p className="max-w-3xl text-sm text-muted-foreground">
            Hồi quy thời gian theo chiều dài cắt và diện tích khắc của các lần đo, đề xuất tốc độ máy cho mục Thông số máy (cũ). Các số này không dùng để tính giá; giữ lại làm nền cho việc tự ước lượng giây mỗi cái từ chu vi và diện tích logo sau này (cần ít nhất 30 số đo mỗi công đoạn và sai số không quá 15%).
          </p>
          <form method="get" className="flex flex-wrap items-center gap-2">
            <NativeSelect name="technique" defaultValue={technique} aria-label="Công nghệ cần hiệu chỉnh" className="w-72">
              <option value="">Chọn công nghệ</option>
              {choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label} ({countBy.get(c.value) ?? 0} lần đo)
                </option>
              ))}
            </NativeSelect>
            <Button type="submit" variant="outline" className="h-10">
              Xem đề xuất
            </Button>
          </form>
          {view && (
            <CalibrationPanel
              technique={technique}
              techniqueLabel={chosen?.label ?? technique}
              n={view.result.n}
              minSamples={MIN_SAMPLES}
              r2={view.result.r2}
              warnings={view.result.warnings}
              rows={rows}
              hasProfile={view.current !== null}
            />
          )}
        </div>
      </details>
    </div>
  );
}
