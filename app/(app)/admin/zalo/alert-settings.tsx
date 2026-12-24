"use client";

import { useTransition } from "react";
import { Loader2Icon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AlertOverview } from "@/lib/zalo/alerts/overview";
import { ALERT_GROUP_LABEL, fmtNum } from "@/lib/zalo/alerts/rules";
import type { ZaloSettings } from "@/lib/zalo/settings";
import { sendTestAlertAction } from "./alert-actions";
import { MasterOffNotice, numberChange, SaveButton, SwitchRow, useZaloSettings } from "./settings-kit";

const ACTION_LABEL = { alert: "Đã báo", repeat: "Nhắc lại", recovered: "Báo đã ổn" } as const;

function NumberField({ id, label, value, onChange, min, max, suffix, hint }: { id: string; label: string; value: number; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; min: number; max: number; suffix: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" min={min} max={max} value={value} onChange={onChange} className="h-10 w-28" />
        <span className="text-sm text-muted-foreground">{suffix}</span>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function AlertSettings({ initial, tokenSet, overview }: { initial: ZaloSettings; tokenSet: boolean; overview: AlertOverview }) {
  const { v, set, toggle, save, saving, off } = useZaloSettings(initial);
  const [testing, startTest] = useTransition();
  const chosen = new Set(v.alertUserIds);
  const noRecipient = v.alertUserIds.length === 0;

  function pick(userId: string, on: boolean) {
    set("alertUserIds", on ? [...v.alertUserIds, userId] : v.alertUserIds.filter((id) => id !== userId));
  }

  function test() {
    startTest(async () => {
      const r = await sendTestAlertAction();
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "Đã gửi tin thử.");
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={v.enabled} tokenSet={tokenSet} />

      <Card>
        <CardHeader>
          <CardTitle>Cảnh báo cho quản lý qua Zalo</CardTitle>
          <CardDescription>
            Khi có chuyện cần xử lý (hết token kie.ai, một Zalo cá nhân mất kết nối, kie.ai báo lỗi quá nhiều, máy chủ có vấn đề), hệ thống nhắn Zalo cho các quản lý được chọn bên dưới. Mỗi sự cố báo một lần, nhắc lại theo chu kỳ nếu chưa hết, và báo &quot;đã ổn&quot; khi hết.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <SwitchRow
            checked={v.alertEnabled}
            onChange={(c) => toggle("alertEnabled", c)}
            disabled={off}
            title="Bật cảnh báo"
            desc="Tắt thì máy chủ không đo gì và không nhắn ai. Mặc định tắt cho tới khi bạn chọn người nhận."
          />
          {v.alertEnabled && noRecipient && (
            <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              Cảnh báo đang bật nhưng chưa chọn người nhận, nên chưa nhắn được cho ai. Chọn người nhận bên dưới rồi bấm Lưu.
            </p>
          )}

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">Người nhận cảnh báo</legend>
            {overview.recipients.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có tài khoản web nào ghép nối Zalo. Ghép nối ở Kết nối &gt; Zalo &gt; Nhân viên và quyền (nhân viên gõ mã ghép nối cho bot), rồi quay lại đây.
              </p>
            ) : (
              overview.recipients.map((r) => (
                <label key={r.userId} className="flex items-start gap-3">
                  <Checkbox checked={chosen.has(r.userId)} onCheckedChange={(c) => pick(r.userId, c === true)} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {r.name} <span className="text-xs font-normal text-muted-foreground">{r.role === "ADMIN" ? "quản lý" : "nhân viên"}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Nhận qua: {r.channels.map((c) => (c.usable ? c.via : `${c.via} (${c.why})`)).join("; ")}
                      {r.channels.filter((c) => c.usable).length === 0 && " — hiện chưa có đường nào dùng được"}
                    </span>
                  </span>
                </label>
              ))
            )}
            <p className="text-xs text-muted-foreground">
              Mỗi người nhận một tin, qua bot trước; bot không gửi được thì mới thử Zalo cá nhân đang kết nối. Nhờ vậy khi chính một Zalo cá nhân mất kết nối, tin báo vẫn tới qua bot.
            </p>
          </fieldset>

          <NumberField
            id="alertRepeatHours"
            label="Nhắc lại khi chưa hết sự cố"
            value={v.alertRepeatHours}
            onChange={numberChange(set, "alertRepeatHours")}
            min={1}
            max={72}
            suffix="giờ một lần"
          />

          <div className="flex flex-wrap items-center gap-3">
            <SaveButton onClick={() => save(["alertUserIds", "alertRepeatHours"])} saving={saving}>
              Lưu người nhận
            </SaveButton>
            <Button type="button" variant="outline" className="h-10" onClick={test} disabled={testing || noRecipient}>
              {testing ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
              Gửi tin thử
            </Button>
            <span className="text-xs text-muted-foreground">Tin thử gửi cho người nhận ĐÃ LƯU, nên lưu trước khi thử.</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Khi nào báo</CardTitle>
          <CardDescription>Bật hoặc tắt từng loại cảnh báo và chỉnh ngưỡng. Công tắc lưu ngay khi gạt; các ô số lưu khi bấm nút ở cuối.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <SwitchRow
              checked={v.alertCredits}
              onChange={(c) => toggle("alertCredits", c)}
              disabled={off}
              title="Hạn mức AI: token kie.ai xuống thấp, Claude hết hạn mức"
              desc={
                overview.kieProvider
                  ? `Báo cả khi Claude (Anthropic) hết tiền, chạm trần chi tiêu hoặc sai khóa. Số dư kie.ai kiểm mỗi 10 phút (không tốn token). Số dư lúc mở trang: ${overview.balance === null ? "chưa đọc được" : `${fmtNum(overview.balance)} token`}.`
                  : "Máy chủ này đang dùng ảnh giả (IMAGE_PROVIDER không phải kie) nên không có số dư để kiểm tra."
              }
            />
            <NumberField id="alertCreditsBelow" label="Báo khi số dư thấp hơn" value={v.alertCreditsBelow} onChange={numberChange(set, "alertCreditsBelow")} min={0} max={100000000} suffix="token" />
          </div>

          <div className="flex flex-col gap-3">
            <SwitchRow
              checked={v.alertAccounts}
              onChange={(c) => toggle("alertAccounts", c)}
              disabled={off}
              title="Zalo cá nhân mất kết nối"
              desc="Báo khi một tài khoản Zalo cá nhân đang bật tự kết nối bị ngắt, bị đăng xuất hoặc kết nối mãi không xong. Tài khoản bạn chủ động ngắt ở trang quản trị thì không báo."
            />
            <NumberField
              id="alertAccountGraceMin"
              label="Chỉ báo nếu mất kết nối quá"
              value={v.alertAccountGraceMin}
              onChange={numberChange(set, "alertAccountGraceMin")}
              min={1}
              max={120}
              suffix="phút"
              hint="Kết nối thường tự nối lại trong vài giây nên cần chờ một chút để khỏi báo oan."
            />
          </div>

          <div className="flex flex-col gap-3">
            <SwitchRow
              checked={v.alertKie}
              onChange={(c) => toggle("alertKie", c)}
              disabled={off}
              title="kie.ai báo lỗi quá nhiều"
              desc="Đếm các ảnh tạo lỗi do phía kie.ai (hết token, khóa sai, giới hạn tốc độ, mất kết nối, kie.ai báo thất bại). Lỗi do logo hay dữ liệu của người dùng (nội dung bị từ chối, thiếu ảnh chất liệu...) không tính. Kiểm tra mỗi 5 phút."
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField id="alertKieErrors" label="Từ" value={v.alertKieErrors} onChange={numberChange(set, "alertKieErrors")} min={2} max={500} suffix="ảnh lỗi" />
              <NumberField id="alertKieWindowMin" label="Trong" value={v.alertKieWindowMin} onChange={numberChange(set, "alertKieWindowMin")} min={5} max={1440} suffix="phút gần nhất" />
              <NumberField id="alertKieRatePct" label="Và chiếm từ" value={v.alertKieRatePct} onChange={numberChange(set, "alertKieRatePct")} min={10} max={100} suffix="% số ảnh đã có kết quả" />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <SwitchRow
              checked={v.alertSystem}
              onChange={(c) => toggle("alertSystem", c)}
              disabled={off}
              title="Hệ thống hoặc máy chủ có vấn đề"
              desc="Báo khi: web không nối được cơ sở dữ liệu; kho ảnh không phản hồi; ổ đĩa còn dưới 2 GB (hoặc dưới 10% mà cũng dưới 10 GB); RAM còn dùng được dưới 250 MB; web khởi động lại 3 lần trong 10 phút; web vừa chạy lại sau khi ngừng hơn 5 phút."
            />
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              Lưu ý: nếu máy chủ sập hẳn thì chính nó không tự báo được. Để biết ngay lúc đó, đăng ký một dịch vụ giám sát bên ngoài (ví dụ UptimeRobot, Better Stack) gọi địa chỉ <code>/api/healthz</code> của web mỗi phút. Khi web chạy lại, hệ thống sẽ báo &quot;vừa chạy lại sau khi ngừng ... phút&quot;.
            </p>
          </div>

          <SaveButton onClick={() => save(["alertCreditsBelow", "alertAccountGraceMin", "alertKieErrors", "alertKieWindowMin", "alertKieRatePct"])} saving={saving}>
            Lưu ngưỡng cảnh báo
          </SaveButton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Đang có vấn đề và nhật ký</CardTitle>
          <CardDescription>Cập nhật theo từng lượt kiểm tra của máy chủ (mỗi phút); tải lại trang để xem mới nhất.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Đang có vấn đề</h3>
            {overview.active.length === 0 ? (
              <p className="text-sm text-muted-foreground">Hiện không có sự cố nào đang theo dõi.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {overview.active.map((a) => (
                  <li key={a.key} className="rounded-lg border p-3 text-sm">
                    <div className="font-medium">
                      {a.title} <span className="text-xs font-normal text-muted-foreground">· {ALERT_GROUP_LABEL[a.group]}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">{a.detail}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Từ {a.sinceText} ·{" "}
                      {a.alerted ? `đã báo quản lý${a.repeats > 0 ? `, nhắc lại ${a.repeats} lần` : ""}` : "chưa báo (đang chờ qua ngưỡng chờ, hoặc chưa gửi được cho ai)"}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Tin đã gửi gần đây</h3>
            {overview.log.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có tin cảnh báo nào.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {overview.log.map((e, i) => (
                  <li key={`${e.at}-${e.key}-${i}`} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-xs tabular-nums text-muted-foreground">{e.atText}</span>
                    <span className="font-medium">{ACTION_LABEL[e.action]}</span>
                    <span>{e.title}</span>
                    {!e.delivered && <span className="text-xs text-destructive">chưa gửi được cho ai</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
