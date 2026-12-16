import type { WebJob, WebReply } from "@/lib/nesting/cut/worker-web";

/**
 * Tạo Web Worker xếp hình và giao một bài toán. Bộ xếp chạy đồng bộ trong worker nên không gửi lệnh dừng được:
 * muốn dừng hoặc đổi bài toán thì gọi stop() (terminate) rồi tạo worker mới. Sau stop() không còn tin nào được chuyển tiếp.
 * Dòng `new Worker(new URL(...))` phải viết nguyên dạng này để Turbopack đóng gói riêng file worker.
 */
export type NestWorker = { stop(): void };

export function startNestWorker(job: WebJob, onReply: (m: WebReply) => void, onCrash: () => void): NestWorker {
  const worker = new Worker(new URL("../../../../lib/nesting/cut/worker-web.ts", import.meta.url), { type: "module" });
  let alive = true;
  worker.onmessage = (e: MessageEvent<WebReply>) => {
    if (alive) onReply(e.data);
  };
  worker.onerror = () => {
    if (alive) onCrash();
  };
  // ảnh chỉ chuyển quyền sở hữu, không sao chép
  worker.postMessage(
    job,
    job.logos.flatMap((l) => ("rgba" in l ? [l.rgba.buffer] : [])),
  );
  return {
    stop() {
      alive = false;
      worker.terminate();
    },
  };
}
