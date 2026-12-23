"use server";

import { requireAdmin } from "@/lib/auth/dal";
import { measureServer, type ServerSnapshot } from "@/lib/system/capacity";
import { readCapacityLog, recordCapacitySample } from "@/lib/system/capacity-log";
import type { CapacitySample } from "@/lib/system/capacity-plan";
import { scanState, startStorageScan, type ScanState } from "@/lib/system/storage-scan";

export type ServerView = { snapshot: ServerSnapshot; log: CapacitySample[] };

/** Đo lại máy chủ (nút "Đo lại" của thẻ Máy chủ, D198) và ghi luôn một mẫu vào sổ theo ngày. Chỉ đọc hệ điều hành và CSDL. */
export async function measureServerAction(): Promise<ServerView> {
  await requireAdmin();
  const [snapshot, log] = await Promise.all([measureServer(), recordCapacitySample().catch(() => readCapacityLog())]);
  return { snapshot, log };
}

/** Bắt đầu đo kho ảnh và các thư mục trên ổ đĩa (chạy nền, chỉ liệt kê file). */
export async function startStorageScanAction(): Promise<{ error?: string; state: ScanState }> {
  await requireAdmin();
  const started = startStorageScan();
  return { error: started ? undefined : "Một lượt đo khác đang chạy, chờ nó xong đã.", state: await scanState() };
}

/** Tiến độ và kết quả lượt đo kho ảnh gần nhất. */
export async function storageScanStatusAction(): Promise<ScanState> {
  await requireAdmin();
  return scanState();
}
