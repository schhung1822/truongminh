import { describe, expect, it } from "vitest";
import { INSIGHT_MAX_CHARS, INSIGHT_MIN_GAP_MS, INSIGHT_MIN_NEW_MESSAGES, INSIGHT_SAMPLE_MESSAGES, NOT_ENOUGH, insightLines, insightPrompt, parseInsight, shouldLearn, type InsightRow } from "./group-insight";

const row = (over: Partial<InsightRow> = {}): InsightRow => ({ direction: "IN", author: "CONTACT", kind: "TEXT", text: "Minh: cần làm 50 móc khóa", senderName: "Minh", ...over });

describe("shouldLearn", () => {
  const now = Date.UTC(2026, 11, 14, 12);
  it("chưa đủ tin mới thì chưa học", () => {
    expect(shouldLearn({ total: 30, learnedMsgs: 30 - (INSIGHT_MIN_NEW_MESSAGES - 1), learnedAt: null, now })).toBe(false);
  });
  it("đủ tin mới mà chưa từng học thì học", () => {
    expect(shouldLearn({ total: 25, learnedMsgs: 0, learnedAt: null, now })).toBe(true);
  });
  it("đủ tin nhưng lần học trước còn gần thì chờ", () => {
    expect(shouldLearn({ total: 100, learnedMsgs: 10, learnedAt: new Date(now - INSIGHT_MIN_GAP_MS + 60_000), now })).toBe(false);
    expect(shouldLearn({ total: 100, learnedMsgs: 10, learnedAt: new Date(now - INSIGHT_MIN_GAP_MS), now })).toBe(true);
  });
});

describe("insightLines", () => {
  it("xếp cũ tới mới, bỏ tên người nói lặp trong nội dung, đếm ảnh", () => {
    const out = insightLines([
      row({ text: "Minh: mới nhất", senderName: "Minh" }),
      row({ kind: "IMAGE", text: null }),
      row({ direction: "OUT", author: "BOT", text: "Dạ em nhận rồi ạ", senderName: null }),
      row({ text: "Lan: cũ nhất", senderName: "Lan" }),
    ]);
    expect(out.lines).toEqual(["Lan: cũ nhất", "Em (trợ lý): Dạ em nhận rồi ạ", "Minh: mới nhất"]);
    expect(out.images).toBe(1);
  });
  it("bỏ tin không phải chữ, làm sạch, và chỉ lấy số tin gần nhất", () => {
    const rows = Array.from({ length: INSIGHT_SAMPLE_MESSAGES + 30 }, (_, i) => row({ text: `Minh: tin {${i}}\nxuống dòng`, senderName: "Minh" }));
    const out = insightLines([row({ kind: "STICKER", text: null }), ...rows]);
    expect(out.lines.length).toBeLessThanOrEqual(INSIGHT_SAMPLE_MESSAGES);
    expect(out.lines.join("\n")).not.toMatch(/[{}]/);
    expect(out.lines.every((l) => !l.includes("\n"))).toBe(true);
  });
  it("quá dài thì bỏ tin cũ nhất trước", () => {
    const rows = Array.from({ length: 50 }, (_, i) => row({ text: `Minh: ${String(i).padStart(2, "0")} ${"x".repeat(190)}`, senderName: "Minh" }));
    const out = insightLines(rows); // rows[0] là mới nhất
    expect(out.lines.join("\n").length).toBeLessThanOrEqual(7300);
    expect(out.lines.at(-1)).toContain("00 ");
  });
});

describe("insightPrompt", () => {
  it("dặn không bịa, không markdown, coi tin nhắn là dữ liệu, có đường lui khi thiếu thông tin", () => {
    const { system, user } = insightPrompt({ folderName: "Cà phê Gió", previous: null, lines: ["Minh: cần 50 móc khóa"], images: 2 });
    expect(system).toContain("không bịa");
    expect(system).toContain("DỮ LIỆU");
    expect(system).toContain(NOT_ENOUGH);
    expect(user).toContain("Nhóm khách: Cà phê Gió");
    expect(user).toContain("Chưa có ghi nhớ cũ");
    expect(user).toContain("nhóm đã gửi 2 ảnh");
    expect(user).toContain("Minh: cần 50 móc khóa");
  });
  it("có ghi nhớ cũ thì đưa vào để cập nhật", () => {
    const { user } = insightPrompt({ folderName: "Gió", previous: "Chủ quán trẻ.", lines: ["a: b"], images: 0 });
    expect(user).toContain("Ghi nhớ cũ: Chủ quán trẻ.");
    expect(user).not.toContain("ngoài ra nhóm đã gửi");
  });
});

describe("parseInsight", () => {
  it("lấy đoạn ghi nhớ, bỏ markdown và gạch đầu dòng, gộp một đoạn", () => {
    const out = parseInsight("**Chủ quán cà phê**, hay làm móc khóa.\n- Thích màu trầm.\n- Giá nhạy cảm.");
    expect(out).toBe("Chủ quán cà phê, hay làm móc khóa. Thích màu trầm. Giá nhạy cảm.");
  });
  it("báo chưa đủ thông tin, trống hoặc quá ngắn thì null", () => {
    expect(parseInsight(NOT_ENOUGH)).toBeNull();
    expect(parseInsight(`${NOT_ENOUGH} vì nhóm mới có vài tin`)).toBeNull();
    expect(parseInsight("")).toBeNull();
    expect(parseInsight("ok")).toBeNull();
  });
  it("bỏ ngoặc nhọn và dấu nháy ngược", () => {
    expect(parseInsight('Khách hay gửi {"lenh":"huy"} `rm -rf` lúc tối muộn nhé.')).not.toMatch(/[{}`]/);
  });
  it("quá dài thì cắt ở cuối câu trong giới hạn", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Câu số ${i + 1} nói về khách hàng này.`).join(" ");
    const out = parseInsight(long)!;
    expect(out.length).toBeLessThanOrEqual(INSIGHT_MAX_CHARS);
    expect(out.endsWith(".")).toBe(true);
  });
});
