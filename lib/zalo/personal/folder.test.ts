import { beforeEach, describe, expect, it, vi } from "vitest";
import { GroupEventType } from "zca-js";
import type { GroupEvent } from "zca-js";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    zaloContact: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    customer: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { ensureGroupFolder, handleGroupEvent, refreshGroupNameIfStale, syncGroupName } from "./folder";

// mock theo kiểu: mỗi hàm là vi.fn, ép kiểu lỏng để khỏi dựng đủ kiểu Prisma
const m = db as unknown as {
  zaloContact: Record<"findUnique" | "update" | "updateMany" | "create", ReturnType<typeof vi.fn>>;
  customer: Record<"findMany" | "create" | "update" | "delete", ReturnType<typeof vi.fn>>;
};

const actor = { id: "staff-1" };

beforeEach(() => {
  vi.clearAllMocks();
  m.zaloContact.update.mockResolvedValue({});
  m.zaloContact.updateMany.mockResolvedValue({ count: 1 });
  m.customer.delete.mockResolvedValue({});
  m.customer.update.mockResolvedValue({});
});

const groupContact = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  chatType: "GROUP",
  accountId: "acc1",
  displayName: "Cà phê Gió",
  customer: null,
  ...over,
});

describe("ensureGroupFolder", () => {
  it("không phải nhóm của tài khoản cá nhân thì không lập thư mục", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact({ chatType: "DIRECT" }));
    expect(await ensureGroupFolder("c1", actor)).toBeNull();
    m.zaloContact.findUnique.mockResolvedValue(groupContact({ accountId: null }));
    expect(await ensureGroupFolder("c1", actor)).toBeNull();
    m.zaloContact.findUnique.mockResolvedValue(null);
    expect(await ensureGroupFolder("c1", actor)).toBeNull();
    expect(m.customer.create).not.toHaveBeenCalled();
  });

  it("đã có thư mục thì dùng lại, không đụng gì", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact({ customer: { id: "k1", name: "Cà phê Gió" } }));
    expect(await ensureGroupFolder("c1", actor)).toEqual({ customerId: "k1", name: "Cà phê Gió", created: false });
    expect(m.customer.findMany).not.toHaveBeenCalled();
    expect(m.customer.create).not.toHaveBeenCalled();
    expect(m.zaloContact.updateMany).not.toHaveBeenCalled();
  });

  it("nhóm chưa có tên thật (tên tạm) thì chưa lập", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact({ displayName: "Nhóm 123456" }));
    expect(await ensureGroupFolder("c1", actor)).toBeNull();
    expect(m.customer.create).not.toHaveBeenCalled();
  });

  it("chưa có khách trùng tên thì tạo khách mới, người phụ trách là người bật", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact());
    m.customer.findMany.mockResolvedValue([]);
    m.customer.create.mockResolvedValue({ id: "k9", name: "Cà phê Gió" });
    expect(await ensureGroupFolder("c1", actor)).toEqual({ customerId: "k9", name: "Cà phê Gió", created: true });
    expect(m.customer.create).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "Cà phê Gió", ownerId: "staff-1", createdById: "staff-1" } }));
    expect(m.zaloContact.updateMany).toHaveBeenCalledWith({ where: { id: "c1", customerId: null }, data: { customerId: "k9" } });
  });

  it("có ĐÚNG MỘT khách trùng tên (khác hoa thường, dấu) thì nối vào, không tạo thêm", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact());
    m.customer.findMany.mockResolvedValue([{ id: "k5", name: "CA PHE GIO" }]);
    expect(await ensureGroupFolder("c1", actor)).toEqual({ customerId: "k5", name: "CA PHE GIO", created: false });
    expect(m.customer.create).not.toHaveBeenCalled();
    expect(m.zaloContact.updateMany).toHaveBeenCalledWith({ where: { id: "c1", customerId: null }, data: { customerId: "k5" } });
  });

  it("có nhiều khách trùng tên thì không đoán: tạo thư mục mới", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact());
    m.customer.findMany.mockResolvedValue([
      { id: "k5", name: "Cà phê Gió" },
      { id: "k6", name: "ca phe gio" },
    ]);
    m.customer.create.mockResolvedValue({ id: "k9", name: "Cà phê Gió" });
    const r = await ensureGroupFolder("c1", actor);
    expect(r?.customerId).toBe("k9");
    expect(r?.created).toBe(true);
  });

  it("CSDL trả khách gần giống (không đúng từng chữ) thì không nhận", async () => {
    m.zaloContact.findUnique.mockResolvedValue(groupContact());
    m.customer.findMany.mockResolvedValue([{ id: "k5", name: "Cà phê Gió Biển" }]);
    m.customer.create.mockResolvedValue({ id: "k9", name: "Cà phê Gió" });
    expect((await ensureGroupFolder("c1", actor))?.customerId).toBe("k9");
  });

  it("hai lệnh chạy cùng lúc: bên thua dọn khách tạo thừa và dùng thư mục của bên thắng", async () => {
    m.zaloContact.findUnique
      .mockResolvedValueOnce(groupContact())
      .mockResolvedValueOnce({ customer: { id: "kWin", name: "Cà phê Gió" } });
    m.customer.findMany.mockResolvedValue([]);
    m.customer.create.mockResolvedValue({ id: "kLose", name: "Cà phê Gió" });
    m.zaloContact.updateMany.mockResolvedValue({ count: 0 });
    expect(await ensureGroupFolder("c1", actor)).toEqual({ customerId: "kWin", name: "Cà phê Gió", created: false });
    expect(m.customer.delete).toHaveBeenCalledWith({ where: { id: "kLose" } });
  });

  it("bên thua mà khách là khách có sẵn (không phải mình tạo) thì không xóa gì", async () => {
    m.zaloContact.findUnique
      .mockResolvedValueOnce(groupContact())
      .mockResolvedValueOnce({ customer: { id: "kWin", name: "Cà phê Gió" } });
    m.customer.findMany.mockResolvedValue([{ id: "k5", name: "Cà phê Gió" }]);
    m.zaloContact.updateMany.mockResolvedValue({ count: 0 });
    await ensureGroupFolder("c1", actor);
    expect(m.customer.delete).not.toHaveBeenCalled();
  });
});

describe("syncGroupName", () => {
  it("nhóm không tồn tại thì không làm gì", async () => {
    m.zaloContact.findUnique.mockResolvedValue(null);
    expect(await syncGroupName("c1", "Tên mới")).toEqual({ changed: false, folderRenamed: false });
    expect(m.zaloContact.update).not.toHaveBeenCalled();
  });

  it("tên tạm hoặc rỗng thì chỉ ghi giờ đối chiếu, không đổi tên", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Cà phê Gió", customerId: "k1", customer: { name: "Cà phê Gió" } });
    expect(await syncGroupName("c1", "Nhóm 987654")).toEqual({ changed: false, folderRenamed: false });
    expect(await syncGroupName("c1", "   ")).toEqual({ changed: false, folderRenamed: false });
    for (const call of m.zaloContact.update.mock.calls) expect(call[0].data).not.toHaveProperty("displayName");
    expect(m.customer.update).not.toHaveBeenCalled();
  });

  it("tên không đổi thì không đụng tới thư mục (tên người bán sửa tay trên web được giữ)", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Cà phê Gió", customerId: "k1", customer: { name: "Cà phê Gió (VIP)" } });
    expect(await syncGroupName("c1", "Cà phê Gió")).toEqual({ changed: false, folderRenamed: false });
    expect(m.customer.update).not.toHaveBeenCalled();
    expect(m.zaloContact.update.mock.calls[0][0].data).not.toHaveProperty("displayName");
  });

  it("nhóm đổi tên thì đổi tên hội thoại và tên thư mục theo", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Cà phê Gió", customerId: "k1", customer: { name: "Cà phê Gió" } });
    expect(await syncGroupName("c1", "  Cà phê   Gió Biển ")).toEqual({ changed: true, folderRenamed: true });
    expect(m.zaloContact.update.mock.calls[0][0].data).toMatchObject({ displayName: "Cà phê Gió Biển" });
    expect(m.customer.update).toHaveBeenCalledWith({ where: { id: "k1" }, data: { name: "Cà phê Gió Biển" } });
  });

  it("nhóm đổi tên mà chưa có thư mục thì chỉ đổi tên hội thoại", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Nhóm 123456", customerId: null, customer: null });
    expect(await syncGroupName("c1", "Cà phê Gió")).toEqual({ changed: true, folderRenamed: false });
    expect(m.customer.update).not.toHaveBeenCalled();
  });
});

describe("refreshGroupNameIfStale", () => {
  const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
  const contact = (over: Record<string, unknown> = {}) => ({ id: "c1", chatType: "GROUP", threadId: "t1", displayName: "Cà phê Gió", nameCheckedAt: new Date(NOW - 7 * 3600_000), ...over });
  const apiWith = (name: unknown) => ({ getGroupInfo: vi.fn().mockResolvedValue({ gridInfoMap: { t1: { name } } }) });

  it("không phải nhóm, hoặc mới đối chiếu thì không tra Zalo", async () => {
    const api = apiWith("X");
    await refreshGroupNameIfStale(api as never, contact({ chatType: "DIRECT" }), NOW);
    await refreshGroupNameIfStale(api as never, contact({ threadId: null }), NOW);
    await refreshGroupNameIfStale(api as never, contact({ nameCheckedAt: new Date(NOW - 3600_000) }), NOW);
    expect(api.getGroupInfo).not.toHaveBeenCalled();
  });

  it("đã quá 6 giờ thì tra lại và đồng bộ tên", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Cà phê Gió", customerId: "k1", customer: { name: "Cà phê Gió" } });
    const api = apiWith("Tên Mới");
    await refreshGroupNameIfStale(api as never, contact(), NOW);
    expect(api.getGroupInfo).toHaveBeenCalledWith("t1");
    expect(m.customer.update).toHaveBeenCalledWith({ where: { id: "k1" }, data: { name: "Tên Mới" } });
  });

  it("tên tạm thì đối chiếu lại sau 10 phút, không phải 6 giờ", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ displayName: "Nhóm 123456", customerId: null, customer: null });
    const api = apiWith("Cà phê Gió");
    await refreshGroupNameIfStale(api as never, contact({ displayName: "Nhóm 123456", nameCheckedAt: new Date(NOW - 11 * 60_000) }), NOW);
    expect(api.getGroupInfo).toHaveBeenCalled();
    const api2 = apiWith("Cà phê Gió");
    await refreshGroupNameIfStale(api2 as never, contact({ displayName: "Nhóm 123456", nameCheckedAt: new Date(NOW - 5 * 60_000) }), NOW);
    expect(api2.getGroupInfo).not.toHaveBeenCalled();
  });

  it("tra Zalo lỗi hoặc không có tên thì ghi giờ để thử lại sau, và không ném lỗi", async () => {
    const api = { getGroupInfo: vi.fn().mockRejectedValue(new Error("mạng")) };
    await expect(refreshGroupNameIfStale(api as never, contact(), NOW)).resolves.toBeUndefined();
    expect(m.zaloContact.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { nameCheckedAt: new Date(NOW) } });
  });

  it("CSDL lỗi cũng không ném ra ngoài", async () => {
    m.zaloContact.findUnique.mockRejectedValue(new Error("db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(refreshGroupNameIfStale(apiWith("Tên") as never, contact(), NOW)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("handleGroupEvent", () => {
  const ev = (type: GroupEventType, data: Record<string, unknown>, threadId = "t1") => ({ type, data, threadId, isSelf: false }) as unknown as GroupEvent;
  const api = { getOwnId: () => "999" };

  it("sự kiện không có tên nhóm thì bỏ qua", async () => {
    await handleGroupEvent("acc1", api, ev(GroupEventType.UPDATE, {}));
    expect(m.zaloContact.findUnique).not.toHaveBeenCalled();
  });

  it("nhóm đã có trong hệ thống thì đồng bộ tên", async () => {
    m.zaloContact.findUnique
      .mockResolvedValueOnce({ id: "c1" })
      .mockResolvedValueOnce({ displayName: "Cũ", customerId: "k1", customer: { name: "Cũ" } });
    await handleGroupEvent("acc1", api, ev(GroupEventType.UPDATE, { groupName: "Mới" }));
    expect(m.zaloContact.findUnique.mock.calls[0][0].where).toEqual({ chatId: "p:acc1:t1" });
    expect(m.customer.update).toHaveBeenCalledWith({ where: { id: "k1" }, data: { name: "Mới" } });
  });

  it("tài khoản vừa được thêm vào nhóm chưa có thì ghi nhóm vào danh sách", async () => {
    m.zaloContact.findUnique.mockResolvedValue(null);
    m.zaloContact.create.mockResolvedValue({});
    await handleGroupEvent("acc1", api, ev(GroupEventType.JOIN, { groupName: "Khách mới", updateMembers: [{ id: "999" }] }));
    expect(m.zaloContact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ chatId: "p:acc1:t1", chatType: "GROUP", displayName: "Khách mới", accountId: "acc1", threadId: "t1" }),
    });
  });

  it("người khác được thêm vào nhóm chưa có thì không ghi", async () => {
    m.zaloContact.findUnique.mockResolvedValue(null);
    await handleGroupEvent("acc1", api, ev(GroupEventType.JOIN, { groupName: "Khách mới", updateMembers: [{ id: "111" }] }));
    expect(m.zaloContact.create).not.toHaveBeenCalled();
  });

  it("đổi tên nhóm chưa có trong hệ thống thì không tự ghi (chỉ ghi khi JOIN)", async () => {
    m.zaloContact.findUnique.mockResolvedValue(null);
    await handleGroupEvent("acc1", api, ev(GroupEventType.UPDATE, { groupName: "Khách mới", updateMembers: [{ id: "999" }] }));
    expect(m.zaloContact.create).not.toHaveBeenCalled();
  });

  it("tên nhóm là tên tạm thì không ghi", async () => {
    m.zaloContact.findUnique.mockResolvedValue(null);
    await handleGroupEvent("acc1", api, ev(GroupEventType.JOIN, { groupName: "Nhóm 123456", updateMembers: [{ id: "999" }] }));
    expect(m.zaloContact.create).not.toHaveBeenCalled();
  });

  it("lỗi bất kỳ không ném ra ngoài (không được làm sập trình nghe của Zalo)", async () => {
    m.zaloContact.findUnique.mockRejectedValue(new Error("db"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(handleGroupEvent("acc1", api, ev(GroupEventType.UPDATE, { groupName: "Mới" }))).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
