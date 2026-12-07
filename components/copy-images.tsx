"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Nguồn ảnh để copy: luôn đi qua máy chủ của mình (cùng địa chỉ trang web). Ảnh trên R2 nằm ở tên miền khác,
 * nên vẽ lên canvas để đổi sang PNG sẽ bị trình duyệt chặn nếu bucket chưa bật CORS. Đường này còn trả JPEG chuẩn.
 */
export const copySourceUrl = (imageId: string) => `/api/images/${imageId}/download`;

/** Ảnh của hệ thống -> PNG (clipboard của trình duyệt chỉ nhận PNG). */
async function toPngBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ảnh (${res.status})`);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Không đổi được ảnh sang PNG."))), "image/png"));
}

/** Đưa MỘT ảnh vào clipboard. Truyền Promise vào ClipboardItem để vẫn tính là thao tác của người dùng (Safari yêu cầu). */
export async function copyImageToClipboard(url: string): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("Trình duyệt hoặc địa chỉ này không cho copy ảnh (cần mở bằng https hoặc localhost). Dùng nút tải ZIP thay thế.");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": toPngBlob(url) })]);
}

/** Nút copy MỘT ảnh, chỉ có biểu tượng (cho gọn): bấm là ảnh vào clipboard, dán vào Zalo bằng Ctrl+V. */
export function CopyImageIconButton({ url, label }: { url: string; label: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");

  async function copy() {
    if (state === "busy") return;
    setState("busy");
    try {
      await copyImageToClipboard(url);
      toast.success(`Đã copy ${label}. Dán vào Zalo bằng Ctrl+V.`);
      setState("done");
      setTimeout(() => setState("idle"), 2000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không copy được ảnh.");
      setState("idle");
    }
  }

  return (
    <Button type="button" variant="outline" size="icon" className="size-8" onClick={copy} disabled={state === "busy"} title="Copy ảnh để dán Zalo" aria-label={`Copy ${label}`}>
      {state === "busy" ? <Loader2Icon className="animate-spin" /> : state === "done" ? <CheckIcon className="text-emerald-600" /> : <CopyIcon />}
    </Button>
  );
}
