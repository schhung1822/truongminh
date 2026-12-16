"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CalculatorIcon, CheckIcon, ChevronRightIcon, CircleIcon, GitCompareArrowsIcon, ImageIcon, Loader2Icon, RotateCwIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BrandOption, CustomerOption, LogoOption } from "@/app/(app)/sessions/new/actions";
import type { QuoteResponse } from "@/lib/quoting/store";
import type { SizeSuggestion } from "@/lib/quoting/suggest";
import { DEFAULT_COMPLEXITY, type ComplexityLevel } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import {
  calculateQuoteAction,
  compareMaterialsAction,
  probeLogoAction,
  refineQuoteAction,
  saveQuoteAction,
  type CompareItem,
} from "./actions";
import { CompareTable } from "./compare-table";
import { ComplexityPicker, type ComplexitySampleView } from "./complexity-picker";
import { cmFieldFromMm, cmToMm, fmtDec, fmtInt, parseDecimal, parseQuantityList } from "./format";
import { LogoPickerDialog, type PickedLogo } from "./logo-picker";
import type { MaterialOption } from "./material-info";
import { MaterialMultiPicker, MaterialPicker } from "./material-picker";
import { QuoteList } from "./quote-list";
import { QuoteResultView, WarningBox } from "./quote-result";

type ResultState = {
  data: QuoteResponse;
  /** số lượng đã gửi lên khi có số lượng tùy chọn (null = dùng mốc chuẩn của xưởng) */
  quantities: number[] | null;
  signature: string;
  logoId: string;
  materialId: string;
  complexity: ComplexityLevel;
  /** khổ sale tự chọn cho vật liệu cuộn (null = hệ thống chọn rẻ nhất) */
  rollChoice: RollChoice | null;
  brandName: string;
  logoUrl: string;
};

type RollChoice = { widthMm: number; rotated: boolean; cut?: boolean };

export type QuoteToolProps = {
  customers: CustomerOption[];
  materials: MaterialOption[];
  /** ảnh mẫu của từng mức phức tạp */
  samples: ComplexitySampleView[];
  /** các mốc số lượng chuẩn của xưởng, để nhắc trong ô số lượng (rỗng = chưa đặt) */
  standardQuantities: number[];
  initial: { customer: CustomerOption; brand: BrandOption; logo: LogoOption } | null;
  initialMaterialId: string | null;
  sessionId: string | null;
};

const MAX_COMPARE_OTHERS = 3;

/**
 * Bố cục màn rộng (từ 106rem = 1696px, tức màn 1920): form thành một cột hẹp ghim bên trái, kết quả nằm bên phải nên sửa
 * thông số và xem giá không phải cuộn. Hẹp hơn thì form xếp 2 cột ở trên, kết quả ở dưới (bảng giá cần đủ bề ngang).
 * Điểm ngắt phải ghi bằng rem như các điểm ngắt có sẵn (md, xl...): ghi bằng px thì Tailwind xếp sai thứ tự và bị md đè.
 */
const WIDE = {
  columns: "min-[106rem]:grid-cols-[25rem_minmax(0,1fr)] min-[106rem]:items-start",
  // thẻ form tự cuộn bên trong khi màn hình thấp; đáy thẻ không đệm để thanh nút ghim sát mép dưới
  card: "min-[106rem]:sticky min-[106rem]:top-[4.5rem] min-[106rem]:max-h-[calc(100svh-11rem)] min-[106rem]:overflow-y-auto min-[106rem]:pb-0",
  form: "min-[106rem]:grid-cols-1",
  action: "min-[106rem]:sticky min-[106rem]:bottom-0 min-[106rem]:-mx-4 min-[106rem]:border-t min-[106rem]:bg-card min-[106rem]:px-4 min-[106rem]:pt-3 min-[106rem]:pb-4",
};

/** Nền caro để thấy phần trong suốt của logo. */
const CHECKER: React.CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "linear-gradient(45deg,#e5e5e5 25%,transparent 25%),linear-gradient(-45deg,#e5e5e5 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e5e5e5 75%),linear-gradient(-45deg,transparent 75%,#e5e5e5 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0,0 6px,6px -6px,-6px 0",
};

/** Một bước của form: số thứ tự, tên bước và nội dung. */
function Step({ n, title, id, className, children }: { n: number; title: string; id: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2", className)} aria-labelledby={id}>
      <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground text-[11px] leading-none font-semibold text-background tabular-nums" aria-hidden>
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Khung chờ ở cột kết quả khi chưa tính giá: nhắc còn thiếu mục nào. */
function EmptyResult({ steps }: { steps: { label: string; done: boolean }[] }) {
  const ready = steps.every((s) => s.done);
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-muted/20 px-4 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <CalculatorIcon className="size-6" aria-hidden />
      </span>
      <div>
        <p className="font-medium">Chưa có bảng giá</p>
        <p className="text-sm text-muted-foreground">{ready ? "Đã đủ thông tin. Bấm Tính giá để xem giá theo từng mốc số lượng." : "Điền đủ các mục sau rồi bấm Tính giá."}</p>
      </div>
      <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-sm">
        {steps.map((s) => (
          <li key={s.label} className={cn("flex items-center gap-1.5", s.done ? "text-foreground" : "text-muted-foreground")}>
            {s.done ? <CheckIcon className="size-4 text-emerald-600" aria-hidden /> : <CircleIcon className="size-3.5" aria-hidden />}
            {s.label}
            <span className="sr-only">{s.done ? " (đã xong)" : " (chưa có)"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Công cụ báo giá cho sale. Bên trái (hoặc phía trên ở màn hẹp) là form: logo, chất liệu, kích thước, số lượng, mức phức tạp.
 * Bên phải là kết quả: bảng giá kèm sao chép và lưu, phương án khổ, so sánh chất liệu, các báo giá đã lưu của logo.
 * Logo và chất liệu đều chọn trong popup có ảnh để form luôn gọn.
 */
export function QuoteTool({ customers, materials, samples, standardQuantities, initial, initialMaterialId, sessionId }: QuoteToolProps) {
  const [logo, setLogo] = useState<PickedLogo | null>(initial ? { ...initial.logo, customer: initial.customer, brand: initial.brand } : null);
  const [logoDialog, setLogoDialog] = useState({ open: false, key: 0 });
  const [materialId, setMaterialIdRaw] = useState(initialMaterialId ?? "");
  const [widthCm, setWidthCm] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [heightAuto, setHeightAuto] = useState(true);
  const [complexity, setComplexity] = useState<ComplexityLevel>(DEFAULT_COMPLEXITY);
  const [rollChoice, setRollChoice] = useState<RollChoice | null>(null);
  const [qtyText, setQtyText] = useState("");
  const [withStandard, setWithStandard] = useState(true);
  const [probe, setProbe] = useState<{ logoId: string; ratio: number; warnings: string[] } | null>(null);

  const [result, setResult] = useState<ResultState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calcPending, startCalc] = useTransition();
  /** đang dựng đường cắt thật của logo (bước 2 của lần tính): giá hiện tại tính theo khung chữ nhật quanh logo, vài giây nữa có thể lệch chút ít */
  const [refining, setRefining] = useState(false);
  /** số thứ tự lần tính mới nhất; kết quả của lần cũ về muộn thì bỏ */
  const calcSeq = useRef(0);

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compare, setCompare] = useState<{ items: CompareItem[]; primaryId: string } | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparePending, startCompare] = useTransition();

  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<{ id: string; signature: string; measureRequested: boolean } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savePending, startSave] = useTransition();
  const [listKey, setListKey] = useState(0);

  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  /* ---------- Giá trị dẫn xuất từ form ---------- */
  const logoId = logo?.id ?? null;

  // Lấy tỉ lệ khung bao thật của logo sớm để điền chiều cao khi sale gõ chiều rộng (không có con số giá nào được dùng)
  useEffect(() => {
    if (!logoId) return;
    let cancelled = false;
    probeLogoAction(logoId).then((r) => {
      if (cancelled || "error" in r) return;
      setProbe({ logoId, ratio: r.ratio, warnings: r.warnings });
    });
    return () => {
      cancelled = true;
    };
  }, [logoId]);

  /** Đổi chất liệu thì bỏ khổ đã tự chọn (mỗi vật liệu cuộn có các khổ riêng). */
  function setMaterialId(id: string) {
    setMaterialIdRaw(id);
    setRollChoice(null);
  }

  // Có kết quả mới mà kết quả đang nằm ngoài tầm nhìn (màn hẹp: form ở trên, kết quả ở dưới) thì cuộn tới; đã thấy rồi thì để yên
  useEffect(() => {
    const el = resultRef.current;
    if (!result || !el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 56 || top > window.innerHeight * 0.5) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result]);

  const widthNum = parseDecimal(widthCm);
  const widthMm = widthNum !== null && widthNum > 0 ? cmToMm(widthNum) : null;
  const ratio = probe && probe.logoId === logoId ? probe.ratio : result && result.logoId === logoId ? result.data.logo.ratio : null;
  const autoHeightText = ratio && widthMm ? cmFieldFromMm(widthMm / ratio) : "";
  const heightText = heightAuto ? autoHeightText : heightCm;
  const heightNum = heightAuto ? null : parseDecimal(heightCm);
  const heightMm = heightNum !== null && heightNum > 0 ? cmToMm(heightNum) : null;
  const qty = parseQuantityList(qtyText);
  const useStandard = qty.values.length > 0 && withStandard;
  const signature = JSON.stringify([logoId, materialId, widthMm, heightAuto ? null : heightMm, complexity, qty.values, useStandard, rollChoice]);
  const stale = !!result && result.signature !== signature;
  const probeWarnings = probe && probe.logoId === logoId ? probe.warnings : [];

  /** Kiểm tra đầu vào; trả về lời nhắc tiếng Việt nếu chưa đủ. */
  function validate(): string | null {
    if (!logo) return "Chọn logo trước.";
    if (!materialId) return "Chọn chất liệu.";
    if (widthMm === null) return "Nhập chiều rộng logo (cm) lớn hơn 0, ví dụ 5 hoặc 4,8.";
    if (!heightAuto && heightMm === null) return "Chiều cao logo phải là số lớn hơn 0. Xóa trống ô chiều cao để hệ thống tự tính theo tỉ lệ logo.";
    if (qty.error) return qty.error;
    return null;
  }

  function resetForLogo() {
    calcSeq.current++;
    setRefining(false);
    setResult(null);
    setError(null);
    setCompare(null);
    setCompareError(null);
    setSaved(null);
    setSaveError(null);
    setHeightAuto(true);
    setHeightCm("");
    setRollChoice(null);
    setComplexity(DEFAULT_COMPLEXITY);
  }

  function pickLogo(l: PickedLogo) {
    setLogo(l);
    setLogoDialog((d) => ({ ...d, open: false }));
    resetForLogo();
  }

  /** Tính giá. `choice` là khổ cuộn sale vừa bấm chọn (undefined = giữ lựa chọn đang có). */
  function calculate(choice?: RollChoice | null) {
    const problem = validate();
    if (problem) return setError(problem);
    setError(null);
    const roll = choice === undefined ? rollChoice : choice;
    const sig = JSON.stringify([logoId, materialId, widthMm, heightAuto ? null : heightMm, complexity, qty.values, useStandard, roll]);
    const used = { logoId: logo!.id, materialId, complexity, rollChoice: roll, brandName: logo!.brand.name, logoUrl: logo!.url };
    const seq = ++calcSeq.current;
    const input = {
      logoId: used.logoId,
      materialId: used.materialId,
      widthMm,
      heightMm: heightAuto ? null : heightMm,
      complexity: used.complexity,
      rollChoice: used.rollChoice,
      quantities: qty.values.length > 0 ? qty.values : undefined,
      includeStandard: useStandard,
    };
    setRefining(false);
    startCalc(async () => {
      const r = await calculateQuoteAction(input);
      if (seq !== calcSeq.current) return;
      if ("error" in r) return setError(r.error);
      setResult({ data: r.data, quantities: r.quantities, signature: sig, logoId: used.logoId, materialId: used.materialId, complexity: used.complexity, rollChoice: used.rollChoice, brandName: used.brandName, logoUrl: used.logoUrl });
      setSaved(null);
      setSaveError(null);
      // Chưa có đường cắt thật của logo: giá trên tính theo khung chữ nhật quanh logo. Dựng nốt ở máy chủ (vài giây) rồi thay bảng giá và bố cục.
      if (r.data.engine.state === "pending") {
        setRefining(true);
        refineQuoteAction(input)
          .then((x) => {
            if (seq !== calcSeq.current) return;
            setRefining(false);
            if ("error" in x) return; // giữ bảng giá xếp lưới
            setResult((prev) => (prev && prev.signature === sig ? { ...prev, data: x.data, quantities: x.quantities } : prev));
          })
          .catch(() => {
            if (seq === calcSeq.current) setRefining(false);
          });
      }
    });
  }

  /** Sale đổi khổ cuộn (hoặc trả về tự chọn): tính lại ngay với khổ đó. */
  function chooseRoll(choice: RollChoice | null) {
    setRollChoice(choice);
    calculate(choice);
  }

  function applySuggestion(s: SizeSuggestion) {
    setWidthCm(cmFieldFromMm(s.widthMm));
    setHeightCm(cmFieldFromMm(s.heightMm));
    setHeightAuto(false);
    toast.success("Đã điền kích thước gợi ý. Bấm Tính giá để xem giá.");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function runCompare() {
    const problem = validate();
    if (problem) return setCompareError(problem);
    setCompareError(null);
    const quantities = qty.values.length > 0 ? (result && !stale && result.quantities ? result.quantities : qty.values) : undefined;
    startCompare(async () => {
      const r = await compareMaterialsAction({
        logoId: logo!.id,
        widthMm,
        heightMm: heightAuto ? null : heightMm,
        complexity,
        quantities,
        materialIds: [materialId, ...compareIds],
      });
      if ("error" in r) return setCompareError(r.error);
      setCompare({ items: r.items, primaryId: materialId });
    });
  }

  function save() {
    if (!result || !result.data.view.ok || stale || refining) return;
    setSaveError(null);
    const snapshot = result;
    startSave(async () => {
      const r = await saveQuoteAction({
        logoId: snapshot.logoId,
        materialId: snapshot.materialId,
        widthMm: snapshot.data.logo.widthMm,
        heightMm: snapshot.data.logo.heightMm,
        complexity: snapshot.complexity,
        rollChoice: snapshot.rollChoice,
        quantities: snapshot.quantities ?? undefined,
        sessionId,
        note: note.trim() || null,
      });
      if ("error" in r) return setSaveError(r.error);
      setSaved({ id: r.id, signature: snapshot.signature, measureRequested: r.measureRequested });
      setListKey((k) => k + 1);
      toast.success(r.measureRequested ? "Đã lưu báo giá và tạo yêu cầu đo." : "Đã lưu báo giá.");
    });
  }

  const savedHere = !!result && saved?.signature === result.signature;
  const okResult = !!result && result.data.view.ok;
  const materialsEmpty = materials.length === 0;
  const standardText = standardQuantities.map(fmtInt).join(", ");

  /** Ô ghi chú và nút lưu, đặt ngay dưới bảng giá cạnh nút sao chép. */
  const saveBar = okResult ? (
    <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Input
          id="q-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          placeholder="Ghi chú khi lưu (không bắt buộc)"
          aria-label="Ghi chú khi lưu báo giá"
          disabled={savePending}
          className="h-9 min-w-44 flex-1 sm:max-w-xs"
        />
        <Button type="button" className="h-9" onClick={save} disabled={savePending || stale || savedHere || refining}>
          {savePending ? <Loader2Icon className="animate-spin" /> : savedHere ? <CheckIcon /> : <SaveIcon />}
          {savePending ? "Đang lưu..." : savedHere ? "Đã lưu" : "Lưu báo giá"}
        </Button>
      </div>
      {saveError ? (
        <p role="alert" className="text-right text-xs text-destructive">
          {saveError}
        </p>
      ) : savedHere && saved ? (
        <p role="status" className="flex flex-wrap items-center justify-end gap-x-2 text-xs">
          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
            <CheckIcon className="size-3.5" />
            {saved.measureRequested ? "Đã lưu báo giá và tạo yêu cầu đo cho thợ." : "Đã lưu báo giá."}
          </span>
          <Link href={`/quote/${saved.id}`} className="inline-flex items-center gap-0.5 font-medium text-primary underline underline-offset-2">
            Xem báo giá <ChevronRightIcon className="size-3.5" />
          </Link>
        </p>
      ) : (
        <p className="text-right text-xs text-muted-foreground">{stale ? "Bạn đã đổi thông số. Bấm Tính giá lại rồi mới lưu được." : "Lưu thành báo giá nháp để gửi khách, đổi trạng thái và theo dõi việc đo."}</p>
      )}
    </div>
  ) : null;

  return (
    <div className={cn("grid gap-6", WIDE.columns)}>
      {/* ---------- Form ---------- */}
      <Card className={WIDE.card}>
        <CardContent>
          <form
            ref={formRef}
            aria-label="Thông tin báo giá"
            className={cn("grid scroll-mt-20 gap-x-6 gap-y-4 md:grid-cols-2", WIDE.form)}
            onSubmit={(e) => {
              e.preventDefault();
              calculate();
            }}
          >
            <Step n={1} title="Logo" id="q-logo">
              <button
                type="button"
                id="q-logo-picker"
                onClick={() => setLogoDialog((d) => ({ open: true, key: d.key + 1 }))}
                aria-haspopup="dialog"
                className={cn(
                  "group flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors outline-none hover:border-foreground/30 hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                  !logo && "border-dashed",
                )}
              >
                {logo ? (
                  <>
                    <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border" style={CHECKER}>
                      <img src={logo.url} alt="Logo đã chọn" className="max-h-full max-w-full object-contain" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{logo.brand.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">{logo.customer.name}</span>
                      <span className="block truncate text-xs text-muted-foreground" title={logo.note ?? undefined}>
                        {logo.width}x{logo.height}px{ratio ? ` · rộng:cao ${fmtDec(ratio, 2)}` : ""}
                        {logo.note ? ` · ${logo.note}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 self-start rounded-md border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors group-hover:border-foreground/40 group-hover:text-foreground">Đổi</span>
                  </>
                ) : (
                  <>
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <ImageIcon className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">Chọn logo</span>
                      <span className="block text-xs text-muted-foreground">Theo khách hàng và thương hiệu, hoặc tải logo mới</span>
                    </span>
                  </>
                )}
              </button>
              <WarningBox warnings={probeWarnings} compact />
              {sessionId && (
                <p className="text-xs text-muted-foreground">
                  Báo giá sẽ được gắn với{" "}
                  <Link href={`/sessions/${sessionId}`} className="underline underline-offset-2">
                    phiên tư vấn này
                  </Link>
                  .
                </p>
              )}
            </Step>

            <Step n={2} title="Chất liệu" id="q-material">
              {materialsEmpty ? (
                <Alert>
                  <AlertDescription>Chưa có chất liệu nào đang bật. Nhờ quản trị viên bật chất liệu ở mục Quản trị.</AlertDescription>
                </Alert>
              ) : (
                <MaterialPicker materials={materials} value={materialId} onChange={setMaterialId} id="q-material-picker" />
              )}
            </Step>

            <Step n={3} title="Kích thước logo" id="q-size">
              <div className="flex items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="q-width" className="text-xs font-normal text-muted-foreground">
                    Rộng (cm)
                  </Label>
                  <Input id="q-width" inputMode="decimal" autoComplete="off" placeholder="Ví dụ 5 hoặc 4,8" value={widthCm} onChange={(e) => setWidthCm(e.target.value)} className="h-10" />
                </div>
                <span className="pb-2.5 text-muted-foreground" aria-hidden>
                  ×
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="q-height" className="text-xs font-normal text-muted-foreground">
                    Cao (cm){heightAuto ? ", tự tính" : ""}
                  </Label>
                  <Input
                    id="q-height"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Tự tính"
                    value={heightText}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v.trim() === "") {
                        setHeightAuto(true);
                        setHeightCm("");
                      } else {
                        setHeightAuto(false);
                        setHeightCm(v);
                      }
                    }}
                    className="h-10"
                  />
                </div>
              </div>
              {!heightAuto && (
                <button type="button" onClick={() => setHeightAuto(true)} className="flex items-center gap-1 self-start text-xs text-primary underline underline-offset-2">
                  <RotateCwIcon className="size-3" /> Tự tính lại chiều cao theo tỉ lệ logo
                </button>
              )}
            </Step>

            <Step n={4} title="Số lượng" id="q-qty">
              <div className="flex flex-col gap-1">
                <Label htmlFor="q-qty-input" className="text-xs font-normal text-muted-foreground">
                  {standardText ? `Mốc chuẩn của xưởng: ${standardText}` : "Tính theo các mốc chuẩn của xưởng"}
                </Label>
                <Input
                  id="q-qty-input"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Thêm số lượng khác, ví dụ 75, 300"
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                  aria-invalid={!!qty.error}
                  className="h-10"
                />
              </div>
              {qty.error ? (
                <p className="text-xs text-destructive">{qty.error}</p>
              ) : qty.values.length > 0 ? (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={withStandard} onChange={(e) => setWithStandard(e.target.checked)} className="size-4" />
                  Tính cả các mốc chuẩn (bỏ chọn để chỉ tính số vừa nhập)
                </label>
              ) : (
                <p className="text-xs text-muted-foreground">Để trống thì tính theo mốc chuẩn; thêm tối đa 6 số.</p>
              )}
            </Step>

            <Step n={5} title="Mức phức tạp của logo" id="q-complexity">
              <ComplexityPicker value={complexity} onChange={setComplexity} samples={samples} />
            </Step>

            {/* Nút tính giá: màn hẹp nằm ở ô cuối của lưới; màn rộng ghim ở đáy cột form để luôn thấy */}
            <div className={cn("flex flex-col justify-end gap-3", WIDE.action)}>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Button type="submit" className="h-11 w-full text-base" disabled={calcPending || materialsEmpty}>
                {calcPending ? <Loader2Icon className="animate-spin" /> : <CalculatorIcon />}
                {calcPending ? "Đang tính..." : stale ? "Tính lại giá" : "Tính giá"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* ---------- Kết quả ---------- */}
      <div className="flex min-w-0 flex-col gap-6">
        <div ref={resultRef} className="scroll-mt-20" aria-live="polite" aria-busy={calcPending}>
          {result ? (
            <div className={calcPending ? "opacity-60 transition-opacity" : "transition-opacity"}>
              {refining && (
                <p role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden />
                  Đang dựng đường cắt thật của logo (vài giây). Bảng giá bên dưới đã xếp hàng lối theo khung chữ nhật quanh logo; số logo có thể lệch chút ít sau đó.
                </p>
              )}
              {!refining && result.data.engine.state === "failed" && result.data.view.ok && <p className="mb-3 text-xs text-muted-foreground">Chưa dựng được đường cắt thật của logo ({result.data.engine.message ?? "lỗi không rõ"}), bảng giá đang xếp hàng lối theo khung chữ nhật quanh logo.</p>}
              <QuoteResultView data={result.data} brandName={result.brandName} logoUrl={result.logoUrl} stale={stale} rollChoice={result.rollChoice} onApplySuggestion={applySuggestion} onChooseRoll={chooseRoll} footer={saveBar} />
            </div>
          ) : calcPending ? (
            <p className="flex items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-10 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" /> Đang tính giá...
            </p>
          ) : (
            <EmptyResult
              steps={[
                { label: "Logo", done: !!logo },
                { label: "Chất liệu", done: !!materialId },
                { label: "Chiều rộng logo", done: widthMm !== null },
              ]}
            />
          )}
        </div>

        {logo && !materialsEmpty && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <GitCompareArrowsIcon className="size-4" />
                So sánh chất liệu
              </CardTitle>
              <CardDescription>Cùng logo và kích thước, thêm tối đa {MAX_COMPARE_OTHERS} chất liệu khác để xem đơn giá cạnh nhau.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {!materialId ? (
                <p className="text-sm text-muted-foreground">Chọn chất liệu chính ở bước 2 trước.</p>
              ) : (
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <MaterialMultiPicker materials={materials} selected={compareIds} excludeId={materialId} max={MAX_COMPARE_OTHERS} onChange={setCompareIds} />
                  </div>
                  <Button type="button" variant="outline" className="h-9" onClick={runCompare} disabled={comparePending || compareIds.length === 0}>
                    {comparePending ? <Loader2Icon className="animate-spin" /> : <GitCompareArrowsIcon />}
                    {comparePending ? "Đang so sánh..." : "So sánh"}
                  </Button>
                </div>
              )}
              {compareError && (
                <Alert variant="destructive">
                  <AlertDescription>{compareError}</AlertDescription>
                </Alert>
              )}
              {compare && (
                <div className="flex flex-col gap-2">
                  {compare.primaryId !== materialId && <p className="text-xs text-muted-foreground">Bảng dưới là kết quả của lần so sánh trước (chất liệu chính đã đổi sau đó).</p>}
                  <CompareTable items={compare.items} primaryId={compare.primaryId} />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {logo && (
          <Card>
            <CardHeader>
              <CardTitle>Báo giá đã lưu của logo này</CardTitle>
              <CardDescription>Bấm vào một báo giá để xem chi tiết hoặc đổi trạng thái.</CardDescription>
            </CardHeader>
            <CardContent>
              <QuoteList logoId={logo.id} refreshKey={listKey} />
            </CardContent>
          </Card>
        )}
      </div>

      <LogoPickerDialog
        key={logoDialog.key}
        open={logoDialog.open}
        onOpenChange={(open) => setLogoDialog((d) => ({ ...d, open }))}
        customers={customers}
        initial={logo ? { customer: logo.customer, brand: logo.brand } : null}
        onPick={pickLogo}
      />
    </div>
  );
}
