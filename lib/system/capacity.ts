import "server-only";
import { readFile, statfs } from "node:fs/promises";
import os from "node:os";
import { db } from "@/lib/db";
import { getEnv, getR2Config } from "@/lib/env";

/**
 * Đo máy chủ cho thẻ "Máy chủ" ở Hệ thống > Cấu hình (docs/DECISIONS.md D198): cấu hình máy (CPU, RAM, ổ đĩa, hệ điều hành), mức đang
 * dùng lúc đo, và dung lượng cơ sở dữ liệu theo từng bảng. Mọi phép đo ở đây CHỈ ĐỌC và nhanh (dưới một giây); kho ảnh và thư mục trên
 * ổ đĩa phải duyệt từng file nên đo riêng, chạy nền (storage-scan.ts). Mục nào hệ điều hành không cho hỏi thì để null, không ném lỗi.
 */

export type DbTable = { name: string; bytes: number; rows: number };

export type ServerSnapshot = {
  at: number;
  host: { hostname: string; os: string; arch: string; node: string; uptimeSec: number; processUptimeSec: number };
  cpu: {
    model: string;
    cores: number;
    /** phần trăm CPU đang bận, đo trong khoảng 0,3 giây; null nếu không đo được */
    usagePct: number | null;
    /** tải trung bình 1, 5, 15 phút (số tiến trình chờ CPU); null trên Windows */
    load: [number, number, number] | null;
  };
  mem: {
    totalBytes: number;
    /** RAM còn dùng được (đã tính phần bộ đệm hệ điều hành sẵn sàng nhả ra) */
    availBytes: number;
    /** RAM tiến trình web đang chiếm */
    rssBytes: number;
    swapTotalBytes: number | null;
    swapFreeBytes: number | null;
  };
  /** ổ đĩa chứa mã nguồn web (thường cũng chứa CSDL và nhật ký); null khi không hỏi được */
  disk: { totalBytes: number; freeBytes: number } | null;
  db: { version: string; totalBytes: number; tableCount: number; tables: DbTable[] } | { error: string };
  storage: { driver: "local" | "r2"; location: string };
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 200);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type CpuTimes = { idle: number; total: number };
const cpuTimes = (): CpuTimes =>
  os.cpus().reduce<CpuTimes>(
    (sum, c) => {
      const t = c.times;
      return { idle: sum.idle + t.idle, total: sum.total + t.user + t.nice + t.sys + t.idle + t.irq };
    },
    { idle: 0, total: 0 },
  );

/** Phần trăm CPU bận giữa hai lần đọc bộ đếm của hệ điều hành. */
export function cpuUsagePct(a: CpuTimes, b: CpuTimes): number | null {
  const total = b.total - a.total;
  if (!(total > 0)) return null;
  return Math.min(100, Math.max(0, Math.round((1 - (b.idle - a.idle) / total) * 1000) / 10));
}

/** Đọc một dòng "Tên:  12345 kB" của /proc/meminfo ra byte. */
export function meminfoBytes(text: string, name: string): number | null {
  const m = new RegExp(`^${name}:\\s+(\\d+)\\s*kB`, "m").exec(text);
  return m ? Number(m[1]) * 1024 : null;
}

async function measureMem(): Promise<ServerSnapshot["mem"]> {
  const out = { totalBytes: os.totalmem(), availBytes: os.freemem(), rssBytes: process.memoryUsage().rss, swapTotalBytes: null as number | null, swapFreeBytes: null as number | null };
  // Linux: lấy MemAvailable (tính cả bộ đệm nhả ra được) và swap; hệ khác không có file này thì dùng số của Node
  try {
    const text = await readFile("/proc/meminfo", "utf8");
    out.availBytes = meminfoBytes(text, "MemAvailable") ?? out.availBytes;
    out.swapTotalBytes = meminfoBytes(text, "SwapTotal");
    out.swapFreeBytes = meminfoBytes(text, "SwapFree");
  } catch {
    // không phải Linux
  }
  return out;
}

export async function measureDisk(): Promise<ServerSnapshot["disk"]> {
  try {
    const s = await statfs(process.cwd());
    return { totalBytes: Number(s.blocks) * Number(s.bsize), freeBytes: Number(s.bavail) * Number(s.bsize) };
  } catch {
    return null;
  }
}

type RawTable = { name: string; dataBytes: bigint | number | null; indexBytes: bigint | number | null; rowsEst: bigint | number | null };

/** Dung lượng từng bảng của CSDL đang dùng (dữ liệu + chỉ mục). Số dòng là ước lượng của InnoDB, không phải đếm chính xác. */
export async function measureDbTables(): Promise<DbTable[]> {
  const read = (client: Pick<typeof db, "$queryRaw">) => client.$queryRaw<RawTable[]>`
    SELECT TABLE_NAME AS name, DATA_LENGTH AS dataBytes, INDEX_LENGTH AS indexBytes, TABLE_ROWS AS rowsEst
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`;
  let rows: RawTable[];
  try {
    // MySQL 8 giữ số liệu thống kê bảng trong bộ đệm tới 24 giờ: tắt bộ đệm cho riêng lượt hỏi này để có số mới. Phải cùng một kết nối
    // nên đặt trong một giao dịch. MariaDB không có biến này: lệnh SET lỗi thì hỏi thẳng (MariaDB vốn trả số mới).
    rows = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET SESSION information_schema_stats_expiry = 0`;
      return read(tx);
    });
  } catch {
    rows = await read(db);
  }
  return rows
    .map((r) => ({ name: String(r.name), bytes: Number(r.dataBytes ?? 0) + Number(r.indexBytes ?? 0), rows: Number(r.rowsEst ?? 0) }))
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

const DB_TABLES_SHOWN = 12;

async function measureDb(): Promise<ServerSnapshot["db"]> {
  try {
    const [tables, version] = await Promise.all([measureDbTables(), db.$queryRaw<{ v: string }[]>`SELECT VERSION() AS v`]);
    return { version: String(version[0]?.v ?? ""), totalBytes: tables.reduce((n, t) => n + t.bytes, 0), tableCount: tables.length, tables: tables.slice(0, DB_TABLES_SHOWN) };
  } catch (e) {
    return { error: errText(e) };
  }
}

function osName(): string {
  // os.version() cho tên dễ đọc trên Windows ("Windows 11 Pro"); trên Linux nó là chuỗi bản dựng nhân nên dùng loại + số phiên bản
  if (process.platform === "win32") return os.version();
  return `${os.type()} ${os.release()}`;
}

export async function measureServer(): Promise<ServerSnapshot> {
  const env = getEnv();
  const before = cpuTimes();
  const [mem, disk, dbInfo] = await Promise.all([measureMem(), measureDisk(), measureDb(), sleep(300)]);
  const cpus = os.cpus();
  const load = os.loadavg();
  return {
    at: Date.now(),
    host: { hostname: os.hostname(), os: osName(), arch: os.arch(), node: process.version, uptimeSec: os.uptime(), processUptimeSec: process.uptime() },
    cpu: {
      model: (cpus[0]?.model ?? "Không rõ").replace(/\s+/g, " ").trim(),
      cores: cpus.length,
      usagePct: cpuUsagePct(before, cpuTimes()),
      load: process.platform === "win32" ? null : [load[0], load[1], load[2]],
    },
    mem,
    disk,
    db: dbInfo,
    storage: env.STORAGE_DRIVER === "r2" ? { driver: "r2", location: getR2Config(env)?.bucket ?? "" } : { driver: "local", location: env.STORAGE_DIR },
  };
}
