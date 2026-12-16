import { parentPort, workerData } from "node:worker_threads";
import { solveCutNest, type SolveInput, type SolveOutput } from "./solve";

/**
 * Tệp chạy trong worker_threads của máy chủ: nhận bài toán qua workerData, giải, gửi kết quả về luồng chính.
 * Việc tính nặng nằm ở đây để không chặn luồng chính đang giữ Next, Zalo và MySQL.
 */
export type WorkerReply = { ok: true; out: SolveOutput } | { ok: false; error: string };

if (parentPort) {
  let reply: WorkerReply;
  try {
    reply = { ok: true, out: solveCutNest(workerData as SolveInput) };
  } catch (e) {
    reply = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  parentPort.postMessage(reply);
}
