import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    zaloContact: { findUnique: vi.fn() },
    pinterestGroupDelivery: { updateMany: vi.fn() },
  },
}));
vi.mock("./issues", () => ({ logIssue: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/pinterest/group-feed-settle", () => ({ settleFeed: vi.fn().mockResolvedValue(undefined) }));

import { db } from "@/lib/db";
import { settleFeed } from "@/lib/pinterest/group-feed-settle";
import { ZaloError } from "../client";
import { deliverFeed, type FeedDeliveryDeps } from "./feed-delivery";
import { logIssue } from "./issues";

const m = db as unknown as {
  zaloContact: { findUnique: ReturnType<typeof vi.fn> };
  pinterestGroupDelivery: { updateMany: ReturnType<typeof vi.fn> };
};

const task = { id: "t1", chatId: "p:acc:g1", feedId: "f1", brandName: "Gió Biển" };
const rows = [
  { id: "i1", finalPath: "a.webp" },
  { id: "i2", finalPath: "b.webp" },
];
const eligible = { displayName: "Cà phê Gió", chatType: "GROUP", accountId: "acc", agentMode: "CUSTOMER", sampleFeed: true, customerId: "k1" };

function makeDeps(over: Partial<FeedDeliveryDeps> = {}) {
  const sent: string[] = [];
  const say = vi.fn().mockResolvedValue(true);
  const client = {
    sendPhoto: vi.fn(async () => ({ message_id: "m" })),
    sendPhotos: vi.fn(async ({ images }: { images: unknown[] }) => {
      sent.push(`album:${images.length}`);
      return { message_id: "m" };
    }),
  };
  const deps: FeedDeliveryDeps = {
    say,
    getClient: vi.fn().mockResolvedValue(client),
    settings: vi.fn().mockResolvedValue({ enabled: true, groupFeedText: "Bên em có mẫu mới bên mình tham khảo xem ạ", groupFeedSlots: [], sendGapMs: 0 }),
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

const finish = () => vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  vi.clearAllMocks();
  m.zaloContact.findUnique.mockResolvedValue(eligible);
  m.pinterestGroupDelivery.updateMany.mockResolvedValue({ count: 1 });
});

describe("deliverFeed", () => {
  it("gửi câu mở đầu rồi album ảnh, không tag ai, và chốt kết quả", async () => {
    const { deps, say, client } = makeDeps();
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith("p:acc:g1", "Bên em có mẫu mới bên mình tham khảo xem ạ");
    expect(client.sendPhotos).toHaveBeenCalledTimes(1);
    expect(fin).toHaveBeenCalledWith("DONE", "Gửi 2/2 ảnh", null);
    expect(settleFeed).toHaveBeenCalledWith("f1", null);
    expect(logIssue).not.toHaveBeenCalled();
  });

  it("câu mở đầu chỉ đi một lần cho mỗi dòng: việc thứ hai (đã có introSentAt) không nói lại", async () => {
    m.pinterestGroupDelivery.updateMany.mockResolvedValue({ count: 0 });
    const { deps, say, client } = makeDeps();
    await deliverFeed(task, rows, finish(), deps);
    expect(say).not.toHaveBeenCalled();
    expect(client.sendPhotos).toHaveBeenCalledTimes(1);
    // chiếm câu mở đầu bằng một lệnh cập nhật có điều kiện (nguyên tử)
    expect(m.pinterestGroupDelivery.updateMany.mock.calls[0][0].where).toEqual({ id: "f1", introSentAt: null });
  });

  it("không ra ảnh nào: không nói gì vào nhóm, chỉ ghi nhật ký sự cố", async () => {
    const { deps, say, client } = makeDeps();
    const fin = finish();
    await deliverFeed(task, [], fin, deps);
    expect(say).not.toHaveBeenCalled();
    expect(client.sendPhoto).not.toHaveBeenCalled();
    expect(fin).toHaveBeenCalledWith("FAILED", null, "Không ra ảnh nào.");
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ kind: "TASK_FAILED", chatId: "p:acc:g1", isGroup: true, chatName: "Cà phê Gió" }));
    expect(settleFeed).toHaveBeenCalled();
  });

  it("nhóm vừa bị tắt nhận mẫu trong lúc ảnh đang vẽ: không gửi gì", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ ...eligible, sampleFeed: false });
    const { deps, say, client } = makeDeps();
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(say).not.toHaveBeenCalled();
    expect(client.sendPhotos).not.toHaveBeenCalled();
    expect(fin).toHaveBeenCalledWith("FAILED", null, expect.stringContaining("tắt nhận mẫu"));
  });

  it("nhóm đổi sang chế độ nội bộ cũng không gửi", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ ...eligible, agentMode: "INTERNAL" });
    const { deps, say } = makeDeps();
    await deliverFeed(task, rows, finish(), deps);
    expect(say).not.toHaveBeenCalled();
  });

  it("Zalo đang tắt: không gửi", async () => {
    const { deps, say } = makeDeps({ settings: vi.fn().mockResolvedValue({ enabled: false, groupFeedText: "x", groupFeedSlots: [], sendGapMs: 0 }) });
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(say).not.toHaveBeenCalled();
    expect(fin).toHaveBeenCalledWith("FAILED", null, expect.stringContaining("Zalo đang tắt"));
  });

  it("tài khoản Zalo chưa kết nối: không nói gì vào nhóm, ghi nhật ký, và không chiếm câu mở đầu", async () => {
    const { deps, say } = makeDeps({ getClient: vi.fn().mockResolvedValue(null) });
    await deliverFeed(task, rows, finish(), deps);
    expect(say).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).not.toHaveBeenCalled();
    expect(logIssue).toHaveBeenCalledTimes(1);
  });

  it("gửi ảnh lỗi hết: không báo lỗi vào nhóm (chỉ nhật ký), việc đóng là FAILED", async () => {
    const { deps, say, client } = makeDeps();
    client.sendPhotos.mockRejectedValue(new ZaloError("bị chặn", 429, false));
    client.sendPhoto.mockRejectedValue(new ZaloError("bị chặn", 429, false));
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    // chỉ có đúng một tin chữ vào nhóm: câu mở đầu; không có lời xin lỗi
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][1]).toBe("Bên em có mẫu mới bên mình tham khảo xem ạ");
    expect(fin).toHaveBeenCalledWith("FAILED", "Gửi 0/2 ảnh", expect.any(String));
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("0/2") }));
  });

  it("một ảnh của bộ vẽ không ra: vẫn gửi các ảnh còn lại, ghi nhật ký", async () => {
    const { deps, client } = makeDeps();
    const fin = finish();
    await deliverFeed({ ...task, missing: 1 }, rows, fin, deps);
    expect(client.sendPhotos).toHaveBeenCalledTimes(1);
    expect(fin).toHaveBeenCalledWith("DONE", "Gửi 2/3 ảnh", "1 ảnh vẽ không ra");
    expect(logIssue).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("2/3") }));
  });

  it("một ảnh không đọc được thì các ảnh còn lại vẫn đi, việc vẫn tính là xong", async () => {
    let n = 0;
    const { deps, client } = makeDeps({
      loadJpeg: vi.fn(async () => {
        if (n++ === 0) throw new Error("hỏng");
        return Buffer.from("ok");
      }),
    });
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(client.sendPhoto).toHaveBeenCalledTimes(1);
    expect(fin).toHaveBeenCalledWith("DONE", "Gửi 1/2 ảnh", expect.any(String));
    expect(logIssue).toHaveBeenCalledTimes(1);
  });
});

describe("deliverFeed khi có đặt giờ gửi (D197)", () => {
  const slotted = () => makeDeps({ settings: vi.fn().mockResolvedValue({ enabled: true, groupFeedText: "Bên em có mẫu mới bên mình tham khảo xem ạ", groupFeedSlots: ["09:00", "15:00", "20:00"], sendGapMs: 0 }) });

  it("ảnh vẽ xong KHÔNG vào nhóm ngay: dòng chuyển sang chờ giờ gửi, việc đóng lại, không nói gì vào nhóm", async () => {
    const { deps, say, client } = slotted();
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(say).not.toHaveBeenCalled();
    expect(client.sendPhotos).not.toHaveBeenCalled();
    expect(client.sendPhoto).not.toHaveBeenCalled();
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledTimes(1);
    expect(m.pinterestGroupDelivery.updateMany).toHaveBeenCalledWith({ where: { id: "f1", status: "RUNNING" }, data: { status: "READY", error: null } });
    expect(fin).toHaveBeenCalledWith("DONE", "Vẽ xong 2/2 ảnh, chờ giờ gửi", null);
    // không chốt dòng là "đã gửi", và chưa chiếm câu mở đầu
    expect(settleFeed).not.toHaveBeenCalled();
    expect(logIssue).not.toHaveBeenCalled();
  });

  it("dòng chuyển sang chờ TRƯỚC khi việc đóng lại (lượt quét không kịp chốt nhầm là đã gửi)", async () => {
    const { deps } = slotted();
    const order: string[] = [];
    m.pinterestGroupDelivery.updateMany.mockImplementation(async () => {
      order.push("row");
      return { count: 1 };
    });
    const fin = vi.fn(async () => {
      order.push("task");
    });
    await deliverFeed(task, rows, fin, deps);
    expect(order).toEqual(["row", "task"]);
  });

  it("chưa cần tài khoản Zalo kết nối ở bước này: ảnh vẫn được giữ lại chờ giờ gửi", async () => {
    const { deps } = makeDeps({
      getClient: vi.fn().mockResolvedValue(null),
      settings: vi.fn().mockResolvedValue({ enabled: true, groupFeedText: "x", groupFeedSlots: ["09:00"], sendGapMs: 0 }),
    });
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(fin).toHaveBeenCalledWith("DONE", expect.stringContaining("chờ giờ gửi"), null);
  });

  it("một ảnh của bộ vẽ không ra: các ảnh còn lại vẫn chờ giờ gửi, ghi nhật ký", async () => {
    const { deps } = slotted();
    const fin = finish();
    await deliverFeed({ ...task, missing: 1 }, rows, fin, deps);
    expect(fin).toHaveBeenCalledWith("DONE", "Vẽ xong 2/3 ảnh, chờ giờ gửi", "1 ảnh vẽ không ra");
    expect(logIssue).toHaveBeenCalledTimes(1);
  });

  it("không ra ảnh nào, hoặc nhóm vừa tắt nhận mẫu: không giữ gì, đóng là lỗi như trước", async () => {
    const a = slotted();
    const fin = finish();
    await deliverFeed(task, [], fin, a.deps);
    expect(fin).toHaveBeenCalledWith("FAILED", null, "Không ra ảnh nào.");
    expect(m.pinterestGroupDelivery.updateMany).not.toHaveBeenCalled();

    m.zaloContact.findUnique.mockResolvedValue({ ...eligible, sampleFeed: false });
    const fin2 = finish();
    await deliverFeed(task, rows, fin2, slotted().deps);
    expect(fin2).toHaveBeenCalledWith("FAILED", null, expect.stringContaining("tắt nhận mẫu"));
    expect(m.pinterestGroupDelivery.updateMany).not.toHaveBeenCalled();
  });

  it("dòng đã bị đóng trước khi ảnh vẽ xong (quá hạn): không giữ, việc đóng là lỗi", async () => {
    m.pinterestGroupDelivery.updateMany.mockResolvedValue({ count: 0 });
    const { deps, say } = slotted();
    const fin = finish();
    await deliverFeed(task, rows, fin, deps);
    expect(say).not.toHaveBeenCalled();
    expect(fin).toHaveBeenCalledWith("FAILED", null, expect.stringContaining("đã đóng"));
  });
});
