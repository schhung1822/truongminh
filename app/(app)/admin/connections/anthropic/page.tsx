import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isAnthropicModel } from "@/lib/ai/anthropic-chat";
import { resolveAnthropicKey } from "@/lib/ai/anthropic-key";
import { publicKeyInfo } from "@/lib/ai/anthropic-key-core";
import { readAnthropicUsage } from "@/lib/ai/anthropic-usage";
import type { UsageTotal } from "@/lib/ai/anthropic-usage-core";
import { vendorTrouble } from "@/lib/ai/vendor";
import { requireAdmin } from "@/lib/auth/dal";
import { getEnv } from "@/lib/env";
import { cn } from "@/lib/utils";
import { countChatGroups } from "@/lib/zalo/agent/converse/usage";
import { getZaloSettings } from "@/lib/zalo/settings";
import { PlatformIcon } from "../platform-icon";
import { InfoRow, StatusPill, type Tone } from "../status";
import { AnthropicKeyForm } from "./anthropic-key-form";
import { QuotaPanel } from "./quota-panel";

export const metadata: Metadata = { title: "Kết nối: Claude (Anthropic)" };

const SETTINGS_HREF = "/admin/connections/zalo/settings?muc=tro-ly";

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{children}</code>;
}

function fmtTime(iso: string | null, timeZone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone }).format(d);
}

const usd = (n: number) => `$${n.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n: number) => n.toLocaleString("vi-VN");

/** Một ô số liệu mức dùng: tiền ước tính là số chính, số lượt và token ở dòng dưới. */
function UsageTile({ label, t }: { label: string; t: UsageTotal }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">
        {usd(t.usd)}
        {t.unpriced && <span className="text-sm font-normal text-muted-foreground"> +</span>}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {count(t.calls)} lượt · {count(t.inputTokens)} token vào · {count(t.outputTokens)} token ra
      </span>
    </div>
  );
}

/** Một dòng "việc này đang dùng model nào": model của Claude thì đi qua khóa ở trang này, model khác đi kie.ai. */
function ModelUse({ model, empty }: { model: string; empty?: string }) {
  if (!model) return <span className="text-muted-foreground">{empty ?? "Chưa đặt"}</span>;
  return (
    <>
      <span className="font-mono text-xs">{model}</span> · {isAnthropicModel(model) ? <b>gọi Anthropic bằng khóa này</b> : <span className="text-muted-foreground">đi qua kie.ai, không dùng khóa này</span>}
    </>
  );
}

/**
 * Hệ thống > Kết nối > Claude (Anthropic) (D201): nơi quản trị viên nhập và đổi khóa API của Anthropic. Trang chỉ nhận về thông
 * tin NHẬN RA khóa (nguồn, 4 ký tự cuối, lúc lưu), không bao giờ nhận chính khóa.
 */
export default async function AnthropicConnectionPage() {
  await requireAdmin();
  const env = getEnv();
  const live = env.IMAGE_PROVIDER === "kie";
  const [state, zalo, usage, chatGroups] = await Promise.all([resolveAnthropicKey(), getZaloSettings(), readAnthropicUsage(), countChatGroups()]);
  // tài khoản vừa báo hết tiền, chạm trần chi tiêu hoặc sai khóa và từ đó chưa gọi được lần nào (D207)
  const trouble = vendorTrouble("anthropic");
  const troubleSince = trouble ? fmtTime(new Date(trouble.since).toISOString(), env.APP_TIMEZONE) : null;
  const key = publicKeyInfo(state); // chỉ phần đưa được ra giao diện
  const savedAt = fmtTime(key.savedAt, env.APP_TIMEZONE);
  const hasWebKey = key.source === "web" || key.broken;

  const pill: { tone: Tone; text: string } = !key.source
    ? key.broken
      ? { tone: "error", text: "Khóa đã lưu không đọc được" }
      : { tone: "off", text: "Chưa có khóa" }
    : !live
      ? { tone: "off", text: "Có khóa, đang dùng AI giả" }
      : key.broken
        ? { tone: "warn", text: "Đang dùng tạm khóa trong .env" }
        : { tone: "ok", text: "Đã có khóa" };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <PlatformIcon platform="anthropic" className="size-6" />
            Claude (Anthropic)
            <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
          </CardTitle>
          <CardDescription>
            Khóa API để hệ thống gọi thẳng các model Claude của Anthropic: bước phân tích yêu cầu tạo ảnh và chế độ trò chuyện trong nhóm của Zalo cá nhân, và trợ lý chat khi chọn model có tên bắt đầu bằng &quot;claude-&quot;. Tiền tính ở tài khoản
            Anthropic, tách khỏi kie.ai. Nhập hoặc đổi khóa ngay tại đây.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {key.broken && (
            <p className="rounded-lg border border-dashed border-red-400 bg-red-50 p-3 text-sm text-red-900">
              Khóa đã lưu trên web không giải mã được, thường do khóa mã hóa của máy chủ đã đổi (biến <Code>ZALO_ACCOUNT_KEY</Code> hoặc file <Code>.secret-key</Code> trong thư mục lưu trữ).{" "}
              {key.source === "env" ? "Hệ thống đang dùng tạm khóa trong file .env." : "Hệ thống hiện không có khóa nào dùng được."} Dán lại khóa Anthropic vào ô bên dưới rồi bấm Lưu khóa.
            </p>
          )}
          <dl>
            <InfoRow label="Khóa đang dùng">
              {key.source === "web" ? (
                <>
                  <b>Khóa nhập trên web</b>, kết thúc bằng <span className="font-mono">{key.hint}</span>
                  {savedAt ? ` · lưu lúc ${savedAt}` : ""}
                  {key.savedBy ? ` bởi ${key.savedBy}` : ""}
                </>
              ) : key.source === "env" ? (
                <>
                  <b>Khóa trong file .env của máy chủ</b>, kết thúc bằng <span className="font-mono">{key.hint}</span>. Nhập một khóa ở ô bên dưới thì khóa nhập trên web được dùng thay.
                </>
              ) : (
                "Chưa có. Các model claude-... và bước phân tích yêu cầu tạo ảnh chưa chạy được."
              )}
            </InfoRow>
            {key.source === "web" && (
              <InfoRow label="Khóa trong file .env">
                {key.envSet ? "Có, đang để dự phòng: chỉ được dùng khi gỡ khóa nhập trên web." : "Không có. Gỡ khóa nhập trên web thì hệ thống không còn khóa Anthropic."}
              </InfoRow>
            )}
            <InfoRow label="Chế độ">
              {live ? (
                <b>Gọi Anthropic thật (tính tiền theo lượt dùng)</b>
              ) : (
                <>
                  <b>AI giả (mock)</b>: máy chủ này đặt <Code>IMAGE_PROVIDER=&quot;mock&quot;</Code> nên mọi lượt chat dùng bản giả, không gọi Anthropic. Khóa vẫn lưu và kiểm tra được.
                </>
              )}
            </InfoRow>
            <InfoRow label="Cách cất khóa">Khóa được mã hóa trước khi ghi vào cơ sở dữ liệu (cùng cách với token bot Zalo). Trang này chỉ hiện 4 ký tự cuối, không ai xem lại được nguyên khóa.</InfoRow>
          </dl>

          <AnthropicKeyForm hasWebKey={hasWebKey} hasAnyKey={!!key.source} envSet={key.envSet} />

          <div className="flex flex-wrap items-center gap-2">
            <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer noopener" className={cn(buttonVariants({ variant: "ghost" }))}>
              Tạo và thu hồi khóa ở trang của Anthropic <ExternalLinkIcon />
            </a>
          </div>
        </CardContent>
      </Card>

      <Card id="han-muc" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Hạn mức và mức dùng</CardTitle>
          <CardDescription>Anthropic không cho xem số dư bằng khóa API. Ở đây kiểm được tài khoản còn gọi được không, và xem số tiền hệ thống này đã dùng (ước tính).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {trouble && (
            <p className="rounded-lg border border-dashed border-red-400 bg-red-50 p-3 text-sm text-red-900">
              <b>Claude đang ngưng nhận{troubleSince ? ` từ ${troubleSince}` : ""}.</b> {trouble.error} Trong lúc này bot dùng bộ não dự phòng (nếu đã đặt ở nhà cung cấp khác) và bỏ qua bước phân tích ảnh. Xử lý xong thì bấm Kiểm tra
              hạn mức để bot dùng lại Claude ngay.
            </p>
          )}
          <QuotaPanel disabled={!key.source} />
          {usage ? (
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <UsageTile label="Hôm nay" t={usage.today} />
                <UsageTile label="7 ngày qua" t={usage.last7} />
                <UsageTile label="Tháng này" t={usage.month} />
              </div>
              {usage.byModel.length > 0 && (
                <dl>
                  {usage.byModel.map((m) => (
                    <InfoRow key={m.model} label={m.model}>
                      <b>{m.unpriced ? "chưa có bảng giá" : usd(m.usd)}</b> tháng này · {count(m.calls)} lượt · {count(m.inputTokens)} token vào · {count(m.outputTokens)} token ra
                    </InfoRow>
                  ))}
                </dl>
              )}
              <p className="text-xs text-muted-foreground">
                Tiền là ước tính theo bảng giá niêm yết, chỉ gồm các lượt gọi từ hệ thống này kể từ khi có mục này{usage.month.unpriced ? "; dấu + nghĩa là có model chưa có trong bảng giá nên chưa cộng" : ""}. Số dư và số tiền đúng
                xem ở trang của Anthropic.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Chưa đọc được sổ mức dùng.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <a href="https://platform.claude.com/settings/billing" target="_blank" rel="noreferrer noopener" className={cn(buttonVariants({ variant: "ghost" }))}>
              Xem số dư và nạp tiền <ExternalLinkIcon />
            </a>
            <a href="https://platform.claude.com/settings/limits" target="_blank" rel="noreferrer noopener" className={cn(buttonVariants({ variant: "ghost" }))}>
              Trần chi tiêu và giới hạn <ExternalLinkIcon />
            </a>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Đang dùng kết nối này cho</CardTitle>
          <CardDescription>
            Chọn model và bấm Thử ở{" "}
            <Link href={SETTINGS_HREF} className="underline underline-offset-4">
              Kết nối &gt; Zalo &gt; Cài đặt chung &gt; Trợ lý AI
            </Link>
            . Nút Kiểm tra kết nối ở trên chỉ hỏi Anthropic khóa có thật không (không tính tiền); Kiểm tra hạn mức và nút Thử gửi một câu thật nên biết được cả tài khoản còn tiền hay không.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl>
            <InfoRow label="Phân tích yêu cầu tạo ảnh">
              {zalo.requestAnalysis ? (
                <ModelUse model={zalo.analysisModel} />
              ) : (
                <span className="text-muted-foreground">Đang tắt (model đã đặt: {zalo.analysisModel})</span>
              )}
            </InfoRow>
            <InfoRow label="Trò chuyện trong nhóm">
              {chatGroups > 0 ? (
                <>
                  <ModelUse model={zalo.analysisModel} /> · {chatGroups} nhóm
                </>
              ) : (
                <span className="text-muted-foreground">Chưa bật ở nhóm nào</span>
              )}
            </InfoRow>
            <InfoRow label="Bộ não chính">
              <ModelUse model={zalo.chatModel} />
            </InfoRow>
            <InfoRow label="Bộ não dự phòng">
              <ModelUse model={zalo.chatFallbackModel} empty="Chưa đặt" />
            </InfoRow>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Đổi khóa thế nào cho an toàn</CardTitle>
          <CardDescription>Khóa này tiêu tiền của tài khoản Anthropic, nên giữ như mật khẩu.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Tạo khóa mới ở trang quản lý của Anthropic, sao chép ngay (Anthropic chỉ hiện nguyên khóa một lần).</li>
            <li>Dán vào ô ở trên rồi bấm Lưu khóa. Hệ thống kiểm tra với Anthropic rồi mới lưu, và dùng khóa mới ngay.</li>
            <li>Sang Trợ lý AI bấm Thử để chắc model trả lời được.</li>
            <li>Thu hồi khóa cũ ở trang của Anthropic. Mỗi lần lưu hay gỡ khóa đều được ghi vào Nhật ký hoạt động.</li>
          </ol>
          <p className="mt-3 text-muted-foreground">
            Dòng <Code>ANTHROPIC_API_KEY</Code> trong file .env vẫn được nhận như trước, nhưng chỉ dùng khi trên web chưa nhập khóa. Mức suy nghĩ của model vẫn đặt trong .env, ở dòng <Code>ANTHROPIC_CHAT_EFFORT</Code>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
