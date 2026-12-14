import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: {
    pinterestBoard: { findMany: vi.fn(), updateMany: vi.fn() },
    pinterestAccount: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/env", () => ({ getPinterestConfig: vi.fn(() => ({ clientId: "c" })) }));
vi.mock("@/lib/jobs/throttle", () => ({ once: <T,>(_k: string, fn: () => Promise<T>) => fn(), shared: () => ({ zaloSend: <T,>(fn: () => Promise<T>) => fn() }) }));
vi.mock("@/lib/zalo", () => ({ getBotClient: vi.fn(), NO_BOT_MESSAGE: "x" }));
vi.mock("@/lib/zalo/client", () => ({ ZaloError: class extends Error {} }));
vi.mock("@/lib/zalo/settings", () => ({ getZaloSettings: vi.fn() }));
vi.mock("./client", () => ({ isPinterestRateLimit: () => false }));
vi.mock("./pin-image", () => ({ fetchPinJpeg: vi.fn() }));
vi.mock("./feed-queue", () => ({ queuePinsForZalo: vi.fn(async (ids: string[]) => ids.length) }));
vi.mock("./group-feed", () => ({ queuePinsForGroups: vi.fn(async (ids: string[]) => ids.length), runGroupFeed: vi.fn(async () => ({ started: 0 })) }));
vi.mock("./sync", () => ({
  fetchBoards: vi.fn(),
  importBoardPins: vi.fn(),
  pinterestLock: () => <T,>(fn: () => Promise<T>) => fn(),
}));

import { db } from "@/lib/db";
import { getZaloSettings } from "@/lib/zalo/settings";
import { queuePinsForZalo } from "./feed-queue";
import { queuePinsForGroups, runGroupFeed } from "./group-feed";
import { fetchBoards, importBoardPins } from "./sync";
import { pollWatchedBoards, runFeedTick } from "./zalo-feed";

const m = db as unknown as {
  pinterestBoard: Record<"findMany" | "updateMany", ReturnType<typeof vi.fn>>;
  pinterestAccount: Record<"findUnique" | "update", ReturnType<typeof vi.fn>>;
};

const recent = () => new Date(Date.now() - 60_000);
const board = (over: Record<string, unknown> = {}) => ({ id: "b1", pinterestBoardId: "pb1", pinsStamp: "old", feedCheckedAt: recent(), zaloFeed: false, groupFeed: false, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  // trạng thái của vòng theo dõi nằm trên globalThis (board vừa đổi dấu còn được tải lại thêm vài vòng): mỗi test bắt đầu sạch
  delete (globalThis as { __pinFeedWatch?: unknown }).__pinFeedWatch;
  m.pinterestBoard.findMany.mockReset();
  m.pinterestBoard.updateMany.mockResolvedValue({ count: 0 });
  m.pinterestAccount.findUnique.mockResolvedValue({ id: "a1", feedError: null });
  vi.mocked(fetchBoards).mockResolvedValue([{ id: "pb1", pin_count: 5, board_pins_modified_at: "2026-12-15T00:00:00Z" }] as never);
  vi.mocked(importBoardPins).mockResolvedValue({ imported: 2, fresh: ["p1", "p2"] });
});

/** findMany lần 1 = các tài khoản có board đang theo dõi, lần 2 = các board của tài khoản đó. */
function watching(b: ReturnType<typeof board>) {
  m.pinterestBoard.findMany.mockResolvedValueOnce([{ accountId: "a1" }]).mockResolvedValueOnce([b]);
}

describe("pollWatchedBoards", () => {
  it("board chỉ bật vẽ lại logo: xếp hàng cho nhóm Zalo cá nhân, không gửi vào nhóm của bot", async () => {
    watching(board({ groupFeed: true }));
    const r = await pollWatchedBoards({ zalo: true });
    expect(queuePinsForGroups).toHaveBeenCalledWith(["p1", "p2"]);
    expect(queuePinsForZalo).not.toHaveBeenCalled();
    expect(r.queued).toBe(2);
  });

  it("board chỉ bật gửi pin vào nhóm của bot: như cũ, không vẽ lại logo", async () => {
    watching(board({ zaloFeed: true }));
    await pollWatchedBoards({ zalo: true });
    expect(queuePinsForZalo).toHaveBeenCalledWith(["p1", "p2"]);
    expect(queuePinsForGroups).not.toHaveBeenCalled();
  });

  it("board bật cả hai: làm cả hai việc", async () => {
    watching(board({ zaloFeed: true, groupFeed: true }));
    const r = await pollWatchedBoards({ zalo: true });
    expect(queuePinsForZalo).toHaveBeenCalledTimes(1);
    expect(queuePinsForGroups).toHaveBeenCalledTimes(1);
    expect(r.queued).toBe(4);
  });

  it("công tắc \"Gửi mẫu Pinterest mới vào nhóm\" tắt: chỉ hỏi các board vẽ lại logo, và không gửi vào nhóm của bot", async () => {
    watching(board({ zaloFeed: true, groupFeed: true }));
    await pollWatchedBoards({ zalo: false });
    const where = m.pinterestBoard.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ groupFeed: true }]);
    expect(queuePinsForZalo).not.toHaveBeenCalled();
    expect(queuePinsForGroups).toHaveBeenCalledTimes(1);
  });

  it("mặc định (không truyền gì) vẫn theo dõi cả board gửi vào nhóm của bot như trước", async () => {
    watching(board({ zaloFeed: true }));
    await pollWatchedBoards();
    expect(m.pinterestBoard.findMany.mock.calls[0][0].where.OR).toEqual([{ zaloFeed: true }, { groupFeed: true }]);
    expect(queuePinsForZalo).toHaveBeenCalled();
  });

  it("việc theo dõi bị ngắt quãng (chưa xem lần nào): chỉ nhập pin, không xếp hàng gì cả", async () => {
    watching(board({ groupFeed: true, zaloFeed: true, feedCheckedAt: null }));
    const r = await pollWatchedBoards({ zalo: true });
    expect(importBoardPins).toHaveBeenCalled();
    expect(queuePinsForGroups).not.toHaveBeenCalled();
    expect(queuePinsForZalo).not.toHaveBeenCalled();
    expect(r.queued).toBe(0);
  });

  it("board không đổi dấu thì không tải lại pin", async () => {
    watching(board({ groupFeed: true, pinsStamp: "5|" + Date.parse("2026-12-15T00:00:00Z") }));
    await pollWatchedBoards({ zalo: true });
    expect(importBoardPins).not.toHaveBeenCalled();
    expect(queuePinsForGroups).not.toHaveBeenCalled();
  });
});

describe("runFeedTick", () => {
  it("Zalo tắt: không hỏi Pinterest, không vẽ gì", async () => {
    vi.mocked(getZaloSettings).mockResolvedValue({ enabled: false, pinFeed: true, pinFeedIntervalSec: 30 } as never);
    await runFeedTick();
    expect(m.pinterestBoard.findMany).not.toHaveBeenCalled();
    expect(runGroupFeed).not.toHaveBeenCalled();
  });

  it("công tắc gửi pin vào nhóm của bot tắt vẫn chạy việc vẽ lại logo", async () => {
    vi.mocked(getZaloSettings).mockResolvedValue({ enabled: true, pinFeed: false, pinFeedIntervalSec: 30 } as never);
    m.pinterestBoard.findMany.mockResolvedValue([]);
    await runFeedTick(Date.now() + 1e9);
    expect(runGroupFeed).toHaveBeenCalledTimes(1);
  });
});
