"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DownloadIcon, Loader2Icon, PlayIcon, SquareIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cutlineGridSize, CUTLINE_DEFAULTS } from "@/lib/nesting/cut/cutline";
import { buildBundle, sheetStats, type BundleLogo } from "@/lib/nesting/cut/bundle";
import { toDxf, toPlt, toSvg } from "@/lib/nesting/cut/export";
import { anglesOf, sheetRings, verifyCutLayout } from "@/lib/nesting/cut/layout";
import { buildSheetPdf } from "@/lib/nesting/cut/pdf";
import { layoutScore, placeSheetResult, sheetEquivalent, sheetJobOf } from "@/lib/nesting/cut/refine";
import { ringsToPath } from "@/lib/nesting/cut/rings";
import type { CutSheet, CutSheetSpec } from "@/lib/nesting/cut/types";
import type { SolveOutput } from "@/lib/nesting/cut/solve";
import type { WebCutline, WebJob, WebJobLogo, WebReply } from "@/lib/nesting/cut/worker-web";
import { QUOTE_DEFAULTS } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { fmtDec, fmtInt, parseDecimal, safeFileName } from "../format";
import { startNestWorker, type NestWorker } from "./nest-worker";

/**
 * Công cụ "Xếp hình decal": tải nhiều logo, nhập kích thước thật và số lượng, máy tự dựng đường cắt (bỏ nền, nới viền) rồi xếp
 * theo viền thật lên khổ tấm, xuất file cắt DXF/PLT/SVG, file in PDF tỉ lệ 1:1 và ảnh xem trước.
 * Mọi việc chạy ngay trong trình duyệt (Web Worker): ảnh không rời máy bạn, máy chủ không tốn tài nguyên.
 *
 * Chạy "thời gian thực": đổi bất kỳ thông số nào là máy tự xếp lại (sau một nhịp chờ ngắn) và hình cập nhật ngay mỗi khi
 * tìm được cách xếp tốt hơn. Có thể "Tối ưu thêm" từ cách xếp tốt nhất hiện có, cho tất cả các tấm hoặc chỉ riêng một tấm.
 */

const MAX_LOGOS = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** chờ người dùng ngừng gõ rồi mới xếp lại */
const AUTO_DELAY_MS = 450;
/** nhiều nhất bấy nhiêu đường cắt đã dựng được nhớ lại để khỏi dựng lại khi chỉ đổi khổ tấm, lề, số lượng... */
const CUT_CACHE_MAX = 200;
/** Mặc định của xưởng, cùng số với báo giá (lib/quoting/types.ts QUOTE_DEFAULTS): vùng máy 450 x 450, lề tấm 5, khe các hình 5 (tính từ đường cắt). */
const DEFAULT_SHEET = { preset: "450x450", widthMm: QUOTE_DEFAULTS.machineWorkWidthMm, heightMm: QUOTE_DEFAULTS.machineWorkHeightMm, marginMm: QUOTE_DEFAULTS.edgeMarginMm, gapMm: QUOTE_DEFAULTS.gapMm } as const;
const PRESETS = [
  { value: "450x450", label: "450 × 450 mm (vùng làm việc của máy)" },
  { value: "210x297", label: "A4 · 210 × 297 mm" },
  { value: "297x420", label: "A3 · 297 × 420 mm" },
  { value: "330x480", label: "A3+ · 330 × 480 mm" },
  { value: "500x500", label: "500 × 500 mm" },
  { value: "500x700", label: "500 × 700 mm" },
  { value: "600x400", label: "600 × 400 mm" },
  { value: "custom", label: "Tự nhập kích thước" },
];

type LogoItem = { id: string; file: File; url: string; pxW: number; pxH: number; widthText: string; qtyText: string };

type RunInfo = {
  spec: CutSheetSpec;
  fill: boolean;
  cellMm: number;
  anglesDeg: number[];
  logos: { id: string; name: string; file: File; url: string; widthMm: number; heightMm: number; qty: number }[];
};

/** Kết quả đang hiển thị: luôn đủ bộ (thông số, đường cắt, hàng lối, máy xếp) để hình và số liệu không bao giờ lệch nhau. */
type Result = {
  info: RunInfo;
  cutlines: WebCutline[];
  grid: { sheets: CutSheet[]; unplaced: number } | null;
  engine: SolveOutput | null;
};

type ViewKind = "engine" | "grid";
/** full = xếp từ đầu; all = tối ưu thêm cả lô; sheet = tối ưu thêm riêng một tấm */
type RunKind = "full" | "all" | "sheet";

const RUN_LABEL: Record<RunKind, string> = { full: "xếp hình", all: "tối ưu tất cả các tấm", sheet: "tối ưu riêng tấm này" };

const hue = (i: number): number => (i * 47 + 205) % 360;

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const textBlob = (s: string, mime: string): Blob => new Blob([s], { type: mime });
const pad2 = (n: number): string => String(n).padStart(2, "0");
const secText = (ms: number): string => (ms / 1000).toFixed(1).replace(".", ",");

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** Ảnh để in: giữ nguyên PNG và JPEG gốc, định dạng khác (WebP...) đổi sang PNG. */
async function printableBytes(file: File): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if ((bytes[0] === 0x89 && bytes[1] === 0x50) || (bytes[0] === 0xff && bytes[1] === 0xd8)) return bytes;
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext("2d")!.drawImage(bmp, 0, 0);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  if (!blob) throw new Error("Không đổi được ảnh sang PNG.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** Ảnh → điểm ảnh ở cỡ vừa đủ cho kích thước thật (việc nặng tiếp theo làm trong worker). */
async function decodeLogo(file: File, widthMm: number, heightMm: number, qty: number): Promise<WebJobLogo> {
  const { iw, ih } = cutlineGridSize(widthMm, heightMm);
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = iw;
  c.height = ih;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, iw, ih);
  bmp.close();
  return { rgba: g.getImageData(0, 0, iw, ih).data, iw, ih, widthMm, heightMm, qty };
}

/** Vẽ ảnh xem trước của một tấm (PNG): logo gốc cắt theo đường cắt, viền đỏ và khung lề. */
async function renderSheetPng(sheet: CutSheet, spec: CutSheetSpec, logos: { rings: WebCutline["rings"]; url: string; widthMm: number; heightMm: number }[]): Promise<Uint8Array | null> {
  const scale = Math.min(4, 3200 / Math.max(spec.widthMm, spec.heightMm));
  const c = document.createElement("canvas");
  c.width = Math.round(spec.widthMm * scale);
  c.height = Math.round(spec.heightMm * scale);
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.scale(scale, scale);
  g.lineWidth = 1.2 / scale;
  g.strokeStyle = "#9ca3af";
  g.setLineDash([6 / scale, 4 / scale]);
  g.strokeRect(spec.marginMm, spec.marginMm, spec.widthMm - 2 * spec.marginMm, spec.heightMm - 2 * spec.marginMm);
  g.setLineDash([]);
  g.strokeStyle = "#111827";
  g.strokeRect(0, 0, spec.widthMm, spec.heightMm);
  const imgs = await Promise.all(logos.map((l) => loadImage(l.url)));
  const paths = logos.map((l) => new Path2D(ringsToPath(l.rings)));
  for (const p of sheet.placements) {
    g.save();
    g.translate(p.tx, p.ty);
    g.rotate((p.deg * Math.PI) / 180);
    g.save();
    g.clip(paths[p.logo]);
    g.drawImage(imgs[p.logo], 0, 0, logos[p.logo].widthMm, logos[p.logo].heightMm);
    g.restore();
    g.lineWidth = 1.5 / scale;
    g.strokeStyle = "#c2102a";
    g.stroke(paths[p.logo]);
    g.restore();
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** Hình xem trước một tấm: đường cắt của từng hình, kèm ảnh logo nếu không quá nhiều hình. */
function SheetSvg({ sheet, spec, logos, showImages }: { sheet: CutSheet; spec: CutSheetSpec; logos: { rings: WebCutline["rings"]; url: string; widthMm: number; heightMm: number }[]; showImages: boolean }) {
  const W = spec.widthMm;
  const H = spec.heightMm;
  const pad = Math.max(W, H) / 40;
  const paths = useMemo(() => logos.map((l) => ringsToPath(l.rings)), [logos]);
  return (
    <svg viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`} role="img" aria-label={`Tấm ${W} x ${H} mm, ${sheet.placements.length} hình`} className="mx-auto block h-auto max-h-[75vh] w-full rounded-lg border bg-card">
      <defs>
        {showImages &&
          paths.map((d, i) => (
            <clipPath key={i} id={`xh-clip-${i}`}>
              <path d={d} />
            </clipPath>
          ))}
      </defs>
      <rect x={0} y={0} width={W} height={H} fill="#fff" className="stroke-foreground/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {spec.marginMm > 0 && <rect x={spec.marginMm} y={spec.marginMm} width={W - 2 * spec.marginMm} height={H - 2 * spec.marginMm} fill="none" stroke="#9ca3af" strokeDasharray="6 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      {sheet.placements.map((p, i) => {
        const h = hue(p.logo);
        return (
          <g key={i} transform={`translate(${p.tx} ${p.ty})${p.deg % 360 === 0 ? "" : ` rotate(${p.deg})`}`}>
            <path d={paths[p.logo]} fill={`hsl(${h} 70% 92%)`} stroke={`hsl(${h} 60% 38%)`} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {showImages && (
              <g clipPath={`url(#xh-clip-${p.logo})`}>
                <image href={logos[p.logo].url} x={0} y={0} width={logos[p.logo].widthMm} height={logos[p.logo].heightMm} preserveAspectRatio="none" />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
      {children}
      {hint && <p className="text-[11px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-white shadow-sm">
      <span className="text-xs text-zinc-300">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
      {sub && <span className="text-[11px] leading-tight text-zinc-400">{sub}</span>}
    </div>
  );
}

export function NestTool() {
  const [items, setItems] = useState<LogoItem[]>([]);
  const [preset, setPreset] = useState<string>(DEFAULT_SHEET.preset);
  const [wText, setWText] = useState(String(DEFAULT_SHEET.widthMm));
  const [hText, setHText] = useState(String(DEFAULT_SHEET.heightMm));
  const [marginText, setMarginText] = useState(String(DEFAULT_SHEET.marginMm));
  const [gapText, setGapText] = useState(String(DEFAULT_SHEET.gapMm));
  const [offsetText, setOffsetText] = useState(String(CUTLINE_DEFAULTS.offsetMm).replace(".", ","));
  const [bridgeText, setBridgeText] = useState(String(CUTLINE_DEFAULTS.bridgeMm));
  const [tolText, setTolText] = useState(String(CUTLINE_DEFAULTS.tolerance));
  const [angleCount, setAngleCount] = useState("4");
  const [cell, setCell] = useState("0.5");
  const [seconds, setSeconds] = useState("8");
  const [fill, setFill] = useState(false);
  const [auto, setAuto] = useState(true);
  const [fmt, setFmt] = useState({ dxf: true, plt: true, svg: true, pdf: true });
  const [frame, setFrame] = useState(false);
  const [cutLinesInPdf, setCutLinesInPdf] = useState(false);
  const [scope, setScope] = useState<"all" | "sheet">("all");
  const [moreSeconds, setMoreSeconds] = useState("30");

  const [runKind, setRunKind] = useState<RunKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ tries: number; elapsedMs: number; budgetMs: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<ViewKind>("engine");
  const [sheetNo, setSheetNo] = useState(0);
  const [showImages, setShowImages] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const running = runKind !== null;
  const resultRef = useRef<Result | null>(null);
  const activeRef = useRef<{ stop: () => void; finish: () => void } | null>(null);
  const tokenRef = useRef(0);
  const userPickedViewRef = useRef(false);
  const cutCacheRef = useRef(new Map<string, WebCutline>());
  const itemsRef = useRef<LogoItem[]>([]);
  const startRef = useRef<() => void>(() => {});
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // giải phóng ảnh tạm và dừng worker khi rời trang
  useEffect(
    () => () => {
      tokenRef.current++;
      activeRef.current?.stop();
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.url));
    },
    [],
  );

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const added: LogoItem[] = [];
    for (const file of Array.from(files)) {
      if (items.length + added.length >= MAX_LOGOS) {
        toast.error(`Tối đa ${MAX_LOGOS} logo mỗi lần.`);
        break;
      }
      if (!file.type.startsWith("image/")) {
        toast.error(`${file.name}: không phải file ảnh.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name}: lớn hơn 15 MB.`);
        continue;
      }
      try {
        const bmp = await createImageBitmap(file);
        added.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, file, url: URL.createObjectURL(file), pxW: bmp.width, pxH: bmp.height, widthText: "50", qtyText: "10" });
        bmp.close();
      } catch {
        toast.error(`${file.name}: không đọc được ảnh.`);
      }
    }
    if (added.length > 0) setItems((prev) => [...prev, ...added]);
  }

  function removeItem(id: string) {
    if (items.length <= 1) {
      stopActive(false);
      resultRef.current = null;
      setResult(null);
    }
    setItems((prev) => {
      const it = prev.find((x) => x.id === id);
      if (it) URL.revokeObjectURL(it.url);
      return prev.filter((x) => x.id !== id);
    });
  }

  function patchItem(id: string, patch: Partial<LogoItem>) {
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  function pickPreset(v: string) {
    setPreset(v);
    if (v !== "custom") {
      const [w, h] = v.split("x");
      setWText(w);
      setHText(h);
    }
  }

  const num = (t: string): number | null => parseDecimal(t);

  /** Đọc và kiểm tra form; trả về lời nhắc tiếng Việt nếu chưa hợp lệ. */
  function readForm(): { job: Omit<WebJob, "logos">; logos: RunInfo["logos"] } | string {
    if (items.length === 0) return "Tải ít nhất một logo.";
    const W = num(wText);
    const H = num(hText);
    const margin = num(marginText);
    const gap = num(gapText);
    const offset = num(offsetText);
    const bridge = num(bridgeText);
    const tol = num(tolText);
    const secs = num(seconds);
    if (W === null || H === null || W < 50 || H < 50 || W > 3000 || H > 3000) return "Khổ tấm phải từ 50 đến 3000 mm.";
    if (margin === null || margin < 0 || margin * 2 >= Math.min(W, H)) return "Lề tấm không hợp lệ.";
    if (gap === null || gap > 50) return "Khoảng cách giữa các hình phải từ 0 đến 50 mm.";
    if (offset === null || offset > 20) return "Nới viền cắt phải từ 0 đến 20 mm.";
    if (bridge === null || bridge > 20) return "Gộp nét rời phải từ 0 đến 20 mm.";
    if (tol === null || tol < 5 || tol > 200) return "Độ nhạy tách nền phải từ 5 đến 200.";
    if (secs === null || secs < 1 || secs > 120) return "Thời gian xếp phải từ 1 đến 120 giây.";
    const logos: RunInfo["logos"] = [];
    for (const it of items) {
      const w = num(it.widthText);
      const q = num(it.qtyText);
      if (w === null || w < 3 || w > 2000) return `${it.file.name}: chiều rộng thật phải từ 3 đến 2000 mm.`;
      if (q === null || !Number.isInteger(q) || q < 1 || q > 5000) return `${it.file.name}: số lượng phải là số nguyên từ 1 đến 5000.`;
      logos.push({ id: it.id, name: it.file.name, file: it.file, url: it.url, widthMm: w, heightMm: Math.round((w * it.pxH * 100) / it.pxW) / 100, qty: q });
    }
    return {
      job: {
        // như công cụ mẫu: khe giữa các hình cũng là mức lấp các kẽ hẹp của đường cắt (kẽ hẹp hơn khe thì hình khác không lọt vào được)
        cutline: { offsetMm: offset, bridgeMm: bridge, gapMm: gap, tolerance: tol },
        spec: { widthMm: W, heightMm: H, marginMm: margin, gapMm: gap },
        cellMm: Number(cell),
        anglesDeg: anglesOf(Number(angleCount)),
        fill: fill && items.length === 1,
        budgetMs: Math.round(secs * 1000),
      },
      logos,
    };
  }

  /* ---------- Chạy bộ xếp ---------- */

  const commit = (r: Result) => {
    resultRef.current = r;
    setResult(r);
  };

  /** Gom các lần cập nhật dồn dập (mỗi lần tìm được cách tốt hơn) để vẽ lại nhiều nhất ~8 lần mỗi giây. */
  function makeCommitter() {
    let latest: Result | null = null;
    let dirty = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      timer = setTimeout(() => {
        timer = null;
        if (dirty && latest) {
          dirty = false;
          commit(latest);
          arm();
        }
      }, 120);
    };
    return {
      push(r: Result) {
        latest = r;
        if (timer === null) {
          commit(r);
          arm();
        } else dirty = true;
      },
      /** kết quả mới nhất, kể cả phần chưa kịp vẽ */
      peek: () => latest,
      cancel() {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        dirty = false;
        latest = null;
      },
    };
  }

  /** Kiểm tra lại bằng hình học thật (dùng khi người dùng dừng giữa chừng: kết quả dở dang chưa qua kiểm tra). */
  function verified(r: Result): Result {
    if (!r.engine) return r;
    const err = verifyCutLayout(r.info.spec, r.engine.sheets, (li) => r.cutlines[li].rings);
    return { ...r, engine: { ...r.engine, verifyError: err } };
  }

  /** Dừng lần chạy đang có. finish = true: giữ lại kết quả tốt nhất tìm được tới lúc này (đã kiểm tra lại). */
  function stopActive(finish: boolean) {
    tokenRef.current++; // mọi tin nhắn và việc giải mã ảnh của lần chạy cũ từ đây bị bỏ qua
    const a = activeRef.current;
    activeRef.current = null;
    if (a) {
      a.stop();
      if (finish) a.finish();
    }
    setRunKind(null);
    setProgress(null);
  }

  /** Mở một worker cho bài toán `job`. `onReply` nhận mọi tin trừ tick và lỗi; gọi `end()` khi xong. */
  function launch(kind: RunKind, job: WebJob, names: string[], onReply: (m: WebReply, end: () => void) => void, finish: () => void) {
    stopActive(false);
    const token = ++tokenRef.current;
    setRunKind(kind);
    setProgress({ tries: 0, elapsedMs: 0, budgetMs: job.budgetMs });
    let nw: NestWorker | null = null;
    const end = () => {
      if (token !== tokenRef.current) return;
      nw?.stop();
      activeRef.current = null;
      setRunKind(null);
      setProgress(null);
    };
    const fail = (msg: string) => {
      if (token !== tokenRef.current) return;
      setError(msg);
      end();
    };
    nw = startNestWorker(
      job,
      (m) => {
        if (token !== tokenRef.current) return;
        if (m.kind === "tick") setProgress({ tries: m.tries, elapsedMs: m.elapsedMs, budgetMs: job.budgetMs });
        else if (m.kind === "error") fail(m.logo !== undefined ? `${names[m.logo] ?? "Logo"}: ${m.error}` : m.error);
        else onReply(m, end);
      },
      () => fail("Trình duyệt không chạy được bộ xếp hình. Thử tải lại trang hoặc dùng Chrome, Edge."),
    );
    activeRef.current = { stop: () => nw?.stop(), finish };
  }

  const freshSeed = () => (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) & 0x7fffffff;

  /** Hàng lối tốt hơn máy xếp (hiếm: hình vuông, chữ nhật dài...) thì nên mở sẵn hàng lối. */
  function gridBeatsEngine(r: Result): boolean {
    if (!r.engine || !r.grid || r.engine.verifyError || r.grid.sheets.length === 0) return false;
    const ringsOf = (li: number) => r.cutlines[li].rings;
    return layoutScore(r.grid.sheets, r.grid.unplaced, r.info.fill, ringsOf) < layoutScore(r.engine.sheets, r.engine.unplaced, r.info.fill, ringsOf) - 1;
  }

  /** Xếp từ đầu theo các thông số trong form. manual = người dùng bấm nút (thử cách mới, bỏ lựa chọn xem hàng lối đã chọn tay). */
  async function startFull(manual: boolean) {
    const form = readForm();
    if (typeof form === "string") {
      setError(form);
      return;
    }
    setError(null);
    if (manual) userPickedViewRef.current = false;
    stopActive(false);
    const decodeToken = ++tokenRef.current;
    setRunKind("full");
    setProgress({ tries: 0, elapsedMs: 0, budgetMs: form.job.budgetMs });
    const cache = cutCacheRef.current;
    const cut = form.job.cutline!;
    const keys = form.logos.map((L) => [L.id, L.widthMm, L.heightMm, cut.offsetMm, cut.bridgeMm, cut.gapMm, cut.tolerance].join("|"));
    let logos: WebJobLogo[];
    try {
      // logo nào đã dựng đường cắt với đúng thông số này thì dùng lại, khỏi giải mã ảnh và dựng lại
      logos = await Promise.all(
        form.logos.map(async (L, i) => {
          const hit = cache.get(keys[i]);
          return hit ? ({ cutline: hit, qty: L.qty } satisfies WebJobLogo) : decodeLogo(L.file, L.widthMm, L.heightMm, L.qty);
        }),
      );
    } catch (e) {
      if (decodeToken === tokenRef.current) {
        setError(e instanceof Error ? e.message : "Không xử lý được ảnh.");
        setRunKind(null);
        setProgress(null);
      }
      return;
    }
    if (decodeToken !== tokenRef.current) return; // đã có lần chạy mới trong lúc giải mã ảnh

    const info: RunInfo = { spec: form.job.spec, fill: form.job.fill, cellMm: form.job.cellMm, anglesDeg: form.job.anglesDeg, logos: form.logos };
    const committer = makeCommitter();
    let cuts: WebCutline[] | null = null;
    let grid: Result["grid"] = null;
    let first = true;
    launch(
      "full",
      { ...form.job, logos, seed: freshSeed() },
      form.logos.map((L) => L.name),
      (m, end) => {
        if (m.kind === "cutlines") {
          cuts = m.cutlines;
          m.cutlines.forEach((c, i) => cache.set(keys[i], c));
          if (cache.size > CUT_CACHE_MAX) cache.clear();
        } else if (m.kind === "grid") {
          grid = { sheets: m.sheets, unplaced: m.unplaced };
        } else if (m.kind === "best" && cuts) {
          if (first) {
            first = false;
            if (!userPickedViewRef.current) setView("engine");
          }
          committer.push({ info, cutlines: cuts, grid, engine: m.out });
        } else if (m.kind === "done" && cuts) {
          committer.cancel();
          const r: Result = { info, cutlines: cuts, grid, engine: m.out };
          commit(r);
          if (!userPickedViewRef.current) setView(gridBeatsEngine(r) ? "grid" : "engine");
          end();
        }
      },
      () => {
        const latest = committer.peek();
        committer.cancel();
        if (latest) commit(verified(latest));
      },
    );
  }

  /** Tối ưu thêm từ cách xếp tốt nhất hiện có: cả lô, hoặc riêng tấm đang xem (các tấm khác giữ nguyên). */
  function startMore() {
    const base = resultRef.current;
    const baseEngine = base?.engine;
    if (!base || !baseEngine || baseEngine.verifyError || activeRef.current) return;
    const secs = Number(moreSeconds);
    const { info, cutlines } = base;
    const ringsOf = (li: number) => cutlines[li].rings;
    const names = info.logos.map((l) => l.name);
    const targetIdx = Math.min(sheetNo, baseEngine.sheets.length - 1);
    const perSheet = scope === "sheet" && baseEngine.sheets.length > 1;

    type Cand = { sheets: CutSheet[]; unplaced: number; order: number[]; score: number };
    let job: WebJob;
    let evaluate: (out: SolveOutput) => Cand;
    let baseScore: number;
    const common = { spec: info.spec, cellMm: info.cellMm, anglesDeg: info.anglesDeg, budgetMs: secs * 1000, seed: freshSeed(), engineOnly: true } as const;

    if (!perSheet) {
      job = { ...common, logos: cutlines.map((c, i) => ({ cutline: c, qty: info.logos[i].qty })), fill: info.fill, order: baseEngine.order };
      baseScore = layoutScore(baseEngine.sheets, baseEngine.unplaced, info.fill, ringsOf);
      evaluate = (out) => ({ sheets: out.sheets, unplaced: out.unplaced, order: out.order, score: layoutScore(out.sheets, out.unplaced, info.fill, ringsOf) });
    } else {
      const sj = sheetJobOf(baseEngine.sheets, targetIdx, info.fill);
      if (!sj) {
        toast.message("Tấm này chưa có hình nào.");
        return;
      }
      job = { ...common, logos: sj.logos.map((li, i) => ({ cutline: cutlines[li], qty: sj.qty[i] })), fill: sj.fill };
      baseScore = layoutScore([baseEngine.sheets[targetIdx]], 0, sj.fill, ringsOf);
      evaluate = (out) => ({
        sheets: out.sheets.length === 1 ? placeSheetResult(baseEngine.sheets, targetIdx, out.sheets[0], sj.logos) : baseEngine.sheets,
        unplaced: baseEngine.unplaced,
        order: baseEngine.order,
        // điểm của riêng tấm này; xếp không gọn trong MỘT tấm thì coi như tệ hơn tấm cũ
        score: out.sheets.length === 1 ? layoutScore(out.sheets, out.unplaced, sj.fill, (li) => ringsOf(sj.logos[li])) : Number.POSITIVE_INFINITY,
      });
    }

    const committer = makeCommitter();
    let bestScore = baseScore;
    let bestCand: Cand | null = null;
    const withCand = (c: Cand, tries: number, verifyError: string | null): Result => ({ ...base, engine: { ...baseEngine, sheets: c.sheets, unplaced: c.unplaced, order: c.order, tries: baseEngine.tries + tries, verifyError } });

    launch(
      perSheet ? "sheet" : "all",
      job,
      names,
      (m, end) => {
        if (m.kind !== "best" && m.kind !== "done") return;
        const c = evaluate(m.out);
        if (c.score < bestScore - 1e-6) {
          bestScore = c.score;
          bestCand = c;
          if (m.kind === "best") committer.push(withCand(c, m.out.tries, null));
        }
        if (m.kind === "done") {
          committer.cancel();
          if (bestCand && m.out.verifyError === null) {
            commit(withCand(bestCand, m.out.tries, null));
            toast.success(perSheet ? `Đã xếp gọn hơn tấm ${targetIdx + 1}.` : "Đã tìm được cách xếp tốt hơn.");
          } else {
            commit(base);
            if (bestCand) toast.error("Cách xếp mới không qua kiểm tra lại nên giữ cách xếp cũ.");
            else toast.message("Chưa tìm được cách xếp tốt hơn, giữ kết quả hiện có. Thử tối ưu thêm hoặc tăng thời gian.");
          }
          end();
        }
      },
      () => {
        const latest = committer.peek();
        committer.cancel();
        const checked = latest ? verified(latest) : null;
        commit(checked && !checked.engine?.verifyError ? checked : base);
      },
    );
  }

  function stop() {
    stopActive(true);
    toast.message("Đã dừng, giữ kết quả tốt nhất tìm được.");
  }

  // đổi thông số là xếp lại sau một nhịp chờ (xem kết quả ngay, như chạy thời gian thực)
  useEffect(() => {
    startRef.current = () => void startFull(false);
  });
  const formKey = JSON.stringify([items.map((i) => [i.id, i.widthText, i.qtyText]), wText, hText, marginText, gapText, offsetText, bridgeText, tolText, angleCount, cell, seconds, fill]);
  useEffect(() => {
    if (!auto || items.length === 0) return;
    const t = setTimeout(() => startRef.current(), AUTO_DELAY_MS);
    return () => clearTimeout(t);
  }, [auto, formKey, items.length]);

  /* ---------- Kết quả ---------- */
  const info = result?.info ?? null;
  const cutlines = result?.cutlines ?? null;
  const engine = result?.engine ?? null;
  const grid = result?.grid ?? null;
  const ready = !!result;
  const spec = info?.spec ?? null;
  const logoViews = useMemo(
    () => (info && cutlines ? info.logos.map((l, i) => ({ rings: cutlines[i].rings, url: l.url, widthMm: l.widthMm, heightMm: l.heightMm, name: l.name })) : []),
    [info, cutlines],
  );
  const engineSheets = engine?.sheets ?? [];
  const gridSheets = grid?.sheets ?? [];
  const shown = view === "engine" ? engineSheets : gridSheets;
  const sheetIdx = Math.min(sheetNo, Math.max(0, shown.length - 1));
  const sheet = shown[sheetIdx] ?? null;
  const countOf = (ss: CutSheet[]) => ss.reduce((s, x) => s + x.placements.length, 0);
  const statsOf = (ss: CutSheet[]) => (spec ? sheetStats(ss, logoViews, spec) : []);
  const engineStats = statsOf(engineSheets);
  const gridStats = statsOf(gridSheets);
  const equivalent = (ss: CutSheet[]) => (spec && cutlines ? sheetEquivalent(ss, spec, (li) => cutlines[li].rings) : null);
  const engineEq = equivalent(engineSheets);
  const gridEq = equivalent(gridSheets);
  const finalOk = !!engine && !running && !engine.verifyError;
  const tooMany = (sheet?.placements.length ?? 0) > 250;
  const blockDownload = view === "engine" && (running || !!engine?.verifyError);
  const canScopeSheet = engineSheets.length > 1;
  const effScope = canScopeSheet ? scope : "all";

  function bundleLogos(images: (Uint8Array | null)[]): BundleLogo[] {
    return logoViews.map((l, i) => ({ name: l.name, rings: l.rings, widthMm: l.widthMm, heightMm: l.heightMm, image: images[i] }));
  }

  async function exportOne(kind: "dxf" | "plt" | "svg" | "pdf" | "png") {
    if (!sheet || !spec) return;
    const idx = shown.indexOf(sheet);
    const tag = `tam-${pad2(idx + 1)}`;
    const file = { widthMm: spec.widthMm, heightMm: spec.heightMm, rings: sheetRings(sheet, (li) => logoViews[li].rings) };
    setBusy(kind);
    try {
      if (kind === "dxf") saveBlob(textBlob(toDxf(file, { frame }), "application/dxf"), `${tag}-cat.dxf`);
      else if (kind === "plt") saveBlob(textBlob(toPlt(file), "application/octet-stream"), `${tag}-cat.plt`);
      else if (kind === "svg") saveBlob(textBlob(toSvg(file), "image/svg+xml"), `${tag}-cat.svg`);
      else if (kind === "pdf") {
        const images = await Promise.all(info!.logos.map((l) => printableBytes(l.file)));
        const pdf = await buildSheetPdf({ ...spec, placements: sheet.placements }, bundleLogos(images).map((l) => ({ image: l.image!, widthMm: l.widthMm, heightMm: l.heightMm, rings: l.rings })), { cutLines: cutLinesInPdf, title: `Xếp hình decal - tấm ${idx + 1}` });
        saveBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), `${tag}-in.pdf`);
      } else {
        const png = await renderSheetPng(sheet, spec, logoViews);
        if (png) saveBlob(new Blob([png as BlobPart], { type: "image/png" }), `${tag}-xem-truoc.png`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không xuất được file.");
    } finally {
      setBusy(null);
    }
  }

  async function exportZip() {
    if (!spec || shown.length === 0) return;
    setBusy("zip");
    try {
      const images = fmt.pdf ? await Promise.all(info!.logos.map((l) => printableBytes(l.file))) : info!.logos.map(() => null);
      const previews = await Promise.all(shown.map((s) => renderSheetPng(s, spec, logoViews)));
      const title = `Xếp hình decal${view === "grid" ? " (hàng lối)" : ""}`;
      const zip = await buildBundle(shown, bundleLogos(images), spec, { formats: fmt, frame, cutLinesInPdf, title, previews });
      saveBlob(new Blob([zip as BlobPart], { type: "application/zip" }), safeFileName(`xep-hinh-${spec.widthMm}x${spec.heightMm}`, "zip"));
      toast.success("Đã tải gói file.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không đóng gói được.");
    } finally {
      setBusy(null);
    }
  }

  const warnings = [
    // không ghi tên file cho gọn; nhiều logo cùng một cảnh báo thì chỉ hiện một dòng
    ...new Set((cutlines ?? []).flatMap((c) => c.warnings)),
    ...(engine && engine.tooBig.some(Boolean) ? [`Có logo lớn hơn vùng dùng được của tấm: ${engine.tooBig.map((b, i) => (b ? info?.logos[i]?.name : null)).filter(Boolean).join(", ")}.`] : []),
    ...(engine?.verifyError ? [`Kết quả không qua kiểm tra lại (${engine.verifyError}). Đừng dùng file này, hãy báo quản trị viên.`] : []),
  ];

  const stat = (ss: ReturnType<typeof statsOf>) => (ss.length === 0 ? "—" : `${fmtInt(ss.reduce((s, x) => s + x.count, 0))} hình / ${ss.length} tấm`);
  const firstUsed = (ss: ReturnType<typeof statsOf>) => (ss.length === 0 ? "—" : `${ss[0].usedPct.toFixed(1).replace(".", ",")}%`);
  const shownEq = view === "engine" ? engineEq : gridEq;
  const shownStat = (view === "engine" ? engineStats : gridStats)[sheetIdx];
  const triesShown = engine?.tries ?? 0;
  const pct = progress && progress.budgetMs > 0 ? Math.min(100, (progress.elapsedMs / progress.budgetMs) * 100) : 0;

  const statusBlock = running && progress && (
    <div role="status" className="flex flex-col gap-1.5 rounded-xl border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-hidden />
        <span>
          Đang {RUN_LABEL[runKind!]}... {secText(progress.elapsedMs)}/{secText(progress.budgetMs)} giây · đã thử {fmtInt(progress.tries)} phương án
        </span>
        <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={stop}>
          <SquareIcon />
          Dừng
        </Button>
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-muted" aria-hidden>
        <div className="h-full rounded bg-primary transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );

  return (
    <div className="grid gap-6 min-[100rem]:grid-cols-[28rem_minmax(0,1fr)] min-[100rem]:items-start">
      {/* ---------- Cài đặt ---------- */}
      <Card>
        <CardHeader>
          <CardTitle>1. Logo</CardTitle>
          <CardDescription>PNG nền trong suốt cho kết quả chính xác nhất. Nhập chiều rộng thật (mm) và số lượng của từng logo.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground transition-colors hover:bg-muted/40">
            <UploadIcon className="size-4" aria-hidden />
            Chọn ảnh logo (tối đa {MAX_LOGOS})
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {items.length > 0 && (
            <ul className="flex flex-col gap-2">
              {items.map((it) => (
                <li key={it.id} className="flex items-center gap-2 rounded-lg border p-2">
                  <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded border bg-[repeating-conic-gradient(#e5e5e5_0%_25%,#fff_0%_50%)] bg-size-[12px_12px]">
                    <img src={it.url} alt="" className="max-h-full max-w-full object-contain" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs" title={it.file.name}>
                      {it.file.name}
                    </span>
                    <span className="flex items-center gap-2 pt-1">
                      <Input aria-label={`Chiều rộng thật của ${it.file.name} (mm)`} inputMode="decimal" value={it.widthText} onChange={(e) => patchItem(it.id, { widthText: e.target.value })} className="h-8 w-20" />
                      <span className="text-xs text-muted-foreground">mm ×</span>
                      <Input aria-label={`Số lượng của ${it.file.name}`} inputMode="numeric" value={it.qtyText} onChange={(e) => patchItem(it.id, { qtyText: e.target.value })} className="h-8 w-20" />
                      <span className="text-xs text-muted-foreground">cái</span>
                    </span>
                  </span>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Bỏ ${it.file.name}`} onClick={() => removeItem(it.id)}>
                    <Trash2Icon />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <h2 className="pt-2 text-sm font-semibold">2. Tấm decal</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Khổ tấm" className="col-span-2">
              <NativeSelect value={preset} onChange={(e) => pickPreset(e.target.value)}>
                {PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Rộng (mm)">
              <Input inputMode="decimal" value={wText} onChange={(e) => (setWText(e.target.value), setPreset("custom"))} />
            </Field>
            <Field label="Cao (mm)">
              <Input inputMode="decimal" value={hText} onChange={(e) => (setHText(e.target.value), setPreset("custom"))} />
            </Field>
            <Field label="Lề tấm (mm)" hint="Từ mép tấm tới đường cắt">
              <Input inputMode="decimal" value={marginText} onChange={(e) => setMarginText(e.target.value)} />
            </Field>
            <Field label="Khe giữa các hình (mm)" hint="Giữa hai đường cắt">
              <Input inputMode="decimal" value={gapText} onChange={(e) => setGapText(e.target.value)} />
            </Field>
          </div>

          <h2 className="pt-2 text-sm font-semibold">3. Đường cắt và cách xếp</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nới viền cắt (mm)" hint="Đường cắt cách mép hình">
              <Input inputMode="decimal" value={offsetText} onChange={(e) => setOffsetText(e.target.value)} />
            </Field>
            <Field label="Gộp nét rời (mm)" hint="Chữ, chi tiết cách nhau dưới mức này thành một khối">
              <Input inputMode="decimal" value={bridgeText} onChange={(e) => setBridgeText(e.target.value)} />
            </Field>
            <Field label="Độ nhạy tách nền" hint="Tăng nếu nền ảnh bị lẫn vào hình">
              <Input inputMode="numeric" value={tolText} onChange={(e) => setTolText(e.target.value)} />
            </Field>
            <Field label="Xoay">
              <NativeSelect value={angleCount} onChange={(e) => setAngleCount(e.target.value)}>
                <option value="1">Không xoay</option>
                <option value="2">0° và 180°</option>
                <option value="4">Mỗi 90°</option>
                <option value="8">Mỗi 45°</option>
                <option value="24">Mỗi 15° (chậm hơn)</option>
              </NativeSelect>
            </Field>
            <Field label="Độ mịn lưới">
              <NativeSelect value={cell} onChange={(e) => setCell(e.target.value)}>
                <option value="0.5">0,5 mm (kín hơn)</option>
                <option value="1">1 mm (nhanh hơn)</option>
              </NativeSelect>
            </Field>
            <Field label="Thời gian xếp">
              <NativeSelect value={seconds} onChange={(e) => setSeconds(e.target.value)}>
                <option value="4">4 giây</option>
                <option value="8">8 giây</option>
                <option value="20">20 giây</option>
                <option value="60">60 giây</option>
              </NativeSelect>
            </Field>
            <label className={cn("col-span-2 flex items-center gap-2 text-sm", items.length !== 1 && "text-muted-foreground")}>
              <input type="checkbox" className="size-4" checked={fill && items.length === 1} disabled={items.length !== 1} onChange={(e) => setFill(e.target.checked)} />
              Lấp đầy tấm đầu tiên (xếp thêm bản sao tới khi hết chỗ; chỉ khi có một logo)
            </label>
            <label className="col-span-2 flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
              Tự xếp lại ngay khi đổi thông số
            </label>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex gap-2">
            <Button type="button" className="h-11 flex-1 text-base" onClick={() => void startFull(true)} disabled={running || items.length === 0}>
              {running ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
              {running ? "Đang xếp..." : result ? "Xếp lại (thử cách khác)" : "Xếp hình"}
            </Button>
            {running && (
              <Button type="button" variant="outline" className="h-11" onClick={stop}>
                <SquareIcon />
                Dừng
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ---------- Kết quả ---------- */}
      <div className="flex min-w-0 flex-col gap-4">
        {statusBlock}
        {!ready ? (
          <p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">{running ? "Đang dựng đường cắt..." : "Chưa có kết quả. Tải logo lên, máy sẽ tự xếp ngay."}</p>
        ) : (
          <>
            {warnings.length > 0 && (
              <Alert>
                <AlertDescription>
                  <ul className="list-disc pl-4">
                    {warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {info?.fill ? (
                <Tile label="Hình trên tấm đầu" value={fmtInt(shown[0]?.placements.length ?? 0)} sub={engine?.bound?.kind === "fill" && view === "engine" ? `trần lý thuyết ${fmtInt(engine.bound.count)} hình` : undefined} />
              ) : (
                <Tile label="Số tấm cần dùng" value={fmtInt(shown.length)} sub={shownEq === null ? undefined : `quy đổi ≈ ${fmtDec(shownEq, 2)} tấm`} />
              )}
              <Tile label={shown.length > 1 ? `Diện tích tấm ${sheetIdx + 1} được dùng` : "Diện tích tấm được dùng"} value={shownStat ? `${fmtDec(shownStat.usedPct, 1)}%` : "—"} />
              <Tile label="Hình đã xếp" value={fmtInt(countOf(shown))} sub={info && !info.fill ? `cần ${fmtInt(info.logos.reduce((s, l) => s + l.qty, 0))} hình` : undefined} />
              <Tile label="Phương án đã thử" value={view === "engine" ? fmtInt(triesShown) : "—"} sub={view === "engine" ? "cộng dồn qua các lần tối ưu thêm" : "hàng lối xếp một lần"} />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>So sánh với xếp hàng lối</CardTitle>
                <CardDescription>Hàng lối là cách người xếp tay: mỗi hình tính theo khung chữ nhật bao ngoài, xếp thành dải.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["engine", "Máy xếp theo viền thật", engineStats, engineEq],
                    ["grid", "Hàng lối", gridStats, gridEq],
                  ] as const
                ).map(([k, label, ss, eq]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      userPickedViewRef.current = true;
                      setView(k);
                      setSheetNo(0);
                    }}
                    aria-pressed={view === k}
                    className={cn("flex flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors hover:bg-muted/40", view === k && "border-foreground/60 bg-muted/40")}
                  >
                    <span className="text-xs text-muted-foreground">{label}</span>
                    <span className="text-lg font-semibold tabular-nums">{stat(ss)}</span>
                    <span className="text-xs text-muted-foreground">
                      Tấm đầu chiếm {firstUsed(ss)} diện tích
                      {!info?.fill && eq !== null ? ` · ≈ ${fmtDec(eq, 2)} tấm` : ""}
                    </span>
                  </button>
                ))}
                {info?.fill && engineSheets[0] && gridSheets[0] && countOf([gridSheets[0]]) > 0 && (
                  <p className="text-sm sm:col-span-2">
                    Trên một tấm: máy xếp được <b>{fmtInt(engineSheets[0].placements.length)}</b> hình, hàng lối <b>{fmtInt(gridSheets[0].placements.length)}</b> hình
                    {engineSheets[0].placements.length > gridSheets[0].placements.length ? ` (nhiều hơn ${(((engineSheets[0].placements.length - gridSheets[0].placements.length) * 100) / gridSheets[0].placements.length).toFixed(0)}%)` : ""}.
                  </p>
                )}
                {!info?.fill && engineEq !== null && gridEq !== null && gridEq - engineEq > 0.001 && (
                  <p className="text-sm sm:col-span-2">
                    Máy dùng ≈ <b>{fmtDec(engineEq, 2)}</b> tấm, hàng lối cần ≈ <b>{fmtDec(gridEq, 2)}</b> tấm: <b>tiết kiệm {fmtDec(((gridEq - engineEq) / gridEq) * 100, 0)}% vật liệu</b>.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>
                  {view === "engine" ? "Máy xếp theo viền thật" : "Hàng lối"}
                  {running && <Loader2Icon className="ml-2 inline size-4 animate-spin text-muted-foreground" aria-label="Đang tìm cách xếp tốt hơn" />}
                </CardTitle>
                <CardDescription>
                  {shown.length > 0 ? `${shown.length} tấm ${spec!.widthMm} × ${spec!.heightMm} mm` : running ? "Đang tìm cách xếp..." : "Không xếp được hình nào."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {shown.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Chọn tấm">
                    {shown.map((s, i) => (
                      <button key={i} type="button" role="tab" aria-selected={s === sheet} onClick={() => setSheetNo(i)} className={cn("rounded-md border px-2.5 py-1 text-xs", s === sheet ? "border-foreground/60 bg-muted font-medium" : "hover:bg-muted/50")}>
                        Tấm {i + 1} · {s.placements.length} hình
                      </button>
                    ))}
                  </div>
                )}
                {sheet && spec && <SheetSvg sheet={sheet} spec={spec} logos={logoViews} showImages={showImages && !tooMany} />}
                {sheet && spec && (
                  <>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <label className={cn("flex items-center gap-2", tooMany && "text-muted-foreground")}>
                        <input type="checkbox" className="size-4" checked={showImages && !tooMany} disabled={tooMany} onChange={(e) => setShowImages(e.target.checked)} />
                        Hiện ảnh logo{tooMany ? " (quá nhiều hình, chỉ vẽ đường cắt)" : ""}
                      </label>
                      <span className="ml-auto text-xs text-muted-foreground">{shownStat ? `${shownStat.usedPct.toFixed(1).replace(".", ",")}% diện tích tấm` : ""}</span>
                    </div>

                    {view === "engine" && engine && (
                      <div className="flex flex-col gap-2 rounded-lg border p-3">
                        <p className="text-sm font-medium">Tối ưu thêm</p>
                        <p className="text-xs text-muted-foreground">
                          Máy tìm tiếp từ cách xếp tốt nhất đang có, chỉ nhận khi tốt hơn (ít tấm hơn, hoặc tấm cuối ngắn hơn, hoặc nhiều hình hơn khi lấp đầy). Bấm nhiều lần để tìm kỹ hơn.
                        </p>
                        <div role="radiogroup" aria-label="Phạm vi tối ưu" className="flex flex-col gap-1.5 text-sm sm:flex-row sm:gap-5">
                          <label className="flex items-center gap-2">
                            <input type="radio" name="scope" className="size-4" checked={effScope === "all"} onChange={() => setScope("all")} />
                            Tất cả các tấm
                          </label>
                          <label className={cn("flex items-center gap-2", !canScopeSheet && "text-muted-foreground")}>
                            <input type="radio" name="scope" className="size-4" checked={effScope === "sheet"} disabled={!canScopeSheet} onChange={() => setScope("sheet")} />
                            Chỉ riêng tấm {sheetIdx + 1} (các tấm khác giữ nguyên){!canScopeSheet ? " — chỉ có 1 tấm" : ""}
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <NativeSelect value={moreSeconds} onChange={(e) => setMoreSeconds(e.target.value)} aria-label="Thời gian tối ưu thêm" className="h-9 w-28">
                            <option value="10">10 giây</option>
                            <option value="30">30 giây</option>
                            <option value="60">60 giây</option>
                            <option value="120">120 giây</option>
                          </NativeSelect>
                          <Button type="button" className="h-9" onClick={startMore} disabled={running || !!engine.verifyError}>
                            {running ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
                            {effScope === "all" ? "Tối ưu thêm tất cả các tấm" : `Tối ưu riêng tấm ${sheetIdx + 1}`}
                          </Button>
                          {running && (
                            <Button type="button" variant="outline" className="h-9" onClick={stop}>
                              <SquareIcon />
                              Dừng
                            </Button>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {effScope === "all"
                            ? "Tìm lại cả lô: có thể dồn hình giữa các tấm để bớt một tấm hoặc làm tấm cuối ngắn lại."
                            : "Chỉ xếp lại các hình đang nằm trên tấm này cho gọn hơn (hoặc nhiều hình hơn nếu đang lấp đầy). Số hình trên mỗi tấm và các tấm khác không đổi."}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-col gap-2 rounded-lg border p-3">
                      <p className="text-sm font-medium">Tải về {finalOk || view === "grid" ? "" : "(đợi xếp xong hoặc bấm Dừng để có file đã kiểm tra)"}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        {(["dxf", "plt", "svg", "pdf"] as const).map((k) => (
                          <label key={k} className="flex items-center gap-1.5">
                            <input type="checkbox" className="size-3.5" checked={fmt[k]} onChange={(e) => setFmt((f) => ({ ...f, [k]: e.target.checked }))} />
                            {k.toUpperCase()}
                          </label>
                        ))}
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" className="size-3.5" checked={frame} onChange={(e) => setFrame(e.target.checked)} />
                          Khung tấm trong DXF (lớp KHUNG)
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" className="size-3.5" checked={cutLinesInPdf} onChange={(e) => setCutLinesInPdf(e.target.checked)} />
                          Vẽ đường cắt đỏ trong PDF
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" className="h-9" onClick={() => void exportZip()} disabled={!!busy || blockDownload}>
                          {busy === "zip" ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                          Tải tất cả các tấm (.zip)
                        </Button>
                        {(["dxf", "plt", "svg", "pdf", "png"] as const).map((k) => (
                          <Button key={k} type="button" variant="outline" className="h-9" onClick={() => void exportOne(k)} disabled={!!busy || blockDownload}>
                            {busy === k ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                            Tấm này .{k}
                          </Button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        File cắt tính bằng mm, gốc toạ độ ở góc dưới-trái. Hãy thử mở file trong CorelDRAW và 3DLaser_S7 trước khi cắt hàng thật.
                      </p>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
