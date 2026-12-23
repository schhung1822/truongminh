"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon, OctagonAlertIcon, RefreshCwIcon, ScanSearchIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  cpuLevel,
  daysUntilFull,
  diskLevel,
  fmtBytes,
  fmtCount,
  fmtDelta,
  fmtDuration,
  growthOver,
  LEVEL_LABEL,
  memLevel,
  pct,
  topGroups,
  type Growth,
  type Level,
  type SizeGroup,
} from "@/lib/system/capacity-plan";
import type { ScanState } from "@/lib/system/storage-scan";
import { measureServerAction, startStorageScanAction, storageScanStatusAction, type ServerView } from "./server-actions";

/**
 * Thẻ "Máy chủ" ở Hệ thống > Cấu hình (docs/DECISIONS.md D198): cấu hình máy, mức đang dùng, xu hướng tăng, dung lượng CSDL theo bảng,
 * và (bấm nút mới đo, chạy nền) dung lượng kho ảnh cùng các thư mục trên ổ đĩa. Mọi phép đo chỉ đọc.
 */

const LEVEL_ICON = { ok: CheckCircle2Icon, warn: AlertTriangleIcon, danger: OctagonAlertIcon } as const;
const LEVEL_ICON_CLASS: Record<Level, string> = { ok: "text-emerald-600", warn: "text-amber-600", danger: "text-destructive" };
const LEVEL_BAR_CLASS: Record<Level, string> = { ok: "bg-emerald-500", warn: "bg-amber-500", danger: "bg-destructive" };

/** Mức trạng thái: luôn có biểu tượng và chữ, không chỉ dựa vào màu. */
function LevelTag({ level, label }: { level: Level; label?: string }) {
  const Icon = LEVEL_ICON[level];
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium">
      <Icon className={`size-3.5 ${LEVEL_ICON_CLASS[level]}`} aria-hidden />
      {label ?? LEVEL_LABEL[level]}
    </span>
  );
}

/** Một thước đo: tên, mức, thanh phần trăm đã dùng, và dòng số liệu. */
function Meter({ name, usedPct, level, levelLabel, main, sub }: { name: string; usedPct: number; level: Level; levelLabel?: string; main: string; sub?: string }) {
  const shown = Math.round(usedPct);
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{name}</span>
        <LevelTag level={level} label={levelLabel} />
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={`${name} đã dùng`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}>
        <div className={`h-full rounded-full ${LEVEL_BAR_CLASS[level]}`} style={{ width: `${Math.max(usedPct, usedPct > 0 ? 2 : 0)}%` }} />
      </div>
      <p className="text-sm">{main}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Spec({ name, value, sub }: { name: string; value: string; sub?: string }) {
  return (
    <li className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{name}</p>
      <p className="font-medium wrap-break-word">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </li>
  );
}

/** Danh sách các mục kèm dung lượng, mỗi mục một thanh mảnh so với mục nặng nhất. */
function SizeList({ groups, hint }: { groups: SizeGroup[]; hint?: (name: string) => string | undefined }) {
  const max = Math.max(1, ...groups.map((g) => g.bytes));
  return (
    <ul className="flex flex-col divide-y rounded-lg border text-sm">
      {groups.map((g) => {
        const note = hint?.(g.name);
        return (
          <li key={g.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="min-w-0 truncate">
              <span className="font-mono text-[0.8rem]">{g.name}</span>
              {note && <span className="text-xs text-muted-foreground"> · {note}</span>}
            </span>
            <span className="text-right tabular-nums">
              {fmtBytes(g.bytes)} <span className="text-xs text-muted-foreground">· {fmtCount(g.files)} file</span>
            </span>
            <span className="col-span-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="block h-full rounded-full bg-primary/60" style={{ width: `${(g.bytes / max) * 100}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const FOLDER_HINT: Record<string, string> = {
  ".next": "bản build của web",
  node_modules: "thư viện cài kèm",
  storage: "kho ảnh trên máy",
  ".git": "lịch sử mã nguồn",
  public: "file công khai của web",
  generated: "mã sinh tự động",
};

function trendText(what: string, g: Growth | null, delta: (x: Growth) => number | null): string | null {
  if (!g) return null;
  const d = delta(g);
  if (d === null) return null;
  const days = Math.max(1, Math.round(g.spanDays));
  return `${what} ${fmtDelta(d)} trong ${days} ngày qua`;
}

export function ServerCard({ initial, initialScan, timeZone }: { initial: ServerView; initialScan: ScanState; timeZone: string }) {
  const [view, setView] = useState(initial);
  const [scan, setScan] = useState(initialScan);
  const [measuring, startMeasure] = useTransition();
  const [starting, startScan] = useTransition();
  const { snapshot: s, log } = view;
  const timeFmt = new Intl.DateTimeFormat("vi-VN", { timeZone, dateStyle: "short", timeStyle: "short" });

  useEffect(() => {
    if (!scan.running) return;
    const timer = setInterval(() => {
      void storageScanStatusAction()
        .then(setScan)
        .catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [scan.running]);

  const remeasure = () =>
    startMeasure(async () => {
      try {
        setView(await measureServerAction());
      } catch {
        toast.error("Chưa đo lại được, hãy thử lại.");
      }
    });

  const beginScan = () =>
    startScan(async () => {
      const r = await startStorageScanAction();
      if (r.error) toast.error(r.error);
      setScan(r.state);
    });

  const memUsed = s.mem.totalBytes - s.mem.availBytes;
  const ramLevel = memLevel(s.mem.availBytes, s.mem.totalBytes);
  const swapUsed = s.mem.swapTotalBytes ? s.mem.swapTotalBytes - (s.mem.swapFreeBytes ?? 0) : 0;
  const diskUsed = s.disk ? s.disk.totalBytes - s.disk.freeBytes : 0;
  const week = growthOver(log, 7);
  const month = growthOver(log, 30);
  // ước lượng ngày đầy theo khoảng dài nhất đang có số liệu (30 ngày ổn định hơn 7 ngày)
  const basis = month ?? week;
  const fullIn = s.disk && basis ? daysUntilFull(s.disk.freeBytes, basis.diskPerDay) : null;
  // khoảng 30 ngày chỉ nêu thêm khi nó thật sự dài hơn khoảng 7 ngày (sổ mới có vài ngày thì hai khoảng trùng nhau)
  const monthIsLonger = !!month && Math.round(month.spanDays) > Math.round(week?.spanDays ?? 0);
  const trends = [
    trendText("Ổ đĩa", week, (g) => g.diskDelta),
    trendText("Cơ sở dữ liệu", week, (g) => g.dbDelta),
    monthIsLonger ? trendText("Ổ đĩa", month, (g) => g.diskDelta) : null,
    monthIsLonger ? trendText("Cơ sở dữ liệu", month, (g) => g.dbDelta) : null,
  ].filter((x): x is string => !!x);
  const last = scan.last;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Máy chủ
          <span className="text-sm font-normal text-muted-foreground">đo lúc {timeFmt.format(s.at)}</span>
          <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={remeasure} disabled={measuring}>
            {measuring ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Đo lại
          </Button>
        </CardTitle>
        <CardDescription>
          Cấu hình và dung lượng của máy đang chạy web này, để biết trước khi nào cần dọn hoặc nâng cấp. Web, cơ sở dữ liệu và các kết nối Zalo dùng chung máy này. Mọi phép đo chỉ đọc,
          không thay đổi gì.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6 text-sm">
        <section className="flex flex-col gap-2" aria-label="Cấu hình máy">
          <h3 className="font-medium">Cấu hình máy</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Spec name="Bộ xử lý (CPU)" value={`${s.cpu.cores} nhân`} sub={s.cpu.model} />
            <Spec name="Bộ nhớ (RAM)" value={fmtBytes(s.mem.totalBytes)} sub={s.mem.swapTotalBytes ? `Bộ nhớ ảo (swap) ${fmtBytes(s.mem.swapTotalBytes)}` : s.mem.swapTotalBytes === 0 ? "Không có bộ nhớ ảo (swap)" : undefined} />
            <Spec name="Ổ đĩa" value={s.disk ? fmtBytes(s.disk.totalBytes) : "Không đo được"} sub="Ổ chứa mã nguồn web" />
            <Spec name="Hệ thống" value={`${s.host.os} (${s.host.arch})`} sub={`Node ${s.host.node} · máy tên ${s.host.hostname}`} />
          </ul>
          <p className="text-xs text-muted-foreground">
            Máy chạy liên tục {fmtDuration(s.host.uptimeSec)}; web chạy từ lần khởi động gần nhất được {fmtDuration(s.host.processUptimeSec)}.
          </p>
        </section>

        <section className="flex flex-col gap-2" aria-label="Đang dùng">
          <h3 className="font-medium">Đang dùng</h3>
          <div className="grid gap-2 md:grid-cols-3">
            {s.cpu.usagePct !== null ? (
              <Meter
                name="CPU"
                usedPct={s.cpu.usagePct}
                level={cpuLevel(s.cpu.usagePct)}
                levelLabel={cpuLevel(s.cpu.usagePct) === "danger" ? "Quá tải" : undefined}
                main={`Đang bận ${s.cpu.usagePct.toLocaleString("vi-VN")}% lúc đo`}
                sub={s.cpu.load ? `Tải trung bình 1 / 5 / 15 phút: ${s.cpu.load.map((x) => x.toLocaleString("vi-VN", { maximumFractionDigits: 2 })).join(" / ")} (máy ${s.cpu.cores} nhân: dưới ${s.cpu.cores} là còn dư sức)` : undefined}
              />
            ) : (
              <div className="rounded-lg border p-3 text-muted-foreground">CPU: không đo được.</div>
            )}
            <Meter
              name="RAM"
              usedPct={pct(memUsed, s.mem.totalBytes)}
              level={ramLevel}
              main={`Đã dùng ${fmtBytes(memUsed)} / ${fmtBytes(s.mem.totalBytes)}, còn dùng được ${fmtBytes(s.mem.availBytes)}`}
              sub={`Riêng web chiếm ${fmtBytes(s.mem.rssBytes)}${s.mem.swapTotalBytes ? `; swap đã dùng ${fmtBytes(swapUsed)} / ${fmtBytes(s.mem.swapTotalBytes)}` : ""}`}
            />
            {s.disk ? (
              <Meter
                name="Ổ đĩa"
                usedPct={pct(diskUsed, s.disk.totalBytes)}
                level={diskLevel(s.disk.freeBytes, s.disk.totalBytes)}
                main={`Đã dùng ${fmtBytes(diskUsed)} / ${fmtBytes(s.disk.totalBytes)}, còn trống ${fmtBytes(s.disk.freeBytes)}`}
                sub={fullIn !== null ? `Với tốc độ tăng hiện tại, còn khoảng ${fmtCount(fullIn)} ngày thì đầy` : undefined}
              />
            ) : (
              <div className="rounded-lg border p-3 text-muted-foreground">Ổ đĩa: hệ điều hành không cho hỏi dung lượng.</div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {trends.length > 0
              ? `Xu hướng: ${trends.join("; ")}.`
              : "Xu hướng: chưa đủ số liệu. Máy chủ tự ghi một mẫu mỗi giờ; sau khoảng một ngày sẽ có mức tăng và ước lượng ngày đầy ổ đĩa."}{" "}
            Mức &quot;Sắp hết&quot; trùng với ngưỡng của Cảnh báo quản lý qua Zalo.
          </p>
        </section>

        <section className="flex flex-col gap-2" aria-label="Cơ sở dữ liệu">
          <h3 className="font-medium">Cơ sở dữ liệu</h3>
          {"error" in s.db ? (
            <p className="text-destructive">Không đo được cơ sở dữ liệu: {s.db.error}</p>
          ) : (
            <>
              <p>
                Tổng {fmtBytes(s.db.totalBytes)} trong {s.db.tableCount} bảng <span className="text-muted-foreground">(máy chủ CSDL bản {s.db.version})</span>. Các bảng nặng nhất:
              </p>
              <SizeTable tables={s.db.tables} />
              <p className="text-xs text-muted-foreground">Dung lượng gồm dữ liệu và chỉ mục; số dòng là ước lượng của cơ sở dữ liệu. Xóa dữ liệu xong, dung lượng bảng thường chưa giảm ngay.</p>
            </>
          )}
        </section>

        <section className="flex flex-col gap-2" aria-label="Kho ảnh và thư mục">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">Kho ảnh và thư mục trên ổ đĩa</h3>
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={beginScan} disabled={scan.running || starting}>
              {scan.running || starting ? <Loader2Icon className="animate-spin" /> : <ScanSearchIcon />} {last ? "Đo lại kho ảnh và thư mục" : "Đo kho ảnh và thư mục"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Kho ảnh đang dùng: {s.storage.driver === "r2" ? `Cloudflare R2, bucket "${s.storage.location}" (không chiếm ổ đĩa máy chủ)` : `thư mục ${s.storage.location} trên máy chủ`}. Phần này phải đếm từng
            file nên chỉ đo khi bấm nút, chạy nền từ vài giây tới vài phút{s.storage.driver === "r2" ? "; với R2, cứ 1000 file là một lượt hỏi" : ""}.
          </p>
          {scan.running && (
            <p className="rounded-lg border bg-muted/40 p-3" role="status">
              <Loader2Icon className="mr-1.5 inline size-4 animate-spin" />
              Đang đo {scan.phase === "folders" ? "các thư mục trên ổ đĩa" : "kho ảnh"}, đã đếm {fmtCount(scan.files)} file. Có thể rời trang, việc đo vẫn chạy tiếp.
            </p>
          )}
          {scan.error && !scan.running && <p className="text-destructive">Lượt đo vừa rồi gặp lỗi: {scan.error}</p>}
          {last && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <p>
                  <span className="font-medium">Kho ảnh:</span> {last.storage.complete ? "" : "ít nhất "}
                  {fmtBytes(last.storage.bytes)} trong {fmtCount(last.storage.files)} file
                  <span className="text-muted-foreground">
                    {" "}
                    (đo lúc {timeFmt.format(last.finishedAt)}, mất {fmtDuration(last.durationMs / 1000)})
                  </span>
                  .{last.storage.error ? <span className="text-destructive"> Không đo hết được: {last.storage.error}</span> : !last.storage.complete ? " Chưa đếm hết vì quá thời gian cho phép." : ""}
                </p>
                {last.storage.groups.length > 0 && <SizeList groups={topGroups(last.storage.groups, 10)} />}
              </div>
              {last.folders && last.folders.groups.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p>
                    <span className="font-medium">Thư mục của web trên ổ đĩa:</span> {last.folders.complete ? "" : "ít nhất "}
                    {fmtBytes(last.folders.groups.reduce((n, g) => n + g.bytes, 0))} <span className="text-muted-foreground">({last.folders.root})</span>
                  </p>
                  <SizeList groups={topGroups(last.folders.groups, 10)} hint={(name) => FOLDER_HINT[name]} />
                  <p className="text-xs text-muted-foreground">Chưa gồm dữ liệu của cơ sở dữ liệu (xem mục trên) và các phần mềm khác trên máy.</p>
                </div>
              )}
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

function SizeTable({ tables }: { tables: { name: string; bytes: number; rows: number }[] }) {
  const max = Math.max(1, ...tables.map((t) => t.bytes));
  return (
    <ul className="flex flex-col divide-y rounded-lg border text-sm">
      {tables.map((t) => (
        <li key={t.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2">
          <span className="min-w-0 truncate font-mono text-[0.8rem]">{t.name}</span>
          <span className="text-right tabular-nums">
            {fmtBytes(t.bytes)} <span className="text-xs text-muted-foreground">· khoảng {fmtCount(t.rows)} dòng</span>
          </span>
          <span className="col-span-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="block h-full rounded-full bg-primary/60" style={{ width: `${(t.bytes / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
