import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getStorageWalker } from "@/lib/storage";
import { topFolder, type SizeGroup } from "./capacity-plan";

/**
 * Đo dung lượng KHO ẢNH và các THƯ MỤC trên ổ đĩa của máy chủ (D198). Phải duyệt từng file (kho R2 trả mỗi lượt 1000 file; thư mục
 * node_modules có cả trăm nghìn file) nên mất từ vài giây tới vài phút: chạy nền trong tiến trình máy chủ, trang hỏi tiến độ vài giây
 * một lần. Chỉ liệt kê và cộng kích thước, không tải nội dung, không ghi, không xóa. Kết quả lượt gần nhất lưu trong bảng settings (khóa
 * "system.storageScan") để lần mở trang sau, hoặc sau khi web khởi động lại, vẫn thấy số cũ kèm thời điểm đo.
 */

export type ScanResult = {
  finishedAt: number;
  durationMs: number;
  storage: { driver: "local" | "r2"; files: number; bytes: number; groups: SizeGroup[]; complete: boolean; error: string | null };
  /** các thư mục con của thư mục web và nhật ký PM2; null khi không đọc được */
  folders: { root: string; groups: SizeGroup[]; complete: boolean } | null;
};

export type ScanState = {
  running: boolean;
  startedAt: number | null;
  /** đang đo phần nào, đã đếm bao nhiêu file (để trang hiện tiến độ) */
  phase: "storage" | "folders" | null;
  files: number;
  error: string | null;
  last: ScanResult | null;
};

const KEY = "system.storageScan";
/** Quá ngần này thì dừng và báo số đã đếm được (đánh dấu là chưa đủ). */
const SCAN_MAX_MS = 10 * 60_000;

const groupSchema = z.object({ name: z.string(), files: z.number(), bytes: z.number() });
const resultSchema = z.object({
  finishedAt: z.number(),
  durationMs: z.number(),
  storage: z.object({ driver: z.enum(["local", "r2"]), files: z.number(), bytes: z.number(), groups: z.array(groupSchema), complete: z.boolean(), error: z.string().nullable() }),
  folders: z.object({ root: z.string(), groups: z.array(groupSchema), complete: z.boolean() }).nullable(),
});

const g = globalThis as unknown as { __storageScan?: ScanState & { loaded: boolean } };
const state = () => (g.__storageScan ??= { running: false, startedAt: null, phase: null, files: 0, error: null, last: null, loaded: false });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 300);

/** Trạng thái lượt đo đang / vừa chạy; lần đầu sau khi web khởi động thì đọc kết quả cũ từ CSDL. */
export async function scanState(): Promise<ScanState> {
  const s = state();
  if (!s.loaded && !s.running) {
    s.loaded = true;
    try {
      const row = await db.setting.findUnique({ where: { key: KEY } });
      const parsed = row ? resultSchema.safeParse(row.value) : null;
      if (parsed?.success && !s.last) s.last = parsed.data;
    } catch {
      // CSDL chưa đọc được: coi như chưa đo lần nào
    }
  }
  return { running: s.running, startedAt: s.startedAt, phase: s.phase, files: s.files, error: s.error, last: s.last };
}

class Tally {
  private readonly map = new Map<string, SizeGroup>();
  files = 0;
  bytes = 0;
  add(name: string, size: number) {
    const row = this.map.get(name) ?? { name, files: 0, bytes: 0 };
    row.files++;
    row.bytes += size;
    this.map.set(name, row);
    this.files++;
    this.bytes += size;
  }
  groups(): SizeGroup[] {
    return [...this.map.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  }
}

/** Dung lượng thật một file chiếm trên ổ đĩa (theo số khối đã cấp); hệ không cho biết số khối thì dùng kích thước file. */
const diskSize = (stat: { size: number; blocks?: number }) => (stat.blocks ? stat.blocks * 512 : stat.size);

/** Cộng dung lượng mọi file dưới `dir` (không đi theo liên kết), gọi `visit` cho từng file. Trả false nếu bị dừng giữa chừng. */
export async function walkDir(dir: string, visit: (size: number) => void, shouldStop: () => boolean): Promise<boolean> {
  const pending = [dir];
  while (pending.length > 0) {
    if (shouldStop()) return false;
    const current = pending.pop()!;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue; // thư mục không đọc được (thiếu quyền, vừa bị xóa): bỏ qua
    }
    const files: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) pending.push(path.join(current, entry.name));
      else if (entry.isFile()) files.push(path.join(current, entry.name));
    }
    // hỏi kích thước theo từng đợt nhỏ để không chiếm hết luồng đọc đĩa của tiến trình web
    for (let i = 0; i < files.length; i += 32) {
      const stats = await Promise.all(files.slice(i, i + 32).map((f) => fs.lstat(f).catch(() => null)));
      for (const stat of stats) if (stat) visit(diskSize(stat));
    }
  }
  return true;
}

async function scanFolders(shouldStop: () => boolean, onFile: () => void): Promise<ScanResult["folders"]> {
  const root = process.cwd();
  const tally = new Tally();
  let complete = true;
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const done = await walkDir(full, (size) => (tally.add(entry.name, size), onFile()), shouldStop);
      if (!done) complete = false;
    } else if (entry.isFile()) {
      const stat = await fs.lstat(full).catch(() => null);
      if (stat) tally.add("(file ở thư mục gốc)", diskSize(stat));
    }
    if (shouldStop()) {
      complete = false;
      break;
    }
  }
  // nhật ký PM2 nằm ngoài thư mục web và hay phình to nhất
  const pm2Logs = path.join(os.homedir(), ".pm2", "logs");
  if (complete && (await fs.stat(pm2Logs).catch(() => null))?.isDirectory()) {
    const done = await walkDir(pm2Logs, (size) => (tally.add("Nhật ký PM2 (~/.pm2/logs)", size), onFile()), shouldStop);
    if (!done) complete = false;
  }
  return { root, groups: tally.groups(), complete };
}

async function runScan(s: ReturnType<typeof state>): Promise<ScanResult> {
  const started = Date.now();
  const shouldStop = () => Date.now() - started > SCAN_MAX_MS;
  const driver = getEnv().STORAGE_DRIVER;

  s.phase = "storage";
  const tally = new Tally();
  let complete = false;
  let error: string | null = null;
  try {
    complete = await getStorageWalker().each((key, size) => {
      tally.add(topFolder(key), size);
      s.files++;
    }, shouldStop);
  } catch (e) {
    error = errText(e);
  }

  s.phase = "folders";
  const folders = await scanFolders(shouldStop, () => void s.files++);

  return {
    finishedAt: Date.now(),
    durationMs: Date.now() - started,
    storage: { driver, files: tally.files, bytes: tally.bytes, groups: tally.groups(), complete, error },
    folders,
  };
}

/** Bắt đầu một lượt đo ở nền. Trả false nếu một lượt khác còn đang chạy (mỗi lúc chỉ một lượt). */
export function startStorageScan(): boolean {
  const s = state();
  if (s.running) return false;
  Object.assign(s, { running: true, startedAt: Date.now(), phase: "storage", files: 0, error: null, loaded: true });
  void runScan(s)
    .then(async (result) => {
      s.last = result;
      await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: result as never }, update: { value: result as never } });
    })
    .catch((e) => {
      s.error = errText(e);
      console.error("Máy chủ: đo kho ảnh và thư mục gặp lỗi:", s.error);
    })
    .finally(() => {
      s.running = false;
      s.phase = null;
    });
  return true;
}
