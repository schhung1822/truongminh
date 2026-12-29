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
vi.mock("@/lib/zalo/agent/tasks", () => ({ startTaskWatch: vi.fn(), runFeedAlbums: vi.fn() }));
vi.mock("@/lib/zalo/agent/issues", () => ({ logIssue: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/jobs/ref-logo", () => ({ createRefLogoSessions: vi.fn(), createRefLogoGroupSession: vi.fn(), createRefLogoMixSession: vi.fn(), createRefLogoRestyleSetSession: vi.fn() }));
vi.mock("@/lib/jobs/pieces", () => ({ detectPieces: vi.fn(), saveCrops: vi.fn() }));
vi.mock("@/lib/jobs/throttle", () => ({ once: <T,>(_k: string, fn: () => Promise<T>) => fn() }));
vi.mock("@/lib/imaging/ref-image", () => ({ normalizeRefImage: vi.fn(async () => ({ jpeg: Buffer.from("norm") })) }));
vi.mock("./pin-image", () => ({ fetchPinJpeg: vi.fn(async () => Buffer.from("raw")) }));
vi.mock("./group-feed-settle", () => ({ settleFeed: vi.fn().mockResolvedValue(undefined), feedImagesLast24h: vi.fn() }));
const put = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ put }) }));

import { db } from "@/lib/db";
import { detectPieces, saveCrops } from "@/lib/jobs/pieces";
import { createRefLogoGroupSession, createRefLogoMixSession, createRefLogoRestyleSetSession, createRefLogoSessions } from "@/lib/jobs/ref-logo";
import { getChatClient } from "@/lib/zalo";
import { logIssue } from "@/lib/zalo/agent/issues";
import { runFeedAlbums, startTaskWatch } from "@/lib/zalo/agent/tasks";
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
  vi.mocked(runFeedAlbums).mockResolvedValue({ albums: 0, images: 0 });
  m.zaloBotTask.create.mockImplementation(async () => ({ id: `t${++seq}` }));
  m.zaloContact.findUnique.mockResolvedValue(contact);
  m.pinterestPin.findUnique.mockResolvedValue(pin);
  m.brand.findMany.mockResolvedValue(brands);
  m.user.findUnique.mockResolvedValue({ id: "admin1", email: "a@x.test", name: "Admin", role: "ADMIN", mustChangePassword: false, isActive: true });
  vi.mocked(createRefLogoSessions).mockImplementation(async (_u, input) => ({ sessionIds: [`s-${input.logoIds[0]}`] }));
  vi.mocked(createRefLogoGroupSession).mockImplementation(async (_u, input) => ({ sessionId: `g-${input.logoIds.join("-")}` }));
  vi.mocked(createRefLogoMixSession).mockResolvedValue({ sessionId: "mix1" });
  vi.mocked(createRefLogoRestyleSetSession).mockImplementation(async (_u, input) => ({ sessionId: `set-${input.logoIds.join("-")}` }));
  vi.mocked(detectPieces).mockResolvedValue(sheetOf(1));
  vi.mocked(saveCrops).mockImplementation(async (_key, _brand, boxes) => boxes.map((b) => `crop-${Math.round(b[1] * 10)}`));
});

/** Kết quả tách mẫu: `n` mẫu xếp dọc, mẫu thứ i ở tầng i, mỗi mẫu một kiểu bố cục. */
const sheetOf = (n: number) => ({
  pieces: Array.from({ length: n }, (_, i) => ({ box: [0.1, i / 10, 0.9, (i + 1) / 10] as [number, number, number, number], group: i + 1, name: "" })),
  width: 1000,
  height: 1000,
});
/** Bộ nhớ tách mẫu giữ theo địa chỉ ảnh pin, nên test nhiều mẫu phải dùng địa chỉ riêng. */
const pinWith = (url: string) => m.pinterestPin.findUnique.mockResolvedValue({ ...pin, sourceImageUrl: `https://i.pinimg.com/${url}.jpg` });

/** Lượt đầu của findMany là sweep (trả rỗng), lượt sau là các dòng chờ. */
function pending(rows: (typeof row)[]) {
  m.pinterestGroupDelivery.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(rows);
}

type Update = { where: { id?: string; status?: unknown; contact?: Record<string, unknown> }; data: Record<string, unknown> };
const updates = () => m.pinterestGroupDelivery.updateMany.mock.calls.map((c) => c[0] as Update);
/** Lượt chuyển hàng loạt "nhóm chưa có logo → gửi nguyên ảnh pin" (D230), chạy mỗi nhịp. */
const rawHolds = () => updates().filter((u) => u.where.contact);
/** Các lần đổi trạng thái của TỪNG dòng (không tính lượt chuyển hàng loạt ở trên). */
const rowUpdates = () => updates().filter((u) => !u.where.contact);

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
  it("thư mục nhiều logo: 3 logo mới nhất (mới thêm gần đây trước) vẽ CHUNG một ảnh, một việc, hạn mức trừ 1 (D192)", async () => {
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(1);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).toHaveBeenCalledTimes(1);
    const input = vi.mocked(createRefLogoGroupSession).mock.calls[0][1];
    expect(input.logoIds).toEqual(["l2", "l3", "l1"]); // Mưa Núi (12/12), Nắng (11/12), Gió Biển (10/12); Sương bị loại vì chỉ lấy 3
    expect(input).toMatchObject({ colorFrom: "logo", note: "" });
    expect(input.samplePath).toMatch(/^mockups\/b2\/refs\//); // ảnh mẫu lưu theo thương hiệu của logo mới nhất
    expect(m.zaloBotTask.create).toHaveBeenCalledTimes(1);
    expect(m.zaloBotTask.create.mock.calls[0][0].data).toMatchObject({ chatId: "p:acc:g1", chatType: "GROUP", kind: "DESIGN", userId: "admin1", feedId: "r1", logoId: "l2", sessionId: "g-l2-l3-l1" });
    expect(startTaskWatch).toHaveBeenCalledTimes(1);
    expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 3 } }); // số logo có trong ảnh
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("bảng từ 3 mẫu (D193): mỗi logo một ảnh 3 mẫu khác nhau, một phiên một việc (một album), hạn mức trừ theo số ảnh", async () => {
    pinWith("bang-9-mau");
    vi.mocked(detectPieces).mockResolvedValue(sheetOf(9));
    pending([row]);
    expect((await runGroupFeed(settingsOf() as never)).started).toBe(3);
    const input = vi.mocked(createRefLogoMixSession).mock.calls[0][1];
    expect(input.images.map((i) => i.logoIds)).toEqual([["l2"], ["l3"], ["l1"]]);
    expect(input.images.every((i) => i.stylePaths.length === 3)).toBe(true);
    expect(new Set(input.images.flatMap((i) => i.stylePaths)).size).toBe(9); // bảng đủ mẫu thì ba ảnh không trùng kiểu nào
    expect(input).toMatchObject({ variants: 1, colorFrom: "logo" });
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(m.zaloBotTask.create).toHaveBeenCalledTimes(1);
    expect(m.zaloBotTask.create.mock.calls[0][0].data).toMatchObject({ sessionId: "mix1", logoId: "l2" });
  });

  it("bảng đúng 3 mẫu: logo nào cũng được cả 3, mỗi mẫu chỉ cắt một lần; nhóm sau nhận cùng pin không hỏi AI lại", async () => {
    pinWith("bang-3-mau");
    vi.mocked(detectPieces).mockResolvedValue(sheetOf(3));
    pending([row, { ...row, id: "r2" }]);
    expect((await runGroupFeed(settingsOf() as never)).started).toBe(6);
    expect(detectPieces).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveCrops).mock.calls[0][2]).toHaveLength(3);
    for (const image of vi.mocked(createRefLogoMixSession).mock.calls[0][1].images) expect([...image.stylePaths].sort()).toEqual(["crop-0", "crop-1", "crop-2"]);
  });

  it("bảng đúng 2 mẫu: MỘT ảnh, mỗi logo đủ cả 2 mẫu", async () => {
    pinWith("bang-2-mau");
    vi.mocked(detectPieces).mockResolvedValue(sheetOf(2));
    pending([row]);
    expect((await runGroupFeed(settingsOf() as never)).started).toBe(1);
    expect(vi.mocked(createRefLogoMixSession).mock.calls[0][1].images).toEqual([{ logoIds: ["l2", "l3", "l1"], stylePaths: ["crop-0", "crop-1"] }]);
  });

  it("không đủ lượt cho cả bộ ảnh: để dòng chờ, không chiếm dòng, không vẽ", async () => {
    pinWith("bang-cho-luot");
    vi.mocked(detectPieces).mockResolvedValue(sheetOf(5));
    vi.mocked(feedImagesLast24h).mockResolvedValue(28);
    pending([row]);
    expect((await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never)).started).toBe(0);
    expect(createRefLogoMixSession).not.toHaveBeenCalled();
    expect(rowUpdates()).toEqual([]); // dòng không bị đụng tới
  });

  it("AI không đọc được mẫu: không vẽ, không gửi, dòng lỗi và ghi nhật ký; nhóm sau cùng nhịp không hỏi lại", async () => {
    pinWith("ai-hong");
    vi.mocked(detectPieces).mockResolvedValue(null);
    pending([row, { ...row, id: "r2" }]);
    expect((await runGroupFeed(settingsOf() as never)).started).toBe(0);
    expect(detectPieces).toHaveBeenCalledTimes(1);
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(createRefLogoMixSession).not.toHaveBeenCalled();
    expect(m.zaloBotTask.create).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledTimes(2);
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });

  it("một thương hiệu nhiều logo: lấy 3 logo mới nhất của cả thư mục vào một ảnh (D176, D192)", async () => {
    m.brand.findMany.mockResolvedValue([
      { id: "b1", name: "Gió Biển", logos: [{ id: "l1", createdAt: new Date("2026-12-14T10:00:00Z") }, { id: "l2", createdAt: new Date("2026-12-14T09:00:00Z") }, { id: "l3", createdAt: new Date("2026-12-14T08:00:00Z") }] },
      { id: "b2", name: "Mưa Núi", logos: [{ id: "l4", createdAt: new Date("2026-12-12") }] },
    ]);
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(1);
    expect(vi.mocked(createRefLogoGroupSession).mock.calls[0][1].logoIds).toEqual(["l1", "l2", "l3"]);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("thư mục có hai logo: hai logo chung một ảnh", async () => {
    m.brand.findMany.mockResolvedValue([{ id: "b1", name: "Sey Active", logos: [{ id: "l1", createdAt: new Date("2026-12-14") }, { id: "l2", createdAt: new Date("2026-12-13") }] }]);
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(1);
    expect(vi.mocked(createRefLogoGroupSession).mock.calls[0][1].logoIds).toEqual(["l1", "l2"]);
    expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 2 } });
  });

  it("thư mục chỉ có một logo thì làm ảnh một logo như cũ, không dùng ảnh gộp", async () => {
    m.brand.findMany.mockResolvedValue([{ id: "b1", name: "Emporio Armani", logos: [{ id: "l1", createdAt: new Date("2026-12-14") }] }]);
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(1);
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(createRefLogoSessions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createRefLogoSessions).mock.calls[0][1]).toMatchObject({ logoIds: ["l1"], materialIds: [], variants: 1, colorFrom: "logo", note: "" });
    expect(m.zaloBotTask.create.mock.calls[0][0].data).toMatchObject({ logoId: "l1", sessionId: "s-l1" });
    expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 1 } });
  });

  describe("làm theo thiết kế của mẫu (D205, cài đặt groupFeedRestyle)", () => {
    const on = (over: Record<string, unknown> = {}) => settingsOf({ groupFeedRestyle: true, ...over }) as never;

    it("thư mục một logo: ảnh một logo kiểu biến tấu, hạn mức trừ 1", async () => {
      m.brand.findMany.mockResolvedValue([{ id: "b1", name: "Emporio Armani", logos: [{ id: "l1", createdAt: new Date("2026-12-14") }] }]);
      pending([row]);
      expect((await runGroupFeed(on())).started).toBe(1);
      expect(vi.mocked(createRefLogoSessions).mock.calls[0][1]).toMatchObject({ logoIds: ["l1"], materialIds: [], variants: 1, colorFrom: "logo", note: "", restyle: true });
      expect(createRefLogoRestyleSetSession).not.toHaveBeenCalled();
      expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    });

    it("thư mục nhiều logo: MỖI LOGO MỘT ẢNH trong một phiên, một việc (một album), không dùng ảnh gộp, hạn mức trừ theo số logo", async () => {
      pending([row]);
      expect((await runGroupFeed(on())).started).toBe(3);
      expect(createRefLogoGroupSession).not.toHaveBeenCalled();
      expect(createRefLogoSessions).not.toHaveBeenCalled();
      const input = vi.mocked(createRefLogoRestyleSetSession).mock.calls[0][1];
      expect(input.logoIds).toEqual(["l2", "l3", "l1"]);
      expect(input.colorFrom).toBe("logo");
      expect(input.samplePath).toMatch(/^mockups\/b2\/refs\//);
      expect(m.zaloBotTask.create).toHaveBeenCalledTimes(1);
      expect(m.zaloBotTask.create.mock.calls[0][0].data).toMatchObject({ feedId: "r1", logoId: "l2", sessionId: "set-l2-l3-l1" });
      expect(m.pinterestGroupDelivery.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { logos: 3 } });
    });

    it("không đủ lượt cho mỗi logo một ảnh: để dòng chờ, không chiếm dòng, không vẽ", async () => {
      vi.mocked(feedImagesLast24h).mockResolvedValue(28);
      pending([row]);
      expect((await runGroupFeed(on({ groupFeedDailyMax: 30 }))).started).toBe(0);
      expect(createRefLogoRestyleSetSession).not.toHaveBeenCalled();
      expect(rowUpdates()).toEqual([]); // dòng không bị đụng tới
    });

    it("pin là bảng nhiều mẫu: vẫn dùng ảnh ghép nhiều kiểu của D193, số ảnh như cũ", async () => {
      pinWith("bang-2-mau-bien-tau");
      vi.mocked(detectPieces).mockResolvedValue(sheetOf(2));
      pending([row]);
      expect((await runGroupFeed(on())).started).toBe(1);
      expect(createRefLogoMixSession).toHaveBeenCalledTimes(1);
      expect(createRefLogoRestyleSetSession).not.toHaveBeenCalled();
    });

    it("tắt cài đặt: giữ nguyên logo như trước, một logo không bật biến tấu", async () => {
      m.brand.findMany.mockResolvedValue([{ id: "b1", name: "Emporio Armani", logos: [{ id: "l1", createdAt: new Date("2026-12-14") }] }]);
      pending([row]);
      await runGroupFeed(settingsOf({ groupFeedRestyle: false }) as never);
      expect(vi.mocked(createRefLogoSessions).mock.calls[0][1].restyle).toBe(false);
    });
  });

  it("dùng nguồn màu trong cài đặt", async () => {
    pending([row]);
    await runGroupFeed(settingsOf({ groupFeedColorFrom: "sample" }) as never);
    expect(vi.mocked(createRefLogoGroupSession).mock.calls[0][1].colorFrom).toBe("sample");
  });

  it("một pin chỉ tải ảnh một lần dù làm cho nhiều nhóm", async () => {
    pending([row, { id: "r2", pinId: "pin1", contactId: "c2" }]);
    m.zaloContact.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({ ...contact, id: where.id, chatId: `p:acc:${where.id}` }));
    await runGroupFeed(settingsOf() as never);
    expect(fetchPinJpeg).toHaveBeenCalledTimes(1);
    expect(m.zaloBotTask.create).toHaveBeenCalledTimes(2); // mỗi nhóm một ảnh gộp
  });

  it("hết hạn mức 24 giờ thì không làm gì, dòng vẫn chờ", async () => {
    vi.mocked(feedImagesLast24h).mockResolvedValue(30);
    pending([row]);
    const r = await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never);
    expect(r.started).toBe(0);
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    // không tới cả bước lấy dòng chờ
    expect(m.pinterestGroupDelivery.findMany).toHaveBeenCalledTimes(1);
    // nhưng ảnh đã vẽ xong đang chờ giờ gửi thì vẫn được gửi (D197): hết lượt vẽ không chặn việc gửi
    expect(runFeedAlbums).toHaveBeenCalledTimes(1);
  });

  it("mỗi nhịp đều gửi các album đã tới giờ (D197); bước gửi lỗi không chặn việc vẽ mẫu mới", async () => {
    vi.mocked(runFeedAlbums).mockRejectedValue(new Error("zalo sập"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    pending([row]);
    const r = await runGroupFeed(settingsOf() as never);
    spy.mockRestore();
    expect(runFeedAlbums).toHaveBeenCalledTimes(1);
    expect(r.started).toBe(1);
  });

  it("hạn mức đếm theo ảnh: còn một chỗ mà hai nhóm chờ thì chỉ nhóm đầu được làm, vẫn đủ cả 3 logo trong ảnh", async () => {
    vi.mocked(feedImagesLast24h).mockResolvedValue(29);
    pending([row, { id: "r2", pinId: "pin1", contactId: "c2" }]);
    const r = await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never);
    expect(r.started).toBe(1);
    expect(createRefLogoGroupSession).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createRefLogoGroupSession).mock.calls[0][1].logoIds).toHaveLength(3);
  });

  it("nhóm đã tắt nhận mẫu hoặc không còn là \"Có khách\" thì bỏ qua, không vẽ", async () => {
    pending([row]);
    m.zaloContact.findUnique.mockResolvedValue({ ...contact, sampleFeed: false });
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SKIPPED" }) }));
  });

  it("tài khoản Zalo chưa kết nối: để dòng chờ, không vẽ, không chiếm dòng", async () => {
    pending([row]);
    vi.mocked(getChatClient).mockResolvedValue(null as never);
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    const claimed = m.pinterestGroupDelivery.updateMany.mock.calls.some((c) => c[0].data?.status === "RUNNING");
    expect(claimed).toBe(false);
  });

  describe("thư mục khách chưa có logo: gửi nguyên ảnh pin (D230)", () => {
    it("mỗi nhịp chuyển mọi dòng chờ của nhóm chưa có logo sang chờ gửi, TRƯỚC bước gửi album", async () => {
      await runGroupFeed(settingsOf() as never);
      expect(rawHolds()).toHaveLength(1);
      const hold = rawHolds()[0];
      expect(hold.where.status).toBe("PENDING");
      // nhóm còn đủ điều kiện nhận mẫu và thư mục khách không có thương hiệu nào có logo
      expect(hold.where.contact).toEqual({ chatType: "GROUP", accountId: { not: null }, agentMode: "CUSTOMER", sampleFeed: true, customer: { brands: { none: { logos: { some: {} } } } } });
      expect(hold.data).toMatchObject({ status: "READY", rawPin: true, error: null });
      expect(hold.data.startedAt).toBeInstanceOf(Date);
      // không đặt giờ gửi thì ảnh đi ngay trong nhịp này: phải chuyển trước khi gọi bước gửi
      const holdAt = m.pinterestGroupDelivery.updateMany.mock.invocationCallOrder[0];
      expect(holdAt).toBeLessThan(vi.mocked(runFeedAlbums).mock.invocationCallOrder[0]);
    });

    it("không tốn lượt vẽ: hết hạn mức 24 giờ vẫn chuyển, không chờ hạn mức", async () => {
      vi.mocked(feedImagesLast24h).mockResolvedValue(30);
      const r = await runGroupFeed(settingsOf({ groupFeedDailyMax: 30 }) as never);
      expect(r.started).toBe(0);
      expect(rawHolds()).toHaveLength(1);
      expect(runFeedAlbums).toHaveBeenCalledTimes(1);
    });

    it("bước chuyển lỗi không chặn việc vẽ cho các nhóm đã có logo", async () => {
      m.pinterestGroupDelivery.updateMany.mockImplementation(async (a: Update) => {
        if (a.where.contact) throw new Error("db chập chờn");
        return { count: 1 };
      });
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      pending([row]);
      const r = await runGroupFeed(settingsOf() as never);
      spy.mockRestore();
      expect(r.started).toBe(1);
    });

    it("dòng tới lượt vẽ mới thấy thư mục trống (logo vừa bị xóa): cũng chuyển sang gửi nguyên ảnh pin, không vẽ, không tính lượt", async () => {
      pending([row]);
      m.brand.findMany.mockResolvedValue([{ id: "b5", name: "Rỗng", logos: [] }]);
      const r = await runGroupFeed(settingsOf() as never);
      expect(r.started).toBe(0);
      expect(createRefLogoSessions).not.toHaveBeenCalled();
      expect(createRefLogoGroupSession).not.toHaveBeenCalled();
      expect(m.zaloBotTask.create).not.toHaveBeenCalled();
      expect(rowUpdates()).toEqual([{ where: { id: "r1", status: "PENDING" }, data: expect.objectContaining({ status: "READY", rawPin: true, error: null }) }]);
      // không tải ảnh pin lúc này (tải lúc gửi), không ghi sự cố, không cần tới tài khoản quản trị
      expect(fetchPinJpeg).not.toHaveBeenCalled();
      expect(logIssue).not.toHaveBeenCalled();
      expect(m.user.findUnique).not.toHaveBeenCalled();
    });

    it("nhóm chưa có thư mục khách thì vẫn bỏ qua như trước", async () => {
      pending([row]);
      m.zaloContact.findUnique.mockResolvedValue({ ...contact, customerId: null });
      await runGroupFeed(settingsOf() as never);
      expect(rowUpdates()).toEqual([expect.objectContaining({ data: expect.objectContaining({ status: "SKIPPED", error: expect.stringContaining("chưa có thư mục khách") }) })]);
    });
  });

  it("quản trị viên chủ tài khoản Pinterest không còn hoạt động: dòng lỗi, không vẽ", async () => {
    pending([row]);
    m.user.findUnique.mockResolvedValue({ id: "admin1", email: "a@x.test", name: "Admin", role: "ADMIN", mustChangePassword: false, isActive: false });
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });

  it("hai nhịp chồng nhau: bên không chiếm được dòng thì không vẽ", async () => {
    pending([row]);
    m.pinterestGroupDelivery.updateMany.mockImplementation(async (a: { data?: { status?: string } }) => ({ count: a.data?.status === "RUNNING" ? 0 : 1 }));
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
  });

  it("không tải được ảnh pin: dòng lỗi và ghi nhật ký sự cố, không vẽ", async () => {
    pending([row]);
    vi.mocked(fetchPinJpeg).mockRejectedValueOnce(new Error("Pinterest trả lỗi 403"));
    await runGroupFeed(settingsOf() as never);
    expect(createRefLogoSessions).not.toHaveBeenCalled();
    expect(createRefLogoGroupSession).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: "TASK_FAILED", chatName: "Cà phê Gió", detail: expect.stringContaining("403") }));
  });

  it("không tạo được phiên ảnh (ví dụ hết hạn mức của quản trị viên): dòng lỗi kèm lý do, không trừ hạn mức", async () => {
    pending([row]);
    vi.mocked(createRefLogoGroupSession).mockResolvedValue({ error: "Hôm nay bạn đã dùng hết lượt." });
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(m.zaloBotTask.create).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("hết lượt") }));
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });

  it("tạo phiên ảnh ném lỗi: dòng lỗi, nhịp chạy không vỡ", async () => {
    pending([row]);
    vi.mocked(createRefLogoGroupSession).mockRejectedValue(new Error("kho ảnh lỗi"));
    const r = await runGroupFeed(settingsOf() as never);
    expect(r.started).toBe(0);
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("kho ảnh lỗi") }));
  });

  it("không bao giờ ném lỗi ra ngoài", async () => {
    m.pinterestGroupDelivery.findMany.mockRejectedValue(new Error("db sập"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runGroupFeed(settingsOf() as never)).resolves.toEqual({ started: 0 });
    spy.mockRestore();
  });
});
