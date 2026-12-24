import { describe, expect, it } from "vitest";
import { CATALOG_BATCH_MS, catalogBatch, distinctNames, PHOTO_LOGOS_MAX } from "./photo-logos";

describe("distinctNames: mỗi logo một tên thương hiệu riêng", () => {
  it("tên khác nhau thì giữ nguyên, gộp khoảng trắng thừa", () => {
    expect(distinctNames(["Sey Active khiên", "  Sey.Active  ", "Gió   Coffee"])).toEqual(["Sey Active khiên", "Sey.Active", "Gió Coffee"]);
  });

  it("tên trùng (không kể hoa thường và dấu) được thêm số thứ tự", () => {
    expect(distinctNames(["Sey Active", "SEY ACTIVE", "sey active"])).toEqual(["Sey Active", "SEY ACTIVE (2)", "sey active (3)"]);
    expect(distinctNames(["Gió", "Gio"])).toEqual(["Gió", "Gio (2)"]);
  });

  it("tên đã thêm số không đụng phải một tên có sẵn y như vậy", () => {
    const out = distinctNames(["A", "A (2)", "A"]);
    expect(new Set(out).size).toBe(3);
    expect(out.slice(0, 2)).toEqual(["A", "A (2)"]);
  });

  it("tên trống thành Logo, tên quá dài bị cắt", () => {
    expect(distinctNames(["", "   "])).toEqual(["Logo", "Logo (2)"]);
    expect(distinctNames(["x".repeat(500)])[0]).toHaveLength(140);
  });

  it("giới hạn số logo một lệnh", () => {
    expect(PHOTO_LOGOS_MAX).toBe(8);
  });
});

describe("catalogBatch: các catalog cùng đợt với catalog gần nhất", () => {
  const t0 = Date.UTC(2026, 11, 24, 7, 0);
  const at = (minutesBefore: number, name: string) => ({ name, task: { createdAt: new Date(t0 - minutesBefore * 60_000) } });

  it("chưa có catalog nào thì rỗng; một catalog thì chỉ có nó", () => {
    expect(catalogBatch([])).toEqual([]);
    expect(catalogBatch([at(0, "A")]).map((c) => c.name)).toEqual(["A"]);
  });

  it("bốn logo của cùng một lệnh (lên cách nhau vài phút) là một đợt", () => {
    expect(catalogBatch([at(0, "D"), at(1, "C"), at(3, "B"), at(4, "A")]).map((c) => c.name)).toEqual(["D", "C", "B", "A"]);
  });

  it("catalog của hôm qua không cùng đợt với catalog vừa làm", () => {
    expect(catalogBatch([at(0, "Mới"), at(24 * 60, "Cũ")]).map((c) => c.name)).toEqual(["Mới"]);
  });

  it("mốc là catalog gần nhất: đúng 20 phút còn tính, quá thì không", () => {
    expect(CATALOG_BATCH_MS).toBe(20 * 60_000);
    expect(catalogBatch([at(0, "A"), at(20, "B"), at(21, "C")]).map((c) => c.name)).toEqual(["A", "B"]);
  });
});
