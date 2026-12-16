import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    zaloContact: { findMany: vi.fn(), findUnique: vi.fn() },
    pinterestGroupDelivery: { createMany: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    pinterestPin: { findUnique: vi.fn() },
    brand: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    zaloBotTask: { count: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/zalo", () => ({ getChatClient: vi.fn() }));
vi.mock("@/lib/zalo/settings", () => ({ getZaloSettings: vi.fn() }));
vi.mock("@/lib/zalo/agent/tasks", () => ({ startTaskWatch: vi.fn() }));
vi.mock("@/lib/zalo/agent/issues", () => ({ logIssue: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/jobs/ref-logo", () => ({ createRefLogoSessions: vi.fn() }));
vi.mock("@/lib/jobs/throttle", () => ({ once: <T,>(_k: string, fn: () => Promise<T>) => fn() }));
vi.mock("@/lib/imaging/ref-image", () => ({ normalizeRefImage: vi.fn(async () => ({ jpeg: Buffer.from("norm") })) }));
vi.mock("./pin-image", () => ({ fetchPinJpeg: vi.fn(async () => Buffer.from("raw")) }));
vi.mock("./group-feed-settle", () => ({ settleFeed: vi.fn().mockResolvedValue(undefined), feedImagesLast24h: vi.fn() }));
const put = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ put }) }));

import { db } from "@/lib/db";
import { createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { getChatClient } from "@/lib/zalo";
import { logIssue } from "@/lib/zalo/agent/issues";
import { startTaskWatch } from "@/lib/zalo/agent/tasks";
import { getZaloSettings } from "@/lib/zalo/settings";
import { runGroupFeed, queuePinsForGroups } from "./group-feed";
import { feedImagesLast24h } from "./group-feed-settle";
import { fetchPinJpeg } from "./pin-image";

const m = db as unknown as {
  zaloContact: Record<"findMany" | "findUnique", ReturnType<typeof vi.fn>>;
  pinterestGroupDelivery: Record<"createMany" | "findMany" | "updateMany" | "update", ReturnType<typeof vi.fn>>;
  pinterestPin: { findUnique: ReturnType<typeof vi.fn> };
  brand: { findMany: ReturnType<typeof vi.fn> };
  user: { findUnique: ReturnType<typeof vi.fn> };
  zaloBotTask: Record<"count" | "create", ReturnType<typeof vi.fn>>;
};
const settingsOf = (over: Record<string, unknown> = {}) => ({ enabled: true, groupFeedDailyMax: 30, groupFeedColorFrom: "logo", groupFeedText: "Bên em có mẫu mới bên mình tham khảo xem ạ", ...over });

const contact = { id: "c1", chatId: "p:acc:g1", chatType: "GROUP", accountId: "acc", agentMode: "CUSTOMER", sampleFeed: true, customerId: "k1", displayName: "Cà phê Gió" };
const pin = { id: "pin1", sourceImageUrl: "https://i.pinimg.com/x.jpg", pinterestPinId: "123", board: { name: "Tem da", account: { connectedById: "admin1" } } };
const brands = [
  { id: "b1", name: "Gió Biển", logos: [{ id: "l1", createdAt: new Date("2026-12-10") }] },
  { id: "b2", name: "Mưa Núi", logos: [{ id: "l2", createdAt: new Date("2026-12-12") }] },
  { id: "b3", name: "Nắng", logos: [{ id: "l3", createdAt: new Date("2026-12-11") }] },
  { id: "b4", name: "Sương", logos: [{ id: "l4", createdAt: new Date("2026-12-01") }] },
  { id: "b5", name: "Rỗng", logos: [] },
];
const row = { id: "r1", pinId: "pin1", contactId: "c1" };

let seq = 0;
beforeEach(() => {
  vi.clearAllMocks();
  seq = 0;
  vi.mocked(getZaloSettings).mockResolvedValue(settingsOf() as never);
  vi.mocked(getChatClient).mockResolvedValue({} as never);
  // mockReset để bỏ cả các giá trị "một lần" còn sót của test trước (test dừng sớm không dùng hết)
  m.pinterestGroupDelivery.findMany.mockReset();
  m.pinterestGroupDelivery.findMany.mockResolvedValue([]); // sweep rỗng; từng test đặt lại cho lượt lấy dòng chờ
  m.pinterestGroupDelivery.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(feedImagesLast24h).mockResolvedValue(0);
  m.zaloBotTask.create.mockImplementation(async () => ({ id: `t${++seq}` }));
  m.zaloContact.findUnique.mockResolvedValue(contact);
  m.pinterestPin.findUnique.mockResolvedValue(pin);
  m.brand.findMany.mockResolvedValue(brands);
  m.user.findUnique.mockResolvedValue({ id: "admin1", email: "a@x.test", name: "Admin", role: "ADMIN", mustChangePassword: false, isActive: true });
  vi.mocked(createRefLogoSessions).mockImplementation(async (_u, input) => ({ sessionIds: [`s-${input.logoIds[0]}`] }));
});

/** Lượt đầu của findMany là sweep (trả rỗng), lượt sau là các dòng chờ. */
function pending(rows: (typeof row)[]) {
  m.pinterestGroupDelivery.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(rows);
}

describe("queuePinsForGroups", () => {
  it("không có pin, hoặc Zalo tắt thì không xếp gì", async () => {
    expect(await queuePinsForGroups([])).toBe(0);
    vi.mocked(getZaloSettings).mockResolvedValue(settingsOf({ enabled: false }) as never);
    expect(await queuePinsForGroups(["p1"])).toBe(0);
    expect(m.pinterestGroupDelivery.createMany).not.toHaveBeenCalled();
  });

  it("chỉ chọn nhóm của tài khoản cá nhân đang bật \"Có khách\", còn nhận mẫu và đã có thư mục khách", async () => {
    m.zaloContact.findMany.mockResolvedValue([{ id: "c1" }, { id: "c2" }]);
    m.pinterestGroupDelivery.createMany.mockResolvedValue({ count: 4 });
    expect(await queuePinsForGroups(["p1", "p2"])).toBe(4);
    expect(m.zaloContact.findMany.mock.calls[0][0].where).toMatchObject({ chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", sampleFeed: true, customerId: { not: null } });
    const call = m.pinterestGroupDelivery.createMany.mock.calls[0][0];
    expect(call.skipDuplicates).toBe(true);
    expect(call.data).toHaveLength(4); // 2 pin x 2 nhóm
    expect(call.data).toContainEqual({ pinId: "p2", contactId: "c2" });
  });

  it("không có nhóm nào đủ điều kiện thì không tạo dòng nào", async () => {
    m.zaloContact.findMany.mockResolvedValue([]);
    expect(await queuePinsForGroups(["p1"])).toBe(0);
    expect(m.pinterestGroupDelivery.createMany).not.toHaveBeenCalled();
  });
});

describe("runGroupFeed", () => {
  it("vẽ lại tối đa 3 logo mới nhất của thư mục (mới thêm gần đây trước), mỗi việc một ảnh, rồi theo dõi việc", async () => {
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(3);
    const used = vi.mocked(createRefLogoSessions).mock.calls.map((c) => c[1].logoIds[0]);
    expect(used).toEqual(["l2", "l3", "l1"]); // Mưa Núi (12/12), Nắng (11/12), Gió Biển (10/12); Sương bị loại vì chỉ lấy 3
    const input = vi.mocked(createRefLogoSessions).mock.calls[0][1];
    expect(input).toMatchObject({ materialIds: [], variants: 1, colorFrom: "logo", note: "" });
    expect(input.samplePath).toMatch(/^mockups\/b2\/refs\//); // ảnh mẫu lưu theo thương hiệu
    expect(m.zaloBotTask.create).toHaveBeenCalledTimes(3);
    expect(m.zaloBotTask.create.mock.calls[0][0].data).toMatchObject({ chatId: "p:acc:g1", chatType: "GROUP", kind: "DESIGN", userId: "admin1", feedId: "r1", logoId: "l2" });
    expect(startTaskWatch).toHaveBeenCalledTimes(3);
    expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 3 } });
    expect(put).toHaveBeenCalledTimes(3);
  });

  it("một thương hiệu nhiều logo: lấy 3 logo mới nhất của cả thư mục, ảnh mẫu của thương hiệu chỉ lưu một lần (D176)", async () => {
    m.brand.findMany.mockResolvedValue([
      { id: "b1", name: "Gió Biển", logos: [{ id: "l1", createdAt: new Date("2026-12-14T10:00:00Z") }, { id: "l2", createdAt: new Date("2026-12-14T09:00:00Z") }, { id: "l3", createdAt: new Date("2026-12-14T08:00:00Z") }] },
      { id: "b2", name: "Mưa Núi", logos: [{ id: "l4", createdAt: new Date("2026-12-12") }] },
    ]);
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(3);
    expect(vi.mocked(createRefLogoSessions).mock.calls.map((c) => c[1].logoIds[0])).toEqual(["l1", "l2", "l3"]);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("thư mục chỉ có một logo thì chỉ làm một ảnh", async () => {
    m.brand.findMany.mockResolvedValue([{ id: "b1", name: "Emporio Armani", logos: [{ id: "l1", createdAt: new Date("2026-12-14") }] }]);
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(1);
    expect(createRefLogoSessions).toHaveBeenCalledTimes(1);
  });

  it("dùng nguồn màu trong cài đặt", async () => {
    pending([row]);
    await runGroupFeed(settingsOf({ groupFeedColorFrom: "sample" }) as never);
    expect(vi.mocked(createRefLogoSessions).mock.calls[0][1].colorFrom).toBe("sample");
  });

  it("một pin chỉ tải ảnh một lần dù làm cho nhiều nhóm", async () => {
    pending([row, { id: "r2", pinId: "pin1", contactId: "c2" }]);
    m.zaloContact.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({ ...contact, id: where.id, chatId: `p:acc:${where.id}` }));
    await runGroupFeed(settingsOf() as never);
    expect(fetchPinJpeg).toHaveBeenCalledTimes(1);
    expect(m.zaloBotTask.create).toHaveBeenCalledTimes(6);
  });

  it("hết hạn mức 24 giờ thì không làm gì, dòng vẫn chờ", async () => {
    vi.mocked(feedImagesLast24h).mockResolvedValue(30);
    pending([row]);
    const r = await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never);
    expect(r.started).toBe(0);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    // không tới cả bước lấy dòng chờ
    expect(m.pinterestGroupDelivery.findMany).toHaveBeenCalledTimes(1);
  });

  it("còn ít hạn mức hơn số logo thì chỉ làm đủ phần còn lại", async () => {
    vi.mocked(feedImagesLast24h).mockResolvedValue(28);
    pending([row]);
    const r = await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never);
    expect(r.started).toBe(2);
    expect(createRefLogoSessions).toHaveBeenCalledTimes(2);
  });

  it("nhóm đã tắt nhận mẫu hoặc không còn là \"Có khách\" thì bỏ qua, không vẽ", async () => {
    pending([row]);
    m.zaloContact.findUnique.mockResolvedValue({ ...contact, sampleFeed: false });
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SKIPPED" }) }));
  });

  it("tài khoản Zalo chưa kết nối: để dòng chờ, không vẽ, không chiếm dòng", async () => {
    pending([row]);
    vi.mocked(getChatClient).mockResolvedValue(null as never);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    const claimed = m.pinterestGroupDelivery.updateMany.mock.calls.some((c) => c[0].data?.status === "RUNNING");
    expect(claimed).toBe(false);
  });

  it("thư mục chưa có logo nào thì bỏ qua", async () => {
    pending([row]);
    m.brand.findMany.mockResolvedValue([{ id: "b5", name: "Rỗng", logos: [] }]);
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SKIPPED", error: expect.stringContaining("chưa có logo") }) }));
  });

  it("quản trị viên chủ tài khoản Pinterest không còn hoạt động: dòng lỗi, không vẽ", async () => {
    pending([row]);
    m.user.findUnique.mockResolvedValue({ id: "admin1", email: "a@x.test", name: "Admin", role: "ADMIN", mustChangePassword: false, isActive: false });
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });

  it("hai nhịp chồng nhau: bên không chiếm được dòng thì không vẽ", async () => {
    pending([row]);
    m.pinterestGroupDelivery.updateMany.mockImplementation(async (a: { data?: { status?: string } }) => ({ count: a.data?.status === "RUNNING" ? 0 : 1 }));
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
  });

  it("không tải được ảnh pin: dòng lỗi và ghi nhật ký sự cố, không vẽ", async () => {
    pending([row]);
    vi.mocked(fetchPinJpeg).mockRejectedValueOnce(new Error("Pinterest trả lỗi 403"));
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: "TASK_FAILED", chatName: "Cà phê Gió", detail: expect.stringContaining("403") }));
  });

  it("mọi logo đều không tạo được (ví dụ hết hạn mức của quản trị viên): dòng lỗi kèm lý do", async () => {
    pending([row]);
    vi.mocked(createRefLogoSessions).mockResolvedValue({ error: "Hôm nay bạn đã dùng hết lượt." });
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(m.zaloBotTask.create).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("hết lượt") }));
  });

  it("một thương hiệu lỗi thì các thương hiệu còn lại vẫn được làm", async () => {
    pending([row]);
    vi.mocked(createRefLogoSessions)
      .mockResolvedValueOnce({ error: "Logo hỏng" })
      .mockImplementation(async (_u, input) => ({ sessionIds: [`s-${input.logoIds[0]}`] }));
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(2);
    expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 2 } });
  });

  it("không bao giờ ném lỗi ra ngoài", async () => {
    m.pinterestGroupDelivery.findMany.mockRejectedValue(new Error("db sập"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runGroupFeed(settingsOf() as never)).resolves.toEqual({ started: 0 });
    spy.mockRestore();
  });
});
