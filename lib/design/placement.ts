import type { Box } from "./pieces";

/**
 * VỊ TRÍ GẮN LOGO LÊN SẢN PHẨM (docs/DECISIONS.md D194): phần thuần, dùng chung cho máy chủ, trình duyệt và trợ lý Zalo.
 *
 * Người dùng chỉ chỗ gắn theo một trong ba cách, ưu tiên từ trên xuống:
 *  1. VẼ KHUNG trên ảnh sản phẩm (`box`, [trái, trên, phải, dưới] theo tỉ lệ 0..1 của ảnh): hệ thống vẽ khung đỏ nét đứt lên bản
 *     sao của ảnh sản phẩm rồi gửi bản đó cho AI (lib/imaging/placement-marker.ts). Đây là cách chính xác nhất.
 *  2. CHỌN VÙNG (`zone`, 9 vùng của ảnh) và CỠ (`size`): dặn AI bằng lời. Dùng khi chưa có ảnh để vẽ (AI tự tạo ảnh sản phẩm).
 *  3. Ghi chú tự do của sale ("ngực trái", "góc dưới túi"): đi trong `note` của lời dặn như trước.
 * Không chỉ gì thì AI tự chọn chỗ một nhãn hiệu hay nằm trên loại sản phẩm đó.
 */

export const PLACEMENT_ZONES = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"] as const;
export type PlacementZone = (typeof PLACEMENT_ZONES)[number];

export const PLACEMENT_SIZES = ["xs", "s", "m", "l"] as const;
export type PlacementSize = (typeof PLACEMENT_SIZES)[number];

export type LogoPlacement = {
  /** khung người dùng vẽ trên ảnh sản phẩm, [trái, trên, phải, dưới] từ 0 đến 1 */
  box?: Box;
  zone?: PlacementZone;
  size?: PlacementSize;
};

/** Tên vùng cho giao diện (vị trí TRONG ẢNH, theo mắt người xem ảnh). */
export const ZONE_LABELS: Record<PlacementZone, string> = {
  tl: "Trên trái",
  tc: "Trên giữa",
  tr: "Trên phải",
  ml: "Giữa trái",
  mc: "Chính giữa",
  mr: "Giữa phải",
  bl: "Dưới trái",
  bc: "Dưới giữa",
  br: "Dưới phải",
};

const ZONE_WORDS: Record<PlacementZone, string> = {
  tl: "the upper-left area",
  tc: "the upper-centre area",
  tr: "the upper-right area",
  ml: "the middle-left area",
  mc: "the centre",
  mr: "the middle-right area",
  bl: "the lower-left area",
  bc: "the lower-centre area",
  br: "the lower-right area",
};

export const SIZE_LABELS: Record<PlacementSize, string> = {
  xs: "Rất nhỏ",
  s: "Nhỏ",
  m: "Vừa",
  l: "Lớn",
};

/** Cỡ tấm logo so với bề ngang sản phẩm trong ảnh, nói bằng lời cho AI. */
const SIZE_WORDS: Record<PlacementSize, string> = {
  xs: "very small, like a discreet maker's mark (roughly 5 to 8 percent of the product's width)",
  s: "small, like a chest label (roughly 10 to 15 percent of the product's width)",
  m: "medium (roughly 20 to 30 percent of the product's width)",
  l: "large and prominent (roughly 40 to 55 percent of the product's width)",
};

const isZone = (v: unknown): v is PlacementZone => typeof v === "string" && (PLACEMENT_ZONES as readonly string[]).includes(v);
const isSize = (v: unknown): v is PlacementSize => typeof v === "string" && (PLACEMENT_SIZES as readonly string[]).includes(v);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Khung bé hơn ngần này (theo một cạnh ảnh) coi như bấm nhầm, không dùng. */
export const MIN_BOX_EDGE = 0.02;

/** Khung hợp lệ: 4 số 0..1, trái < phải, trên < dưới, mỗi cạnh từ 2% ảnh. Sai thì null. Số được làm tròn 4 chữ số. */
export function cleanBox(raw: unknown): Box | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const n = raw.map(Number);
  if (n.some((x) => !Number.isFinite(x))) return null;
  const [l, t, r, b] = n.map((x) => Math.round(clamp01(x) * 10_000) / 10_000);
  if (r - l < MIN_BOX_EDGE || b - t < MIN_BOX_EDGE) return null;
  return [l, t, r, b];
}

/** Đọc vị trí từ dữ liệu bất kỳ (JSON đã lưu, dữ liệu trình duyệt gửi). Không có gì dùng được thì undefined. */
export function parsePlacement(raw: unknown): LogoPlacement | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as { box?: unknown; zone?: unknown; size?: unknown };
  const box = cleanBox(o.box);
  const out: LogoPlacement = {
    ...(box ? { box } : {}),
    ...(isZone(o.zone) ? { zone: o.zone } : {}),
    ...(isSize(o.size) ? { size: o.size } : {}),
  };
  return out.box || out.zone || out.size ? out : undefined;
}

/** Vùng (trong 9 vùng) chứa tâm của một khung, để nói thêm bằng lời cạnh khung đã vẽ. */
export function zoneOfBox(box: Box): PlacementZone {
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  const col = cx < 1 / 3 ? "l" : cx < 2 / 3 ? "c" : "r";
  const row = cy < 1 / 3 ? "t" : cy < 2 / 3 ? "m" : "b";
  return `${row}${col}` as PlacementZone;
}

/** Khung ứng với một vùng và cỡ, để hiện gợi ý trên ảnh khi người dùng chọn vùng thay vì vẽ (chỉ dùng cho giao diện). */
export function boxOfZone(zone: PlacementZone, size: PlacementSize = "s"): Box {
  const w = { xs: 0.08, s: 0.14, m: 0.26, l: 0.48 }[size];
  const h = w;
  const cx = zone.endsWith("l") ? 0.25 : zone.endsWith("r") ? 0.75 : 0.5;
  const cy = zone.startsWith("t") ? 0.25 : zone.startsWith("b") ? 0.75 : 0.5;
  return cleanBox([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]) ?? [0.4, 0.4, 0.6, 0.6];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Câu dặn AI về chỗ gắn. `marker` = ảnh sản phẩm gửi AI đã được vẽ khung đỏ nét đứt (chỉ khi có `box`). Không có vị trí nào
 * thì chuỗi rỗng (lời dặn dùng câu mặc định của nó).
 */
export function placementWords(p: LogoPlacement | undefined, marker: boolean): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.box) {
    const [l, t, r, b] = p.box;
    const where = `${ZONE_WORDS[zoneOfBox(p.box)]} of the photo, centred about ${pct((l + r) / 2)} from the left edge and ${pct((t + b) / 2)} from the top edge, covering about ${pct(r - l)} of the image width and ${pct(b - t)} of its height`;
    if (marker) {
      parts.push(
        `A RED DASHED RECTANGLE has been drawn on image 2. It marks exactly where the logo goes and roughly how big it is: place the piece inside that rectangle, centred and filling it (keep the logo's own proportions, so it may leave a little room on two sides). That is ${where}. The rectangle is only a guide: it must NOT appear in the result; show the product surface there clean and natural, with the piece attached on it.`,
      );
    } else {
      parts.push(`Place the piece in ${where}.`);
    }
  } else if (p.zone) {
    parts.push(`Place the piece in ${ZONE_WORDS[p.zone]} of the product as it appears in the photo (not the centre of the whole picture unless the product is there).`);
  }
  if (p.size && !p.box) parts.push(`Size of the piece: ${SIZE_WORDS[p.size]}.`);
  return parts.join(" ");
}

/** Tên ngắn của vị trí để hiện trong nhãn ảnh, câu xác nhận của bot ("khung đã vẽ", "trên trái, nhỏ"). Không có thì chuỗi rỗng. */
export function placementLabel(p: LogoPlacement | undefined): string {
  if (!p) return "";
  if (p.box) return "khung đã vẽ";
  return [p.zone ? ZONE_LABELS[p.zone].toLowerCase() : "", p.size ? SIZE_LABELS[p.size].toLowerCase() : ""].filter(Boolean).join(", ");
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();

/**
 * Đọc vùng và cỡ từ lời nói tiếng Việt về vị trí TRONG ẢNH ("góc trên bên trái", "chính giữa", "dưới phải, nhỏ"). Chữ về bộ phận
 * sản phẩm ("ngực trái", "tay áo") không đổi thành vùng được: để nguyên trong ghi chú cho AI đọc. Không nhận ra gì thì undefined.
 */
export function placementFromText(text: string): LogoPlacement | undefined {
  const t = ` ${fold(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()} `;
  const row = / (tren|phia tren|goc tren) /.test(t) ? "t" : / (duoi|phia duoi|goc duoi) /.test(t) ? "b" : / (giua|chinh giua|trung tam) /.test(t) ? "m" : null;
  const col = / (ben trai|trai) /.test(t) ? "l" : / (ben phai|phai) /.test(t) ? "r" : / (giua|chinh giua|trung tam) /.test(t) ? "c" : null;
  // "ngực trái", "tay áo trái": bộ phận của sản phẩm, không phải vùng ảnh
  const bodyPart = / (nguc|tay ao|tay|vai|lung|tui|co ao|gau|ong quan|mat truoc|mat sau) /.test(t);
  const zone = !bodyPart && (row || col) ? (`${row ?? "m"}${col ?? "c"}` as PlacementZone) : undefined;
  const size: PlacementSize | undefined = / (rat nho|be xiu|nho xiu) /.test(t) ? "xs" : / (nho|be) /.test(t) ? "s" : / (to|lon|bu) /.test(t) ? "l" : / (vua|trung binh) /.test(t) ? "m" : undefined;
  return zone || size ? { ...(zone ? { zone } : {}), ...(size ? { size } : {}) } : undefined;
}
