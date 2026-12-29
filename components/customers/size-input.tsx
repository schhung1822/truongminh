"use client";

import { RulerIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Ô "Logo rộng ... cm" (D225), không bắt buộc. Có số thì ảnh được ghép từ ảnh các tấm decal thật, logo đúng cỡ đó, không gọi AI vẽ và
 * không tốn lượt; để trống thì tạo ảnh như trước nay.
 */
export function SizeInput({ value, onChange, bad, disabled, className }: { value: string; onChange: (v: string) => void; /** đã gõ mà không đọc được */ bad: boolean; disabled?: boolean; className?: string }) {
  return (
    <div className={cn("flex w-fit flex-wrap items-center gap-x-2 gap-y-1 text-sm", className)}>
      <label className="flex items-center gap-2 font-medium" title="Hệ thống tính chiều còn lại theo hình logo rồi đặt logo đúng cỡ lên ảnh từng tấm decal, để thấy đúng phần caro, dải màu hay họa tiết sẽ cắt.">
        <RulerIcon className="size-4" />
        Logo rộng
        <Input value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" maxLength={8} placeholder="3" disabled={disabled} aria-invalid={bad} className="h-8 w-16 text-center" />
        cm
      </label>
      <span className={cn("text-xs", bad ? "text-destructive" : "text-muted-foreground")}>
        {bad ? "Nhập số cm, ví dụ 3 hoặc 3,5" : "không bắt buộc; nhập thì ghép đúng cỡ từ ảnh decal thật, không tốn lượt"}
      </span>
    </div>
  );
}
