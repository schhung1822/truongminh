"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, ImageOffIcon, LayersIcon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  EMPTY_FILTER,
  filterMaterials,
  groupCounts,
  materialLabel,
  priceLines,
  priceSummary,
  PROCESS_FILTER_LABEL,
  PROCESS_FILTERS,
  PROCESS_KIND_LABEL,
  processCounts,
  processKindOf,
  thicknessBadge,
  type MaterialFilter,
  type MaterialOption,
  type ProcessKind,
} from "./material-info";

export type { MaterialOption } from "./material-info";

/** Số ô vẽ tối đa trong popup; còn nhiều hơn thì nhắc gõ thêm để lọc. */
const MAX_CARDS = 150;

const KIND_CLASS: Record<ProcessKind, string> = {
  CUT: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200",
  ENGRAVE_CUT: "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-200",
  ENGRAVE: "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-200",
  NONE: "border-border bg-muted text-muted-foreground",
  UNKNOWN: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
};

function Chip({ className, title, children }: { className?: string; title?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={cn("inline-flex h-5 items-center rounded-full border px-1.5 text-[11px] leading-none font-medium whitespace-nowrap", className)}>
      {children}
    </span>
  );
}

/** Ảnh mẫu của chất liệu trên nền trắng; chưa có ảnh thì hiện biểu tượng. */
export function MaterialThumb({ m, className }: { m: Pick<MaterialOption, "imageUrl">; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white", className)}>
      {m.imageUrl ? <img src={m.imageUrl} alt="" className="max-h-full max-w-full object-contain" loading="lazy" /> : <ImageOffIcon className="size-5 text-neutral-400" aria-hidden />}
    </span>
  );
}

/** Hai nhãn nhận diện nhanh: cắt hay khắc, và độ dày. */
function Facts({ m }: { m: MaterialOption }) {
  const kind = processKindOf(m.processes);
  const thick = thicknessBadge(m.thicknessMm);
  return (
    <>
      <Chip className={KIND_CLASS[kind]}>{PROCESS_KIND_LABEL[kind]}</Chip>
      {thick && (
        <Chip title={thick.rule} className="border-border text-foreground">
          {thick.text}
        </Chip>
      )}
    </>
  );
}

/** Nhãn của một dòng giá; màn hẹp bỏ chữ "Khổ" để nhãn và giá vừa một dòng trong ô nhỏ. */
function PriceLabel({ label }: { label: string }) {
  if (!label.startsWith("Khổ ")) return <>{label}</>;
  return (
    <>
      <span className="hidden sm:inline">Khổ </span>
      {label.slice(4)}
    </>
  );
}

/** Giá vật liệu của một ô: mỗi khổ một dòng "Khổ 45 cm ... 95.000 đ/m". */
function PriceBlock({ m }: { m: MaterialOption }) {
  const lines = priceLines(m);
  if (lines.length === 0) return <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Chưa có giá</span>;
  return (
    <span className="flex flex-col gap-0.5 text-xs">
      {lines.slice(0, 4).map((l) => (
        <span key={l.label} className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="whitespace-nowrap text-muted-foreground">
            <PriceLabel label={l.label} />
          </span>
          {l.price ? <span className="font-semibold whitespace-nowrap tabular-nums">{l.price}</span> : <span className="whitespace-nowrap text-amber-700 dark:text-amber-400">chưa có giá</span>}
        </span>
      ))}
      {lines.length > 4 && <span className="text-muted-foreground">và {lines.length - 4} khổ khác</span>}
    </span>
  );
}

/** Giá của chất liệu đang chọn, dạng một dải nằm ngang dưới ô tóm tắt: "Khổ 45 cm 95.000 đ/m" từng khổ, tự xuống dòng khi nhiều khổ. */
function PriceStrip({ m }: { m: MaterialOption }) {
  const lines = priceLines(m);
  if (lines.length === 0) return <span className="font-medium text-amber-700 dark:text-amber-400">Chưa có giá, chưa tính được tiền vật liệu</span>;
  return (
    <>
      {lines.map((l) => (
        <span key={l.label} className="whitespace-nowrap">
          <span className="text-muted-foreground">{l.label}</span> {l.price ? <span className="font-semibold tabular-nums">{l.price}</span> : <span className="text-amber-700 dark:text-amber-400">chưa có giá</span>}
        </span>
      ))}
    </>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        active ? "border-foreground bg-foreground text-background" : "bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** Lưới các ô chất liệu trong popup. Mở ra thì cuộn sẵn tới ô đang chọn. */
function MaterialGrid({
  rows,
  selectedIds,
  disabledOf,
  onPick,
}: {
  rows: MaterialOption[];
  selectedIds: string[];
  /** lý do không chọn được ô này (ghi dưới ô); null = chọn được */
  disabledOf: (m: MaterialOption) => string | null;
  onPick: (m: MaterialOption) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const firstSelected = selectedIds[0] ?? null;

  useEffect(() => {
    const box = boxRef.current;
    const el = box?.querySelector<HTMLElement>("[data-selected=true]");
    if (box && el) box.scrollTop = el.offsetTop - (box.clientHeight - el.offsetHeight) / 2;
  }, []); // chỉ cuộn một lần lúc popup mở

  return (
    <div ref={boxRef} className="relative min-h-0 flex-1 overflow-y-auto p-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label="Danh sách chất liệu">
        {rows.slice(0, MAX_CARDS).map((m) => {
          const selected = selectedIds.includes(m.id);
          const blocked = disabledOf(m);
          return (
            <li key={m.id} data-selected={selected && m.id === firstSelected ? true : undefined} className="min-w-0">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={`${materialLabel(m)}${selected ? ", đang chọn" : ""}`}
                disabled={blocked !== null}
                onClick={() => onPick(m)}
                className={cn(
                  "group relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left transition-all hover:-translate-y-0.5 hover:border-foreground/30 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
                  selected && "border-primary ring-2 ring-primary",
                )}
              >
                <span className="relative flex aspect-11/5 w-full items-center justify-center border-b bg-white p-1.5">
                  {m.imageUrl ? (
                    <img src={m.imageUrl} alt="" className="max-h-full max-w-full object-contain" loading="lazy" />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-[11px] text-neutral-400">
                      <ImageOffIcon className="size-6" aria-hidden />
                      Chưa có ảnh
                    </span>
                  )}
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                      <CheckIcon className="size-4" />
                    </span>
                  )}
                </span>
                <span className="flex flex-1 flex-col gap-1.5 p-2.5">
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">
                      {m.code}
                      {m.groupName ? ` · ${m.groupName}` : ""}
                    </span>
                    <span className="line-clamp-2 text-sm leading-tight font-semibold wrap-break-word">{m.name}</span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    <Facts m={m} />
                  </span>
                  <span className="mt-auto border-t pt-1.5">{blocked ? <span className="text-xs text-muted-foreground">{blocked}</span> : <PriceBlock m={m} />}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Không có chất liệu nào khớp. Thử xóa bớt chữ tìm hoặc bỏ bộ lọc.</p>}
      {rows.length > MAX_CARDS && <p className="pt-3 text-center text-xs text-muted-foreground">Còn {rows.length - MAX_CARDS} chất liệu nữa, gõ thêm vào ô tìm để lọc.</p>}
    </div>
  );
}

/**
 * Popup chọn chất liệu: mỗi chất liệu một ô có ảnh mẫu, mã, tên, cắt hay khắc, độ dày và giá từng khổ; có ô tìm và nút lọc.
 * Dùng cho cả chọn MỘT chất liệu (bấm ô là chọn và đóng) lẫn chọn NHIỀU để so sánh (bấm để bật/tắt, có nút Xong).
 * Mỗi lần mở là một thể hiện mới (nơi gọi đổi `key`) để ô tìm và bộ lọc trở về ban đầu.
 */
function MaterialDialog({
  open,
  onOpenChange,
  materials,
  title,
  description,
  selectedIds,
  disabledOf,
  onPick,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  materials: MaterialOption[];
  title: string;
  description: string;
  selectedIds: string[];
  disabledOf?: (m: MaterialOption) => string | null;
  onPick: (m: MaterialOption) => void;
  footer?: React.ReactNode;
}) {
  const [filter, setFilter] = useState<MaterialFilter>(EMPTY_FILTER);
  const searchRef = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => filterMaterials(materials, filter), [materials, filter]);
  const counts = useMemo(() => processCounts(materials), [materials]);
  const groups = useMemo(() => groupCounts(materials), [materials]);
  const filtered = filter.q.trim() !== "" || filter.process !== "ALL" || filter.group !== null || filter.pricedOnly;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent initialFocus={searchRef} className="flex h-[min(92svh,60rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <div className="flex flex-col gap-3 border-b p-4 pr-12">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="hidden sm:block">{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 sm:max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={filter.q}
                onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))}
                placeholder="Tìm theo mã, tên, nhóm..."
                className="h-9 pl-9"
                aria-label="Tìm chất liệu"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo cắt hay khắc">
              {PROCESS_FILTERS.map((p) => (
                <FilterButton key={p} active={filter.process === p} onClick={() => setFilter((f) => ({ ...f, process: p }))}>
                  {PROCESS_FILTER_LABEL[p]}
                  <span className="tabular-nums opacity-70">{counts[p]}</span>
                </FilterButton>
              ))}
            </div>
            <label className="flex h-8 items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={filter.pricedOnly} onChange={(e) => setFilter((f) => ({ ...f, pricedOnly: e.target.checked }))} className="size-4" />
              Chỉ hiện chất liệu đã có giá
            </label>
          </div>
          {groups.length > 1 && (
            <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Lọc theo nhóm chất liệu">
              <FilterButton active={filter.group === null} onClick={() => setFilter((f) => ({ ...f, group: null }))}>
                Mọi nhóm
              </FilterButton>
              {groups.map((g) => (
                <FilterButton key={g.name} active={filter.group === g.name} onClick={() => setFilter((f) => ({ ...f, group: f.group === g.name ? null : g.name }))}>
                  {g.name || "Chưa xếp nhóm"}
                  <span className="tabular-nums opacity-70">{g.count}</span>
                </FilterButton>
              ))}
            </div>
          )}
        </div>

        <MaterialGrid rows={rows} selectedIds={selectedIds} disabledOf={disabledOf ?? (() => null)} onPick={onPick} />

        <div className="flex flex-wrap items-center gap-3 border-t bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
          <span role="status">
            {filtered ? `${rows.length} / ${materials.length} chất liệu` : `${materials.length} chất liệu đang bật`}
            {filtered && (
              <button type="button" onClick={() => setFilter(EMPTY_FILTER)} className="ml-2 font-medium text-foreground underline underline-offset-2">
                Bỏ lọc
              </button>
            )}
          </span>
          <span className="hidden sm:inline">Giá là giá vật liệu của xưởng theo từng khổ cuộn; chất liệu chưa có giá thì chưa tính được.</span>
          {footer && <span className="ml-auto flex items-center gap-2">{footer}</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Trạng thái mở popup: `key` tăng mỗi lần mở để popup bắt đầu lại từ đầu (ô tìm trống, không lọc). */
function useDialogState() {
  const [state, setState] = useState({ open: false, key: 0 });
  return {
    ...state,
    show: () => setState((s) => ({ open: true, key: s.key + 1 })),
    setOpen: (open: boolean) => setState((s) => ({ ...s, open })),
  };
}

/** Chọn MỘT chất liệu: ô tóm tắt chất liệu đang chọn (ảnh, tên, cắt/khắc, độ dày, giá); bấm vào mở popup danh sách. */
export function MaterialPicker({ materials, value, onChange, id }: { materials: MaterialOption[]; value: string; onChange: (id: string) => void; id?: string }) {
  const dialog = useDialogState();
  const current = materials.find((m) => m.id === value) ?? null;
  const summary = current ? priceSummary(current) : "";

  return (
    <>
      <button
        type="button"
        id={id}
        onClick={dialog.show}
        aria-haspopup="dialog"
        className={cn(
          "group flex w-full flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors outline-none hover:border-foreground/30 hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          !current && "border-dashed",
        )}
      >
        {current ? (
          <>
            <span className="flex w-full items-center gap-3">
              <MaterialThumb m={current} className="h-14 w-24" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="line-clamp-2 leading-tight font-medium wrap-break-word" title={materialLabel(current)}>
                  <span className="mr-1.5 font-mono text-xs font-normal text-muted-foreground">{current.code}</span>
                  {current.name}
                </span>
                <span className="flex flex-wrap items-center gap-1">
                  <Facts m={current} />
                </span>
              </span>
              <span className="shrink-0 self-start rounded-md border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors group-hover:border-foreground/40 group-hover:text-foreground">Đổi</span>
            </span>
            <span className="flex w-full flex-wrap gap-x-4 gap-y-0.5 border-t pt-2 text-xs" title={summary}>
              <PriceStrip m={current} />
            </span>
          </>
        ) : (
          <span className="flex w-full items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <LayersIcon className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Chọn chất liệu</span>
              <span className="block text-xs text-muted-foreground">Xem ảnh, độ dày, cắt hay khắc và giá từng khổ</span>
            </span>
          </span>
        )}
      </button>
      <MaterialDialog
        key={dialog.key}
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        materials={materials}
        title="Chọn chất liệu"
        description="Bấm vào một ô để chọn. Mỗi ô có ảnh mẫu, mã, tên, cắt hay khắc, độ dày và giá 1 mét của từng khổ cuộn."
        selectedIds={value ? [value] : []}
        onPick={(m) => {
          onChange(m.id);
          dialog.setOpen(false);
        }}
      />
    </>
  );
}

/** Chọn thêm vài chất liệu khác để so sánh (tối đa `max`), không chọn trùng chất liệu chính. Dùng chung popup với ô chọn chính. */
export function MaterialMultiPicker({
  materials,
  selected,
  excludeId,
  max,
  onChange,
}: {
  materials: MaterialOption[];
  selected: string[];
  excludeId: string;
  max: number;
  onChange: (ids: string[]) => void;
}) {
  const dialog = useDialogState();
  const chosen = selected.map((id) => materials.find((m) => m.id === id)).filter((m): m is MaterialOption => !!m);
  const full = selected.length >= max;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {chosen.map((m) => (
          <span key={m.id} className="inline-flex max-w-full items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-1.5 text-xs">
            <MaterialThumb m={m} className="h-7 w-12 rounded-md" />
            <span className="truncate font-medium">{materialLabel(m)}</span>
            <button type="button" onClick={() => onChange(selected.filter((x) => x !== m.id))} aria-label={`Bỏ ${materialLabel(m)}`} className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground">
              <XIcon className="size-3.5" />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={dialog.show}
          aria-haspopup="dialog"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
        >
          <PlusIcon className="size-3.5" />
          {chosen.length === 0 ? "Thêm chất liệu để so sánh" : full ? "Đổi chất liệu so sánh" : "Thêm chất liệu"}
        </button>
      </div>
      <MaterialDialog
        key={dialog.key}
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        materials={materials}
        title="Chọn chất liệu để so sánh"
        description={`Bấm để chọn hoặc bỏ chọn, tối đa ${max} chất liệu ngoài chất liệu đang báo giá.`}
        selectedIds={selected}
        disabledOf={(m) => (m.id === excludeId ? "Đang là chất liệu chính" : full && !selected.includes(m.id) ? `Đã chọn đủ ${max} chất liệu` : null)}
        onPick={(m) => {
          if (m.id === excludeId) return;
          if (selected.includes(m.id)) onChange(selected.filter((x) => x !== m.id));
          else if (!full) onChange([...selected, m.id]);
        }}
        footer={
          <>
            <span className="tabular-nums">
              Đã chọn {selected.length}/{max}
            </span>
            <Button type="button" size="sm" onClick={() => dialog.setOpen(false)}>
              Xong
            </Button>
          </>
        }
      />
    </div>
  );
}
