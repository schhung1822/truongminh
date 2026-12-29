import { describe, expect, it } from "vitest";
import { APPROACH_NOTE, approachGuide, approachOf, APPROACHES, approachSlots, dealSparks, garmentRules, keepsLogo, looseLimits } from "./stylize-approaches";

describe("chia lối cho các ý của một lượt (D222)", () => {
  it("bốn mẫu đầu là bốn lối khác nhau, không có khuôn; 20 mẫu chỉ có hai khuôn", () => {
    const four = approachSlots(4);
    expect(new Set(four).size).toBe(4);
    expect(four).not.toContain("TAM_THEO");
    const twenty = approachSlots(20);
    expect(twenty.filter((a) => a === "TAM_THEO")).toHaveLength(2);
    expect(new Set(twenty)).toEqual(new Set(APPROACHES));
  });

  it("hỏi làm hai lần vẫn ra đúng dãy của cả lượt, không ngón nào lặp giữa hai lần", () => {
    const all = dealSparks(20, 0, "lo-1");
    expect([...dealSparks(10, 0, "lo-1"), ...dealSparks(10, 10, "lo-1")]).toEqual(all);
    expect(new Set(all.map((s) => s.spark)).size).toBe(20);
  });

  it("mỗi lượt xáo một khác, cùng một lượt thì luôn như nhau", () => {
    expect(dealSparks(10, 0, "lo-1")).toEqual(dealSparks(10, 0, "lo-1"));
    expect(dealSparks(10, 0, "lo-1")).not.toEqual(dealSparks(10, 0, "lo-2"));
  });

  it("xin 0 mẫu thì không có gì", () => expect(dealSparks(0, 0, "x")).toEqual([]));
});

it("approachOf: đọc mã lối kể cả khi AI viết thường hay dùng dấu cách; mã lạ thì bỏ", () => {
  expect([" them_ngoai ", "Diem nhan", "TAM_THEO", "DUNG_LAI", "tấm", "", 3, undefined].map(approachOf)).toEqual(["THEM_NGOAI", "DIEM_NHAN", "TAM_THEO", undefined, undefined, undefined, undefined, undefined]);
});

it("approachGuide: chỉ tả các lối được giao", () => {
  expect(approachGuide()).toHaveLength(APPROACHES.length);
  expect(approachGuide(["TAM_THEO", "TAM_THEO"])).toHaveLength(1);
});

it("mọi ngón nghề đều đơn giản, đếm được, cắt khắc và ép lên áo được (D224)", () => {
  const sparks = [...new Set(["a", "b", "c", "d", "e", "f", "g", "h"].flatMap((seed) => dealSparks(40, 0, seed).map((s) => s.spark)))];
  expect(sparks.length).toBeGreaterThan(20);
  // những thứ chủ dự án chê là quá phức tạp để làm logo decal
  for (const s of sparks) expect(s, s).not.toMatch(/mảnh vỡ|vỡ ra|bay về|đồng mức|khắc gỗ|vảy|lông|thổ cẩm|nhiều lớp|rừng|phong cảnh|ngọn lửa|đa giác|hoa lá/i);
  const rules = garmentRules(false).join("\n");
  expect(rules).toContain("ép lên ngực áo");
  expect(rules).toContain("ĐẾM ĐƯỢC");
  expect(rules).toContain("KHÔNG dùng: mảnh vỡ");
  // khách gửi ảnh mẫu có vảy, lông thì vẫn được theo, chỉ vẽ to và thưa lại
  expect(garmentRules(true).join("\n")).not.toContain("KHÔNG dùng: mảnh vỡ");
  expect(garmentRules(true).join("\n")).toContain("giữ đúng phong cách của nó");
});

it("mọi lối đều có lời nhắc cho AI vẽ; hàng cắt không nhắc tới hai màu", () => {
  for (const a of APPROACHES) expect(APPROACH_NOTE[a].length).toBeGreaterThan(20);
  expect(looseLimits("ENGRAVE")).toContain("Hai màu");
  expect(looseLimits("CUT")).not.toContain("Hai màu");
});

it("mọi lối đang giao đều giữ nguyên logo; các lối vẽ lại của D222 chỉ còn để đọc ảnh cũ (D223)", () => {
  for (const x of APPROACHES) {
    expect(keepsLogo(x)).toBe(true);
    expect(APPROACH_NOTE[x]).toMatch(/traced unchanged/);
  }
  expect((["MOC_RA", "BEN_TRONG", "DUNG_LAI", "DOT_PHA", "VIEN_DANG", "KHUON", undefined] as const).map((x) => keepsLogo(x))).toEqual(Array(7).fill(false));
});
