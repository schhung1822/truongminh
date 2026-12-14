import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { finishImage, layoutMetrics } from "./finish-image";
import { HEADER_RATIO } from "./geometry";

async function original(w: number, h: number) {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#dde8f0" } }).png().toBuffer();
}

const cells = Array.from({ length: 4 }, (_, i) => ({
  code: `V0${i + 1}`,
  name: `Chất liệu số ${i + 1} khá dài để thử cắt chữ`,
  groupName: "Vải",
  printTech: "In UV",
}));
const common = {
  brandName: "Cà phê Ánh Dương",
  cols: 2,
  rows: 2,
  cells,
  workshopName: "Xưởng in Trường Minh",
  footerNote: "",
};

/** Số điểm ảnh khác nhau giữa hai ảnh trong một vùng. */
async function diffCount(a: Buffer, b: Buffer, region: { left: number; top: number; width: number; height: number }) {
  const [ra, rb] = await Promise.all(
    [a, b].map((x) => sharp(x).extract(region).raw().toBuffer()),
  );
  let n = 0;
  for (let i = 0; i < ra.length; i += 3) {
    if (Math.abs(ra[i] - rb[i]) + Math.abs(ra[i + 1] - rb[i + 1]) + Math.abs(ra[i + 2] - rb[i + 2]) > 30) n++;
  }
  return n;
}

describe("finishImage", () => {
  it("giữ nguyên chiều rộng; thêm đầu trang và chân trang là hai dải mảnh", async () => {
    const out = await finishImage({ ...common, original: await original(800, 1200), labelMode: "overlay" });
    const meta = await sharp(out).metadata();
    const m = layoutMetrics(800, { hasNote: false });
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(800);
    expect(meta.height).toBe(1200 + m.headerH + m.footerH);
    // hai dải đều mảnh: mỗi dải chưa tới 8% chiều rộng ảnh
    expect(m.headerH).toBeLessThan(800 * 0.08);
    expect(m.footerH).toBeLessThan(800 * 0.08);
  });

  it("khung D156: đầu trang và chân trang nền đen, phần ảnh ở giữa giữ nguyên", async () => {
    const src = await original(800, 1200);
    const out = await finishImage({ ...common, customerName: "Anh Minh", original: src, labelMode: "none", footerDisclaimer: "Hình do AI tạo, chỉ mang tính chất minh họa" });
    const m = layoutMetrics(800, { hasNote: false, hasDisclaimer: true });
    const h = (await sharp(out).metadata()).height!;
    const px = async (left: number, top: number) => [...(await sharp(out).extract({ left, top, width: 1, height: 1 }).raw().toBuffer())];
    // góc phải đầu trang và mép dưới chân trang (chỗ không có chữ hay logo) là màu đen
    for (const c of [await px(790, 4), await px(400, h - 2)]) expect(Math.max(...c)).toBeLessThan(30);
    // giữa ảnh vẫn là màu ảnh gốc
    expect(Math.min(...(await px(400, m.headerH + 600)))).toBeGreaterThan(200);
    // đầu trang có chữ sáng ở bên trái, chân trang có logo bên trái và chữ cảnh báo bên phải
    const bright = async (region: { left: number; top: number; width: number; height: number }) => {
      const raw = await sharp(out).extract(region).raw().toBuffer();
      let n = 0;
      for (let i = 0; i < raw.length; i += 3) if (raw[i] + raw[i + 1] + raw[i + 2] > 450) n++;
      return n;
    };
    expect(await bright({ left: 0, top: 0, width: 400, height: m.headerH })).toBeGreaterThan(150);
    expect(await bright({ left: 0, top: h - m.footerH, width: 200, height: m.footerH })).toBeGreaterThan(40);
    expect(await bright({ left: 400, top: h - m.footerH, width: 400, height: m.footerH })).toBeGreaterThan(100);
  });

  it("số điện thoại lẫn trong tên khách không được vẽ lên ảnh", async () => {
    const src = await original(800, 600);
    const clean = await finishImage({ ...common, customerName: "Anh Minh", original: src, labelMode: "none" });
    const withPhone = await finishImage({ ...common, customerName: "Anh Minh - SĐT: 0912 345 678", original: src, labelMode: "none" });
    const other = await finishImage({ ...common, customerName: "Anh Minh Hoàng", original: src, labelMode: "none" });
    const header = { left: 0, top: 0, width: 800, height: layoutMetrics(800, { hasNote: false }).headerH };
    expect(await diffCount(clean, withPhone, header)).toBe(0);
    expect(await diffCount(clean, other, header)).toBeGreaterThan(50);
  });

  it("không đọc được file logo thì chân ảnh in tên xưởng thay thế, ảnh vẫn ra", async () => {
    const src = await original(800, 600);
    const m = layoutMetrics(800, { hasNote: false });
    const noLogo = await finishImage({ ...common, original: src, labelMode: "none", logoPath: "khong-co-file-nay.png" });
    const noLogoNoName = await finishImage({ ...common, workshopName: "", original: src, labelMode: "none", logoPath: "khong-co-file-nay.png" });
    const h = (await sharp(noLogo).metadata()).height!;
    expect(await diffCount(noLogo, noLogoNoName, { left: 0, top: h - m.footerH, width: 400, height: m.footerH })).toBeGreaterThan(50);
  });

  it("format webp: trả về WebP cùng kích thước như bản JPEG (ảnh lưu trên kho)", async () => {
    const src = await original(800, 1200);
    const jpg = await finishImage({ ...common, original: src, labelMode: "overlay" });
    const webp = await finishImage({ ...common, original: src, labelMode: "overlay", format: "webp" });
    const mj = await sharp(jpg).metadata();
    const mw = await sharp(webp).metadata();
    expect(mw.format).toBe("webp");
    expect([mw.width, mw.height]).toEqual([mj.width, mj.height]);
  });

  it("chân trang luôn có (mang logo); có cả dòng cảnh báo lẫn dòng chú thích thì cao thêm một chút", () => {
    const base = layoutMetrics(1000, { hasNote: false }).footerH;
    expect(base).toBeGreaterThan(0);
    expect(layoutMetrics(1000, { hasNote: false, hasDisclaimer: true }).footerH).toBe(base);
    expect(layoutMetrics(1000, { hasNote: true, hasDisclaimer: true }).footerH).toBeGreaterThan(base);
    expect(layoutMetrics(1000, { hasNote: false }).headerH).toBe(Math.round(1000 * HEADER_RATIO));
  });

  it("nhãn overlay là thẻ nhỏ ở góc dưới PHẢI mỗi ô, không đụng vào giữa ô và góc trái", async () => {
    const orig = await original(800, 1200);
    const withLabels = await finishImage({ ...common, original: orig, labelMode: "overlay" });
    const without = await finishImage({ ...common, original: orig, labelMode: "none" });
    const headerH = layoutMetrics(800, { hasNote: false }).headerH;
    // ô 1 chiếm x 0..400, y 0..600 của ảnh gốc
    const bottomRight = { left: 400 - 8 - 200, top: headerH + 600 - 50, width: 200, height: 40 };
    const bottomLeft = { left: 8, top: headerH + 600 - 50, width: 60, height: 40 };
    const centre = { left: 150, top: headerH + 200, width: 100, height: 100 };
    expect(await diffCount(withLabels, without, bottomRight)).toBeGreaterThan(300);
    expect(await diffCount(withLabels, without, bottomLeft)).toBe(0);
    expect(await diffCount(withLabels, without, centre)).toBe(0);
  });

  it("dòng cảnh báo ở chân ảnh: vẽ chữ ở nửa phải chân trang, không đổi chiều cao ảnh", async () => {
    const orig = await original(800, 1200);
    const base = { ...common, original: orig, labelMode: "none" as const };
    const without = await finishImage({ ...base });
    const withNote = await finishImage({ ...base, footerDisclaimer: "Hình do AI tạo, chỉ mang tính chất minh họa" });
    const m = layoutMetrics(800, { hasNote: false, hasDisclaimer: true });
    const h0 = (await sharp(without).metadata()).height!;
    const h1 = (await sharp(withNote).metadata()).height!;
    expect(h1).toBe(h0);
    expect(await diffCount(withNote, without, { left: 400, top: h1 - m.footerH, width: 400, height: m.footerH })).toBeGreaterThan(100);
    // logo ở nửa trái không đổi
    expect(await diffCount(withNote, without, { left: 0, top: h1 - m.footerH, width: 200, height: m.footerH })).toBe(0);
  });

  it("chọn vị trí nhãn: trên trái đặt nhãn ở góc trên trái ô, góc dưới phải trống", async () => {
    const orig = await original(800, 1200);
    const topLeft = await finishImage({ ...common, original: orig, labelMode: "overlay", labelPos: "tl" });
    const without = await finishImage({ ...common, original: orig, labelMode: "none" });
    const headerH = layoutMetrics(800, { hasNote: false }).headerH;
    const topLeftArea = { left: 8, top: headerH + 8, width: 150, height: 30 };
    const bottomRightArea = { left: 400 - 8 - 200, top: headerH + 600 - 50, width: 200, height: 40 };
    expect(await diffCount(topLeft, without, topLeftArea)).toBeGreaterThan(200);
    expect(await diffCount(topLeft, without, bottomRightArea)).toBe(0);
  });

  it("thẻ gọn: hẹp hơn thẻ đầy đủ (tối đa 40% bề rộng ô) và vẫn ở đúng vị trí; tên dài xuống dòng", async () => {
    const orig = await original(800, 1200);
    const longName = [{ code: "TRANG-GUONG-VANG-HT-10472-12", name: "Tráng gương vàng HT 10472-12 2 màu rất dài để thử xuống dòng", groupName: "Giả gương", printTech: "Cắt laser" }];
    const base = { ...common, cols: 1, rows: 1, cells: longName, original: orig };
    const full = await finishImage({ ...base, labelMode: "overlay", labelPos: "br" });
    const compact = await finishImage({ ...base, labelMode: "compact", labelPos: "br" });
    const without = await finishImage({ ...base, labelMode: "none" });
    const headerH = layoutMetrics(800, { hasNote: false }).headerH;
    // ô duy nhất rộng 800: thẻ gọn nằm trong 40% bề rộng bên phải (x >= 800 - 8 - 320), thẻ đầy đủ chiếm rộng hơn nhiều
    const leftPart = { left: 0, top: headerH, width: 800 - 8 - 330, height: 1200 };
    expect(await diffCount(compact, without, leftPart)).toBe(0);
    expect(await diffCount(full, without, leftPart)).toBeGreaterThan(200);
    expect(await diffCount(compact, without, { left: 800 - 330, top: headerH + 1200 - 140, width: 322, height: 132 })).toBeGreaterThan(300);
  });

  it("kiểu đánh số + chú giải: không có thẻ trong ô nên ảnh cao hơn; ẩn nhãn thì không vẽ gì", async () => {
    const orig = await original(800, 1200);
    const none = await finishImage({ ...common, original: orig, labelMode: "none" });
    const legend = await sharp(await finishImage({ ...common, original: orig, labelMode: "legend" })).metadata();
    expect(legend.height!).toBeGreaterThan((await sharp(none).metadata()).height!);
  });

  it("chế độ legend thêm bảng chú giải nên cao hơn overlay", async () => {
    const ov = await sharp(await finishImage({ ...common, original: await original(800, 1200), labelMode: "overlay" })).metadata();
    const lg = await sharp(await finishImage({ ...common, original: await original(800, 1200), labelMode: "legend" })).metadata();
    expect(lg.height!).toBeGreaterThan(ov.height!);
  });

  it("thiếu loại/công nghệ in, thiếu tên khách, tên xưởng trống: vẫn chạy", async () => {
    const out = await finishImage({
      ...common,
      customerName: undefined,
      workshopName: "",
      original: await original(1000, 1000),
      cols: 1,
      rows: 1,
      cells: [{ code: "A", name: "Chỉ có mã và tên" }],
      labelMode: "overlay",
    });
    expect((await sharp(out).metadata()).width).toBe(1000);
  });

  it("tên thương hiệu và tên chất liệu quá dài vẫn vừa khổ ảnh", async () => {
    const out = await finishImage({
      ...common,
      brandName: "Một thương hiệu có cái tên dài dằng dặc ".repeat(6),
      cells: cells.map((c) => ({ ...c, name: c.name.repeat(5) })),
      original: await original(600, 900),
      labelMode: "overlay",
    });
    expect((await sharp(out).metadata()).width).toBe(600);
  });

  it("ảnh cách điệu (D154): đánh số từng ô, in dòng chất liệu và tên từng kiểu dưới ảnh thay cho thẻ nhãn trên ảnh", async () => {
    const src = await original(800, 800);
    const one = [cells[0]];
    const plain = await finishImage({ ...common, cols: 1, rows: 1, cells: one, original: src, labelMode: "none" });
    const out = await finishImage({ ...common, cols: 1, rows: 1, cells: one, original: src, labelMode: "overlay", panels: { cols: 2, rows: 2, names: ["Viền mảnh", "Nền khắc nét", "Đường bao kép", "Vân sọc khắc"] } });
    const [a, b] = await Promise.all([sharp(plain).metadata(), sharp(out).metadata()]);
    expect(b.width).toBe(800);
    // có thêm phần chú giải dưới ảnh
    expect(b.height!).toBeGreaterThan(a.height! + 60);
    const header = Math.round(800 * HEADER_RATIO);
    // huy hiệu số ở góc trên trái của ô 1 và ô 4 (ô 4 bắt đầu từ giữa ảnh)
    expect(await diffCount(plain, out, { left: 0, top: header, width: 80, height: 80 })).toBeGreaterThan(200);
    expect(await diffCount(plain, out, { left: 400, top: header + 400, width: 80, height: 80 })).toBeGreaterThan(200);
    // không có thẻ nhãn chất liệu đè lên góc dưới phải của ảnh AI
    expect(await diffCount(plain, out, { left: 560, top: header + 640, width: 240, height: 150 })).toBe(0);
  });

  it("ảnh cách điệu với kiểu nhãn ẩn thì không vẽ số hay chú giải", async () => {
    const src = await original(800, 800);
    const plain = await finishImage({ ...common, cols: 1, rows: 1, cells: [cells[0]], original: src, labelMode: "none" });
    const out = await finishImage({ ...common, cols: 1, rows: 1, cells: [cells[0]], original: src, labelMode: "none", panels: { cols: 2, rows: 2, names: ["A", "B", "C", "D"] } });
    expect((await sharp(out).metadata()).height).toBe((await sharp(plain).metadata()).height);
  });

  it('kiểu "chỉ đánh số" (D155): có số trên từng ô, không có bảng chú giải, không có thẻ nhãn', async () => {
    const src = await original(800, 1200);
    const none = await finishImage({ ...common, original: src, labelMode: "none" });
    const number = await finishImage({ ...common, original: src, labelMode: "number" });
    const legend = await finishImage({ ...common, original: src, labelMode: "legend" });
    const [a, b, c] = await Promise.all([none, number, legend].map((x) => sharp(x).metadata()));
    // cao bằng ảnh không nhãn, thấp hơn ảnh có chú giải
    expect(b.height).toBe(a.height);
    expect(c.height!).toBeGreaterThan(b.height! + 40);
    const header = Math.round(800 * HEADER_RATIO);
    // huy hiệu số ở góc trên trái ô 1 và ô 4
    expect(await diffCount(none, number, { left: 0, top: header, width: 70, height: 70 })).toBeGreaterThan(200);
    expect(await diffCount(none, number, { left: 400, top: header + 600, width: 70, height: 70 })).toBeGreaterThan(200);
    // góc dưới phải của ô không bị thẻ nhãn che
    expect(await diffCount(none, number, { left: 250, top: header + 480, width: 150, height: 110 })).toBe(0);
  });

  it("ảnh cách điệu: số trên ô chạy tiếp từ panels.first (D160)", async () => {
    const src = await sharp({ create: { width: 800, height: 800, channels: 3, background: "#cccccc" } }).png().toBuffer();
    const draw = (first?: number) => finishImage({ ...common, cols: 1, rows: 1, cells: [cells[0]], original: src, labelMode: "number", panels: { cols: 2, rows: 2, names: ["A", "B", "C", "D"], first } });
    expect((await draw(5)).equals(await draw(1))).toBe(false);
    expect((await draw(1)).equals(await draw(undefined))).toBe(true);
  });
  it("ô biến thể mang nhãn 1a, 1b... (D170): ảnh khác ảnh không biến thể ở cả huy hiệu số lẫn chú giải", async () => {
    const src = await original(800, 1200);
    const variantCells = cells.map((c, i) => ({ ...c, variant: "abcd"[i] }));
    const plainNumber = await finishImage({ ...common, original: src, labelMode: "number" });
    const variantNumber = await finishImage({ ...common, cells: variantCells, original: src, labelMode: "number" });
    const header = Math.round(800 * HEADER_RATIO);
    // ô thứ hai: "2" đổi thành "1b"
    expect(await diffCount(plainNumber, variantNumber, { left: 400, top: header, width: 120, height: 70 })).toBeGreaterThan(20);
    // chế độ chú giải: vẫn ra ảnh đúng bề rộng, và khác bản không biến thể
    const plainLegend = await finishImage({ ...common, original: src, labelMode: "legend" });
    const variantLegend = await finishImage({ ...common, cells: variantCells, original: src, labelMode: "legend" });
    expect((await sharp(variantLegend).metadata()).width).toBe(800);
    expect(plainLegend.equals(variantLegend)).toBe(false);
    // số bắt đầu từ firstNumber vẫn đúng với ô biến thể: 9a, 9b...
    const from9 = await finishImage({ ...common, cells: variantCells, original: src, labelMode: "number", firstNumber: 9 });
    expect(variantNumber.equals(from9)).toBe(false);
  });
  it("số trên ô chạy tiếp từ firstNumber: ảnh thứ hai của phiên bắt đầu từ 9 thay vì 1", async () => {
    const src = await original(800, 1200);
    const from1 = await finishImage({ ...common, original: src, labelMode: "number" });
    const from9 = await finishImage({ ...common, original: src, labelMode: "number", firstNumber: 9 });
    const same = await finishImage({ ...common, original: src, labelMode: "number", firstNumber: 1 });
    const header = Math.round(800 * HEADER_RATIO);
    const badge = { left: 0, top: header, width: 70, height: 70 };
    expect(await diffCount(from1, from9, badge)).toBeGreaterThan(20);
    expect(await diffCount(from1, same, badge)).toBe(0);
    // chú giải (nếu dùng) cũng mang số liên tục
    const legend1 = await finishImage({ ...common, original: src, labelMode: "legend" });
    const legend9 = await finishImage({ ...common, original: src, labelMode: "legend", firstNumber: 9 });
    const h = (await sharp(legend1).metadata()).height!;
    expect(await diffCount(legend1, legend9, { left: 0, top: header + 1200, width: 120, height: h - header - 1200 - 40 })).toBeGreaterThan(20);
  });
});
