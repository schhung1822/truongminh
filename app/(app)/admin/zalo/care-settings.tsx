"use client";

import { useState } from "react";
import Link from "next/link";
import { NativeSelect } from "@/components/ui/native-select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ZaloSettings } from "@/lib/zalo/settings";
import { MasterOffNotice, numberChange, SaveButton, SwitchRow, useZaloSettings } from "./settings-kit";

/** Một số thành phố hay dùng, để chọn địa điểm lấy thời tiết khỏi phải tra tọa độ. */
const CITIES: { name: string; lat: number; lon: number }[] = [
  { name: "Hà Nội", lat: 21.0285, lon: 105.8542 },
  { name: "TP. Hồ Chí Minh", lat: 10.7769, lon: 106.7009 },
  { name: "Hải Phòng", lat: 20.8449, lon: 106.6881 },
  { name: "Đà Nẵng", lat: 16.0544, lon: 108.2022 },
  { name: "Cần Thơ", lat: 10.0452, lon: 105.7469 },
  { name: "Bắc Ninh", lat: 21.1861, lon: 106.0763 },
  { name: "Hạ Long", lat: 20.9712, lon: 107.0448 },
  { name: "Vinh", lat: 18.6796, lon: 105.6813 },
  { name: "Huế", lat: 16.4637, lon: 107.5909 },
  { name: "Nha Trang", lat: 12.2388, lon: 109.1967 },
  { name: "Biên Hòa", lat: 10.9574, lon: 106.8427 },
  { name: "Bình Dương (Thủ Dầu Một)", lat: 10.9804, lon: 106.6519 },
];
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

export function CareSettings({ initial, tokenSet }: { initial: ZaloSettings; tokenSet: boolean }) {
  const { v, set, toggle, save, saving, off } = useZaloSettings(initial);
  const matched = CITIES.find((c) => near(c.lat, v.careLatitude) && near(c.lon, v.careLongitude));
  const [custom, setCustom] = useState(!matched);

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={v.enabled} tokenSet={tokenSet} />

      <Card>
        <CardHeader>
          <CardTitle>Kịch bản chăm sóc nhóm</CardTitle>
          <CardDescription>
            AI lên kịch bản đăng bài cho từng nhóm, cả nhóm của bot lẫn nhóm &quot;Có khách&quot; của Zalo cá nhân (chữ, kèm ảnh, kèm video), theo insight nhóm, thời tiết và dịp lễ. Mỗi nhóm đăng theo ngày hoặc theo tuần. Ảnh cho bài lấy từ kho Mẫu Pinterest đã đồng bộ và thư viện tải lên; ảnh xưởng đã tạo cho khách chỉ dùng khi người dùng bảo. Người dùng chỉnh rồi đăng ở mục{" "}
            <Link href="/zalo/care" className="underline">Kịch bản chăm sóc</Link>. Nhóm nào được chăm sóc và insight của nhóm thì nhập ở trang đó.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <SwitchRow checked={v.care} onChange={(c) => toggle("care", c)} disabled={off} title="Bật kịch bản chăm sóc nhóm" desc="Tắt thì trang Kịch bản chăm sóc đóng lại và AI không lên kịch bản nữa. Các bài đã lên vẫn được giữ." />
          <SwitchRow
            checked={v.careWeather}
            onChange={(c) => toggle("careWeather", c)}
            disabled={off || !v.care}
            title="Cho AI biết dự báo thời tiết"
            desc="Lấy dự báo 5 ngày từ Open-Meteo (miễn phí, chỉ gửi tọa độ địa điểm bên dưới) để bài hợp thời tiết: rét, mưa, nắng nóng."
          />
          <SwitchRow
            checked={v.careAutoRun}
            onChange={(c) => toggle("careAutoRun", c)}
            disabled={off || !v.care}
            title="Tự động lên kịch bản và đăng đúng giờ"
            desc="Chỉ chạy khi máy chủ (VPS) gọi /api/jobs/zalo-care định kỳ với ZALO_CARE_CRON_SECRET (xem README, mục Tự động đăng kịch bản chăm sóc). Máy cá nhân thì để tắt và bấm đăng bằng tay."
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Địa điểm và số ngày lên kịch bản</CardTitle>
          <CardDescription>Địa điểm dùng để lấy dự báo thời tiết cho bài đăng: chọn nơi phần lớn khách của bạn ở.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 sm:max-w-sm">
            <Label htmlFor="careCity">Thành phố</Label>
            <NativeSelect
              id="careCity"
              className="h-10"
              value={custom ? "" : (matched?.name ?? "")}
              onChange={(e) => {
                const c = CITIES.find((x) => x.name === e.target.value);
                if (!c) return setCustom(true);
                setCustom(false);
                set("careLocationName", c.name);
                set("careLatitude", c.lat);
                set("careLongitude", c.lon);
              }}
            >
              {CITIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
              <option value="">Nơi khác (tự nhập tọa độ)</option>
            </NativeSelect>
          </div>
          {custom && (
            <div className="grid gap-4 rounded-lg border border-dashed p-3 sm:grid-cols-4">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="careLocationName">Tên địa điểm</Label>
                <Input id="careLocationName" value={v.careLocationName} onChange={(e) => set("careLocationName", e.target.value)} maxLength={100} className="h-10" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="careLatitude">Vĩ độ</Label>
                <Input id="careLatitude" type="number" step="0.0001" value={v.careLatitude} onChange={numberChange(set, "careLatitude")} className="h-10" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="careLongitude">Kinh độ</Label>
                <Input id="careLongitude" type="number" step="0.0001" value={v.careLongitude} onChange={numberChange(set, "careLongitude")} className="h-10" />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-4">
                Lấy tọa độ: mở Google Maps, bấm chuột phải vào địa điểm, bấm dòng số đầu tiên để sao chép (ví dụ 21.0285, 105.8542).
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="careHorizonDays">Mỗi lần AI lên kịch bản cho mấy ngày</Label>
            <NativeSelect id="careHorizonDays" value={v.careHorizonDays} onChange={(e) => set("careHorizonDays", Number(e.target.value) as ZaloSettings["careHorizonDays"])} className="h-10">
              <option value={1}>1 ngày</option>
              <option value={2}>2 ngày</option>
              <option value={3}>3 ngày</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5 sm:max-w-sm">
            <Label htmlFor="careLogoDailyMax">Số ảnh logo khách tối đa mỗi 24 giờ</Label>
            <Input id="careLogoDailyMax" type="number" min={0} max={100} value={v.careLogoDailyMax} onChange={numberChange(set, "careLogoDailyMax")} className="h-10" />
            <p className="text-xs text-muted-foreground">
              Dùng cho các nhóm Zalo cá nhân bật &quot;Bài mang logo khách&quot; (mỗi nhóm tối đa một ảnh mỗi tuần). Mỗi ảnh tốn một lượt tạo ảnh. Để 0 là không dựng.
            </p>
          </div>
          <SaveButton onClick={() => save(["careLocationName", "careLatitude", "careLongitude", "careHorizonDays", "careLogoDailyMax"])} saving={saving}>
            Lưu cài đặt chăm sóc
          </SaveButton>
        </CardContent>
      </Card>
    </div>
  );
}
