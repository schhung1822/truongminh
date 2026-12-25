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
  albumRowsDue,
  DEFAULT_GROUP_FEED_SLOTS,
  lastSlotAt,
  nextSlotAt,
  normalizeFeedText,
  normalizeSlots,
  pickFeedLogos,
  SLOT_GRACE_MS,
  SLOT_OPEN_MS,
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
  it("logo gốc của thương hiệu (D211) đứng trước và đại diện cho cả thương hiệu: không lấy các biến thể", () => {
    const b = (id: string, name: string, lid: string, day: number, originalOfBrand: string | null = null) => ({ id, name, logos: [{ id: lid, createdAt: d(day), originalOfBrand }] });
    const folder = [b("b1", "Gió Coffee chữ ký", "goc", 1, "Gió Coffee"), b("b2", "Gió Coffee khiên", "khien", 9), b("b3", "Gió Coffee nhãn chữ nhật", "nhan", 8), b("b4", "Tiệm Mai", "mai", 5), b("b5", "Mưa Núi", "mua", 7)];
    expect(pickFeedLogos(folder).map((x) => x.logoId)).toEqual(["goc", "mua", "mai"]);
    expect(pickFeedLogos(folder, 1)).toEqual([{ brandId: "b1", brandName: "Gió Coffee chữ ký", logoId: "goc" }]);
    // không đánh dấu gì thì như cũ: mới nhất trước
    expect(pickFeedLogos(folder.map((x) => ({ ...x, logos: x.logos.map((l) => ({ ...l, originalOfBrand: null })) }))).map((x) => x.logoId)).toEqual(["khien", "nhan", "mua"]);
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

describe("khung giờ gửi (D197)", () => {
  const TZ = "Asia/Ho_Chi_Minh"; // UTC+7: 9h = 02:00Z, 15h = 08:00Z, 20h = 13:00Z
  const SLOTS = DEFAULT_GROUP_FEED_SLOTS;
  /** thời điểm theo giờ Việt Nam của ngày 15/12/2026 (ngày khác thì truyền `day`) */
  const vn = (h: number, min = 0, day = 15) => Date.UTC(2026, 11, day, h - 7, min);
  const at = (h: number, min = 0, day = 15) => new Date(vn(h, min, day));

  it("mặc định gửi lúc 9h, 15h và 20h", () => {
    expect(DEFAULT_GROUP_FEED_SLOTS).toEqual(["09:00", "15:00", "20:00"]);
  });

  it("normalizeSlots: bỏ giờ trùng, giờ sai dạng, và xếp từ sớm tới muộn", () => {
    expect(normalizeSlots(["20:00", "09:00", " 15:00 ", "09:00"])).toEqual(["09:00", "15:00", "20:00"]);
    expect(normalizeSlots(["9:00", "24:00", "12:60", "", "abc", "07:30"])).toEqual(["07:30"]);
    expect(normalizeSlots([])).toEqual([]);
  });

  it("lastSlotAt: khung giờ gần nhất đã tới, tính theo giờ Việt Nam", () => {
    expect(lastSlotAt(SLOTS, vn(9, 0), TZ)).toBe(vn(9));
    expect(lastSlotAt(SLOTS, vn(14, 59), TZ)).toBe(vn(9));
    expect(lastSlotAt(SLOTS, vn(15, 1), TZ)).toBe(vn(15));
    expect(lastSlotAt(SLOTS, vn(23, 30), TZ)).toBe(vn(20));
  });

  it("lastSlotAt: sáng sớm chưa tới khung nào thì là khung cuối của hôm trước", () => {
    expect(lastSlotAt(SLOTS, vn(8, 30), TZ)).toBe(vn(20, 0, 14));
    expect(lastSlotAt(SLOTS, vn(0, 5), TZ)).toBe(vn(20, 0, 14));
  });

  it("nextSlotAt: khung giờ kế tiếp, qua đêm thì là khung đầu của hôm sau", () => {
    expect(nextSlotAt(SLOTS, vn(8, 30), TZ)).toBe(vn(9));
    expect(nextSlotAt(SLOTS, vn(9, 0), TZ)).toBe(vn(15));
    expect(nextSlotAt(SLOTS, vn(21, 0), TZ)).toBe(vn(9, 0, 16));
  });

  it("không đặt giờ nào thì không có khung giờ", () => {
    expect(lastSlotAt([], vn(10), TZ)).toBeNull();
    expect(nextSlotAt([], vn(10), TZ)).toBeNull();
  });

  describe("albumRowsDue", () => {
    const ready = (id: string, queued: Date) => ({ id, status: "READY", queuedAt: queued, finishedAt: null });
    const running = (id: string, queued: Date) => ({ id, status: "RUNNING", queuedAt: queued, finishedAt: null });
    const sent = (id: string, queued: Date, finished: Date) => ({ id, status: "SENT", queuedAt: queued, finishedAt: finished });

    it("chưa tới giờ thì chưa gửi: mẫu lưu lúc 10h chờ tới 15h", () => {
      const rows = [ready("a", at(10)), ready("b", at(11))];
      expect(albumRowsDue(rows, SLOTS, vn(14, 59), TZ)).toEqual([]);
      expect(albumRowsDue(rows, SLOTS, vn(15, 0), TZ)).toEqual(["a", "b"]);
    });

    it("tới giờ: mọi mẫu lưu trước giờ đó đi chung một lượt, theo thứ tự lưu", () => {
      const rows = [ready("c", at(13)), ready("a", at(10)), ready("b", at(11))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 0, 15) + 30_000, TZ)).toEqual(["a", "b", "c"]);
    });

    it("mẫu lưu SAU giờ gửi thuộc về khung kế tiếp", () => {
      const rows = [ready("a", at(14)), ready("late", at(15, 5))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 10), TZ)).toEqual(["a"]);
      expect(albumRowsDue([ready("late", at(15, 5))], SLOTS, vn(15, 10), TZ)).toEqual([]);
      expect(albumRowsDue([ready("late", at(15, 5))], SLOTS, vn(20, 0), TZ)).toEqual(["late"]);
    });

    it("mẫu lưu buổi tối sau 20h đi lúc 9h sáng hôm sau", () => {
      const rows = [ready("a", at(21))];
      expect(albumRowsDue(rows, SLOTS, vn(23, 0), TZ)).toEqual([]);
      expect(albumRowsDue(rows, SLOTS, vn(9, 0, 16), TZ)).toEqual(["a"]);
    });

    it("tới giờ mà còn ảnh của khung này đang vẽ dở thì chờ, vẽ xong là đi chung một album", () => {
      const rows = [ready("a", at(10)), running("b", at(14, 58))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 2), TZ)).toEqual([]);
      const done = [ready("a", at(10)), ready("b", at(14, 58))];
      expect(albumRowsDue(done, SLOTS, vn(15, 4), TZ)).toEqual(["a", "b"]);
    });

    it("ảnh vẽ dở quá lâu thì không chờ nữa: hết thời gian chờ là gửi phần đã xong", () => {
      const rows = [ready("a", at(10)), running("b", at(14, 58))];
      expect(albumRowsDue(rows, SLOTS, vn(15) + SLOT_GRACE_MS - 1000, TZ)).toEqual([]);
      expect(albumRowsDue(rows, SLOTS, vn(15) + SLOT_GRACE_MS, TZ)).toEqual(["a"]);
    });

    it("ảnh đang vẽ của mẫu lưu sau giờ gửi không làm album phải chờ", () => {
      const rows = [ready("a", at(10)), running("b", at(15, 1))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 2), TZ)).toEqual(["a"]);
    });

    it("mỗi khung giờ một album cho mỗi nhóm: đã gửi rồi thì mẫu xong trễ để dành khung sau", () => {
      const rows = [sent("a", at(10), at(15, 20)), ready("b", at(14, 58))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 25), TZ)).toEqual([]);
      expect(albumRowsDue(rows, SLOTS, vn(20, 0), TZ)).toEqual(["b"]);
    });

    it("lượt gửi của khung trước không chặn khung này", () => {
      const rows = [sent("a", at(8), at(9, 0)), ready("b", at(10))];
      expect(albumRowsDue(rows, SLOTS, vn(15, 0), TZ)).toEqual(["b"]);
    });

    it("quá giờ gửi hơn một tiếng (máy chủ nghỉ, Zalo mất kết nối) thì để dành khung kế tiếp", () => {
      const rows = [ready("a", at(10))];
      expect(albumRowsDue(rows, SLOTS, vn(15) + SLOT_OPEN_MS, TZ)).toEqual(["a"]);
      expect(albumRowsDue(rows, SLOTS, vn(15) + SLOT_OPEN_MS + 1000, TZ)).toEqual([]);
      expect(albumRowsDue(rows, SLOTS, vn(20, 0), TZ)).toEqual(["a"]);
    });

    it("không đặt giờ nào: mọi ảnh đang chờ đi ngay (kể cả ảnh bị giữ từ lúc còn đặt giờ)", () => {
      const rows = [ready("b", at(11)), ready("a", at(10)), running("c", at(11))];
      expect(albumRowsDue(rows, [], vn(11, 30), TZ)).toEqual(["a", "b"]);
    });

    it("không có dòng nào đang chờ thì không gửi gì", () => {
      expect(albumRowsDue([], SLOTS, vn(15), TZ)).toEqual([]);
      expect(albumRowsDue([running("a", at(10))], SLOTS, vn(15), TZ)).toEqual([]);
    });

    it("đổi giờ gửi là có hiệu lực ngay: đặt 12:30 thì mẫu lưu 10h đi lúc 12:30", () => {
      const rows = [ready("a", at(10))];
      expect(albumRowsDue(rows, ["12:30"], vn(12, 29), TZ)).toEqual([]);
      expect(albumRowsDue(rows, ["12:30"], vn(12, 30), TZ)).toEqual(["a"]);
    });
  });
});
