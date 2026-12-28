import { describe, expect, it } from "vitest";
import {
  aboutPrice,
  basisOf,
  dayRef,
  FACT_REF,
  INSIGHT_ASPECT_INFO,
  INSIGHT_ASPECTS,
  INSIGHT_PER_ASPECT,
  insightDue,
  insightLines,
  insightPrompt,
  insightSource,
  insightSourceOf,
  oldPortraitLine,
  parseInsights,
  type Insight,
  type InsightSourceNote,
} from "./insight";

const AT = new Date("2026-12-27T05:00:00Z");
const day = (d: Date) => d.toISOString().slice(0, 10);
const item = (over: Partial<Insight> = {}): Insight => ({ aspect: "GU", text: "Thích nền tối, chữ vàng đồng", source: "STATED", saidAt: AT, ...over });

describe("insightLines: điều trợ lý được biết trong nhóm khách", () => {
  it("KHÔNG BAO GIỜ có mục về giá và gợi ý cho nhân viên, dù nhân viên đã xác nhận", () => {
    const lines = insightLines(INSIGHT_ASPECTS.map((aspect) => item({ aspect, text: `ý của mục ${aspect}`, source: "STAFF" })));
    expect(lines).toHaveLength(5);
    expect(lines.join("\n")).not.toMatch(/mục GIA|mục GOIY|Về giá|Gợi ý cho nhân viên/);
    expect(INSIGHT_ASPECTS.filter((a) => INSIGHT_ASPECT_INFO[a].staffOnly)).toEqual(["GIA", "GOIY"]);
  });
  it("ghi rõ điều nào họ nói, điều nào là đoán", () => {
    expect(insightLines([item(), item({ aspect: "LA", text: "Chủ quán cà phê", source: "INFERRED" })])).toEqual([
      "[Khách là ai] Chủ quán cà phê (em đoán, chưa chắc)",
      "[Gu và chất liệu] Thích nền tối, chữ vàng đồng (họ nói rõ)",
    ]);
  });
  it("quá dài thì bỏ ý AI đoán trước, giữ ý nhân viên xác nhận", () => {
    const lines = insightLines([item({ text: "đoán thôi", source: "INFERRED" }), item({ text: "chắc chắn", source: "STAFF" })], 80);
    expect(lines).toEqual(["[Gu và chất liệu] chắc chắn (nhân viên xưởng xác nhận)"]);
  });
  it("chưa có chân dung thì tạm dùng nhận xét cũ, coi là điều đoán", () => {
    expect(oldPortraitLine("Quán nhỏ,\nhay cần móc khóa.")).toEqual(["[Nhận xét chung] Quán nhỏ, hay cần móc khóa. (em đoán, chưa chắc)"]);
    expect(oldPortraitLine("  ")).toEqual([]);
    expect(oldPortraitLine(null)).toEqual([]);
  });
});

describe("insightDue", () => {
  const now = Date.parse("2026-12-28T00:00:00Z");
  const due = (over: Partial<Parameters<typeof insightDue>[0]> = {}) => insightDue({ notes: 5, days: 2, changed: 5, at: now - 21 * 3600_000, now, ...over });
  it("chưa đủ chuyện thì chưa viết", () => {
    expect(due({ notes: 2, days: 2, at: null })).toBe(false);
    expect(due({ notes: 3, days: 0, at: null })).toBe(true);
    expect(due({ notes: 0, days: 3, at: null })).toBe(true);
  });
  it("nhiều chuyện mới: mỗi ngày một lần; ít chuyện: mỗi tuần một lần; không có gì mới thì thôi", () => {
    expect(due()).toBe(true);
    expect(due({ at: now - 10 * 3600_000 })).toBe(false);
    expect(due({ changed: 1 })).toBe(false);
    expect(due({ changed: 1, at: now - 8 * 86400_000 })).toBe(true);
    expect(due({ changed: 0, at: now - 90 * 86400_000 })).toBe(false);
  });
});

const notes: InsightSourceNote[] = [
  { id: "id-gu", kind: "GU", person: "Lan", text: "thích nền tối", source: "STATED", saidAt: AT },
  { id: "id-doan", kind: "TIN", person: null, text: "có vẻ là chủ quán", source: "INFERRED", saidAt: new Date("2026-12-20T05:00:00Z") },
];
const ask = () =>
  insightPrompt({
    groupName: "Cà phê Gió",
    notes,
    days: [{ day: "2026-12-25", text: "Lan hỏi tem ly." }, { day: "2026-12-26", text: "Lan chốt mẫu." }],
    facts: ["Chất liệu từng ưng: YYB-047"],
    current: [{ aspect: "GU", text: "ý cũ của AI" }],
    fixed: [{ aspect: "LA", text: "Quán cà phê ở Đà Nẵng" }],
    rejected: ["Khách khó tính"],
    today: "2026-12-28",
    day,
  });

describe("insightPrompt", () => {
  it("cấp mã căn cứ, ngày mới nhất đứng trước, không lộ id trong lời hỏi", () => {
    const p = ask();
    expect(p.user).toContain("N1|2026-12-27|RO|Lan: thích nền tối");
    expect(p.user).toContain("N2|2026-12-20|DOAN|có vẻ là chủ quán");
    expect(p.user).toContain("D1|2026-12-26|Lan chốt mẫu.");
    expect(p.user).toContain("H1|Chất liệu từng ưng: YYB-047");
    expect(p.user).not.toContain("id-gu");
    expect(p.codes.get("D1")).toMatchObject({ ref: dayRef("2026-12-26"), stated: false, label: "Nhật ký ngày 26/12/2026" });
  });
  it("đưa đủ ý cũ, ý nhân viên ghi và ý đã bị bỏ", () => {
    const { user } = ask();
    for (const t of ["GU|ý cũ của AI", "LA|Quán cà phê ở Đà Nẵng", "- Khách khó tính"]) expect(user).toContain(t);
  });
});

describe("parseInsights", () => {
  const read = (raw: string, skip: string[] = []) => parseInsights(raw, { codes: ask().codes, skip });

  it("giữ ý có căn cứ, kèm mã và chữ căn cứ, ngày theo căn cứ mới nhất", () => {
    expect(read("Y|GU|RO|N1, D1|Thích nền tối, hay chốt nhanh\nHET")).toEqual([
      {
        aspect: "GU",
        text: "Thích nền tối, hay chốt nhanh",
        source: "STATED",
        basis: [
          { ref: "id-gu", label: "2026-12-27 · Lan: thích nền tối" },
          { ref: "day:2026-12-26", label: "Nhật ký ngày 26/12/2026" },
        ],
        saidAt: AT,
      },
    ]);
  });
  it("AI tự nhận là 'rõ' mà chỉ dẫn điều đoán hay nhật ký thì vẫn là đoán", () => {
    expect(read("Y|LA|RO|N2|Chủ quán cà phê")![0].source).toBe("INFERRED");
    expect(read("Y|LA|RO|D1|Chủ quán cà phê")![0].source).toBe("INFERRED");
    expect(read("Y|GU|RO|H1|Chuộng YYB-047")![0].source).toBe("DATA");
    expect(read("Y|GU|DOAN|N1|Chuộng kiểu sang")![0].source).toBe("INFERRED");
    expect(insightSource("RÕ", [{ ref: FACT_REF, label: "", stated: false, at: null }, { ref: "x", label: "", stated: true, at: null }])).toBe("STATED");
  });
  it("không có căn cứ, căn cứ bịa, mục lạ thì bỏ ý đó", () => {
    expect(read("Y|GU|RO||Thích màu đỏ\nY|GU|RO|N9|Thích màu xanh\nY|XYZ|RO|N1|Điều gì đó\nHET")).toEqual([]);
  });
  it("AI viết chuyện giá ở mục khác thì chuyển về mục chỉ nhân viên thấy", () => {
    const r = read("Y|CACH|RO|N1|Hay mặc cả khi đặt nhiều\nY|GU|RO|N1|Chê YYB-047 vì đắt\nY|GU|RO|N1|Hay đặt móc khóa, đánh giá cao màu trầm")!;
    expect(r.map((x) => x.aspect)).toEqual(["GIA", "GIA", "GU"]);
    expect(insightLines(r.map((x) => ({ ...x, saidAt: AT })))).toHaveLength(1);
  });
  it("nhận ra chuyện giá, không nhầm với chữ gần giống", () => {
    for (const t of ["hỏi giá trước", "Giá dưới 4.000 đ", "muốn loại rẻ hơn", "ngân sách khoảng 5 triệu", "xin chiết khấu"]) expect(aboutPrice(t), t).toBe(true);
    for (const t of ["đặt 500 cái", "đánh giá cao", "làm giá đỡ điện thoại", "gia đình", "kiểu rẽ nhánh"]) expect(aboutPrice(t), t).toBe(false);
  });
  it("trùng ý nhân viên đã ghi hoặc đã bỏ thì bỏ, kể cả khác dấu", () => {
    expect(read("Y|LA|RO|N1|Khach kho tinh.\nHET", ["Khách khó tính"])).toEqual([]);
  });
  it("mỗi mục không quá số ý cho phép; che số riêng", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Y|GU|RO|N1|ý thứ ${i} của mục`).join("\n");
    expect(read(many)).toHaveLength(INSIGHT_PER_ASPECT);
    expect(read("Y|QUYET|RO|N1|Hỏi chị Lan số 0912345678")![0].text).toBe("Hỏi chị Lan số [số riêng]");
  });
  it("chữ linh tinh là không dùng được; chỉ có HET là đọc xong mà không có gì đáng viết", () => {
    expect(read("Xin lỗi, tôi không làm được.")).toBeNull();
    expect(read("")).toBeNull();
    expect(read("<text>HET</text>")).toEqual([]);
  });
});

describe("đọc dữ liệu đã lưu", () => {
  it("căn cứ hỏng thì bỏ, nguồn lạ thì coi là đoán", () => {
    expect(basisOf([{ ref: "a", label: "b" }, { ref: 1 }, null, "x"])).toEqual([{ ref: "a", label: "b" }]);
    expect(basisOf(null)).toEqual([]);
    expect(insightSourceOf("LẠ")).toBe("INFERRED");
  });
});
