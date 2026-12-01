"use client";

import { useRef, useState, useTransition } from "react";
import { CheckIcon, ImagePlusIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ComplexitySample } from "@/lib/quoting/samples";
import { COMPLEXITY_LABEL, COMPLEXITY_LEVELS, PROCESSES, PROCESS_LABEL, SIZE_CLASSES, SIZE_CLASS_LABEL } from "@/lib/quoting/types";
import { cn } from "@/lib/utils";
import { addComplexitySampleAction, deleteComplexitySampleAction, saveComplexityTimesAction, saveMinuteRatesAction, type ActionResult } from "../actions";
import { NumberInput } from "../number-input";
import { cellKey, rateKey, type ComplexityRaw, type RatesRaw } from "../pricing-form";

type Status = { kind: "saved" | "error"; text: string } | null;

function StatusText({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <span role="status" className={cn("flex items-center gap-1 text-sm", status.kind === "saved" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
      {status.kind === "saved" && <CheckIcon className="size-4" />}
      {status.text}
    </span>
  );
}

const toStatus = (r: ActionResult): Status => (r.error ? { kind: "error", text: r.error } : { kind: "saved", text: r.ok ?? "Đã lưu." });

/** Dùng lại ô nhập khi máy chủ trả dữ liệu mới sau khi lưu. */
function useSynced<T>(initial: T): [T, (v: T) => void, boolean] {
  const sig = JSON.stringify(initial);
  const [v, setV] = useState<T>(initial);
  const [prev, setPrev] = useState(sig);
  if (sig !== prev) {
    setPrev(sig);
    setV(initial);
  }
  return [v, setV, JSON.stringify(v) !== sig];
}

/** Đơn giá 1 phút máy theo công đoạn và nhóm kích thước. Đây là GIÁ BÁN (đã gồm lãi). */
export function MinuteRatesCard({ initial }: { initial: RatesRaw }) {
  const [v, setV, dirty] = useSynced(initial);
  const [status, setStatus] = useState<Status>(null);
  const [pending, start] = useTransition();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Đơn giá 1 phút máy</CardTitle>
        <CardDescription>
          Giá bán của 1 phút máy chạy, đã gồm lãi. Phí mỗi công đoạn = giây/cái × số lượng ÷ 60 × đơn giá này. Logo là hình có cả hai cạnh không vượt ngưỡng (đặt ở Cấu hình giá), còn lại là hình to. Ô trống thì vật liệu có công đoạn đó chưa báo giá được.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="max-w-2xl rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Công đoạn</TableHead>
                {SIZE_CLASSES.map((s) => (
                  <TableHead key={s}>{SIZE_CLASS_LABEL[s]} (đồng/phút)</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {PROCESSES.map((p) => (
                <TableRow key={p}>
                  <TableCell className="font-medium">{PROCESS_LABEL[p]}</TableCell>
                  {SIZE_CLASSES.map((s) => (
                    <TableCell key={s}>
                      <NumberInput
                        kind="money"
                        value={v[rateKey(p, s)] ?? ""}
                        onChange={(x) => {
                          setV({ ...v, [rateKey(p, s)]: x });
                          setStatus(null);
                        }}
                        placeholder="Chưa có"
                        aria-label={`Đơn giá 1 phút ${PROCESS_LABEL[p]}, nhóm ${SIZE_CLASS_LABEL[s]}`}
                        className="h-9 w-40 text-right tabular-nums"
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" className="h-10" disabled={pending || !dirty} onClick={() => start(async () => setStatus(toStatus(await saveMinuteRatesAction(v))))}>
            {pending && <Loader2Icon className="animate-spin" />}
            Lưu đơn giá phút
          </Button>
          <StatusText status={status} />
        </div>
      </CardContent>
    </Card>
  );
}

/** Bảng mức phức tạp: giây/cái theo công đoạn, nhóm kích thước và mức. Ô trống = bắt buộc đo. */
export function ComplexityTableCard({ initial }: { initial: ComplexityRaw }) {
  const [v, setV, dirty] = useSynced(initial);
  const [status, setStatus] = useState<Status>(null);
  const [pending, start] = useTransition();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bảng mức phức tạp (giây cho mỗi cái)</CardTitle>
        <CardDescription>
          Khi chưa có số đo, hệ thống lấy giây/cái ở bảng này theo mức sale chọn và giá là <b>tạm tính</b>. Ô để trống nghĩa là luôn phải đo mới ra giá (mặc định nhóm hình to để trống). Số khởi điểm: chỉ mức Vừa (1 giây/cái, tức 60 cái/phút) là số của xưởng; ba mức còn lại nên thay bằng trung vị số đo thật ở mục Hiệu chỉnh.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 lg:grid-cols-2">
          {PROCESSES.map((p) => (
            <div key={p} className="rounded-lg border">
              <p className="border-b px-3 py-2 text-sm font-semibold">{PROCESS_LABEL[p]}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mức</TableHead>
                    {SIZE_CLASSES.map((s) => (
                      <TableHead key={s}>{SIZE_CLASS_LABEL[s]}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {COMPLEXITY_LEVELS.map((l) => (
                    <TableRow key={l}>
                      <TableCell className="font-medium">{COMPLEXITY_LABEL[l]}</TableCell>
                      {SIZE_CLASSES.map((s) => (
                        <TableCell key={s}>
                          <NumberInput
                            unit="giây"
                            value={v[cellKey(p, s, l)] ?? ""}
                            onChange={(x) => {
                              setV({ ...v, [cellKey(p, s, l)]: x });
                              setStatus(null);
                            }}
                            placeholder="Phải đo"
                            aria-label={`Giây mỗi cái: ${PROCESS_LABEL[p]}, ${SIZE_CLASS_LABEL[s]}, mức ${COMPLEXITY_LABEL[l]}`}
                            className="h-9 w-32 text-right tabular-nums"
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" className="h-10" disabled={pending || !dirty} onClick={() => start(async () => setStatus(toStatus(await saveComplexityTimesAction(v))))}>
            {pending && <Loader2Icon className="animate-spin" />}
            Lưu bảng mức phức tạp
          </Button>
          <StatusText status={status} />
        </div>
      </CardContent>
    </Card>
  );
}

/** Ảnh mẫu của từng mức phức tạp, để sale so logo của khách khi chọn mức. */
export function ComplexitySamplesCard({ samples, maxPerLevel }: { samples: ComplexitySample[]; maxPerLevel: number }) {
  const [pending, start] = useTransition();
  const [busyLevel, setBusyLevel] = useState<string | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  function upload(level: string, file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set("level", level);
    form.set("file", file);
    setBusyLevel(level);
    start(async () => {
      const r = await addComplexitySampleAction(form);
      setBusyLevel(null);
      const el = inputs.current[level];
      if (el) el.value = "";
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "Đã thêm ảnh mẫu.");
    });
  }

  function remove(id: string) {
    start(async () => {
      const r = await deleteComplexitySampleAction(id);
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "Đã xóa ảnh mẫu.");
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ảnh mẫu từng mức</CardTitle>
        <CardDescription>Mỗi mức nên có 3 đến 5 ảnh logo tiêu biểu (tối đa {maxPerLevel}). Sale nhìn các ảnh này khi chọn mức phức tạp cho logo của khách.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        {COMPLEXITY_LEVELS.map((l) => {
          const mine = samples.filter((s) => s.level === l);
          return (
            <div key={l} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {COMPLEXITY_LABEL[l]} <span className="font-normal text-muted-foreground">({mine.length} ảnh)</span>
                </p>
                <input
                  ref={(el) => {
                    inputs.current[l] = el;
                  }}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => upload(l, e.target.files?.[0])}
                />
                <Button type="button" variant="outline" size="sm" disabled={pending || mine.length >= maxPerLevel} onClick={() => inputs.current[l]?.click()}>
                  {busyLevel === l ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
                  Thêm ảnh
                </Button>
              </div>
              {mine.length === 0 ? (
                <p className="text-sm text-muted-foreground">Chưa có ảnh mẫu.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {mine.map((s) => (
                    <li key={s.id} className="group relative size-24 overflow-hidden rounded-md border bg-white">
                      <img src={s.url} alt={`Ảnh mẫu mức ${COMPLEXITY_LABEL[l]}`} className="size-full object-contain" />
                      <button
                        type="button"
                        onClick={() => remove(s.id)}
                        disabled={pending}
                        aria-label={`Xóa ảnh mẫu mức ${COMPLEXITY_LABEL[l]}`}
                        className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-background/90 text-destructive shadow-sm ring-1 ring-border hover:bg-background"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
