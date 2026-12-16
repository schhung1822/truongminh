import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { dilate, edt, erode, fillHoles, removeSmall } from "./edt";
import { buildCutline, cutlineGridSize, CutlineError } from "./cutline";
import { runNest } from "./engine";
import { toDxf, toPlt, toSvg } from "./export";
import { gridLayout } from "./grid-layout";
import { shapesTooClose } from "../geometry";
import { anglesOf, nestJobOf, prepareNest, ringsArea, sheetRings, sheetsFromOutcome, verifyCutLayout } from "./layout";
import { buildSheetPdf } from "./pdf";
import { rasterize } from "./raster";
import { boundsOfRings, ringArea, transformRing } from "./rings";
import type { CutSheetSpec, Ring } from "./types";

/* ---------- ảnh mẫu ---------- */

type Img = { px: Uint8ClampedArray; w: number; h: number };
function blank(w: number, h: number, rgba: [number, number, number, number]): Img {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set(rgba, i * 4);
  return { px, w, h };
}
function paint(img: Img, rgba: [number, number, number, number], inside: (x: number, y: number) => boolean) {
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (inside(x + 0.5, y + 0.5)) img.px.set(rgba, (y * img.w + x) * 4);
}
const disc = (cx: number, cy: number, r: number) => (x: number, y: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const box = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;

const NONE = { offsetMm: 0, bridgeMm: 0, gapMm: 0.5 };

describe("phép toán hình thái", () => {
  it("nới một điểm ra r được hình tròn đúng bán kính", () => {
    const w = 41;
    const m = new Uint8Array(w * w);
    m[20 * w + 20] = 1;
    const d = dilate(m, w, w, 5);
    expect(d[20 * w + 25]).toBe(1);
    expect(d[20 * w + 26]).toBe(0);
    expect(d[23 * w + 24]).toBe(1); // 3-4-5
    expect(d[24 * w + 24]).toBe(0);
    const e = erode(d, w, w, 5);
    expect(e[20 * w + 20]).toBe(1);
    expect(e.reduce((s, v) => s + v, 0)).toBe(1);
  });

  it("edt cho bình phương khoảng cách", () => {
    const m = new Uint8Array(25);
    m[0] = 1;
    expect(edt(m, 5, 5)[4 * 5 + 3]).toBe(25); // (3,4) cách (0,0): 9+16
  });

  it("bỏ đốm nhỏ và lấp lỗ", () => {
    const w = 20;
    const m = new Uint8Array(w * w);
    for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) m[y * w + x] = 1;
    m[16 * w + 16] = 1; // đốm một điểm
    removeSmall(m, w, w, 4);
    expect(m[16 * w + 16]).toBe(0);
    expect(m[5 * w + 5]).toBe(1);
    m[6 * w + 6] = 0; // lỗ bên trong
    expect(fillHoles(m, w, w)[6 * w + 6]).toBe(1);
  });
});

describe("tạo đường cắt", () => {
  it("cỡ ảnh theo kích thước thật", () => {
    expect(cutlineGridSize(50, 25)).toMatchObject({ ppm: 8, iw: 400, ih: 200 });
    const big = cutlineGridSize(800, 400);
    expect(big.iw).toBe(1600);
    expect(big.ih).toBe(800);
  });

  it("logo nền trong suốt: viền ôm sát và nới đúng offset", () => {
    const img = blank(200, 200, [0, 0, 0, 0]);
    paint(img, [200, 0, 0, 255], disc(100, 100, 80)); // bán kính 10 mm ở 8 px/mm
    const c = buildCutline(img.px, 200, 200, { widthMm: 25, offsetMm: 1.5, bridgeMm: 0, gapMm: 0.5 });
    expect(c.bgMode).toBe("alpha");
    expect(c.rings).toHaveLength(1);
    const expected = Math.PI * 11.5 ** 2;
    expect(Math.abs(c.areaMm2 - expected) / expected).toBeLessThan(0.03);
    const b = boundsOfRings(c.rings)!;
    expect(b.x0).toBeCloseTo(12.5 - 11.5, 0);
    expect(b.x1).toBeCloseTo(12.5 + 11.5, 0);
    expect(c.perimeterMm).toBeGreaterThan(2 * Math.PI * 11 * 0.97);
  });

  it("không nới thì viền trùng mép hình", () => {
    const img = blank(200, 200, [0, 0, 0, 0]);
    paint(img, [0, 0, 0, 255], box(40, 60, 160, 140)); // 15 x 10 mm
    const c = buildCutline(img.px, 200, 200, { widthMm: 25, ...NONE });
    expect(c.areaMm2).toBeCloseTo(150, -1);
    const b = boundsOfRings(c.rings)!;
    expect(b.x1 - b.x0).toBeCloseTo(15, 0);
    expect(b.y1 - b.y0).toBeCloseTo(10, 0);
  });

  it("gộp các nét rời cách nhau dưới mức gộp, không gộp khi tắt", () => {
    const mk = () => {
      const img = blank(200, 120, [0, 0, 0, 0]);
      paint(img, [0, 0, 0, 255], box(20, 20, 90, 100));
      paint(img, [0, 0, 0, 255], box(102, 20, 180, 100)); // cách 12 px = 1,5 mm
      return img;
    };
    const a = mk();
    expect(buildCutline(a.px, 200, 120, { widthMm: 25, offsetMm: 0, bridgeMm: 0, gapMm: 0.5 }).rings).toHaveLength(2);
    const b = mk();
    expect(buildCutline(b.px, 200, 120, { widthMm: 25, offsetMm: 0, bridgeMm: 2.5, gapMm: 0.5 }).rings).toHaveLength(1);
  });

  it("chỉ lấy viền ngoài cùng: lỗ bên trong bị lấp", () => {
    const img = blank(200, 200, [0, 0, 0, 0]);
    paint(img, [0, 0, 0, 255], disc(100, 100, 80));
    paint(img, [0, 0, 0, 0], disc(100, 100, 40)); // khoét lỗ
    const c = buildCutline(img.px, 200, 200, { widthMm: 25, ...NONE });
    expect(c.rings).toHaveLength(1);
    expect(Math.abs(c.areaMm2 - Math.PI * 100) / (Math.PI * 100)).toBeLessThan(0.03);
  });

  it("ảnh nền đặc: tách theo màu nền và báo cách tách", () => {
    const img = blank(200, 200, [255, 255, 255, 255]);
    paint(img, [10, 60, 200, 255], disc(100, 100, 80));
    paint(img, [255, 255, 255, 255], disc(100, 100, 30)); // chữ trắng bên trong
    const c = buildCutline(img.px, 200, 200, { widthMm: 25, ...NONE });
    expect(c.bgMode).toBe("color");
    expect(c.bgColor).toEqual([255, 255, 255]);
    expect(c.rings).toHaveLength(1);
    expect(Math.abs(c.areaMm2 - Math.PI * 100) / (Math.PI * 100)).toBeLessThan(0.03);
    expect(c.warnings.some((w) => w.includes("nền đặc"))).toBe(true);
  });

  it("ảnh trống thì báo lỗi tiếng Việt", () => {
    const img = blank(100, 100, [255, 255, 255, 255]);
    expect(() => buildCutline(img.px, 100, 100, { widthMm: 12, ...NONE })).toThrow(CutlineError);
  });

  it("không có đốm nhiễu 1 điểm ảnh trong đường cắt", () => {
    const img = blank(200, 200, [0, 0, 0, 0]);
    paint(img, [0, 0, 0, 255], disc(100, 100, 60));
    img.px.set([0, 0, 0, 255], (10 * 200 + 10) * 4);
    const c = buildCutline(img.px, 200, 200, { widthMm: 25, ...NONE });
    expect(c.rings).toHaveLength(1);
  });
});

/* ---------- lưới ô ---------- */

const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

describe("raster", () => {
  it("hình chữ nhật chiếm đủ ô, không thừa ô chỉ chạm mép", () => {
    const r = rasterize([rect(0.25, 0.25, 10.5, 10.5)], 0, 1, 0);
    expect(r.cnt).toBe(121); // rộng 10,25 mm: bị chạm 11 x 11 ô
    const exact = rasterize([rect(1, 1, 11, 11)], 0, 1, 0);
    expect(exact.cnt).toBe(100); // đúng mép ô thì chỉ 10 x 10
  });

  it("nửa khe đệm thêm theo khoảng cách thật", () => {
    const a = rasterize([rect(0.5, 0.5, 10.5, 10.5)], 0, 1, 0);
    const b = rasterize([rect(0.5, 0.5, 10.5, 10.5)], 0, 1, 4); // đệm 2 mm mỗi phía
    expect(b.cnt).toBeGreaterThan(a.cnt);
    expect(b.w).toBe(a.w + 4);
  });

  it("xoay 90 độ đổi chỗ rộng và cao", () => {
    const r0 = rasterize([rect(0.3, 0.3, 20.3, 10.3)], 0, 1, 0);
    const r90 = rasterize([rect(0.3, 0.3, 20.3, 10.3)], 90, 1, 0);
    expect(r0.w).toBe(r90.h);
    expect(r0.h).toBe(r90.w);
    expect(r0.cnt).toBe(r90.cnt);
  });

  it("hình tam giác: số ô gần đúng diện tích cộng đệm biên", () => {
    const tri: Ring = [
      [0.1, 0.1],
      [20.1, 0.1],
      [0.1, 20.1],
    ];
    const r = rasterize([tri], 0, 0.5, 0);
    const area = 200 / 0.25; // ô
    expect(r.cnt).toBeGreaterThan(area);
    expect(r.cnt).toBeLessThan(area * 1.12);
  });

  const circle = (r: number, n = 96): Ring => [...Array(n)].map((_, i) => [r * Math.cos((i * 2 * Math.PI) / n), r * Math.sin((i * 2 * Math.PI) / n)] as [number, number]);

  it("khe đệm ôm sát hình như công cụ mẫu: số ô gần bằng diện tích vùng phình, không dư một vành ô", () => {
    // hình tròn bán kính 10 mm, khe 2 mm: vùng phình là hình tròn bán kính 11 mm = 380,1 mm2 = 1520,5 ô 0,5 mm
    const r = rasterize([circle(10)], 0, 0.5, 2);
    const exact = (Math.PI * 11 * 11) / 0.25;
    expect(r.cnt).toBeGreaterThan(exact * 0.995); // luôn thà thừa
    expect(r.cnt).toBeLessThan(exact * 1.06); // cách cũ (nới theo ô vuông) dư cỡ 8-10%
    // `full` là chặn dưới của số ô phủ kín (thấp hơn số thật cỡ 1-2% vì tính theo khoảng cách từ tâm ô): không bao giờ vượt diện tích thật
    expect(r.full).toBeLessThanOrEqual(exact);
    expect(r.full).toBeGreaterThan(exact * 0.92);
  });

  it("khe nhỏ hơn một ô: đúng số ô bị vùng phình chạm, không thừa vành ngoài", () => {
    // hình vuông 10 mm, khe 1 mm (nửa khe 0,5 mm): vùng phình 11 x 11 mm, ô 1 mm nằm khít vào 11 x 11 ô
    const r = rasterize([rect(1, 1, 11, 11)], 0, 1, 1);
    expect(r.cnt).toBe(121);
    expect(r.full).toBeLessThanOrEqual(r.cnt);
    // khe 2 mm: vùng phình 12 x 12 mm (góc bo tròn) vẫn nằm khít 12 x 12 ô
    expect(rasterize([rect(1, 1, 11, 11)], 0, 1, 2).cnt).toBe(144);
  });

  /** Hai raster có chung ô khi B dời (dx, dy) ô so với A không? */
  function sharesCell(A: ReturnType<typeof rasterize>, B: ReturnType<typeof rasterize>, dx: number, dy: number): boolean {
    for (let y = Math.max(0, dy); y < Math.min(A.h, dy + B.h); y++) {
      for (let i = A.rs[y]; i < A.rs[y + 1]; i += 2) {
        const a0 = A.d[i];
        const a1 = A.d[i + 1];
        for (let j = B.rs[y - dy]; j < B.rs[y - dy + 1]; j += 2) {
          if (a0 < B.d[j + 1] + dx && B.d[j] + dx < a1) return true;
        }
      }
    }
    return false;
  }

  it("an toàn: hai hình không chung ô nào thì cách nhau đủ khe; và có chỗ đặt sát khe (quét mọi vị trí lưới)", () => {
    const cell = 0.5;
    const gap = 2.3;
    const blob: Ring = [
      [0.3, 0.3],
      [30, 2],
      [34, 18],
      [14, 30],
      [2, 20],
    ];
    const ell: Ring = [
      [0.2, 0.2],
      [24, 0.2],
      [24, 9],
      [9, 9],
      [9, 30],
      [0.2, 30],
    ];
    for (const [A, B, degB] of [
      [blob, ell, 0],
      [blob, ell, 90],
      [ell, circle(8), 0],
      [blob, blob, 180],
    ] as const) {
      const rA = rasterize([A], 0, cell, gap);
      const rB = rasterize([B], degB, cell, gap);
      const polyA = transformRing(A, 0, -rA.ox, -rA.oy).map(([x, y]) => ({ x, y }));
      let valid = 0;
      let nearest = false;
      for (let dy = -rB.h; dy <= rA.h; dy++) {
        for (let dx = -rB.w; dx <= rA.w; dx++) {
          if (sharesCell(rA, rB, dx, dy)) continue;
          valid++;
          const polyB = transformRing(B, degB, dx * cell - rB.ox, dy * cell - rB.oy).map(([x, y]) => ({ x, y }));
          expect(shapesTooClose([polyA], [polyB], gap - 1e-6)).toBe(false);
          if (!nearest && shapesTooClose([polyA], [polyB], gap + 1.5 * cell)) nearest = true;
        }
      }
      expect(valid).toBeGreaterThan(1000);
      expect(nearest).toBe(true);
    }
  });
});

/* ---------- bộ máy xếp ---------- */

const spec = (w: number, h: number, margin = 0, gap = 1): CutSheetSpec => ({ widthMm: w, heightMm: h, marginMm: margin, gapMm: gap });
const FIXED = { now: () => 0, seed: 7 } as const;

function nestFill(rings: Ring[][], s: CutSheetSpec, o: { angles: number; cell?: number; tries?: number; fill?: boolean; qty?: number[] }) {
  const prep = prepareNest(rings, s, { cellMm: o.cell ?? 1, anglesDeg: anglesOf(o.angles) });
  const out = runNest(nestJobOf(prep, { qty: o.qty ?? rings.map(() => 1), fill: o.fill ?? true, budgetMs: 1e9, maxTries: o.tries ?? 40, ...FIXED }));
  return { prep, out, sheets: sheetsFromOutcome(out.pl, out.n, prep) };
}

describe("bộ máy xếp hình", () => {
  it("lấp đầy tấm bằng hình vuông: đúng số hàng và không vi phạm khe", () => {
    const sq = [rect(0.25, 0.25, 10.25, 10.25)];
    const s = spec(100, 100, 0, 2);
    const { sheets } = nestFill([sq], s, { angles: 1 });
    const n = sheets[0].placements.length;
    // mỗi hình cộng khe cách ~12 mm: tối đa 8 hình mỗi hàng (96 mm)
    expect(n).toBeGreaterThanOrEqual(49);
    expect(n).toBeLessThanOrEqual(64);
    expect(verifyCutLayout(s, sheets, () => sq)).toBeNull();
  });

  it("tam giác vuông xoay 180° ghép đôi: nhiều hơn xếp theo khung chữ nhật", () => {
    const tri: Ring[] = [
      [
        [0.2, 0.2],
        [20.2, 0.2],
        [0.2, 20.2],
      ],
    ];
    const s = spec(100, 100, 0, 1);
    const { sheets } = nestFill([tri], s, { angles: 4, cell: 0.5, tries: 60 });
    const grid = gridLayout([{ rings: tri, qty: 1, areaMm2: 200 }], s, { fill: true, rotate: true });
    const eng = sheets[0].placements.length;
    expect(eng).toBeGreaterThan(grid.sheets[0].placements.length * 1.3);
    expect(verifyCutLayout(s, sheets, () => tri)).toBeNull();
  });

  it("nhiều logo, nhiều số lượng: xếp đủ và chia tấm đúng", () => {
    const A = [rect(0.1, 0.1, 40.1, 30.1)];
    const B = [rect(0.1, 0.1, 25.1, 25.1)];
    const s = spec(100, 100, 5, 2);
    const { out, sheets } = nestFill([A, B], s, { angles: 4, fill: false, qty: [6, 5], tries: 30 });
    expect(out.un).toBe(0);
    expect(sheets.reduce((n, sh) => n + sh.placements.length, 0)).toBe(11);
    expect(sheets.length).toBe(out.n);
    expect(verifyCutLayout(s, sheets, (i) => [A[0], B[0]][i] && (i === 0 ? A : B))).toBeNull();
  });

  it("logo quá to so với tấm thì đánh dấu, không treo", () => {
    const huge = [rect(0, 0, 300, 300)];
    const { out } = nestFill([huge], spec(100, 100), { angles: 4, fill: false, tries: 5 });
    expect(out.tb).toEqual([true]);
    expect(out.un).toBe(1);
  });

  it("cùng hạt giống và số lần thử thì cùng kết quả", () => {
    const blob: Ring[] = [
      [
        [0.2, 0.2],
        [18, 3],
        [22, 14],
        [10, 22],
        [1, 12],
      ],
    ];
    const s = spec(120, 90, 3, 1.5);
    const a = nestFill([blob], s, { angles: 8, cell: 0.5, tries: 30 });
    const b = nestFill([blob], s, { angles: 8, cell: 0.5, tries: 30 });
    expect(a.out.pl).toEqual(b.out.pl);
    expect(a.out.tries).toBe(b.out.tries);
  });

  it("mọi kết quả giữ đúng lề và khe (kiểm bằng hình học thật, nhiều hình ngẫu nhiên)", () => {
    const shapes: Ring[][] = [
      [[[0.3, 0.3], [30, 2], [34, 18], [14, 30], [2, 20]]],
      [[[0.2, 0.2], [12, 0.2], [12, 40], [0.2, 40]]],
      [[[10, 0.2], [20, 20], [10, 40], [0.2, 20]]],
    ];
    const s = spec(160, 120, 6, 2.5);
    const { sheets, out } = nestFill(shapes, s, { angles: 8, cell: 0.5, fill: false, qty: [6, 8, 7], tries: 25 });
    expect(out.un).toBe(0);
    expect(verifyCutLayout(s, sheets, (i) => shapes[i])).toBeNull();
  });
});

describe("kiểm tra lại bằng hình học thật", () => {
  const R = [rect(0, 0, 10, 10)];
  const s = spec(100, 100, 5, 2);
  it("bắt hai hình chồng nhau", () => {
    const sheets = [{ placements: [{ logo: 0, deg: 0, tx: 10, ty: 10, extra: false }, { logo: 0, deg: 0, tx: 15, ty: 12, extra: false }] }];
    expect(verifyCutLayout(s, sheets, () => R)).toMatch(/chồng/);
  });
  it("bắt hai hình gần hơn khe", () => {
    const sheets = [{ placements: [{ logo: 0, deg: 0, tx: 10, ty: 10, extra: false }, { logo: 0, deg: 0, tx: 21, ty: 10, extra: false }] }];
    expect(verifyCutLayout(s, sheets, () => R)).toMatch(/gần/);
  });
  it("bắt hình vượt lề", () => {
    const sheets = [{ placements: [{ logo: 0, deg: 0, tx: 2, ty: 10, extra: false }] }];
    expect(verifyCutLayout(s, sheets, () => R)).toMatch(/vượt/);
  });
  it("chấp nhận đúng khe", () => {
    const sheets = [{ placements: [{ logo: 0, deg: 0, tx: 10, ty: 10, extra: false }, { logo: 0, deg: 0, tx: 22, ty: 10, extra: false }] }];
    expect(verifyCutLayout(s, sheets, () => R)).toBeNull();
  });
});

/* ---------- xuất file ---------- */

describe("file cắt", () => {
  const rings: Ring[] = [rect(10, 20, 40, 50)];
  const sheet = { widthMm: 100, heightMm: 200, rings };

  it("DXF: một POLYLINE khép kín mỗi đường, đơn vị mm, đảo trục y", () => {
    const d = toDxf(sheet);
    expect(d.split("POLYLINE").length - 1).toBe(1);
    expect(d).toContain("AC1009");
    expect(d.includes("CAT")).toBe(true);
    const lines = d.split("\r\n");
    const v = lines.indexOf("VERTEX");
    expect(lines.slice(v + 1, v + 9)).toEqual(["8", "CAT", "10", "10", "20", "180", "30", "0"]); // x = 10, y = 200 - 20
    expect(toDxf(sheet, { frame: true }).split("POLYLINE").length - 1).toBe(2);
  });

  it("PLT: 40 đơn vị mỗi mm, khép vòng", () => {
    const t = toPlt(sheet);
    expect(t.startsWith("IN;SP1;PU400,7200;PD")).toBe(true); // (10, 200-20) mm
    expect(t.endsWith("PU0,0;SP0;")).toBe(true);
    expect(t.match(/PD([\d,-]+);/)![1].split(",").length).toBe(8); // 3 góc còn lại + điểm đóng = 4 cặp
  });

  it("SVG: đúng khổ mm", () => {
    const s = toSvg(sheet);
    expect(s).toContain('width="100mm" height="200mm"');
    expect(s).toContain("M10 20L40 20L40 50L10 50Z");
  });
});

describe("file in PDF", () => {
  it("khổ đúng bằng tấm, một trang, ảnh nhúng một lần", async () => {
    const png = await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 200, g: 20, b: 20, alpha: 1 } } })
      .png()
      .toBuffer();
    const rings: Ring[] = [rect(0, 0, 40, 20)];
    const bytes = await buildSheetPdf(
      {
        widthMm: 210,
        heightMm: 297,
        placements: [
          { logo: 0, deg: 0, tx: 10, ty: 10 },
          { logo: 0, deg: 90, tx: 100, ty: 10 },
        ],
      },
      [{ image: new Uint8Array(png), widthMm: 40, heightMm: 20, rings }],
      { cutLines: true },
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo((210 * 72) / 25.4, 1);
    expect(height).toBeCloseTo((297 * 72) / 25.4, 1);
    expect(bytes.length).toBeLessThan(20_000);
  });
});

describe("đường cắt đã xoay", () => {
  it("transformRing xoay 90° theo hệ y hướng xuống", () => {
    const r = transformRing([[10, 0]], 90, 0, 0)[0];
    expect(r[0]).toBeCloseTo(0, 9);
    expect(r[1]).toBeCloseTo(10, 9);
  });
  it("diện tích không đổi khi xoay", () => {
    const tri: Ring = [
      [0, 0],
      [30, 0],
      [0, 20],
    ];
    expect(ringArea(transformRing(tri, 37, 5, 5))).toBeCloseTo(ringArea(tri), 6);
    expect(ringsArea([tri])).toBeCloseTo(300, 6);
    expect(sheetRings({ placements: [{ logo: 0, deg: 0, tx: 1, ty: 2, extra: false }] }, () => [tri])[0][0]).toEqual([1, 2]);
  });
});
