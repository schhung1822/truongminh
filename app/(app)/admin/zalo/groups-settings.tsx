"use client";

import Link from "next/link";
import { PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  buildPinCaption,
  dailyPollCalls,
  DEFAULT_PIN_FEED_CAPTION,
  PIN_FEED_INTERVAL_MAX_SEC,
  PIN_FEED_INTERVAL_MIN_SEC,
  PIN_FEED_PLACEHOLDERS,
  PINTEREST_TRIAL_DAILY_CALLS,
} from "@/lib/pinterest/feed";
import { DEFAULT_GROUP_FEED_SLOTS, DEFAULT_GROUP_FEED_TEXT, GROUP_FEED_DAILY_MAX, GROUP_FEED_DAILY_MIN, GROUP_FEED_SLOTS_MAX, GROUP_FEED_TEXT_MAX } from "@/lib/pinterest/group-feed-plan";
import { buildCaption, CAPTION_PLACEHOLDERS, DEFAULT_CAPTION_TEMPLATE } from "@/lib/zalo/caption";
import { DEFAULT_GUEST_DAILY_IMAGES, GUEST_DAILY_IMAGES_MAX } from "@/lib/zalo/personal/commander";
import type { ZaloSettings } from "@/lib/zalo/settings";
import { MasterOffNotice, numberChange, SaveButton, SwitchRow, useZaloSettings } from "./settings-kit";

const SAMPLE = {
  brandName: "Cà phê Đồng Xanh",
  customerName: "Anh Minh",
  label: "Ảnh 3 · Bảng tên bàn",
  saleName: "Lan",
};

const PIN_SAMPLE = { boardName: "Tem da khắc laser", title: "Tem da nâu khắc logo", description: "Mẫu tem da may viền cho túi xách", pinterestPinId: "123456789012345678" };

export function GroupsSettings({ initial, tokenSet }: { initial: ZaloSettings; tokenSet: boolean }) {
  const { v, set, toggle, save, saving, off } = useZaloSettings(initial);
  const preview = buildCaption(SAMPLE, v.captionTemplate);
  const pinPreview = buildPinCaption(PIN_SAMPLE, v.pinFeedCaption);
  const pinPreviewBare = buildPinCaption({ ...PIN_SAMPLE, title: null, description: null }, v.pinFeedCaption);
  const pollCalls = v.pinFeedIntervalSec >= PIN_FEED_INTERVAL_MIN_SEC ? dailyPollCalls(v.pinFeedIntervalSec) : null;

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={v.enabled} tokenSet={tokenSet} />

      <Card>
        <CardHeader>
          <CardTitle>Gửi ảnh mẫu vào nhóm</CardTitle>
<CardDescription>Ảnh mẫu không còn tự gửi vào nhóm khi tạo xong. Ảnh chỉ vào nhóm khi nhân viên tag bot giao việc (Trợ lý nhận lệnh) hoặc khi gửi tay từ Hộp thư.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <SwitchRow
            checked={v.groupSend}
            onChange={(c) => toggle("groupSend", c)}
            disabled={off}
            title="Cho phép gửi ảnh vào nhóm Zalo"
            desc="Tắt công tắc này là bot không gửi ảnh nào vào nhóm, kể cả khi nhân viên tag bot ra lệnh (kết quả vẫn xem được trên web)."
          />

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="captionTemplate">Chữ đi kèm mỗi ảnh</Label>
            <Textarea id="captionTemplate" value={v.captionTemplate} onChange={(e) => set("captionTemplate", e.target.value)} rows={5} maxLength={1000} />
            <p className="text-xs text-muted-foreground">
              Gõ chỗ trống để hệ thống điền thông tin:{" "}
              {CAPTION_PLACEHOLDERS.map((p, i) => (
                <span key={p.key}>
                  <code className="rounded bg-muted px-1 py-0.5">{p.key}</code> {p.desc}
                  {i < CAPTION_PLACEHOLDERS.length - 1 ? "; " : "."}
                </span>
              ))}{" "}
              Dòng nào không có thông tin để điền sẽ tự bỏ. Tin gửi vào nhóm không kèm link web.
            </p>
            <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-4" onClick={() => set("captionTemplate", DEFAULT_CAPTION_TEMPLATE)}>
              Dùng lại mẫu mặc định
            </button>
          </div>

          <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3 sm:max-w-md">
            <span className="text-xs font-medium text-muted-foreground">Xem trước</span>
            <p className="text-sm whitespace-pre-line">{preview || "(trống)"}</p>
          </div>

          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="sendGapMs">Nghỉ giữa hai ảnh (mili giây)</Label>
            <Input id="sendGapMs" type="number" min={200} max={10000} step={100} value={v.sendGapMs} onChange={numberChange(set, "sendGapMs")} className="h-10" />
            <p className="text-xs text-muted-foreground">Ảnh gửi lần lượt từng tấm. Nghỉ lâu hơn thì chậm hơn nhưng ít bị Zalo giới hạn (lỗi 429). Gợi ý 600-1500.</p>
          </div>

          <SaveButton onClick={() => save(["captionTemplate", "sendGapMs"])} saving={saving}>
            Lưu cài đặt gửi ảnh
          </SaveButton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Mẫu Pinterest mới vào nhóm</CardTitle>
          <CardDescription>
            Mỗi khi bạn lưu thêm ảnh vào một board đang theo dõi trên Pinterest, bot gửi ngay ảnh đó vào các nhóm bật cột &quot;Nhận mẫu Pinterest&quot; ở bảng Nhóm Zalo
            bên dưới. Chọn board cần theo dõi ở{" "}
            <Link href="/admin/connections/pinterest" className="underline underline-offset-4">
              Hệ thống &gt; Kết nối &gt; Pinterest
            </Link>
            . Chức năng này chạy riêng, không phụ thuộc công tắc &quot;Cho phép gửi ảnh vào nhóm Zalo&quot; ở trên.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <SwitchRow
            checked={v.pinFeed}
            onChange={(c) => toggle("pinFeed", c)}
            disabled={off}
            title="Gửi mẫu Pinterest mới vào nhóm"
            desc="Tắt khi sắp lưu hàng loạt ảnh mà không muốn bot gửi. Bật lại thì bắt đầu theo dõi từ lúc bật: ảnh lưu trong lúc tắt không được gửi."
          />

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pinFeedCaption">Chữ đi kèm mỗi mẫu</Label>
            <Textarea id="pinFeedCaption" value={v.pinFeedCaption} onChange={(e) => set("pinFeedCaption", e.target.value)} rows={3} maxLength={1000} />
            <p className="text-xs text-muted-foreground">
              Chỗ trống dùng được:{" "}
              {PIN_FEED_PLACEHOLDERS.map((p, i) => (
                <span key={p.key}>
                  <code className="rounded bg-muted px-1 py-0.5">{p.key}</code> {p.desc}
                  {i < PIN_FEED_PLACEHOLDERS.length - 1 ? "; " : "."}
                </span>
              ))}{" "}
              Dòng nào không có thông tin để điền sẽ tự bỏ. Để trống cả ô = chỉ gửi ảnh, không kèm chữ.
            </p>
            <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-4" onClick={() => set("pinFeedCaption", DEFAULT_PIN_FEED_CAPTION)}>
              Dùng lại mẫu mặc định
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3">
              <span className="text-xs font-medium text-muted-foreground">Xem trước (pin có tiêu đề và mô tả)</span>
              <p className="text-sm wrap-break-word whitespace-pre-line">{pinPreview || "(chỉ gửi ảnh)"}</p>
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3">
              <span className="text-xs font-medium text-muted-foreground">Xem trước (pin không có tiêu đề, mô tả)</span>
              <p className="text-sm wrap-break-word whitespace-pre-line">{pinPreviewBare || "(chỉ gửi ảnh)"}</p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 sm:max-w-md">
            <Label htmlFor="pinFeedIntervalSec">Hỏi Pinterest mỗi (giây)</Label>
            <Input
              id="pinFeedIntervalSec"
              type="number"
              min={PIN_FEED_INTERVAL_MIN_SEC}
              max={PIN_FEED_INTERVAL_MAX_SEC}
              step={10}
              value={v.pinFeedIntervalSec}
              onChange={numberChange(set, "pinFeedIntervalSec")}
              className="h-10 sm:max-w-xs"
            />
            <p className="text-xs text-muted-foreground">
              Pinterest không tự báo khi có pin mới nên hệ thống phải hỏi định kỳ; số này gần bằng thời gian chờ lâu nhất giữa lúc lưu ảnh và lúc bot gửi.
              {pollCalls !== null && (
                <>
                  {" "}
                  Với số đang nhập, mỗi ngày hỏi khoảng {pollCalls.toLocaleString("vi-VN")} lượt.{" "}
                  {pollCalls > PINTEREST_TRIAL_DAILY_CALLS * 0.9 ? (
                    <span className="font-medium text-amber-700">
                      App Pinterest ở gói Trial chỉ được {PINTEREST_TRIAL_DAILY_CALLS.toLocaleString("vi-VN")} lượt gọi mỗi ngày (tính cả đồng bộ thư viện): chỉ đặt nhanh thế này khi app
                      đã lên gói Standard, nếu không Pinterest sẽ chặn giữa chừng.
                    </span>
                  ) : (
                    <>App Pinterest ở gói Trial được {PINTEREST_TRIAL_DAILY_CALLS.toLocaleString("vi-VN")} lượt gọi mỗi ngày (tính cả đồng bộ thư viện); gói Standard thì đặt 30-60 giây được.</>
                  )}
                </>
              )}
            </p>
          </div>

          <SaveButton onClick={() => save(["pinFeedCaption", "pinFeedIntervalSec"])} saving={saving}>
            Lưu cài đặt mẫu Pinterest
          </SaveButton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ai được ra lệnh trong nhóm của Zalo cá nhân</CardTitle>
          <CardDescription>
            Trong nhóm đã bật trợ lý, nhân viên đã ghép nối tag tài khoản Zalo để ra lệnh dưới tài khoản và hạn mức của chính họ. Ở đây chọn người CHƯA ghép nối (khách, quản lý, đồng nghiệp) tag
            tài khoản thì được làm tới đâu. Lệnh của họ chạy dưới tài khoản của người phụ trách nhóm (sale phụ trách thư mục khách; nhóm nội bộ thì là quản trị viên). Cả nhóm dùng chung một mạch
            việc: người sau nói tiếp được việc của người trước, lệnh được xử lý lần lượt từng cái.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="groupGuestAccess">Người chưa ghép nối tag tài khoản thì</Label>
            <NativeSelect
              id="groupGuestAccess"
              value={v.groupGuestAccess}
              onChange={(e) => set("groupGuestAccess", e.target.value === "NONE" ? "NONE" : e.target.value === "LOOKUP" ? "LOOKUP" : "FULL")}
              className="h-10 sm:max-w-md"
            >
              <option value="FULL">Ra lệnh được như nhân viên (cả tạo ảnh)</option>
              <option value="LOOKUP">Chỉ tra cứu, tính giá, lưu mẫu ưng (không tạo ảnh)</option>
              <option value="NONE">Không nhận lệnh (chỉ nhân viên đã ghép nối)</option>
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              Nhóm có khách vẫn giấu thông tin nội bộ và chỉ làm việc trong thư mục khách của nhóm, ai ra lệnh cũng vậy. Nhóm nội bộ thì người chưa ghép nối cũng xem được thông tin nội bộ, nên chỉ
              bật &quot;Nhóm nội bộ&quot; cho nhóm toàn người của xưởng.
            </p>
          </div>

          <div className="flex flex-col gap-1.5 sm:max-w-md">
            <Label htmlFor="groupGuestDailyImages">Lượt tạo ảnh mỗi ngày cho người chưa ghép nối, tính riêng từng nhóm</Label>
            <Input
              id="groupGuestDailyImages"
              type="number"
              min={0}
              max={GUEST_DAILY_IMAGES_MAX}
              value={v.groupGuestDailyImages}
              onChange={numberChange(set, "groupGuestDailyImages")}
              disabled={v.groupGuestAccess !== "FULL"}
              className="h-10 sm:max-w-xs"
            />
            <p className="text-xs text-muted-foreground">
              Mặc định {DEFAULT_GUEST_DAILY_IMAGES}. Hết lượt thì trợ lý báo trong nhóm và chỉ còn nhận việc tạo ảnh từ nhân viên đã ghép nối cho tới hôm sau. Đặt 0 để người chưa ghép nối không tạo
              được ảnh nào. Ảnh họ tạo vẫn tính vào hạn mức ngày của người phụ trách nhóm (quản trị viên thì không giới hạn).
            </p>
          </div>

          <SaveButton onClick={() => save(["groupGuestAccess", "groupGuestDailyImages"])} saving={saving}>
            Lưu quyền ra lệnh trong nhóm
          </SaveButton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Vẽ lại logo của khách theo mẫu mới</CardTitle>
          <CardDescription>
            Pin mới lưu vào board bật &quot;Vẽ lại logo khách theo mẫu mới&quot; (bật ở{" "}
            <Link href="/admin/connections/pinterest" className="underline underline-offset-4">
              Hệ thống &gt; Kết nối &gt; Pinterest
            </Link>
            ) được AI vẽ lại các logo trong thư mục khách của từng nhóm Zalo cá nhân đang nhận mẫu, rồi tài khoản Zalo gửi vào nhóm theo các giờ gửi đặt bên dưới. Ảnh đi thẳng vào nhóm khách, không qua bước duyệt.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="groupFeedText">Câu mở đầu gửi vào nhóm trước ảnh</Label>
            <Input id="groupFeedText" value={v.groupFeedText} onChange={(e) => set("groupFeedText", e.target.value)} maxLength={GROUP_FEED_TEXT_MAX} className="h-10 sm:max-w-xl" />
            <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-4" onClick={() => set("groupFeedText", DEFAULT_GROUP_FEED_TEXT)}>
              Dùng lại câu mặc định
            </button>
          </div>

          <div className="flex flex-col gap-1.5 sm:max-w-md">
            <Label htmlFor="groupFeedDailyMax">Số ảnh tối đa tự vẽ trong 24 giờ</Label>
            <Input
              id="groupFeedDailyMax"
              type="number"
              min={GROUP_FEED_DAILY_MIN}
              max={GROUP_FEED_DAILY_MAX}
              value={v.groupFeedDailyMax}
              onChange={numberChange(set, "groupFeedDailyMax")}
              className="h-10 sm:max-w-xs"
            />
            <p className="text-xs text-muted-foreground">
              Pin một mẫu: mỗi nhóm một ảnh, gồm tối đa 3 logo mới nhất trong thư mục khách (chưa có logo thì bỏ qua). Pin chụp đúng 2 mẫu: một ảnh, mỗi logo đủ 2 mẫu. Pin từ 3 mẫu: mỗi logo một ảnh gồm 3 mẫu, gửi thành một album. Lưu hàng loạt pin cùng lúc thì lượt vượt mức chờ tới khi còn chỗ (quá 24 giờ thì bỏ). Mỗi ảnh tốn một lượt tạo ảnh của AI,
              tính cho tài khoản quản trị đã kết nối Pinterest.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="groupFeedColorFrom">Màu của logo thành phẩm</Label>
            <NativeSelect id="groupFeedColorFrom" value={v.groupFeedColorFrom} onChange={(e) => set("groupFeedColorFrom", e.target.value === "sample" ? "sample" : "logo")} className="h-10 sm:max-w-xs">
              <option value="logo">Giữ màu logo của khách</option>
              <option value="sample">Lấy màu của ảnh mẫu</option>
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Chất liệu và kiểu làm luôn theo ảnh mẫu. Giữ màu logo thì sản phẩm vẫn đúng nhận diện của khách.</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Giờ gửi vào nhóm</Label>
            <div className="flex flex-wrap items-center gap-2">
              {v.groupFeedSlots.map((slot, i) => (
                <span key={i} className="flex items-center gap-1 rounded-lg border bg-muted/30 py-1 pr-1 pl-2">
                  <Input
                    type="time"
                    aria-label={`Giờ gửi thứ ${i + 1}`}
                    value={slot}
                    onChange={(e) => set("groupFeedSlots", v.groupFeedSlots.map((s, n) => (n === i ? e.target.value : s)))}
                    className="h-9 w-28"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label={`Bỏ giờ gửi ${slot}`}
                    onClick={() => set("groupFeedSlots", v.groupFeedSlots.filter((_, n) => n !== i))}
                  >
                    <XIcon />
                  </Button>
                </span>
              ))}
              {v.groupFeedSlots.length < GROUP_FEED_SLOTS_MAX && (
                <Button type="button" variant="outline" className="h-9" onClick={() => set("groupFeedSlots", [...v.groupFeedSlots, "12:00"])}>
                  <PlusIcon /> Thêm giờ
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Ảnh vẫn được vẽ ngay khi có mẫu mới, nhưng nằm chờ tới giờ gửi gần nhất. Tới giờ, mỗi nhóm nhận một lần: câu mở đầu rồi một album gồm mọi ảnh của các mẫu lưu trước giờ đó (quá 10
              ảnh thì Zalo chia thành vài album liền nhau). Mẫu lưu sau giờ gửi thì đi ở giờ kế tiếp. {v.groupFeedSlots.length === 0 ? <b>Đang không đặt giờ nào: ảnh vẽ xong là gửi ngay vào nhóm.</b> : "Bỏ hết các giờ thì ảnh vẽ xong là gửi ngay như trước."}{" "}
              <button type="button" className="underline underline-offset-4" onClick={() => set("groupFeedSlots", DEFAULT_GROUP_FEED_SLOTS)}>
                Dùng lại giờ mặc định ({DEFAULT_GROUP_FEED_SLOTS.join(", ")})
              </button>
            </p>
          </div>

          <SaveButton onClick={() => save(["groupFeedText", "groupFeedDailyMax", "groupFeedColorFrom", "groupFeedSlots"])} saving={saving}>
            Lưu cài đặt vẽ lại logo
          </SaveButton>
        </CardContent>
      </Card>
    </div>
  );
}
