import "server-only";

/**
 * Mỗi nhóm chỉ có MỘT việc đang đọc hay viết trí nhớ tại một lúc: lượt chạy nền và các nút bấm trên web, ghi nhớ (memory-run.ts) và viết
 * chân dung (insight-run.ts). Trong một tiến trình là đủ: máy chủ chạy một tiến trình (giống các việc nền khác của Zalo).
 */
const g = globalThis as unknown as { __zaloMemoryReading?: Set<string> };
const holding = () => (g.__zaloMemoryReading ??= new Set());

export async function holdGroup<T>(contactId: string, run: () => Promise<T>): Promise<T | "busy"> {
  if (holding().has(contactId)) return "busy";
  holding().add(contactId);
  try {
    return await run();
  } finally {
    holding().delete(contactId);
  }
}
