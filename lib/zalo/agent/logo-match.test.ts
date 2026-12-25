import { describe, expect, it } from "vitest";
import { parseQuick } from "./quick";
import { MATCH_FAILED, matchPrompt, matchText, noLogosText, parseMatches, type MatchedLogo, type MatchSession } from "./logo-match";

const session = (over: Partial<MatchSession> = {}): MatchSession => ({ kind: "catalog", catalog: true, day: "24/12/2026", images: 12, running: false, ...over });
const logo = (brandName: string, over: Partial<MatchedLogo> = {}): MatchedLogo => ({ brandName, level: "SAME", sessions: [session()], ...over });
const where = "trong thư mục khách";

describe("lời hỏi AI so mẫu với bảng logo", () => {
  it("nêu đủ số ô, tên từng mẫu, và khuôn hai dòng cho mỗi mẫu", () => {
    const p = matchPrompt({ samples: 2, logos: 11 });
    expect(p.user).toContain("đánh số từ 1 đến 11");
    expect(p.user).toContain("A, B");
    expect(p.user).toContain("đủ 4 dòng");
    expect(p.system).toContain("KET QUA A:");
    expect(p.system).toMatch(/BỎ QUA: màu sắc, chất liệu, nền/);
    expect(p.system).toMatch(/Không chắc thì đừng ghi GIONG/);
  });
});

describe("đọc câu trả lời của AI", () => {
  it("đúng khuôn: ô GIONG đứng trước ô GAN", () => {
    expect(parseMatches("MAU A: chữ GIO trong khung vuông\nKET QUA A: 2=GAN, 5=GIONG", 1, 9)).toEqual([
      [
        { n: 5, level: "SAME" },
        { n: 2, level: "NEAR" },
      ],
    ]);
  });

  it("không ô nào khớp thì mảng rỗng, chỉ khi AI viết rõ KHONG", () => {
    expect(parseMatches("MAU A: hình tròn\nKET QUA A: KHONG", 1, 9)).toEqual([[]]);
    expect(parseMatches("MAU A: hình tròn\nKET QUA A: không ô nào khớp", 1, 9)).toEqual([[]]);
    expect(parseMatches("MAU A: hình tròn\nKET QUA A:", 1, 9)).toBeNull();
    expect(parseMatches("Em không nhìn ra", 1, 9)).toBeNull();
  });

  it("vớt được câu viết có dấu, bọc thẻ, in đậm, dùng dấu hai chấm, bỏ chữ cái khi chỉ có một mẫu", () => {
    expect(parseMatches("<text>**Mẫu A:** chữ ký\n**Kết quả A:** 3: GIỐNG</text>", 1, 9)).toEqual([[{ n: 3, level: "SAME" }]]);
    expect(parseMatches("Kết quả: 3 = GẦN", 1, 9)).toEqual([[{ n: 3, level: "NEAR" }]]);
    expect(parseMatches("KET QUA MAU A: 4 (GIONG)", 1, 9)).toEqual([[{ n: 4, level: "SAME" }]]);
  });

  it("nhiều mẫu: mỗi mẫu một kết quả; dòng tả mẫu kế không lẫn vào; thiếu một mẫu thì bỏ cả lượt", () => {
    const raw = "MAU A: khiên\nKET QUA A: 1=GIONG\nMAU B: có số 7 giống hình khiên\nKET QUA B: KHONG";
    expect(parseMatches(raw, 2, 9)).toEqual([[{ n: 1, level: "SAME" }], []]);
    expect(parseMatches("MAU A: khiên\nKET QUA A: 1=GIONG", 2, 9)).toBeNull();
    expect(parseMatches("KET QUA: 1=GIONG", 2, 9)).toBeNull();
  });

  it("số ô ngoài bảng thì bỏ; chỉ toàn số ngoài bảng thì không tin câu trả lời", () => {
    expect(parseMatches("KET QUA A: 2=GIONG, 40=GIONG", 1, 9)).toEqual([[{ n: 2, level: "SAME" }]]);
    expect(parseMatches("KET QUA A: 40=GIONG", 1, 9)).toBeNull();
  });
});

describe("câu trả lời cho người hỏi", () => {
  const one = (logos: MatchedLogo[], over: Partial<Parameters<typeof matchText>[0]> = {}) => matchText({ answers: [{ name: "Gió Sport", logos }], where, searched: 5, total: 5, ...over });

  it("trùng và đã có catalog: nêu tên, ngày, số ảnh, và cách gửi lại không tốn lượt", () => {
    const t = one([logo("Gió Sport khiên", { sessions: [session(), session({ kind: "cách điệu", catalog: false, day: "20/12/2026", images: 2 })] })]);
    expect(t).toContain('logo "Gió Sport khiên" đã có catalog làm ngày 24/12/2026 (12 ảnh)');
    expect(t).toContain("1 lượt ảnh khác (cách điệu), gần nhất ngày 20/12/2026");
    expect(t).toContain('"gửi lại catalog Gió Sport khiên"');
    expect(t).toContain("không tốn lượt");
    expect(t).not.toContain("làm mới");
  });

  it("trùng mà chưa có catalog: mời làm từ logo đã lưu", () => {
    const t = one([logo("Gió Sport", { sessions: [] })]);
    expect(t).toContain("chưa có catalog");
    expect(t).toContain('"làm catalog logo Gió Sport"');
    expect(t).not.toContain("gửi lại");
  });

  it("catalog đang tạo dở thì nói đang tạo, không mời làm thêm", () => {
    const t = one([logo("Gió Sport", { sessions: [session({ images: 0, running: true })] })]);
    expect(t).toContain("catalog em đang tạo, chưa xong");
    expect(t).not.toContain("làm catalog logo");
  });

  it("nhiều logo trùng: logo đã có catalog đứng trước", () => {
    const t = one([logo("Bản cũ", { sessions: [] }), logo("Bản mới")]);
    expect(t.indexOf("Bản mới")).toBeLessThan(t.indexOf("Bản cũ"));
    expect(t).toContain('"gửi lại catalog Bản mới"');
  });

  it("chỉ gần giống: nói rõ là chưa có logo giống hẳn, không khẳng định", () => {
    const t = one([logo("Gió Sport chữ ký", { level: "NEAR" })]);
    expect(t).toContain("chưa có logo nào giống hẳn");
    expect(t).toContain("Gió Sport chữ ký");
    expect(t).toContain("Nếu đúng là logo đó");
  });

  it("không có: nói đã so với bao nhiêu logo; khách có nhiều logo hơn số đã so thì nói rõ", () => {
    expect(one([])).toContain("5 logo trong thư mục khách, chưa có logo nào giống");
    expect(one([], { searched: 36, total: 50 })).toContain("36 logo mới nhất (trong 50 logo)");
  });

  it("ảnh gửi đã lâu thì nêu giờ gửi, để họ biết bot so ảnh nào", () => {
    expect(one([], { when: "gửi lúc 09:15" })).toContain("mẫu trong ảnh gửi lúc 09:15");
  });

  it("nhiều mẫu: mỗi mẫu một dòng kèm tên", () => {
    const t = matchText({ answers: [{ name: "Gió khiên", logos: [logo("Gió Sport khiên")] }, { name: "Gió tròn", logos: [] }], where, searched: 5, total: 5 });
    expect(t).toContain('1. "Gió khiên": đã có, logo "Gió Sport khiên" đã có catalog');
    expect(t).toContain('2. "Gió tròn": chưa có.');
    expect(t).toContain("gửi lại catalog");
    expect(t).toContain("Mẫu chưa có");
  });

  it("câu mời làm mới không phải lệnh gõ tắt: lệnh gõ tắt lấy NGUYÊN ảnh chụp làm logo", () => {
    for (const t of [one([]), one([logo("X", { level: "NEAR" })]), noLogosText(where)]) {
      const said = /"(làm catalog[^"]*)"/.exec(t)?.[1];
      expect(said, t).toBeTruthy();
      expect(parseQuick(said!)).toBeNull();
    }
    expect(parseQuick("làm catalog logo Gió Sport")).toBeNull();
  });

  it("không so được thì không nói là có hay chưa có", () => {
    expect(MATCH_FAILED).toContain("chưa dám nói");
  });
});
