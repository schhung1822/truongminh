import { describe, expect, it } from "vitest";
import { sheetBottom, verifyCutLayout } from "./layout";
import { layoutScore, placeSheetResult, sheetEquivalent, sheetJobOf } from "./refine";
import { solveCutNest } from "./solve";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

const square = (s: number): Ring[] => [
  [
    [0, 0],
    [s, 0],
    [s, s],
    [0, s],
  ],
];
const triangle = (s: number): Ring[] => [
  [
    [0, 0],
    [s, 0],
    [s / 2, s],
  ],
];
const at = (logo: number, tx: number, ty: number, extra = false) => ({ logo, deg: 0, tx, ty, extra });
const spec: CutSheetSpec = { widthMm: 200, heightMm: 200, marginMm: 5, gapMm: 2 };

describe("layoutScore", () => {
  const rings = (li: number) => (li === 0 ? square(20) : triangle(20));

  it("ít hình chưa xếp thắng ít tấm, ít tấm thắng tấm cuối thấp hơn", () => {
    const one: CutSheet[] = [{ placements: [at(0, 5, 5)] }];
    const two: CutSheet[] = [{ placements: [at(0, 5, 5)] }, { placements: [at(0, 5, 5)] }];
    expect(layoutScore(one, 0, false, rings)).toBeLessThan(layoutScore(two, 0, false, rings));
    expect(layoutScore(two, 0, false, rings)).toBeLessThan(layoutScore(one, 1, false, rings));
    const low: CutSheet[] = [{ placements: [at(0, 5, 5)] }];
    const high: CutSheet[] = [{ placements: [at(0, 5, 100)] }];
    expect(layoutScore(low, 0, false, rings)).toBeLessThan(layoutScore(high, 0, false, rings));
  });

  it("lấp đầy: nhiều hình hơn thắng, bằng nhau thì thấp hơn thắng", () => {
    const three: CutSheet[] = [{ placements: [at(0, 5, 5), at(0, 30, 5), at(0, 55, 5, true)] }];
    const two: CutSheet[] = [{ placements: [at(0, 5, 5), at(0, 30, 5)] }];
    expect(layoutScore(three, 0, true, rings)).toBeLessThan(layoutScore(two, 0, true, rings));
    const tall: CutSheet[] = [{ placements: [at(0, 5, 5), at(0, 30, 100)] }];
    expect(layoutScore(two, 0, true, rings)).toBeLessThan(layoutScore(tall, 0, true, rings));
  });
});

describe("sheetEquivalent", () => {
  const rings = () => square(20);
  it("tấm đầy cộng phần chiều cao đã dùng của tấm cuối, tính cả lề", () => {
    const sheets: CutSheet[] = [{ placements: [at(0, 5, 5)] }, { placements: [at(0, 5, 75)] }]; // đáy tấm cuối ở y = 95
    expect(sheetEquivalent(sheets, spec, rings)).toBeCloseTo(1 + (95 + 5) / 200, 6);
  });
  it("không có tấm thì null; không bao giờ vượt quá số tấm", () => {
    expect(sheetEquivalent([], spec, rings)).toBeNull();
    expect(sheetEquivalent([{ placements: [at(0, 5, 190)] }], spec, rings)).toBe(1);
  });
});

describe("sheetJobOf và placeSheetResult", () => {
  const sheets: CutSheet[] = [
    { placements: [at(2, 5, 5), at(2, 30, 5), at(5, 60, 5)] },
    { placements: [at(5, 5, 5)] },
  ];

  it("đếm số hình mỗi loại logo trên đúng tấm được chọn", () => {
    expect(sheetJobOf(sheets, 0, false)).toEqual({ logos: [2, 5], qty: [2, 1], fill: false });
    expect(sheetJobOf(sheets, 1, false)).toEqual({ logos: [5], qty: [1], fill: false });
    expect(sheetJobOf(sheets, 2, false)).toBeNull();
    expect(sheetJobOf([{ placements: [] }], 0, false)).toBeNull();
  });

  it("lấp đầy: chỉ tấm đầu được lấp, số lượng chỉ tính hình đúng yêu cầu", () => {
    const filled: CutSheet[] = [{ placements: [at(0, 5, 5), at(0, 30, 5), at(0, 55, 5, true), at(0, 80, 5, true)] }, { placements: [at(0, 5, 5)] }];
    expect(sheetJobOf(filled, 0, true)).toEqual({ logos: [0], qty: [2], fill: true });
    expect(sheetJobOf(filled, 1, true)).toEqual({ logos: [0], qty: [1], fill: false });
  });

  it("đổi chỉ số logo con về chỉ số gốc và giữ nguyên các tấm khác", () => {
    const sub: CutSheet = { placements: [at(0, 7, 7), at(1, 40, 7)] };
    const merged = placeSheetResult(sheets, 0, sub, [2, 5]);
    expect(merged[0].placements.map((p) => p.logo)).toEqual([2, 5]);
    expect(merged[0].placements[0].tx).toBe(7);
    expect(merged[1]).toBe(sheets[1]);
    expect(sheets[0].placements).toHaveLength(3); // không sửa dữ liệu gốc
  });
});

describe("xếp lại riêng một tấm bằng bộ máy thật", () => {
  it("giữ đủ hình, qua kiểm tra lại, và không tệ hơn tấm cũ khi chọn kết quả tốt hơn", () => {
    const logos = [
      { rings: triangle(40), qty: 40 },
      { rings: square(30), qty: 12 },
    ];
    const first = solveCutNest({ logos, spec, cellMm: 1, anglesDeg: [0, 90, 180, 270], fill: false, budgetMs: 4000, maxTries: 6, seed: 3 });
    expect(first.unplaced).toBe(0);
    expect(first.sheets.length).toBeGreaterThan(1);
    const ringsOf = (li: number) => logos[li].rings;

    const index = 0;
    const job = sheetJobOf(first.sheets, index, false)!;
    expect(job.qty.reduce((a, b) => a + b, 0)).toBe(first.sheets[index].placements.length);

    const sub = solveCutNest(
      { logos: job.logos.map((li, i) => ({ rings: logos[li].rings, qty: job.qty[i] })), spec, cellMm: 1, anglesDeg: [0, 90, 180, 270], fill: job.fill, budgetMs: 4000, maxTries: 12, seed: 99 },
    );
    expect(sub.verifyError).toBeNull();
    expect(sub.unplaced).toBe(0);
    expect(sub.sheets).toHaveLength(1);

    const merged = placeSheetResult(first.sheets, index, sub.sheets[0], job.logos);
    // đủ số hình theo từng loại logo
    const count = (ss: CutSheet[], li: number) => ss.reduce((s, x) => s + x.placements.filter((p) => p.logo === li).length, 0);
    expect(count(merged, 0)).toBe(40);
    expect(count(merged, 1)).toBe(12);
    expect(verifyCutLayout(spec, merged, ringsOf)).toBeNull();
    // cách chọn: chỉ nhận khi điểm không tệ hơn
    const before = layoutScore([first.sheets[index]], 0, false, ringsOf);
    const after = layoutScore(sub.sheets, 0, false, (li) => logos[job.logos[li]].rings);
    const kept = after <= before ? merged[index] : first.sheets[index];
    expect(sheetBottom(kept, ringsOf)).toBeLessThanOrEqual(Math.max(sheetBottom(first.sheets[index], ringsOf), sheetBottom(merged[index], ringsOf)));
  });
});
