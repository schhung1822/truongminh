import { describe, expect, it } from "vitest";
import { approvalRequested, asksGeneratedImages, careFooter, clockOf, dayKeyOf, generatedImagesRequested, groupsText, matchGroups, parseClock, parseDay, planText, postLine, whenLabel, type CarePostView } from "./care-text";

const TZ = "Asia/Ho_Chi_Minh";
// 2026-12-01 là thứ Ba. 01:00 UTC = 08:00 giờ Việt Nam.
const at = (iso: string) => new Date(iso);
const post = (over: Partial<CarePostView> = {}): CarePostView => ({ code: "B1", scheduledAt: at("2026-12-01T01:00:00Z"), kind: "TEXT", text: "Chào buổi sáng cả nhà!", status: "PLANNED", ...over });

describe("ngày giờ theo múi giờ của xưởng", () => {
  it("thứ, ngày, giờ viết theo giờ Việt Nam", () => {
    expect(whenLabel(at("2026-12-01T01:00:00Z"), TZ)).toBe("T3 01/12 08:00");
    expect(whenLabel(at("2026-12-05T17:30:00Z"), TZ)).toBe("CN 06/12 00:30"); // qua nửa đêm theo giờ VN
    expect(dayKeyOf(at("2026-12-05T17:30:00Z"), TZ)).toBe("2026-12-06");
    expect(clockOf(at("2026-12-01T13:05:00Z"), TZ)).toBe("20:05");
  });
});

describe("parseDay", () => {
  const today = "2026-12-01"; // thứ Ba
  it("hôm nay, mai, ngày kia", () => {
    expect(parseDay("hôm nay", today)).toBe("2026-12-01");
    expect(parseDay("Mai", today)).toBe("2026-12-02");
    expect(parseDay("ngày mai", today)).toBe("2026-12-02");
    expect(parseDay("ngày kia", today)).toBe("2026-12-03");
  });

  it("ngày/tháng, có hoặc không có năm; ngày đã qua trong năm thì hiểu là năm sau", () => {
    expect(parseDay("05/12", today)).toBe("2026-12-05");
    expect(parseDay("5-12", today)).toBe("2026-12-05");
    expect(parseDay("1/1", today)).toBe("2027-01-01");
    expect(parseDay("24/12/2026", today)).toBe("2026-12-24");
    expect(parseDay("2026-12-24", today)).toBe("2026-12-24");
    expect(parseDay("ngày 24/12", today)).toBe("2026-12-24");
  });

  it("thứ trong tuần: lần tới gần nhất, hôm nay đúng thứ đó thì là hôm nay", () => {
    expect(parseDay("thứ 6", today)).toBe("2026-12-04");
    expect(parseDay("thứ sáu", today)).toBe("2026-12-04");
    expect(parseDay("T7", today)).toBe("2026-12-05");
    expect(parseDay("chủ nhật", today)).toBe("2026-12-06");
    expect(parseDay("CN", today)).toBe("2026-12-06");
    expect(parseDay("thứ 2", today)).toBe("2026-12-07");
    expect(parseDay("thứ ba", today)).toBe("2026-12-01");
  });

  it("ngày không có thật hoặc chữ lạ thì null", () => {
    for (const t of ["31/02", "32/12", "tuần sau", "", "thứ 9", "abc"]) expect(parseDay(t, today), t).toBeNull();
  });
});

describe("parseClock", () => {
  it("các cách nói giờ thường gặp", () => {
    expect(parseClock("20:00")).toBe("20:00");
    expect(parseClock("8h")).toBe("08:00");
    expect(parseClock("8h30")).toBe("08:30");
    expect(parseClock("8 giờ")).toBe("08:00");
    expect(parseClock("8 giờ tối")).toBe("20:00");
    expect(parseClock("7h sáng")).toBe("07:00");
    expect(parseClock("3h chiều")).toBe("15:00");
    expect(parseClock("12h trưa")).toBe("12:00");
    expect(parseClock("9")).toBe("09:00");
  });

  it("giờ không hợp lệ thì null", () => {
    for (const t of ["25:00", "8h75", "sáng mai", "", "20h tối nay nhé"]) expect(parseClock(t), t).toBeNull();
  });
});

describe("viết danh sách bài", () => {
  it("một dòng: mã, thứ ngày giờ, loại, nội dung rút gọn một dòng", () => {
    expect(postLine(post(), TZ)).toBe("B1 · T3 01/12 08:00 · chữ: Chào buổi sáng cả nhà!");
    expect(postLine(post({ code: "B2", kind: "IMAGE", media: "Mẫu mica mới", text: "Dòng 1\nDòng 2" }), TZ)).toBe('B2 · T3 01/12 08:00 · kèm ảnh "Mẫu mica mới": Dòng 1 Dòng 2');
    expect(postLine(post({ text: "a".repeat(300) }), TZ).length).toBeLessThan(160);
  });

  it("bài đã đăng, đăng lỗi được ghi rõ; bài đã đăng không có mã", () => {
    expect(postLine(post({ code: null, status: "SENT" }), TZ)).toBe("• T3 01/12 08:00 (đã đăng) · chữ: Chào buổi sáng cả nhà!");
    expect(postLine(post({ status: "FAILED" }), TZ)).toContain("(đăng lỗi)");
  });

  it("cuối danh sách: cách sửa bằng lời, và nói rõ bài có tự đăng không", () => {
    const on = planText({ head: "Kịch bản nhóm Gió:", posts: [post(), post({ code: "B2" })], tz: TZ, autoRun: true });
    expect(on.split("\n").slice(0, 3)).toEqual(["Kịch bản nhóm Gió:", "B1 · T3 01/12 08:00 · chữ: Chào buổi sáng cả nhà!", "B2 · T3 01/12 08:00 · chữ: Chào buổi sáng cả nhà!"]);
    expect(on).toContain('"sửa B2 ngắn gọn hơn"');
    expect(on).toContain("Các bài chưa bỏ sẽ tự đăng vào nhóm đúng giờ.");
    const off = planText({ head: "x", posts: [post()], tz: TZ, autoRun: false, note: "Nhóm chưa có mô tả." });
    expect(off).toContain("Máy chủ chưa bật tự đăng đúng giờ");
    expect(off).toContain("Nhóm chưa có mô tả.");
  });

  it("không còn bài nào chờ đăng thì không kèm lời nhắc sửa", () => {
    expect(careFooter({ autoRun: true, hasPending: false })).toBe("");
    expect(planText({ head: "x", posts: [post({ code: null, status: "SENT" })], tz: TZ, autoRun: true })).not.toContain("sửa B2");
    expect(planText({ head: "x", posts: [], tz: TZ, autoRun: true })).toBe("x\n(chưa có bài nào)");
  });

  it("danh sách nhóm: số bài chờ đăng, có tự lên kịch bản không, thiếu mô tả thì nhắc", () => {
    const t = groupsText([
      { name: "Cà phê Gió", careEnabled: true, postsPerDay: 2, pending: 4, hasInsight: true },
      { name: "Khách sỉ", careEnabled: false, postsPerDay: 2, pending: 0, hasInsight: false },
    ]);
    expect(t).toContain("• Cà phê Gió: 4 bài chờ đăng, tự lên kịch bản tối đa 2 bài/ngày");
    expect(t).toContain("• Khách sỉ: chưa có bài chờ đăng, chưa có mô tả nhóm");
    expect(groupsText([])).toContain("Chưa có nhóm Zalo nào");
  });
});

describe("duyệt bài (D180)", () => {
  it("bài chờ duyệt được ghi rõ, và cuối danh sách chỉ cách duyệt", () => {
    expect(postLine(post({ approval: "WAITING" }), TZ)).toContain("(chờ duyệt)");
    expect(postLine(post({ approval: "APPROVED" }), TZ)).toContain("(đã duyệt)");
    expect(postLine(post({ approval: null }), TZ)).not.toContain("duyệt");
    const text = planText({ head: "x", posts: [post({ approval: "WAITING" })], tz: TZ, autoRun: true });
    expect(text).toContain('"duyệt B1 B3"');
    expect(text).toContain("Bài đã duyệt sẽ tự đăng");
    expect(planText({ head: "x", posts: [post({ approval: "APPROVED" })], tz: TZ, autoRun: true })).not.toContain('"duyệt B1 B3"');
  });

  it("chỉ tính là lời duyệt khi người ra lệnh nói duyệt", () => {
    for (const t of ["duyệt B1", "Duyệt hết bài nhóm Gió", "ok duyệt nhé", "B2 duyệt"]) expect(approvalRequested(t, null, false), t).toBe(true);
    for (const t of ["ok", "được đó", "chưa duyệt đâu", "đừng duyệt B1", "không duyệt", "bỏ duyệt B1", "xem B1"]) expect(approvalRequested(t, null, false), t).toBe(false);
  });

  it("câu trả lời ngắn cho câu bot hỏi lại thì theo lời duyệt ngay trước", () => {
    expect(approvalRequested("nhóm Gió", "duyệt hết bài giúp anh", false)).toBe(true);
    expect(approvalRequested("thôi không", "duyệt hết bài giúp anh", false)).toBe(false);
    expect(approvalRequested("lên kịch bản nhóm Gió", "duyệt B1", false)).toBe(false);
  });

  it("bỏ duyệt phải nói bỏ hoặc hủy duyệt", () => {
    expect(approvalRequested("bỏ duyệt B1", null, true)).toBe(true);
    expect(approvalRequested("hủy duyệt B2", null, true)).toBe(true);
    expect(approvalRequested("duyệt B1", null, true)).toBe(false);
  });
});

describe("tìm nhóm theo tên", () => {
  const groups = [{ name: "Cà phê Gió" }, { name: "Cà phê Gió Đà Nẵng" }, { name: "Khách sỉ miền Bắc" }];
  it("không dấu, bỏ chữ nhóm; khớp đúng tên thì chỉ lấy đúng nhóm đó", () => {
    expect(matchGroups(groups, "nhóm ca phe gio")).toEqual([{ name: "Cà phê Gió" }]);
    expect(matchGroups(groups, "khach si")).toEqual([{ name: "Khách sỉ miền Bắc" }]);
  });
  it("tên gần đúng khớp nhiều nhóm thì trả hết để hỏi lại; không khớp thì rỗng", () => {
    expect(matchGroups(groups, "gió").length).toBe(2);
    expect(matchGroups(groups, "xyz")).toEqual([]);
    expect(matchGroups(groups, "")).toEqual([]);
  });
});

describe("ảnh xưởng đã tạo chỉ dùng khi người ra lệnh nói tới (D139)", () => {
  it("nhận ra các cách nói tới ảnh xưởng đã tạo", () => {
    for (const t of [
      "lên kịch bản nhóm Cà phê Gió, dùng ảnh đã tạo",
      "Lên kịch bản nhóm khách sỉ 2 ngày, lấy ảnh mẫu xưởng đã làm nhé",
      "len kich ban nhom gio dung anh da tao",
      "lên kịch bản nhóm Gió, dùng mấy mẫu vừa thiết kế cho khách tuần này",
      "soạn bài cho nhóm Gió bằng ảnh thiết kế của khách Lascote",
      "lên kịch bản, ảnh lấy trong hệ thống",
      "dùng catalog mình làm cho nhóm này",
    ]) {
      expect(asksGeneratedImages(t), t).toBe(true);
    }
  });

  it("tin ngay trước có nói, tin này chỉ trả lời câu bot hỏi lại thì vẫn tính; tin này là lệnh lên kịch bản mới thì không", () => {
    const asked = "lên kịch bản dùng ảnh đã tạo";
    expect(generatedImagesRequested(asked, null)).toBe(true);
    expect(generatedImagesRequested("nhóm Cà phê Gió", asked)).toBe(true);
    expect(generatedImagesRequested("2 ngày, từ hôm nay", asked)).toBe(true);
    expect(generatedImagesRequested("lên kịch bản nhóm khách sỉ, chủ đề Tết", asked)).toBe(false);
    expect(generatedImagesRequested("len kich ban nhom Gio 1 ngay", asked)).toBe(false);
    expect(generatedImagesRequested("nhóm Cà phê Gió", "lên kịch bản 2 ngày")).toBe(false);
    expect(generatedImagesRequested("nhóm Cà phê Gió", null)).toBe(false);
  });

  it("lệnh lên kịch bản bình thường thì không", () => {
    for (const t of [
      "lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh",
      "lên kịch bản nhóm khách sỉ, có ảnh đẹp nhé",
      "lên kịch bản nhóm Gió, giới thiệu mẫu bảng tên mới",
      "lên kịch bản dùng ảnh Pinterest",
      "nhóm Cà phê Gió",
      "",
    ]) {
      expect(asksGeneratedImages(t), t).toBe(false);
    }
  });
});
