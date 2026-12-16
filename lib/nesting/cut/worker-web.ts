import { runWebJob, type WebJob, type WebReply } from "./web-job";

/** Điểm vào của Web Worker "Xếp hình decal": nhận một WebJob, trả các WebReply. Logic và kiểu dữ liệu nằm ở web-job.ts. */
export type { WebCutline, WebJob, WebJobLogo, WebReply } from "./web-job";

const ctx = self as unknown as { onmessage: ((e: { data: WebJob }) => void) | null; postMessage(m: WebReply): void };

ctx.onmessage = (e) => runWebJob(e.data, (m) => ctx.postMessage(m));
