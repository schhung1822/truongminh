import { describe, expect, it } from "vitest";
import { measurePosts, performanceNotes, slotOf, summarize, type SentPost } from "./care-stats";
import { normalizeTopic } from "./care-topics";

const at = (h: number, m = 0, day = 1) => new Date(Date.UTC(2026, 11, day, h, m));
const post = (id: string, sentAt: Date, extra: Partial<SentPost> = {}): SentPost => ({ id, sentAt, kind: "TEXT", topic: null, text: `bài ${id}`, ...extra });
const hourUtc = (d: Date) => d.getUTCHours();

describe("measurePosts", () => {
  it("tính tin của khách trong 24 giờ sau bài, bỏ tin nhân viên và tin không rõ người gửi", () => {
    const r = measurePosts(
      [post("a", at(8))],
      [
        { createdAt: at(8, 10), senderId: "khach1" },
        { createdAt: at(9), senderId: "khach1" },
        { createdAt: at(10), senderId: "khach2" },
        { createdAt: at(10, 5), senderId: "nv1" },
        { createdAt: at(10, 6), senderId: null },
        { createdAt: at(7, 59), senderId: "khach3" }, // trước khi đăng
        { createdAt: at(8, 0, 2), senderId: "khach4" }, // đúng 24 giờ sau: ngoài cửa sổ
      ],
      new Set(["nv1"]),
    );
    expect(r.get("a")).toEqual({ replies: 3, people: 2, firstReplyMin: 10 });
  });

  it("tin thuộc bài gần nhất trước nó, cửa sổ dừng khi bài kế tiếp được đăng", () => {
    const r = measurePosts(
      [post("b", at(19)), post("a", at(8))], // không theo thứ tự
      [
        { createdAt: at(12), senderId: "k1" },
        { createdAt: at(19, 30), senderId: "k2" },
        { createdAt: at(20), senderId: "k3" },
      ],
      new Set(),
    );
    expect(r.get("a")?.replies).toBe(1);
    expect(r.get("b")).toEqual({ replies: 2, people: 2, firstReplyMin: 30 });
  });

  it("bài không ai phản hồi", () => {
    expect(measurePosts([post("a", at(8))], [], new Set()).get("a")).toEqual({ replies: 0, people: 0, firstReplyMin: null });
  });

  it("bài đã có kết quả lưu sẵn (đã đo xong) thì dùng số đã lưu, không tính lại từ tin nhắn (D152)", () => {
    const stored = { replies: 4, people: 2, firstReplyMin: 7 };
    const r = measurePosts([post("a", at(8), { stored }), post("b", at(12))], [{ createdAt: at(12, 30), senderId: "khach1" }], new Set());
    expect(r.get("a")).toEqual(stored); // tin nhắn cũ đã bị dọn: số liệu vẫn còn
    expect(r.get("b")).toEqual({ replies: 1, people: 1, firstReplyMin: 30 });
  });
});

describe("summarize và performanceNotes", () => {
  const posts = [
    post("1", at(8), { topic: "TUONG_TAC" }),
    post("2", at(8, 0, 2), { topic: "TUONG_TAC" }),
    post("3", at(8, 0, 3), { topic: "TUONG_TAC", kind: "IMAGE" }),
    post("4", at(20), { topic: "MEO" }),
    post("5", at(20, 0, 2), { topic: "la" }),
  ];
  const results = new Map([
    ["1", { replies: 2, people: 2, firstReplyMin: 5 }],
    ["2", { replies: 1, people: 1, firstReplyMin: 9 }],
    ["3", { replies: 0, people: 0, firstReplyMin: null }],
    ["4", { replies: 0, people: 0, firstReplyMin: null }],
    ["5", { replies: 0, people: 0, firstReplyMin: null }],
  ]);

  it("chia theo loại, buổi, dạng; loại lạ tính là Khác; xếp tỉ lệ cao trước", () => {
    const s = summarize(posts, results, hourUtc, 3);
    expect(s).toMatchObject({ posts: 5, withReply: 2, replies: 3, people: 3 });
    expect(s.byTopic[0]).toMatchObject({ key: "TUONG_TAC", posts: 3, withReply: 2, replies: 3 });
    expect(s.byTopic.map((b) => b.key).sort()).toEqual(["KHAC", "MEO", "TUONG_TAC"]);
    expect(s.bySlot[0]).toMatchObject({ key: "SANG", posts: 3, withReply: 2 });
    expect(s.byKind.find((b) => b.key === "IMAGE")).toMatchObject({ posts: 1, withReply: 0 });
  });

  it("ghi chú cho AI chỉ nêu nhóm đủ 3 bài và các bài được phản hồi", () => {
    const notes = performanceNotes(summarize(posts, results, hourUtc), [
      { text: "bài 1", replies: 2 },
      { text: "bài 2", replies: 1 },
      { text: "bài 3", replies: 0 },
    ]);
    expect(notes).toContain("5 bài, 40% bài có khách phản hồi");
    expect(notes).toContain("Hỏi ý kiến khách 67% (3 bài)");
    expect(notes).not.toContain("Mẹo");
    expect(notes).toContain("(2 phản hồi) bài 1");
    expect(notes).not.toContain("bài 3");
  });

  it("chưa đủ bài thì không gửi gì cho AI", () => {
    expect(performanceNotes(summarize(posts.slice(0, 2), results, hourUtc), [])).toBe("");
  });
});

describe("slotOf và normalizeTopic", () => {
  it("buổi trong ngày", () => {
    expect([7, 11, 13, 14, 18, 21].map(slotOf)).toEqual(["SANG", "TRUA", "TRUA", "CHIEU", "TOI", "TOI"]);
  });
  it("đọc loại bài AI trả về", () => {
    expect(normalizeTopic("tuong tac")).toBe("TUONG_TAC");
    expect(normalizeTopic("mau-moi")).toBe("MAU_MOI");
    expect(normalizeTopic("xyz")).toBeNull();
    expect(normalizeTopic(3)).toBeNull();
  });
});
