import { strFromU8, unzipSync } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildBundle, sheetStats, type BundleLogo } from "./bundle";
import type { CutSheet, CutSheetSpec, Ring } from "./types";

const square = (s: number): Ring => [
  [0, 0],
  [s, 0],
  [s, s],
  [0, s],
];
const spec: CutSheetSpec = { widthMm: 200, heightMm: 100, marginMm: 5, gapMm: 2 };
const sheets: CutSheet[] = [
  {
    placements: [
      { logo: 0, deg: 0, tx: 5, ty: 5, extra: false },
      { logo: 1, deg: 0, tx: 40, ty: 5, extra: false },
    ],
  },
  { placements: [{ logo: 0, deg: 90, tx: 30, ty: 5, extra: false }] },
];

async function png(): Promise<Uint8Array> {
  const buf = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 1 } } }).png().toBuffer();
  return new Uint8Array(buf);
}

describe("gói kết quả xếp hình", () => {
  const logosOf = async (withImage: boolean): Promise<BundleLogo[]> => {
    const image = withImage ? await png() : null;
    return [
      { name: "A", rings: [square(20)], widthMm: 20, heightMm: 20, image },
      { name: "B", rings: [square(10)], widthMm: 10, heightMm: 10, image },
    ];
  };

  it("thống kê: số hình và tỉ lệ diện tích mỗi tấm", async () => {
    const st = sheetStats(sheets, await logosOf(false), spec);
    expect(st).toHaveLength(2);
    expect(st[0]).toMatchObject({ count: 2, perLogo: [1, 1] });
    expect(st[0].usedPct).toBeCloseTo(((400 + 100) * 100) / (200 * 100), 6);
    expect(st[1]).toMatchObject({ count: 1, perLogo: [1, 0] });
  });

  it("mỗi tấm một bộ file: DXF, PLT, SVG, PDF và ảnh xem trước; có file thông tin", async () => {
    const zip = await buildBundle(sheets, await logosOf(true), spec, { formats: { dxf: true, plt: true, svg: true, pdf: true }, frame: true, cutLinesInPdf: true, title: "Thử", previews: [new Uint8Array([1, 2, 3]), null] });
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(["thong-tin.txt", "tam-01-cat.dxf", "tam-01-cat.plt", "tam-01-cat.svg", "tam-01-in.pdf", "tam-01-xem-truoc.png", "tam-02-cat.dxf", "tam-02-cat.plt", "tam-02-cat.svg", "tam-02-in.pdf"].sort());
    const dxf = strFromU8(files["tam-01-cat.dxf"]);
    expect(dxf).toContain("AC1009");
    expect(dxf.match(/POLYLINE/g)).toHaveLength(3); // 2 hình + 1 khung tấm
    expect(strFromU8(files["tam-01-in.pdf"]).startsWith("%PDF")).toBe(true);
    expect(Array.from(files["tam-01-xem-truoc.png"])).toEqual([1, 2, 3]);
    const info = strFromU8(files["thong-tin.txt"]);
    expect(info).toContain("Số tấm: 2");
    expect(info).toContain("Tấm 1: 2 hình");
  });

  it("chỉ xuất định dạng được chọn; thiếu ảnh gốc thì bỏ PDF", async () => {
    const zip = await buildBundle(sheets.slice(0, 1), await logosOf(false), spec, { formats: { dxf: true, plt: false, svg: false, pdf: true }, frame: false, cutLinesInPdf: false, title: "Thử" });
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(["thong-tin.txt", "tam-01-cat.dxf"].sort());
  });
});
