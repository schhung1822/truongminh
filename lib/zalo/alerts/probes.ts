import "server-only";
import { statfs } from "node:fs/promises";
import os from "node:os";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getKieCredits } from "@/lib/providers";
import { getStorage } from "@/lib/storage";
import type { Probe } from "./engine";
import { vendorTrouble } from "@/lib/ai/vendor";
import { evaluateAccounts, evaluateClaude, evaluateCredits, evaluateKieErrors, evaluateSystem, type AlertCheck, type AlertConfig, type SystemSample } from "./rules";

/**
 * Các phép đo thật cho cảnh báo (D187). Mỗi hàm trả về một Probe: null khi không đo được (giữ nguyên trạng thái cũ),
 * danh sách phép kiểm khi đo được. Logic quyết định nằm ở rules.ts.
 */

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 200);

/**
 * Hạn mức ở nhà cung cấp AI: token kie.ai (hỏi số dư không tốn token, nhưng là một lượt gọi mạng nên chỉ hỏi khi `withBalance`), và
 * tài khoản Claude có đang bị từ chối vì hết tiền, chạm trần chi tiêu hay sai khóa không (D207; đọc sổ trong bộ nhớ nên lượt nào
 * cũng xem được, và chỉ khi có việc đang dùng Claude). Chỉ có nghĩa khi đang gọi AI thật.
 */
export function creditsProbe(cfg: AlertConfig, opts: { withBalance: boolean; claudeInUse: boolean }): Probe {
  return async () => {
    if (getEnv().IMAGE_PROVIDER !== "kie") return { checks: [], complete: true };
    const checks: AlertCheck[] = [];
    const balance = opts.withBalance ? await getKieCredits({ fresh: true }) : null;
    if (balance !== null) checks.push(evaluateCredits(balance, cfg));
    if (opts.claudeInUse) checks.push(evaluateClaude(vendorTrouble("anthropic"), cfg));
    if (checks.length === 0 && balance === null) return null;
    // đủ danh sách chỉ khi đã hỏi được số dư: lượt không hỏi (hoặc hỏi hỏng) thì giữ nguyên trạng thái của phép kiểm số dư
    return { checks, complete: balance !== null };
  };
}

/** Các Zalo cá nhân đang bật "tự kết nối" (tài khoản bị ngắt chủ động từ trang quản trị đã tắt cờ này nên không bị báo). */
export function accountsProbe(cfg: AlertConfig): Probe {
  return async () => {
    const rows = await db.zaloAccount.findMany({
      where: { autoConnect: true, credentials: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, status: true, lastError: true },
    });
    return { checks: evaluateAccounts(rows, cfg), complete: true };
  };
}

/** Ảnh tạo lỗi do kie.ai trong khoảng theo dõi so với số ảnh đã có kết quả trong cùng khoảng. */
export function kieProbe(cfg: AlertConfig, now: number): Probe {
  return async () => {
    if (getEnv().IMAGE_PROVIDER !== "kie") return { checks: [], complete: true };
    const since = new Date(now - cfg.alertKieWindowMin * 60_000);
    const [ok, failed] = await Promise.all([
      db.generatedImage.count({ where: { status: "SUCCESS", updatedAt: { gte: since } } }),
      db.generatedImage.findMany({ where: { status: "FAILED", updatedAt: { gte: since } }, select: { errorMessage: true }, take: 1000 }),
    ]);
    return { checks: [evaluateKieErrors({ ok, failedMessages: failed.map((f) => f.errorMessage) }, cfg)], complete: true };
  };
}

/** Khóa thử kho ảnh: chỉ HỎI có file này không (không ghi, không xóa), kho trả "không có" hay "có" đều nghĩa là kho còn trả lời. */
const STORAGE_PING_KEY = "healthcheck/ping.txt";

export type SystemProbeInput = {
  now: number;
  fmt: (ms: number) => string;
  /** đo cả kho ảnh ở lượt này (kho ảnh ở xa nên không hỏi mỗi phút) */
  checkStorage: boolean;
  boots: number[];
  restart: { downAt: number; upAt: number } | null;
};

export function systemProbe(input: SystemProbeInput): Probe {
  return async () => {
    const sample: SystemSample = { boots: input.boots, restart: input.restart };
    try {
      await db.$queryRaw`SELECT 1`;
      sample.db = { ok: true };
    } catch (e) {
      sample.db = { ok: false, error: errText(e) };
    }
    try {
      const s = await statfs(process.cwd());
      sample.disk = { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
    } catch {
      // hệ điều hành không cho hỏi dung lượng: bỏ qua mục này
    }
    sample.mem = { availBytes: os.freemem(), totalBytes: os.totalmem(), rssBytes: process.memoryUsage().rss };
    if (input.checkStorage) {
      try {
        await getStorage().exists(STORAGE_PING_KEY);
        sample.storage = { ok: true };
      } catch (e) {
        sample.storage = { ok: false, error: errText(e) };
      }
    }
    // complete=false: lượt không đo kho ảnh thì giữ nguyên trạng thái của phép kiểm đó
    return { checks: evaluateSystem(sample, input.now, input.fmt), complete: false };
  };
}
