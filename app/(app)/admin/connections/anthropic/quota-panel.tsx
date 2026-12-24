"use client";

import { useState, useTransition } from "react";
import { GaugeIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { QuotaIssue, RateWindow } from "@/lib/ai/anthropic-quota";
import { cn } from "@/lib/utils";
import { StatusPill, type Tone } from "../status";
import { checkAnthropicQuotaAction, type QuotaRow } from "./actions";

const ISSUE: Record<QuotaIssue, { label: string; tone: Tone; advice: string }> = {
  credit: { label: "Hết tiền", tone: "error", advice: "Nạp thêm tiền ở trang Billing của Anthropic rồi bấm kiểm lại." },
  spend_cap: { label: "Chạm trần chi tiêu tháng", tone: "error", advice: "Nâng trần chi tiêu ở trang Limits của Anthropic, hoặc chờ sang kỳ mới." },
  key: { label: "Khóa không dùng được", tone: "error", advice: "Khóa sai, đã bị thu hồi hoặc không có quyền dùng model này. Đổi khóa ở Kết nối > Claude (Anthropic)." },
  model: { label: "Sai tên model", tone: "error", advice: "Anthropic không có model tên này. Sửa tên ở Trợ lý AI." },
  rate: { label: "Đang vượt giới hạn mỗi phút", tone: "warn", advice: "Tài khoản vẫn dùng được, chỉ đang gọi dồn. Chờ một phút rồi kiểm lại." },
  other: { label: "Chưa kiểm được", tone: "warn", advice: "Anthropic đang quá tải hoặc mất kết nối. Thử lại sau ít phút." },
};

/** Số gọn cho người đọc: 2.000.000 thành "2 triệu", 50.000 thành "50 nghìn". */
function short(n: number): string {
  const f = (v: number) => v.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
  if (n >= 1_000_000) return `${f(n / 1_000_000)} triệu`;
  if (n >= 10_000) return `${f(n / 1_000)} nghìn`;
  return f(n);
}

function Meter({ label, w }: { label: string; w: RateWindow }) {
  if (w.limit === null && w.remaining === null) return null;
  const pct = w.limit && w.remaining !== null ? Math.max(0, Math.min(100, (w.remaining / w.limit) * 100)) : null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {w.remaining !== null ? `còn ${short(w.remaining)}` : ""}
          {w.limit !== null ? ` / ${short(w.limit)}` : ""}
        </span>
      </div>
      {pct !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="presentation">
          <div className={cn("h-full rounded-full", pct < 15 ? "bg-red-500" : pct < 40 ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * Nút "Kiểm tra hạn mức" của Claude và kết quả cho từng model đang dùng (D207). Dùng ở Kết nối > Claude (Anthropic) và ở thẻ Bộ
 * não AI của Trợ lý AI. Mỗi lần bấm gửi một câu rất ngắn tới từng model (tốn vài token).
 */
export function QuotaPanel({ disabled, className }: { disabled?: boolean; className?: string }) {
  const [rows, setRows] = useState<QuotaRow[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function check() {
    start(async () => {
      try {
        const r = await checkAnthropicQuotaAction();
        if (r.error) {
          toast.error(r.error);
          return;
        }
        setRows(r.rows ?? []);
        setAt(r.checkedAt ? new Date(r.checkedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : null);
      } catch {
        toast.error("Không gửi được yêu cầu lên máy chủ. Thử lại sau ít phút.");
      }
    });
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-10" onClick={check} disabled={busy || disabled}>
          {busy ? <Loader2Icon className="animate-spin" /> : <GaugeIcon />}
          Kiểm tra hạn mức Claude
        </Button>
        {at && !busy && <span className="text-xs text-muted-foreground">Kiểm lúc {at}</span>}
      </div>
      {rows && (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const issue = r.ok ? null : ISSUE[r.issue];
            return (
              <li key={r.model} className="flex flex-col gap-2.5 rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono text-xs">{r.model}</span>
                  <StatusPill tone={issue ? issue.tone : "ok"}>{issue ? issue.label : "Dùng được"}</StatusPill>
                  <span className="text-xs text-muted-foreground">{r.use}</span>
                </div>
                {issue && !r.ok && (
                  <p className="text-xs">
                    {issue.advice} <span className="text-muted-foreground">Chi tiết: {r.error}</span>
                  </p>
                )}
                {r.limits && (
                  <div className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
                    <Meter label="Lượt gọi mỗi phút" w={r.limits.requests} />
                    <Meter label="Token vào mỗi phút" w={r.limits.inputTokens} />
                    <Meter label="Token ra mỗi phút" w={r.limits.outputTokens} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
