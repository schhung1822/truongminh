import { promises as fs } from "node:fs";
import path from "node:path";
import { StorageNotFoundError, type StorageDriver, type StorageWalker } from "./types";

/** Chuẩn hóa và kiểm tra key, chặn thoát ra ngoài thư mục gốc (path traversal). */
export function sanitizeKey(key: string): string {
  if (!key || key.includes("\0") || key.includes("\\") || key.startsWith("/")) {
    throw new Error("Đường dẫn file không hợp lệ.");
  }
  const parts = key.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) {
    throw new Error("Đường dẫn file không hợp lệ.");
  }
  return parts.join("/");
}

export class LocalStorage implements StorageDriver, StorageWalker {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolve(key: string): string {
    const safe = sanitizeKey(key);
    const full = path.join(this.root, ...safe.split("/"));
    if (!full.startsWith(this.root + path.sep)) {
      throw new Error("Đường dẫn file không hợp lệ.");
    }
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
  }

  async get(key: string): Promise<Buffer> {
    try {
      return await fs.readFile(this.resolve(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new StorageNotFoundError(key);
      throw e;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }

  /** Duyệt mọi file dưới thư mục gốc của kho (không đi theo liên kết). Thư mục chưa có thì coi như kho rỗng. */
  async each(visit: (key: string, size: number) => void, shouldStop?: () => boolean): Promise<boolean> {
    const pending: string[] = [""];
    while (pending.length > 0) {
      if (shouldStop?.()) return false;
      const rel = pending.pop()!;
      let entries;
      try {
        entries = await fs.readdir(path.join(this.root, rel), { withFileTypes: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw e;
      }
      for (const entry of entries) {
        const key = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) pending.push(key);
        else if (entry.isFile()) {
          const stat = await fs.stat(path.join(this.root, key)).catch(() => null);
          if (stat) visit(key, stat.size);
        }
      }
    }
    return true;
  }
}
