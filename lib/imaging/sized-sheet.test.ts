import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { findSheet, flattenSheet, isSure, readSheet, SHEET_LENGTH_CM, SHEET_PX_PER_CM, trustedSheet, type Rgb } from "./sample-sheet";
import { cropCut, pickCuts, sheetFit, sheetSizeCm } from "./sheet-cut";
import { composeSizedSheet, loadLogoMasks } from "./sized-sheet";

// xử lý từng điểm ảnh: vài giây mỗi bài khi máy chạy nhiều file kiểm thử cùng lúc
vi.setConfig({ testTimeout: 30_000 });

type Colour = [number, number, number];
const image = (width: number, height: number, at: (x: number, y: number) => Colour): Rgb => {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 3);
  return { data, width, height };
};
const k = SHEET_PX_PER_CM;
const RED: Colour = [200, 30, 40];
const BLUE: Colour = [30, 50, 190];
const flat = (at: (cx: number, cy: number) => Colour): Rgb => image(5.2 * k, 10.7 * k, (x, y) => at(x / k, y / k));
/** sọc dọc đỏ xanh, mỗi sọc 1 cm */
const stripes = flat((cx) => (Math.floor(cx) % 2 === 0 ? RED : BLUE));
/** nửa trên đỏ, nửa dưới xanh */
const halves = flat((_, cy) => (cy < 5.35 ? RED : BLUE));
const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();
const share = (img: Rgb, c: Colour) => {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 3) if (Math.hypot(img.data[i] - c[0], img.data[i + 1] - c[1], img.data[i + 2] - c[2]) < 40) n++;
  return (n * 3) / img.data.length;
};

describe("tìm tấm decal mẫu trong ảnh chụp", () => {
  // ảnh chụp giả: nền gỗ có vân, tấm decal 5,5 x 11 cm bo góc, 1 cm = 70 điểm ảnh, sọc ngang mỗi 1 cm
  const px = 70;
  const left = 260;
  const top = 130;
  const photo = image(900, 1100, (x, y) => {
    const cx = (x - left) / px;
    const cy = (y - top) / px;
    const wood = 150 + 14 * Math.sin(y / 9) + ((x * 7 + y * 13) % 5);
    const corner = Math.hypot(Math.max(0, 0.6 - Math.min(cx, 5.5 - cx)), Math.max(0, 0.6 - Math.min(cy, 11 - cy))) > 0.6;
    if (cx < 0 || cy < 0 || cx > 5.5 || cy > 11 || corner) return [wood, wood * 0.75, wood * 0.5];
    return Math.floor(cy) % 2 === 0 ? RED : BLUE;
  });

  it("dò đúng bốn góc, nắn ra đúng cỡ cm và giữ nguyên bề rộng của họa tiết", () => {
    const found = findSheet(photo)!;
    expect(isSure(found)).toBe(true);
    // sai số cho phép 0,15 cm, đúng bằng dải mép bị bỏ sau khi nắn
    const truth = [[0, 0], [5.5, 0], [5.5, 11], [0, 11]];
    found.quad.forEach((p, i) => {
      expect(Math.abs((p.x - left) / px - truth[i][0])).toBeLessThan(0.15);
      expect(Math.abs((p.y - top) / px - truth[i][1])).toBeLessThan(0.15);
    });
    const sheet = flattenSheet(photo, found);
    expect(sheetSizeCm(sheet).w).toBeCloseTo(5.2, 0);
    // hai chỗ đổi màu liền nhau ở giữa tấm cách nhau đúng 1 cm
    const x = Math.floor(sheet.width / 2);
    const isRed = (y: number) => sheet.data[(y * sheet.width + x) * 3] > 115;
    const edges: number[] = [];
    for (let y = 3 * k; y < 8 * k; y++) if (isRed(y) !== isRed(y - 1)) edges.push(y);
    for (let i = 1; i < edges.length; i++) expect((edges[i] - edges[i - 1]) / k).toBeCloseTo(1, 1);
    expect(edges.length).toBeGreaterThanOrEqual(4);
  });

  it("ảnh không thấy mép tấm thì vẫn có mẩu decal từ giữa ảnh, và nói rõ là không chắc cỡ", () => {
    const { sheet, exact } = readSheet(image(600, 800, () => [240, 240, 240]), "front");
    expect(exact).toBe(false);
    expect(sheet.height).toBe(SHEET_LENGTH_CM * k);
  });

  it("decal gương trơn soi bóng điện thoại: chỉ lấy mảng phẳng, không lặp vệt bóng thành họa tiết", () => {
    const mirror = image(970, 1400, (x, y) => (x > 430 && x < 560 && y > 650 && y < 850 ? [30, 25, 10] : [190 + (x % 3), 165, 90]));
    const { sheet, exact } = readSheet(mirror, "front", true);
    expect(exact).toBe(false);
    expect(share(sheet, [191, 165, 90])).toBe(1);
    expect(share(readSheet(mirror, "front").sheet, [191, 165, 90])).toBeLessThan(0.95);
  });
});

describe("decal hoa văn đen trắng dày đặc", () => {
  /** tấm 5,5 x 11 cm lấm tấm đen trắng, nằm sát cây thước xám trên mặt bàn xám: thu nhỏ lại thì cả ba cùng một màu xám */
  const cm = 40;
  const box = { x: 5.6 * cm, y: 2.6 * cm, w: 5.5 * cm, h: 11 * cm };
  const photo = image(14 * cm, 16 * cm, (x, y) => {
    const u = x - box.x;
    const v = y - box.y;
    if (u >= 0 && v >= 0 && u < box.w && v < box.h) return Math.sin(Math.floor(u / 5) * 127.1 + Math.floor(v / 5) * 311.7) * 43758.5 % 1 > 0 ? [20, 20, 20] : [236, 236, 236];
    if (x > 2.6 * cm && x < 5.4 * cm && y < box.y + box.h) return x < 2.8 * cm || (y % 20 < 3 && x > 4.6 * cm) ? [70, 70, 74] : [150, 152, 156];
    return [128 + ((x * 7 + y * 3) % 9), 126, 122];
  });

  it("khung tìm được không lấn sang cây thước hay mặt bàn", () => {
    const f = trustedSheet(photo, false);
    expect(f).not.toBeNull();
    for (const [i, [x, y]] of ([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] as const).entries()) {
      expect(Math.abs(f!.quad[i].x - x) / cm).toBeLessThan(0.3);
      expect(Math.abs(f!.quad[i].y - y) / cm).toBeLessThan(0.3);
    }
  });
});

describe("chọn chỗ cắt trên tấm mẫu", () => {
  const inside = (c: { x: number; y: number; w: number; h: number; turned: boolean }) => {
    const [W, H] = c.turned ? [10.7, 5.2] : [5.2, 10.7];
    return c.x >= 0 && c.y >= 0 && c.x + c.w <= W + 1e-6 && c.y + c.h <= H + 1e-6;
  };

  it("mẩu cắt đúng cỡ logo và nằm gọn trong tấm", () => {
    const [cut] = pickCuts(stripes, { w: 3, h: 2 }, [], "typical");
    expect(cut).toMatchObject({ w: 3, h: 2, turned: false });
    expect(inside(cut)).toBe(true);
    expect(cropCut(stripes, cut)).toMatchObject({ width: 3 * k, height: 2 * k });
  });

  it("decal chuyển màu: mẩu cắt có đủ hai màu", () => {
    const piece = cropCut(halves, pickCuts(halves, { w: 3, h: 2 }, [], "transition")[0]);
    expect(share(piece, RED)).toBeGreaterThan(0.25);
    expect(share(piece, BLUE)).toBeGreaterThan(0.25);
  });

  it("bốn biến thể là bốn chỗ khác nhau: ngang chỗ giao màu, màu kia, một màu, tấm xoay ngang", () => {
    const cuts = pickCuts(halves, { w: 3, h: 2 }, ["a", "b", "c", "d"], "typical");
    expect(cuts.every(inside)).toBe(true);
    const [a, b, c, d] = cuts.map((x) => share(cropCut(halves, x), RED));
    expect(Math.abs(a - 0.5)).toBeLessThan(0.3);
    expect(Math.abs(b - c)).toBeGreaterThan(0.9);
    expect(cuts[3].turned).toBe(true);
    expect(d).toBeGreaterThanOrEqual(0);
  });

  it("tạo lại thì cắt ở chỗ khác; cùng một lần thì luôn ra một chỗ", () => {
    const at = (round: number) => pickCuts(stripes, { w: 2, h: 2 }, [], "typical", round)[0];
    expect(at(0)).toEqual(at(0));
    expect([at(1).x, at(1).y]).not.toEqual([at(0).x, at(0).y]);
  });

  it("logo dài hơn bề rộng tấm thì xoay tấm; lớn hơn cả tấm thì không cắt được", () => {
    expect(sheetFit({ w: 8, h: 3 }, { w: 5.2, h: 10.7 })).toEqual({ upright: false, turned: true });
    expect(pickCuts(stripes, { w: 8, h: 3 }, [], "typical")[0]).toMatchObject({ w: 8, h: 3, turned: true });
    expect(sheetFit({ w: 12, h: 9 }, { w: 5.2, h: 10.7 })).toBeNull();
  });
});

describe("tách hình logo", () => {
  const ring = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#fff"/><circle cx="300" cy="300" r="200" fill="none" stroke="#111" stroke-width="80"/></svg>`;

  it("logo nền trắng: cắt sát hình, lòng chữ O là lỗ", async () => {
    const m = (await loadLogoMasks(await png(ring), false))!;
    expect(m.width / m.height).toBeCloseTo(1, 1);
    const at = (x: number, y: number) => m.face[Math.round(y * (m.height - 1)) * m.width + Math.round(x * (m.width - 1))];
    expect(at(0.5, 0.5)).toBe(0);
    expect(at(0.5, 0.08)).toBe(1);
  });

  /** hình vẽ viền đen, tô màu bên trong, có một nét vẽ ở giữa thân và một dòng chữ không viền ở dưới */
  const drawing = (fill: string, paper = `<rect width="800" height="900" fill="#fff"/>`) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900">${paper}<rect x="100" y="100" width="600" height="500" rx="120" fill="${fill}" stroke="#2b2b2b" stroke-width="24"/><path d="M250 350 H550" stroke="#2b2b2b" stroke-width="20"/><rect x="200" y="700" width="400" height="100" fill="#2b2b2b"/></svg>`;
  const areaOf = (m: Uint8Array) => m.reduce((s, x) => s + x, 0) / m.length;

  it.each([
    ["thân xám nhạt gần như trắng", drawing("#e5e5e5")],
    ["thân xám nhạt, logo nền trong", drawing("#e5e5e5", "")],
    ["thân màu", drawing("#f6c21c")],
    ["tranh nét thân trắng", drawing("#fff")],
    ["tranh nét thân trong suốt", drawing("none", "")],
  ])("hình viền đậm có tô màu (%s): thân là decal chứ không rỗng ruột, nét viền là nét khắc", async (_, svg) => {
    const m = (await loadLogoMasks(await png(svg), false))!;
    const at = (mask: Uint8Array, x: number, y: number) => mask[Math.round(((y - 88) / 712) * (m.height - 1)) * m.width + Math.round(((x - 88) / 624) * (m.width - 1))];
    // giữa thân, nét viền bên trái, nét vẽ giữa thân, dòng chữ
    const spots = [[400, 200], [100, 350], [400, 350], [400, 750]] as const;
    expect(spots.map(([x, y]) => at(m.face, x, y))).toEqual([1, 0, 0, 1]);
    expect(spots.map(([x, y]) => at(m.body, x, y))).toEqual([1, 1, 1, 1]);
    // hàng cắt một lớp: viền ngoài nhập vào thân, nét giữa thân là khe
    expect(spots.map(([x, y]) => at(m.cut, x, y))).toEqual([1, 1, 0, 1]);
    expect(areaOf(m.cut)).toBeGreaterThan(0.6);
  });

  it("chữ nhạt màu không viền vẫn thuộc logo; bóng đổ mờ dần và lòng chữ thì không", async () => {
    const pale = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#fff"/><rect x="100" y="100" width="600" height="200" fill="#222"/><rect x="100" y="400" width="600" height="100" fill="#dcdcdc"/></svg>`;
    const a = (await loadLogoMasks(await png(pale), false))!;
    expect(a.width / a.height).toBeCloseTo(1.5, 1);
    const shadow = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><filter id="f" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="22"/></filter></defs><rect width="800" height="600" fill="#fff"/><rect x="230" y="190" width="380" height="260" fill="#999" filter="url(#f)"/><rect x="200" y="150" width="400" height="280" fill="#111"/></svg>`;
    const b = (await loadLogoMasks(await png(shadow), false))!;
    expect(b.outline.some((x) => x)).toBe(false);
    // chữ nét mảnh trong một dòng: lòng chữ vẫn là lỗ
    const os = [0, 1, 2, 3].map((k) => `<circle cx="${130 + k * 180}" cy="150" r="70" fill="none" stroke="#111" stroke-width="9"/>`).join("");
    const thin = (await loadLogoMasks(await png(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300"><rect width="800" height="300" fill="#fff"/>${os}<rect x="60" y="250" width="680" height="24" fill="#111"/></svg>`), false))!;
    expect(thin.outline.some((x) => x)).toBe(false);
  });

  it("logo dạng nhãn: giữ nguyên tấm, chữ trên tấm được khắc", async () => {
    const plate = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect x="100" y="100" width="600" height="400" rx="60" fill="#123a7a"/><rect x="300" y="250" width="200" height="100" fill="#fff"/></svg>`;
    const m = (await loadLogoMasks(await png(plate), true))!;
    expect(m.badge).toBe(true);
    expect(m.width / m.height).toBeCloseTo(1.5, 1);
    const at = (mask: Uint8Array, x: number, y: number) => mask[Math.round(y * (m.height - 1)) * m.width + Math.round(x * (m.width - 1))];
    expect([at(m.face, 0.5, 0.5), at(m.body, 0.5, 0.5)]).toEqual([0, 1]);
    expect(at(m.face, 0.2, 0.5)).toBe(1);
  });

  it("ảnh chụp, nền loang màu thì không tách: để AI làm như thường", async () => {
    const photo = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#e8b070"/><stop offset="1" stop-color="#204060"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><circle cx="300" cy="300" r="120" fill="#c03030"/></svg>`;
    expect(await loadLogoMasks(await png(photo), false)).toBeNull();
  });

  it("ảnh cắt từ màn hình dính vạch kẻ mảnh ở mép trên, mép dưới: vẫn tách được hình, không tính vạch kẻ", async () => {
    // logo đen nền gần trắng, hai hàng điểm ảnh xám ở mép trên và mép dưới (như logo lưu từ ảnh chụp màn hình)
    const lined = (line: number) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#fafafa"/><rect width="360" height="${line}" fill="#c6c6c6"/><rect y="${360 - line}" width="360" height="${line}" fill="#c6c6c6"/><rect x="80" y="130" width="200" height="100" fill="#111"/></svg>`;
    const m = (await loadLogoMasks(await png(lined(2)), false))!;
    expect(m).not.toBeNull();
    expect(m.width / m.height).toBeCloseTo(2, 1);
    expect(m.face.reduce((n, x) => n + x, 0) / m.face.length).toBeGreaterThan(0.95);
    // dải xám dày (một phần mười ảnh) không phải vạch kẻ: ảnh có hai vùng nền thì vẫn để AI làm
    expect(await loadLogoMasks(await png(lined(36)), false)).toBeNull();
  });
});

describe("ghép ảnh catalog đúng cỡ", () => {
  it("logo rộng 3 cm trên decal sọc 1 cm thì mặt logo có đúng ba sọc", async () => {
    const block = await loadLogoMasks(await png(`<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect width="700" height="500" fill="#fff"/><rect x="50" y="50" width="600" height="400" fill="#111"/></svg>`), false);
    const cell = { kind: "CUT" as const, style: "typical" as const, front: stripes, back: null };
    const file = await composeSizedSheet({ masks: block!, size: { w: 3, h: 2 }, width: 800, height: 1200, cols: 2, rows: 3, cells: [cell, cell, cell] });
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([800, 1200]);
    // hàng điểm ảnh qua giữa ô đầu tiên: bề rộng một sọc bằng 1/3 bề rộng logo
    const y = Math.round(1200 / 6);
    const kinds = Array.from({ length: 400 }, (_, x) => {
      const i = (y * info.width + x) * 3;
      return data[i] > 150 && data[i + 2] < 100 ? "R" : data[i + 2] > 150 && data[i] < 100 ? "B" : ".";
    });
    const logoWidth = kinds.filter((c) => c !== ".").length;
    expect(logoWidth / 400).toBeCloseTo(0.76, 1);
    const runs = kinds.join("").match(/R+|B+/g)!.map((r) => r.length);
    expect(Math.max(...runs) / logoWidth).toBeCloseTo(1 / 3, 1);
    // ô trống cuối bảng để trắng
    const corner = ((info.height - 5) * info.width + info.width - 5) * 3;
    expect([...data.subarray(corner, corner + 3)]).toEqual([255, 255, 255]);
  });
});
