import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: { zaloMessage: { findMany: vi.fn(), deleteMany: vi.fn() }, zaloContact: { updateMany: vi.fn(), count: vi.fn() } } }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ delete: storageDelete }) }));
vi.mock("./settings", () => ({ getZaloSettings: vi.fn(async () => ({ enabled: true, inbox: false })) }));

import { db } from "@/lib/db";
import { deleteMessagesWithMedia, purgeState, startPurge } from "./message-purge";
import { unkeptWhere } from "./personal/purge";

const storageDelete = vi.fn();
const m = db as unknown as { zaloMessage: Record<"findMany" | "deleteMany", ReturnType<typeof vi.fn>> };

type Row = { id: string; contactId: string; mediaPath: string | null };

/** CSDL giả: findMany trả các dòng còn lại (tối đa `take`), deleteMany xóa theo id. */
function fakeTable(rows: Row[]) {
  let left = [...rows];
  m.zaloMessage.findMany.mockImplementation(async ({ take }: { take: number }) => left.slice(0, take));
  m.zaloMessage.deleteMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => {
    const before = left.length;
    left = left.filter((r) => !where.id.in.includes(r.id));
    return { count: before - left.length };
  });
  return () => left;
}

beforeEach(() => {
  vi.clearAllMocks();
  storageDelete.mockResolvedValue(undefined);
});

describe("deleteMessagesWithMedia (D196)", () => {
  it("xóa tin kèm ảnh riêng của tin; ảnh dùng chung và ảnh của hội thoại khác không bị đụng tới", async () => {
    const left = fakeTable([
      { id: "1", contactId: "c1", mediaPath: "zalo/c1/a.jpg" },
      { id: "2", contactId: "c1", mediaPath: null },
      { id: "3", contactId: "c1", mediaPath: "mockups/b1/x.webp" }, // tin gửi đi trỏ tới ảnh mẫu đã tạo
      { id: "4", contactId: "c2", mediaPath: "zalo/c1/b.jpg" }, // không phải thư mục của chính nó
      { id: "5", contactId: "c2", mediaPath: "zalo/c2/out-k.jpg" },
    ]);
    expect(await deleteMessagesWithMedia({})).toEqual({ messages: 5, files: 2 });
    expect(storageDelete.mock.calls.map((c) => c[0]).sort()).toEqual(["zalo/c1/a.jpg", "zalo/c2/out-k.jpg"]);
    expect(left()).toEqual([]);
  });

  it("làm theo từng lô cho tới hết và báo tiến độ sau mỗi lô", async () => {
    const rows = Array.from({ length: 1201 }, (_, i): Row => ({ id: String(i), contactId: "c1", mediaPath: i % 3 === 0 ? `zalo/c1/${i}.jpg` : null }));
    const left = fakeTable(rows);
    const seen: number[] = [];
    const done = await deleteMessagesWithMedia({}, (d) => seen.push(d.messages));
    expect(done).toEqual({ messages: 1201, files: 401 });
    expect(seen).toEqual([500, 1000, 1201]);
    expect(left()).toEqual([]);
  });

  it("kho lỗi: tin có file chưa xóa được thì GIỮ LẠI và dừng với lỗi (chạy lại sau là xóa tiếp)", async () => {
    const left = fakeTable([
      { id: "1", contactId: "c1", mediaPath: "zalo/c1/a.jpg" },
      { id: "2", contactId: "c1", mediaPath: "zalo/c1/b.jpg" },
      { id: "3", contactId: "c1", mediaPath: null },
    ]);
    storageDelete.mockImplementation(async (key: string) => {
      if (key.endsWith("b.jpg")) throw new Error("R2 503");
    });
    await expect(deleteMessagesWithMedia({})).rejects.toThrow(/Không xóa được 1 file ảnh.*R2 503/);
    expect(left()).toEqual([{ id: "2", contactId: "c1", mediaPath: "zalo/c1/b.jpg" }]);
  });

  it("không có tin nào khớp: không làm gì", async () => {
    fakeTable([]);
    expect(await deleteMessagesWithMedia({})).toEqual({ messages: 0, files: 0 });
    expect(m.zaloMessage.deleteMany).not.toHaveBeenCalled();
  });
});

describe("startPurge: mỗi lúc một lượt dọn chạy nền", () => {
  it("đang chạy thì từ chối lượt mới; xong thì ghi kết quả, lỗi thì ghi lỗi", async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    expect(
      startPurge("Lượt 1", async (report) => {
        report({ messages: 7, files: 2 });
        await gate;
      }),
    ).toBe(true);
    expect(startPurge("Lượt 2", async () => {})).toBe(false);
    expect(purgeState()).toMatchObject({ running: true, label: "Lượt 1" });
    release();
    await vi.waitFor(() => expect(purgeState().running).toBe(false));
    expect(purgeState()).toMatchObject({ label: "Lượt 1", done: { messages: 7, files: 2 }, error: null });
    expect(purgeState().finishedAt).not.toBeNull();

    expect(
      startPurge("Lượt 3", async () => {
        throw new Error("kho đang lỗi");
      }),
    ).toBe(true);
    await vi.waitFor(() => expect(purgeState().running).toBe(false));
    expect(purgeState()).toMatchObject({ label: "Lượt 3", error: "kho đang lỗi", done: { messages: 0, files: 0 } });
  });
});

describe("unkeptWhere: hội thoại Zalo cá nhân không được lưu", () => {
  it("luôn giới hạn trong hội thoại của tài khoản cá nhân (không bao giờ đụng hội thoại của bot)", () => {
    for (const inbox of [true, false]) expect(unkeptWhere(inbox).accountId).toEqual({ not: null });
  });

  it("nhóm chưa bật gồm cả nhóm có chế độ để trống (so sánh null viết riêng)", () => {
    const where = unkeptWhere(true);
    expect(where.OR).toEqual([{ chatType: "GROUP", OR: [{ agentMode: null }, { agentMode: { notIn: ["CUSTOMER", "INTERNAL"] } }] }]);
  });

  it("chat riêng chỉ nằm trong diện dọn khi Hộp thư tắt", () => {
    expect(unkeptWhere(false).OR).toHaveLength(2);
    expect((unkeptWhere(false).OR as unknown[])[1]).toEqual({ chatType: { not: "GROUP" } });
    expect(unkeptWhere(true).OR).toHaveLength(1);
  });
});
