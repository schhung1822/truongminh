import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    zaloContact: { findUnique: vi.fn() },
    pinterestGroupDelivery: { updateMany: vi.fn(), findMany: vi.fn() },
    zaloBotTask: { findMany: vi.fn() },
    generatedImage: { findMany: vi.fn() },
  },
}));
vi.mock("./issues", () => ({ logIssue: vi.fn().mockResolvedValue(undefined) }));

import { db } from "@/lib/db";
import { ZaloError } from "../client";
import { sendDueAlbums } from "./feed-album";
import type { FeedDeliveryDeps } from "./feed-delivery";
import { logIssue } from "./issues";

const m = db as unknown as {
  zaloContact: { findUnique: ReturnType<typeof vi.fn> };
  pinterestGroupDelivery: Record<"updateMany" | "findMany", ReturnType<typeof vi.fn>>;
  zaloBotTask: { findMany: ReturnType<typeof vi.fn> };
  generatedImage: { findMany: ReturnType<typeof vi.fn> };
};

const TZ = "Asia/Ho_Chi_Minh";
const SLOTS = ["09:00", "15:00", "20:00"];
/** thời điểm theo giờ Việt Nam của ngày 15/12/2026 */
const vn = (h: number, min = 0) => Date.UTC(2026, 11, 15, h - 7, min);
const INTRO = "Bên em có mẫu mới bên mình tham khảo xem ạ";

type Row = { id: string; contactId: string; status: string; queuedAt: Date; finishedAt: Date | null };
const ready = (id: string, contactId: string, h: number, min = 0): Row => ({ id, contactId, status: "READY", queuedAt: new Date(vn(h, min)), finishedAt: null });
const contactOf = (id: string) => ({ chatId: `p:acc:${id}`, displayName: `Nhóm ${id}`, chatType: "GROUP", accountId: "acc", agentMode: "CUSTOMER", sampleFeed: true, customerId: "k1" });
const image = (id: string, sessionId: string, n = 0) => ({ id, sessionId, finalPath: `${id}.webp`, materialId: null, variantIndex: n, createdAt: new Date(vn(8) + n), sheet: null });

/** `ready` = các dòng đang chờ; `around` = dòng còn đang vẽ hoặc vừa gửi của cùng các nhóm đó. */
function rowsAre(readyRows: Row[], around: Row[] = []) {
  m.pinterestGroupDelivery.findMany.mockResolvedValueOnce(readyRows).mockResolvedValueOnce(around);
}
/** Dòng gửi nguyên ảnh pin (D230) của album sắp gửi: lượt findMany thứ ba, gọi sau `rowsAre`. Không gọi = album không có dòng nào như vậy. */
const rawPinsAre = (...ids: string[]) => m.pinterestGroupDelivery.findMany.mockResolvedValueOnce(ids.map((id) => rawPin(id)));
const rawPin = (id: string) => ({ id, pin: { pinterestPinId: `pin${id}`, sourceImageUrl: `https://i.pinimg.com/originals/${id}.jpg` } });

function makeDeps(over: Partial<FeedDeliveryDeps> = {}, slots: string[] = SLOTS) {
  const sent: string[] = [];
  const say = vi.fn().mockResolvedValue(true);
  const client = {
    sendPhoto: vi.fn(async ({ fileName }: { fileName: string }) => {
      sent.push(`one:${fileName}`);
      return { message_id: "m" };
    }),
    sendPhotos: vi.fn(async ({ images }: { images: { fileName: string }[] }) => {
      sent.push(`album:${images.map((i) => i.fileName).join(",")}`);
      return { message_id: "m" };
    }),
  };
  const deps: FeedDeliveryDeps = {
    say,
    getClient: vi.fn().mockResolvedValue(client),
    settings: vi.fn().mockResolvedValue({ enabled: true, groupFeedText: INTRO, groupFeedSlots: slots, sendGapMs: 0 }),
    loadJpeg: vi.fn().mockResolvedValue(Buffer.from("jpeg")),
    loadPin: vi.fn().mockResolvedValue(Buffer.from("pin")),
    gate: (fn) => fn(),
    sleep: async () => {},
    retryDelaysMs: [],
    stopCodes: new Set([401, 429]),
    ...over,
  };
  return { deps, say, client, sent };
}

const closes = () => m.pinterestGroupDelivery.updateMany.mock.calls.map((c) => c[0]).filter((a) => a.data?.finishedAt && a.where?.id);
const statusesSet = () => m.pinterestGroupDelivery.updateMany.mock.calls.map((c) => c[0].data?.status).filter(Boolean);

beforeEach(() => {
  vi.clearAllMocks();
  m.pinterestGroupDelivery.findMany.mockReset();
  m.pinterestGroupDelivery.findMany.mockResolvedValue([]);
  m.pinterestGroupDelivery.updateMany.mockResolvedValue({ count: 1 });
  m.zaloContact.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => contactOf(where.id));
  m.zaloBotTask.findMany.mockResolvedValue([]);
  m.generatedImage.findMany.mockResolvedValue([]);
});

describe("sendDueAlbums", () => {
  it("chưa tới giờ gửi: ảnh nằm chờ, không gì vào nhóm", async () => {
    rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11)]);
    const { deps, say, client } = makeDeps();
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(14, 30) });
    expect(r).toEqual({ albums: 0, images: 0 });
    expect(say).not.toHaveBeenCalled();
    expect(client.sendPhotos).not.toHaveBeenCalled();
    expect(statusesSet()).not.toContain("SENDING");
  });

  it("tới giờ: các mẫu lưu trước giờ đó của một nhóm đi chung MỘT album kèm đúng một câu mở đầu", async () => {
    rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11), ready("r3", "c1", 13)]);
    m.zaloBotTask.findMany.mockResolvedValue([
      { feedId: "r1", sessionId: "s1" },
      { feedId: "r2", sessionId: "s2" },
      { feedId: "r3", sessionId: "s3" },
    ]);
    // trả về lộn xộn: album phải theo thứ tự pin được lưu, trong một pin theo thứ tự ảnh của phiên
    m.generatedImage.findMany.mockResolvedValue([image("i3", "s3"), image("i2b", "s2", 1), image("i1", "s1"), image("i2a", "s2", 0)]);
    const { deps, say, client, sent } = makeDeps();
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(r).toEqual({ albums: 1, images: 4 });
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith("p:acc:c1", INTRO);
    expect(client.sendPhotos).toHaveBeenCalledTimes(1);
    expect(sent).toEqual(["album:i1.jpg,i2a.jpg,i2b.jpg,i3.jpg"]);
    // chiếm dòng trước khi gửi, gửi xong thì đóng là đã gửi
    expect(statusesSet()).toEqual(expect.arrayContaining(["SENDING", "SENT"]));
    const done = closes().find((a) => a.data.status === "SENT");
    expect(done?.where.id).toEqual({ in: ["r1", "r2", "r3"] });
    expect(done?.data.error).toBeNull();
    expect(logIssue).not.toHaveBeenCalled();
  });

  it("câu mở đầu đi trước ảnh", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r1", sessionId: "s1" }]);
    m.generatedImage.findMany.mockResolvedValue([image("i1", "s1"), image("i2", "s1", 1)]);
    const order: string[] = [];
    const { deps, say, client } = makeDeps();
    say.mockImplementation(async () => {
      order.push("say");
      return true;
    });
    client.sendPhotos.mockImplementation(async () => {
      order.push("album");
      return { message_id: "m" };
    });
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(order).toEqual(["say", "album"]);
  });

  it("nhiều nhóm: mỗi nhóm một album và một câu mở đầu riêng", async () => {
    rowsAre([ready("r1", "c1", 10), ready("r2", "c2", 10), ready("r3", "c1", 11), ready("r4", "c2", 11)]);
    m.zaloBotTask.findMany.mockImplementation(async ({ where }: { where: { feedId: { in: string[] } } }) => where.feedId.in.map((id) => ({ feedId: id, sessionId: `s-${id}` })));
    m.generatedImage.findMany.mockImplementation(async ({ where }: { where: { sessionId: { in: string[] } } }) => where.sessionId.in.map((sid) => image(`i-${sid}`, sid)));
    const { deps, say, client } = makeDeps();
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 1) });
    expect(r).toEqual({ albums: 2, images: 4 });
    expect(say.mock.calls.map((c) => c[0])).toEqual(["p:acc:c1", "p:acc:c2"]);
    expect(client.sendPhotos).toHaveBeenCalledTimes(2);
  });

  it("mẫu lưu sau giờ gửi ở lại chờ khung kế tiếp, không đi kèm album này", async () => {
    rowsAre([ready("r1", "c1", 10), ready("late", "c1", 15, 3)]);
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r1", sessionId: "s1" }]);
    m.generatedImage.findMany.mockResolvedValue([image("i1", "s1")]);
    const { deps } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 5) });
    expect(m.zaloBotTask.findMany.mock.calls[0][0].where.feedId.in).toEqual(["r1"]);
    const claim = m.pinterestGroupDelivery.updateMany.mock.calls.map((c) => c[0]).find((a) => a.data?.status === "SENDING");
    expect(claim?.where).toEqual({ id: { in: ["r1"] }, status: "READY" });
  });

  it("còn ảnh của khung này đang vẽ dở: chờ cho đủ rồi mới gửi", async () => {
    rowsAre([ready("r1", "c1", 10)], [{ id: "r2", contactId: "c1", status: "RUNNING", queuedAt: new Date(vn(14, 58)), finishedAt: null }]);
    const { deps, say } = makeDeps();
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 1) });
    expect(r.albums).toBe(0);
    expect(say).not.toHaveBeenCalled();
  });

  it("nhóm đã nhận album của khung giờ này rồi: mẫu xong trễ để dành khung sau", async () => {
    rowsAre([ready("r2", "c1", 14, 58)], [{ id: "r1", contactId: "c1", status: "SENT", queuedAt: new Date(vn(10)), finishedAt: new Date(vn(15, 20)) }]);
    const { deps, say } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 30) });
    expect(say).not.toHaveBeenCalled();
  });

  it("không đặt giờ nào: ảnh đang chờ (bị giữ từ lúc còn đặt giờ) đi ngay", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r1", sessionId: "s1" }]);
    m.generatedImage.findMany.mockResolvedValue([image("i1", "s1")]);
    const { deps, say, client } = makeDeps({}, []);
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(11, 30) });
    expect(r).toEqual({ albums: 1, images: 1 });
    expect(say).toHaveBeenCalledTimes(1);
    expect(client.sendPhoto).toHaveBeenCalledTimes(1); // một ảnh thì gửi như ảnh thường
  });

  it("nhóm bị tắt nhận mẫu trong lúc ảnh nằm chờ: không gửi, đóng là bỏ qua", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.zaloContact.findUnique.mockResolvedValue({ ...contactOf("c1"), sampleFeed: false });
    const { deps, say } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(say).not.toHaveBeenCalled();
    expect(closes()[0].data).toMatchObject({ status: "SKIPPED", error: expect.stringContaining("tắt nhận mẫu") });
  });

  it("tài khoản Zalo của nhóm chưa kết nối: để nguyên chờ nhịp sau, không đóng dòng", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    const { deps, say } = makeDeps({ getClient: vi.fn().mockResolvedValue(null) });
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(r.albums).toBe(0);
    expect(say).not.toHaveBeenCalled();
    expect(statusesSet()).toEqual(["FAILED", "FAILED"]); // chỉ có hai lệnh dọn dòng quá hạn ở đầu
    expect(closes()).toHaveLength(0);
  });

  it("dòng đã bị nhịp khác chiếm: không gửi lần hai", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.pinterestGroupDelivery.updateMany.mockImplementation(async (a: { data?: { status?: string } }) => ({ count: a.data?.status === "SENDING" ? 0 : 1 }));
    const { deps, say } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(say).not.toHaveBeenCalled();
    expect(m.zaloBotTask.findMany).not.toHaveBeenCalled();
  });

  it("không còn ảnh nào để gửi: không nói gì vào nhóm, đóng là lỗi", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r1", sessionId: "s1" }]);
    const { deps, say } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(say).not.toHaveBeenCalled();
    expect(closes()[0].data).toMatchObject({ status: "FAILED", error: expect.stringContaining("Không còn ảnh") });
  });

  it("gửi ảnh lỗi hết: không báo lỗi vào nhóm (chỉ nhật ký sự cố), dòng đóng là lỗi", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r1", sessionId: "s1" }]);
    m.generatedImage.findMany.mockResolvedValue([image("i1", "s1"), image("i2", "s1", 1)]);
    const { deps, say, client } = makeDeps();
    client.sendPhotos.mockRejectedValue(new ZaloError("bị chặn", 429, false));
    client.sendPhoto.mockRejectedValue(new ZaloError("bị chặn", 429, false));
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(r.albums).toBe(0);
    expect(say).toHaveBeenCalledTimes(1); // chỉ câu mở đầu, không có lời xin lỗi
    expect(closes()[0].data).toMatchObject({ status: "FAILED", error: expect.stringContaining("0/2") });
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: "TASK_FAILED", chatId: "p:acc:c1", detail: expect.stringContaining("0/2") }));
  });

  describe("thư mục khách chưa có logo: gửi nguyên ảnh pin (D230)", () => {
    it("tới giờ: nguyên ảnh các pin vào nhóm thành một album, kèm đúng một câu mở đầu như các nhóm khác", async () => {
      rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11)]);
      rawPinsAre("r1", "r2");
      const { deps, say, client, sent } = makeDeps();
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
      expect(r).toEqual({ albums: 1, images: 2 });
      expect(say).toHaveBeenCalledTimes(1);
      expect(say).toHaveBeenCalledWith("p:acc:c1", INTRO);
      expect(client.sendPhotos).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(["album:pin-pinr1.jpg,pin-pinr2.jpg"]);
      // ảnh lấy thẳng từ Pinterest, không có phiên ảnh nào để đọc
      expect(deps.loadPin).toHaveBeenCalledWith("https://i.pinimg.com/originals/r1.jpg");
      expect(deps.loadPin).toHaveBeenCalledWith("https://i.pinimg.com/originals/r2.jpg");
      expect(deps.loadJpeg).not.toHaveBeenCalled();
      expect(m.generatedImage.findMany).not.toHaveBeenCalled();
      const done = closes().find((a) => a.data.status === "SENT");
      expect(done?.where.id).toEqual({ in: ["r1", "r2"] });
      expect(done?.data.error).toBeNull();
      expect(logIssue).not.toHaveBeenCalled();
    });

    it("chỉ hỏi các dòng gửi nguyên ảnh pin trong số dòng của album", async () => {
      rowsAre([ready("r1", "c1", 10)]);
      rawPinsAre("r1");
      const { deps } = makeDeps();
      await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
      const asked = m.pinterestGroupDelivery.findMany.mock.calls[2][0];
      expect(asked.where).toEqual({ id: { in: ["r1"] }, rawPin: true });
    });

    it("chưa tới giờ gửi thì ảnh pin cũng nằm chờ, không tải ảnh, không nói gì", async () => {
      rowsAre([ready("r1", "c1", 10)]);
      const { deps, say } = makeDeps();
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(14, 30) });
      expect(r).toEqual({ albums: 0, images: 0 });
      expect(say).not.toHaveBeenCalled();
      expect(deps.loadPin).not.toHaveBeenCalled();
    });

    it("không đặt giờ nào: ảnh pin đi ngay", async () => {
      rowsAre([ready("r1", "c1", 10)]);
      rawPinsAre("r1");
      const { deps, say, sent } = makeDeps({}, []);
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(10, 1) });
      expect(r).toEqual({ albums: 1, images: 1 });
      expect(say).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(["one:pin-pinr1.jpg"]);
    });

    it("album lẫn ảnh vẽ lại và ảnh pin nguyên (thư mục vừa có logo đầu tiên): theo thứ tự pin được lưu", async () => {
      rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11), ready("r3", "c1", 12)]);
      rawPinsAre("r2");
      m.zaloBotTask.findMany.mockResolvedValue([
        { feedId: "r3", sessionId: "s3" },
        { feedId: "r1", sessionId: "s1" },
      ]);
      m.generatedImage.findMany.mockResolvedValue([image("i3", "s3"), image("i1b", "s1", 1), image("i1a", "s1", 0)]);
      const { deps, say, sent } = makeDeps();
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
      expect(r).toEqual({ albums: 1, images: 4 });
      expect(say).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(["album:i1a.jpg,i1b.jpg,pin-pinr2.jpg,i3.jpg"]);
    });

    it("một ảnh pin không tải được: đóng riêng dòng đó là lỗi và ghi nhật ký, ảnh còn lại vẫn vào nhóm", async () => {
      rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11)]);
      rawPinsAre("r1", "r2");
      const { deps, say, sent } = makeDeps({ loadPin: vi.fn().mockRejectedValueOnce(new Error("Pinterest trả lỗi khi tải ảnh (403).")).mockResolvedValue(Buffer.from("pin")) });
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
      expect(r).toEqual({ albums: 1, images: 1 });
      expect(say).toHaveBeenCalledTimes(1);
      expect(sent).toEqual(["one:pin-pinr2.jpg"]);
      const lost = closes().find((a) => a.data.status === "FAILED");
      expect(lost?.where.id).toEqual({ in: ["r1"] });
      expect(lost?.data.error).toContain("Không lấy được ảnh pin");
      expect(lost?.data.error).toContain("403");
      const done = closes().find((a) => a.data.status === "SENT");
      expect(done?.where.id).toEqual({ in: ["r2"] });
      expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: "TASK_FAILED", chatId: "p:acc:c1", detail: expect.stringContaining("403") }));
    });

    it("mọi ảnh pin đều không tải được: KHÔNG nói câu mở đầu vào nhóm, các dòng đóng là lỗi", async () => {
      rowsAre([ready("r1", "c1", 10), ready("r2", "c1", 11)]);
      rawPinsAre("r1", "r2");
      const { deps, say, client } = makeDeps({ loadPin: vi.fn().mockRejectedValue(new Error("Không tải được ảnh từ Pinterest.")) });
      const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
      expect(r).toEqual({ albums: 0, images: 0 });
      expect(say).not.toHaveBeenCalled();
      expect(client.sendPhoto).not.toHaveBeenCalled();
      expect(client.sendPhotos).not.toHaveBeenCalled();
      const lost = closes().filter((a) => a.data.status === "FAILED");
      expect(lost).toHaveLength(1);
      expect(lost[0].where.id).toEqual({ in: ["r1", "r2"] });
      expect(statusesSet()).not.toContain("SENT");
      expect(logIssue).toHaveBeenCalledTimes(1);
    });
  });

  it("Zalo đang tắt thì không gửi gì", async () => {
    rowsAre([ready("r1", "c1", 10)]);
    const { deps, say } = makeDeps({ settings: vi.fn().mockResolvedValue({ enabled: false, groupFeedText: INTRO, groupFeedSlots: SLOTS, sendGapMs: 0 }) });
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    expect(say).not.toHaveBeenCalled();
  });

  it("mỗi nhịp dọn dòng chờ quá 48 giờ và dòng kẹt ở bước đang gửi (máy chủ tắt giữa chừng), không gửi lại", async () => {
    const { deps } = makeDeps();
    await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    const [stale, stuck] = m.pinterestGroupDelivery.updateMany.mock.calls.map((c) => c[0]);
    expect(stale.where).toEqual({ status: "READY", queuedAt: { lt: new Date(vn(15, 0) - 48 * 3600_000) } });
    expect(stale.data.status).toBe("FAILED");
    expect(stuck.where).toEqual({ status: "SENDING", updatedAt: { lt: new Date(vn(15, 0) - 15 * 60_000) } });
    expect(stuck.data).toMatchObject({ status: "FAILED", error: expect.stringContaining("không gửi lại") });
  });

  it("một nhóm gửi lỗi bất ngờ không chặn nhóm sau", async () => {
    rowsAre([ready("r1", "c1", 10), ready("r2", "c2", 10)]);
    m.zaloContact.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "c1") throw new Error("db chập chờn");
      return contactOf(where.id);
    });
    m.zaloBotTask.findMany.mockResolvedValue([{ feedId: "r2", sessionId: "s2" }]);
    m.generatedImage.findMany.mockResolvedValue([image("i2", "s2")]);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, say } = makeDeps();
    const r = await sendDueAlbums(deps, { timeZone: TZ, now: vn(15, 0) });
    spy.mockRestore();
    expect(r.albums).toBe(1);
    expect(say).toHaveBeenCalledWith("p:acc:c2", INTRO);
  });
});
