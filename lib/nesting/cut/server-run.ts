import { Worker } from "node:worker_threads";
import { createLimiter, type Limiter } from "@/lib/jobs/async";
import type { SolveInput, SolveOutput } from "./solve";
import type { WorkerReply } from "./worker-node";

/**
 * Chạy bộ xếp hình theo viền thật trong một worker_threads riêng, tối đa MỘT việc cùng lúc cho cả tiến trình.
 * VPS chỉ có 4 nhân và 4 GB dùng chung với Next, MySQL và Zalo; việc nặng phải nằm ngoài luồng chính và xếp hàng.
 */

const g = globalThis as typeof globalThis & { __truongminhCutLimiter?: Limiter };
const limiter = (g.__truongminhCutLimiter ??= createLimiter(1));

/** Giới hạn cứng cho một lần chạy: ngân sách tính toán cộng thời gian dựng lưới và kiểm tra lại. */
const HARD_LIMIT_EXTRA_MS = 15_000;

export class CutSolveError extends Error {}

function runOnce(input: SolveInput): Promise<SolveOutput> {
  return new Promise<SolveOutput>((resolve, reject) => {
    const worker = new Worker(new URL("./worker-node.ts", import.meta.url), { workerData: input });
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new CutSolveError("Xếp hình quá thời gian cho phép."))), input.budgetMs + HARD_LIMIT_EXTRA_MS);
    worker.once("message", (m: WorkerReply) => finish(() => (m.ok ? resolve(m.out) : reject(new CutSolveError(m.error)))));
    worker.once("error", (e) => finish(() => reject(new CutSolveError(e.message))));
    worker.once("exit", (code) => finish(() => reject(new CutSolveError(`Tiến trình xếp hình dừng bất ngờ (mã ${code}).`))));
  });
}

/** Hàng đợi dài quá số này thì từ chối ngay, để một người bấm liên tục không làm kẹt máy chủ. */
const MAX_QUEUE = 8;
let queued = 0;

/** Xếp hàng rồi chạy. Mỗi lần chạy tốn tối đa khoảng 100 MB và `budgetMs` + vài trăm ms. */
export function solveInWorker(input: SolveInput): Promise<SolveOutput> {
  if (queued >= MAX_QUEUE) return Promise.reject(new CutSolveError("Hệ thống đang bận xếp hình, thử lại sau ít giây."));
  queued++;
  return limiter(() => runOnce(input)).finally(() => {
    queued--;
  });
}
