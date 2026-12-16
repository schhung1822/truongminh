import { describe, expect, it } from "vitest";
import {
  DEFAULT_GROUP_FEED_TEXT,
  FEED_MAX_LOGOS_PER_GROUP,
  FEED_NO_TASK_MAX_MS,
  FEED_PENDING_MAX_MS,
  FEED_RUNNING_MAX_MS,
  feedBudget,
  feedOutcome,
  feedSkipReason,
  GROUP_FEED_TEXT_MAX,
  LEGACY_GROUP_FEED_TEXT,
  normalizeFeedText,
  pickFeedLogos,
  staleReason,
} from "./group-feed-plan";

const d = (day: number) => new Date(Date.UTC(2026, 11, day));
const ok = { chatType: "GROUP", accountId: "a1", agentMode: "CUSTOMER", sampleFeed: true, customerId: "k1" };

describe("feedSkipReason", () => {
  it("nhóm đủ điều kiện thì không có lý do", () => {
    expect(feedSkipReason(ok)).toBeNull();
  });
  it("mỗi thiếu sót có một lý do riêng", () => {
    expect(feedSkipReason(null)).toMatch(/không còn/);
    expect(feedSkipReason({ ...ok, chatType: "PRIVATE" })).toMatch(/Zalo cá nhân/);
    expect(feedSkipReason({ ...ok, accountId: null })).toMatch(/Zalo cá nhân/);
    expect(feedSkipReason({ ...ok, agentMode: null })).toMatch(/Có khách/);
    expect(feedSkipReason({ ...ok, agentMode: "INTERNAL" })).toMatch(/Có khách/);
    expect(feedSkipReason({ ...ok, sampleFeed: false })).toMatch(/tắt nhận mẫu/);
    expect(feedSkipReason({ ...ok, customerId: null })).toMatch(/thư mục khách/);
  });
});

describe("pickFeedLogos", () => {
  const brand = (id: string, logos: [string, number][]) => ({ id, name: `TH ${id}`, logos: logos.map(([lid, day]) => ({ id: lid, createdAt: d(day) })) });

  it("lấy các logo mới nhất của cả thư mục, tối đa 3, không phân theo thương hiệu (D176)", () => {
    const r = pickFeedLogos([brand("b1", [["l1", 1], ["l2", 5], ["l3", 3], ["l4", 4]])]);
    expect(r.map((x) => x.logoId)).toEqual(["l2", "l4", "l3"]);
    expect(r).toHaveLength(FEED_MAX_LOGOS_PER_GROUP);
    expect(r[0]).toEqual({ brandId: "b1", brandName: "TH b1", logoId: "l2" });
  });
  it("nhiều thương hiệu: xếp chung theo ngày thêm logo, mới nhất trước", () => {
    const r = pickFeedLogos([brand("b1", [["l1", 1], ["l5", 8]]), brand("b2", [["l2", 9]]), brand("b3", [["l3", 5]]), brand("b4", [["l4", 7]])]);
    expect(r.map((x) => x.logoId)).toEqual(["l2", "l5", "l4"]);
    expect(r.map((x) => x.brandId)).toEqual(["b2", "b1", "b4"]);
  });
  it("có ít thì lấy ít; thương hiệu chưa có logo thì bỏ; chưa có logo nào thì trả rỗng", () => {
    expect(pickFeedLogos([brand("b1", [["l1", 1]])]).map((x) => x.logoId)).toEqual(["l1"]);
    expect(pickFeedLogos([brand("b1", [["l1", 1]]), brand("b2", [["l2", 2]])]).map((x) => x.logoId)).toEqual(["l2", "l1"]);
    expect(pickFeedLogos([brand("b1", [])])).toEqual([]);
    expect(pickFeedLogos([])).toEqual([]);
    expect(pickFeedLogos([brand("b1", []), brand("b2", [["l2", 2]])]).map((x) => x.logoId)).toEqual(["l2"]);
  });
  it("kết quả không phụ thuộc thứ tự đầu vào khi hai logo cùng ngày", () => {
    const a = pickFeedLogos([brand("b2", [["l2", 4]]), brand("b1", [["l1", 4], ["l0", 4]])]);
    const b = pickFeedLogos([brand("b1", [["l0", 4], ["l1", 4]]), brand("b2", [["l2", 4]])]);
    expect(a).toEqual(b);
  });
  it("giới hạn tùy chỉnh", () => {
    expect(pickFeedLogos([brand("b1", [["l1", 1]]), brand("b2", [["l2", 2]])], 1).map((x) => x.logoId)).toEqual(["l2"]);
    expect(pickFeedLogos([brand("b1", [["l1", 1]])], 0)).toEqual([]);
  });
});

describe("feedBudget", () => {
  it("còn lại = mức - đã dùng, không âm", () => {
    expect(feedBudget(30, 12)).toBe(18);
    expect(feedBudget(30, 30)).toBe(0);
    expect(feedBudget(30, 45)).toBe(0);
    expect(feedBudget(30, -3)).toBe(30);
  });
});

describe("feedOutcome", () => {
  it("còn việc chạy hoặc đang gửi thì chưa xong", () => {
    expect(feedOutcome(["DONE", "RUNNING"])).toBe("OPEN");
    expect(feedOutcome(["DELIVERING"])).toBe("OPEN");
  });
  it("xong hết: có ít nhất một việc gửi được thì SENT", () => {
    expect(feedOutcome(["DONE", "FAILED"])).toBe("SENT");
    expect(feedOutcome(["DONE"])).toBe("SENT");
  });
  it("không việc nào gửi được, hoặc không có việc nào, là FAILED", () => {
    expect(feedOutcome(["FAILED", "FAILED"])).toBe("FAILED");
    expect(feedOutcome([])).toBe("FAILED");
  });
});

describe("staleReason", () => {
  const now = Date.UTC(2026, 11, 15, 12, 0, 0);
  const ago = (ms: number) => new Date(now - ms);
  it("PENDING quá 24 giờ thì bỏ, chưa tới thì còn hạn", () => {
    expect(staleReason({ status: "PENDING", queuedAt: ago(FEED_PENDING_MAX_MS + 1000), startedAt: null, tasks: 0 }, now)).toMatch(/24 giờ/);
    expect(staleReason({ status: "PENDING", queuedAt: ago(3600_000), startedAt: null, tasks: 0 }, now)).toBeNull();
  });
  it("RUNNING không có việc nào quá 10 phút thì đóng", () => {
    expect(staleReason({ status: "RUNNING", queuedAt: ago(3600_000), startedAt: ago(FEED_NO_TASK_MAX_MS + 1000), tasks: 0 }, now)).toMatch(/chưa tạo được việc nào/);
    expect(staleReason({ status: "RUNNING", queuedAt: ago(3600_000), startedAt: ago(60_000), tasks: 0 }, now)).toBeNull();
  });
  it("RUNNING có việc nhưng quá 1 giờ thì đóng; chưa tới thì giữ", () => {
    expect(staleReason({ status: "RUNNING", queuedAt: ago(3600_000), startedAt: ago(FEED_RUNNING_MAX_MS + 1000), tasks: 2 }, now)).toMatch(/1 giờ/);
    expect(staleReason({ status: "RUNNING", queuedAt: ago(3600_000), startedAt: ago(20 * 60_000), tasks: 2 }, now)).toBeNull();
  });
  it("dòng đã xong không bị đụng tới", () => {
    expect(staleReason({ status: "SENT", queuedAt: ago(9e9), startedAt: ago(9e9), tasks: 1 }, now)).toBeNull();
  });
});

describe("câu mở đầu gửi vào nhóm (D189)", () => {
  it("mặc định là câu trung tính, không gọi anh/chị/em vì hệ thống không biết người trong nhóm là ai", () => {
    expect(DEFAULT_GROUP_FEED_TEXT).toBe("Bên em có mẫu mới bên mình tham khảo xem ạ");
    expect(DEFAULT_GROUP_FEED_TEXT).not.toMatch(/\b(anh|chị)\b/i);
    expect(DEFAULT_GROUP_FEED_TEXT.length).toBeLessThanOrEqual(GROUP_FEED_TEXT_MAX);
  });

  it("câu mặc định cũ (gọi anh) đã lưu trong cài đặt thì đổi sang câu mới, kể cả thừa khoảng trắng", () => {
    expect(normalizeFeedText(LEGACY_GROUP_FEED_TEXT)).toBe(DEFAULT_GROUP_FEED_TEXT);
    expect(normalizeFeedText(`  ${LEGACY_GROUP_FEED_TEXT} `)).toBe(DEFAULT_GROUP_FEED_TEXT);
  });

  it("câu do người dùng tự viết thì giữ nguyên, kể cả khi có gọi anh", () => {
    expect(normalizeFeedText("Dạ chị Lan, bên em có mẫu mới ạ")).toBe("Dạ chị Lan, bên em có mẫu mới ạ");
    expect(normalizeFeedText("Bên em có mẫu mới anh tham khảo nhé")).toBe("Bên em có mẫu mới anh tham khảo nhé");
    expect(normalizeFeedText(DEFAULT_GROUP_FEED_TEXT)).toBe(DEFAULT_GROUP_FEED_TEXT);
  });
});
