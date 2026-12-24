"use client";

import { useState, useTransition } from "react";
import { KeyRoundIcon, Loader2Icon, PlugIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { checkAnthropicKeyAction, removeAnthropicKeyAction, saveAnthropicKeyAction, type AnthropicKeyResult } from "./actions";

type Busy = "save" | "check" | "remove" | null;

/**
 * Ô dán khóa Anthropic và các nút đi kèm (D201). Khóa chỉ đi một chiều từ ô này lên máy chủ; trang không bao giờ nhận lại khóa
 * đã lưu, nên muốn đổi thì dán khóa mới đè lên.
 */
export function AnthropicKeyForm({ hasWebKey, hasAnyKey, envSet }: { hasWebKey: boolean; hasAnyKey: boolean; envSet: boolean }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [, startTransition] = useTransition();

  function run(kind: Exclude<Busy, null>, action: () => Promise<AnthropicKeyResult>, done?: () => void) {
    setBusy(kind);
    startTransition(async () => {
      try {
        const r = await action();
        if (r.error) toast.error(r.error);
        else {
          toast.success(r.ok ?? "Xong.");
          done?.();
        }
      } catch {
        toast.error("Không gửi được yêu cầu lên máy chủ. Thử lại sau ít phút.");
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim() || busy) return;
        run(
          "save",
          () => saveAnthropicKeyAction(value),
          () => setValue(""),
        );
      }}
    >
      <div className="flex flex-col gap-1.5 sm:max-w-xl">
        <Label htmlFor="anthropicKey">{hasWebKey ? "Thay bằng khóa mới" : "Dán khóa Anthropic"}</Label>
        <PasswordInput
          id="anthropicKey"
          name="anthropic-api-key"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="sk-ant-..."
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={400}
          disabled={busy !== null}
        />
        <p className="text-xs text-muted-foreground">
          Bấm Lưu khóa thì hệ thống hỏi Anthropic trước (không tính tiền): khóa sai thì không lưu và khóa đang dùng giữ nguyên. Lưu xong dùng được ngay, không phải khởi động lại máy chủ.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy !== null || !value.trim()}>
          {busy === "save" ? <Loader2Icon className="animate-spin" /> : <KeyRoundIcon />}
          Lưu khóa
        </Button>
        <Button type="button" variant="outline" disabled={busy !== null || !hasAnyKey} onClick={() => run("check", checkAnthropicKeyAction)}>
          {busy === "check" ? <Loader2Icon className="animate-spin" /> : <PlugIcon />}
          Kiểm tra kết nối
        </Button>
        {hasWebKey && (
          <Button
            type="button"
            variant="ghost"
            className="text-red-600 hover:text-red-700"
            disabled={busy !== null}
            onClick={() => {
              const next = envSet ? "Hệ thống sẽ quay về dùng khóa trong file .env." : "Hệ thống sẽ không còn khóa Anthropic: các model claude-... và bước phân tích yêu cầu tạo ảnh ngừng chạy cho tới khi nhập khóa mới.";
              if (!window.confirm(`Gỡ khóa Anthropic đã nhập trên web? ${next}`)) return;
              run("remove", removeAnthropicKeyAction);
            }}
          >
            {busy === "remove" ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
            Gỡ khóa trên web
          </Button>
        )}
      </div>
    </form>
  );
}
