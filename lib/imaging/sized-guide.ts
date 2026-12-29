import sharp from "sharp";
import { aspectSize } from "@/lib/image-options";
import type { LogoMasks } from "./logo-masks";
import type { Rgb } from "./sample-sheet";
import { cropCut, type Cut } from "./sheet-cut";
import { composeSizedSheet, sizedCuts, type SizedCell } from "./sized-sheet";

/**
 * ẢNH DẪN BỐ CỤC của ảnh catalog đúng cỡ (docs/DECISIONS.md D227). Bản ghép từ ảnh chụp tấm decal (lib/imaging/sized-sheet.ts) đúng cỡ,
 * đúng chỗ cắt nhưng mờ và phẳng, nên không gửi khách nữa: nó là ảnh số 2 gửi cho AI, đứng sau logo và trước ảnh từng chất liệu. AI vẽ
 * lại thành ảnh chụp thật, còn họa tiết nằm đâu, to bao nhiêu thì theo ảnh dẫn (lời dặn ở lib/prompts/sized.ts).
 */

/** Cạnh dài của ảnh dẫn: ngang cỡ ảnh AI trả về ở mức 2K, để AI không phải đoán khi phóng lên. */
const GUIDE_EDGE = 2752;
/**
 * Miếng logo chiếm ngần này bề cao hoặc bề rộng của ô trong ảnh dẫn. Ảnh AI vẽ theo đúng cỡ miếng của ảnh dẫn: 0,84 là cỡ của ảnh
 * catalog AI vẽ tự do lâu nay, lớn hơn mức 0,76 của bản ghép gửi thẳng cho khách trước D227.
 */
export const GUIDE_FILL = 0.84;

/** Khung ảnh dẫn theo tỉ lệ khung của ảnh sẽ vẽ. */
export function guideSize(aspectRatio: string): { width: number; height: number } {
  const { width, height } = aspectSize(aspectRatio, "2K");
  const k = GUIDE_EDGE / Math.max(width, height);
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Góc sắc màu (độ, cận trên) và tên của nó khi sáng, khi tối. */
const HUES: [number, string, string][] = [
  [15, "red", "red"],
  [40, "orange", "brown"],
  [65, "yellow", "olive-brown"],
  [90, "yellow-green", "olive"],
  [160, "green", "green"],
  [190, "teal", "teal"],
  [215, "cyan-blue", "cyan-blue"],
  [250, "blue", "blue"],
  [280, "violet", "violet"],
  [320, "purple", "purple"],
  [345, "magenta-pink", "plum"],
  [361, "red", "red"],
];

/** Tên tiếng Anh của một màu (sắc và độ sáng), để lời dặn nói được "chỗ này màu gì" với decal chuyển màu. */
export function colourName([r, g, b]: readonly number[]): string {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.1 || d < 0.04) return l < 0.13 ? "black" : l < 0.35 ? "dark grey" : l < 0.65 ? "grey" : l < 0.88 ? "light grey" : "white";
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  const dark = l < 0.38;
  const hue = HUES.find(([to]) => h < to)![dark ? 2 : 1];
  const tone = dark ? "dark " : l < 0.62 ? "" : l < 0.8 ? "light " : "pale ";
  return `${tone}${!dark && s < 0.25 ? "greyish " : ""}${hue}`;
}

/** Các màu của một mẩu decal chuyển màu, đọc dọc theo chiều màu đổi nhiều nhất. */
export type ColourZones = { axis: "from top to bottom" | "from left to right"; names: string[] };

const ZONES = 4;

/**
 * Màu trung bình của mẩu cắt đúng cỡ theo 4 dải, dọc chiều màu đổi nhiều hơn (chỉ lấy 60% ở giữa bề ngang để tránh mép). Tên màu
 * xưởng đặt cho decal chuyển màu tả CẢ TẤM, đưa vào lời dặn thì AI vẽ thêm màu mà mẩu cắt không có; các màu đo ở đây mới là của mẩu.
 */
export function colourZones(piece: Rgb): ColourZones {
  const band = (vertical: boolean): number[][] => {
    const sum = Array.from({ length: ZONES }, () => [0, 0, 0, 0]);
    for (let y = 0; y < piece.height; y++) {
      for (let x = 0; x < piece.width; x++) {
        const along = vertical ? y / piece.height : x / piece.width;
        const across = vertical ? x / piece.width : y / piece.height;
        if (across < 0.2 || across > 0.8) continue;
        const z = sum[Math.min(ZONES - 1, Math.floor(along * ZONES))];
        const i = (y * piece.width + x) * 3;
        z[0] += piece.data[i];
        z[1] += piece.data[i + 1];
        z[2] += piece.data[i + 2];
        z[3]++;
      }
    }
    return sum.map(([r, g, b, n]) => [r / Math.max(1, n), g / Math.max(1, n), b / Math.max(1, n)]);
  };
  const spread = (z: number[][]) => Math.max(...z.map((a) => Math.max(...z.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])))));
  const v = band(true);
  const h = band(false);
  const vertical = spread(v) >= spread(h);
  const names = (vertical ? v : h).map(colourName).filter((name, i, all) => i === 0 || name !== all[i - 1]);
  return { axis: vertical ? "from top to bottom" : "from left to right", names };
}

export type GuideInput = {
  masks: LogoMasks;
  /** cỡ thật của logo (cm) */
  size: { w: number; h: number };
  /** tỉ lệ khung của ảnh sẽ vẽ, ví dụ "16:9" */
  aspectRatio: string;
  cols: number;
  rows: number;
  cells: SizedCell[];
  /** lần vẽ lại thứ mấy: mỗi lần cắt ở một chỗ khác trên tấm mẫu */
  round?: number;
};

export type Guide = {
  /** ảnh dẫn (JPEG) gửi cho AI */
  image: Buffer;
  /** chỗ cắt của từng ô trên tấm mẫu của nó */
  cuts: Cut[];
  /** các màu đo trên mẩu cắt của từng ô chuyển màu; ô loại khác là null */
  zones: (ColourZones | null)[];
};

/** Dựng ảnh dẫn và đo những gì lời dặn cần nói bằng chữ. */
export async function composeGuide(input: GuideInput): Promise<Guide> {
  const { masks, size, cols, rows, cells } = input;
  const round = input.round ?? 0;
  const png = await composeSizedSheet({ masks, size, ...guideSize(input.aspectRatio), cols, rows, cells, round, fill: GUIDE_FILL });
  const cuts = sizedCuts(cells, size, round);
  const zones = cells.map((c, i) => (c.style === "transition" ? colourZones(cropCut(c.front, cuts[i])) : null));
  // JPEG mịn: PNG cỡ này nặng vài MB mà AI không cần đến từng điểm ảnh
  const image = await sharp(png).jpeg({ quality: 93, chromaSubsampling: "4:4:4" }).toBuffer();
  return { image, cuts, zones };
}
