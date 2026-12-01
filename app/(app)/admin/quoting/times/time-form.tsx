"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { MeasureForm } from "@/app/(app)/quote/measure-form";
import { quoteTimeInfoAction, type QuoteTimeInfo } from "@/app/(app)/quote/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { COMPLEXITY_LABEL, COMPLEXITY_LEVELS, MEASURE_SOURCES, MEASURE_SOURCE_LABEL, PROCESSES, PROCESS_LABEL } from "@/lib/quoting/types";
import { addCalibrationSampleAction } from "../actions";
import { mmToCm, numToText } from "../format";
import { NumberInput } from "../number-input";
import { emptySampleRaw, previewSecPerPiece, type SampleRaw } from "../time-form";

/**
 * Ghi số đo cho một báo giá đã lưu (file thiết kế hoặc thời gian chạy thật): dán mã báo giá, nhập tổng giây và số cái của
 * từng công đoạn. Giá của báo giá được tính lại theo quy tắc giữ giá ±dung sai.
 */
export function QuoteTimeCard() {
  const [code, setCode] = useState("");
  const [info, setInfo] = useState<QuoteTimeInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function load() {
    setError(null);
    setInfo(null);
    start(async () => {
      const r = await quoteTimeInfoAction(code.trim());
      if ("error" in r) return setError(r.error);
      setInfo(r.info);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ghi số đo cho một báo giá</CardTitle>
        <CardDescription>
          Dùng khi có thời gian từ file thiết kế hoặc thời gian chạy thật của đơn. Mã báo giá nằm ở đầu trang chi tiết báo giá. Số đo thay cho thời gian đã dùng lúc báo: phiếu nháp cập nhật thẳng giá mới; phiếu đã gửi khách thì giữ giá nếu chênh trong dung sai, ngoài dung sai chuyển &quot;Cần báo lại&quot;.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="t-quote">Mã báo giá</Label>
            <Input id="t-quote" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Dán mã báo giá" className="h-10 font-mono" />
          </div>
          <Button type="button" variant="outline" className="h-10" onClick={load} disabled={pending || !code.trim()}>
            {pending ? <Loader2Icon className="animate-spin" /> : <SearchIcon />}
            Mở báo giá
          </Button>
        </div>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        {info && (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              <b>{info.label}</b> · logo {numToText(mmToCm(info.widthMm), 2)} x {numToText(mmToCm(info.heightMm), 2)} cm
              {info.complexity ? ` · mức ${COMPLEXITY_LABEL[info.complexity].toLowerCase()}` : ""}
            </p>
            <MeasureForm key={info.quoteId} quoteId={info.quoteId} processes={info.processes.map((p) => ({ process: p.process, quotedSec: p.secPerPiece }))} defaultSource="PRODUCTION" showSource idPrefix="times" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Ghi một số đo KHÔNG gắn báo giá: thợ mở các file logo cũ trong phần mềm máy, ghi giây/cái kèm mức đánh giá. Các số này chỉ
 * dùng để hiệu chỉnh bảng mức phức tạp (mục Hiệu chỉnh), không đổi giá của báo giá nào.
 */
export function SampleForm() {
  const [v, setV] = useState<SampleRaw>(emptySampleRaw());
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const set = (patch: Partial<SampleRaw>) => {
    setV((p) => ({ ...p, ...patch }));
    setError(null);
  };
  const preview = previewSecPerPiece(v.totalSeconds, v.pieces);

  function save() {
    start(async () => {
      const r = await addCalibrationSampleAction(v);
      if (r.error) return setError(r.error);
      toast.success(r.ok ?? "Đã ghi.");
      // giữ công đoạn, mức, nguồn và số cái để nhập liên tiếp nhiều logo
      setV((p) => ({ ...p, description: "", widthCm: "", heightCm: "", totalSeconds: "" }));
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ghi số đo của logo mẫu (dựng bảng mức phức tạp)</CardTitle>
        <CardDescription>
          Mở 20 đến 30 file logo cũ trong phần mềm máy, mỗi logo ghi một dòng cho mỗi công đoạn: kích thước, mức phức tạp bạn đánh giá, tổng giây và số cái. Mục Hiệu chỉnh sẽ lấy trung vị từng mức để thay số khởi điểm.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <Label htmlFor="sm-desc">Mô tả</Label>
            <Input id="sm-desc" value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} placeholder="Tên logo hoặc tên file" className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-proc">Công đoạn</Label>
            <NativeSelect id="sm-proc" value={v.process} onChange={(e) => set({ process: e.target.value })}>
              {PROCESSES.map((p) => (
                <option key={p} value={p}>
                  {PROCESS_LABEL[p]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-level">Mức phức tạp</Label>
            <NativeSelect id="sm-level" value={v.complexity} onChange={(e) => set({ complexity: e.target.value })}>
              {COMPLEXITY_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {COMPLEXITY_LABEL[l]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-w">Rộng logo</Label>
            <NumberInput id="sm-w" unit="cm" value={v.widthCm} onChange={(x) => set({ widthCm: x })} placeholder="Ví dụ 5" className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-h">Cao logo</Label>
            <NumberInput id="sm-h" unit="cm" value={v.heightCm} onChange={(x) => set({ heightCm: x })} placeholder="Ví dụ 5" className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-sec">Tổng số giây</Label>
            <NumberInput id="sm-sec" unit="giây" value={v.totalSeconds} onChange={(x) => set({ totalSeconds: x })} placeholder="Ví dụ 8,4" className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-n">Số cái đã nạp</Label>
            <NumberInput id="sm-n" kind="money" unit="cái" value={v.pieces} onChange={(x) => set({ pieces: x })} placeholder="10" className="h-10" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sm-src">Nguồn</Label>
            <NativeSelect id="sm-src" value={v.source} onChange={(e) => set({ source: e.target.value })}>
              {MEASURE_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {MEASURE_SOURCE_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <p className="text-sm tabular-nums">{preview === null ? <span className="text-muted-foreground">Nhập tổng giây và số cái để xem giây mỗi cái.</span> : <>Giây mỗi cái: <b>{numToText(preview, 3)}</b></>}</p>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div>
          <Button type="button" className="h-10" onClick={save} disabled={saving}>
            {saving && <Loader2Icon className="animate-spin" />}
            Ghi số đo này
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
