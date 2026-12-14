import sharp, { type OverlayOptions } from "sharp";
import { WEBP_QUALITY } from "./webp";
import { badgeRect, computeCells, computeLegend } from "@/lib/grid/layout";
import { cellLabels } from "./cell-labels";
import { HEADER_RATIO } from "./geometry";
import { DEFAULT_LABEL_POS, labelCardOrigin, type LabelPos, type LabelStyle } from "./label-pos";
import path from "node:path";
import { ownerParts } from "./owner-text";
import { fitString, renderSpans, renderText, renderTextFit, renderTextWrap, type TextImage } from "./text";

export type FinishCell = {
  code: string;
  name: string;
  /** loại chất liệu (nhóm) */
  groupName?: string;
  /** công nghệ in */
  printTech?: string;
  /** chữ cái biến thể (D170): ô thuộc chất liệu được vẽ nhiều biến thể, in số mẫu kèm chữ ("14b") và ghi chữ trên thẻ nhãn */
  variant?: string;
};

/** Chữ trên chip mã của thẻ nhãn: mã chất liệu, kèm chữ cái biến thể nếu có. */
const chipText = (f: FinishCell) => (f.variant ? `${f.code} ${f.variant}` : f.code);

export type FinishInput = {
  /** ảnh gốc AI trả về */
  original: Buffer;
  /** tên thương hiệu ở đầu ảnh */
  brandName: string;
  /** tên khách hàng, đứng trước tên thương hiệu (bỏ trống nếu không cần); số điện thoại lẫn trong tên bị bỏ đi */
  customerName?: string;
  cols: number;
  rows: number;
  cells: FinishCell[];
  /** kiểu nhãn: chỉ đánh số, thẻ đầy đủ, thẻ gọn, đánh số + chú giải dưới ảnh, hoặc không nhãn */
  labelMode: LabelStyle;
  /**
   * số in trên ô đầu tiên khi đánh số (mặc định 1); các mẫu của một phiên đánh số liên tục qua các ảnh (D155). Mỗi chất liệu
   * một số: ô biến thể (cells[].variant) dùng chung số của chất liệu, kèm chữ a, b, c, d (D170).
   */
  firstNumber?: number;
  /** vị trí thẻ nhãn trong mỗi ô khi labelMode là "overlay" hoặc "compact" (mặc định góc dưới phải) */
  labelPos?: LabelPos;
  /** tên xưởng: chỉ in ở chân ảnh khi không đọc được file logo của xưởng */
  workshopName: string;
  /** dòng chú thích thêm ở chân ảnh, dưới dòng cảnh báo (để trống nếu không cần) */
  footerNote: string;
  /** dòng cảnh báo ở chân ảnh, ví dụ "Hình do AI tạo, chỉ mang tính chất minh họa" (để trống nếu không cần) */
  footerDisclaimer?: string;
  /** file logo của xưởng in ở chân ảnh (chữ sáng, nền trong suốt); bỏ trống = logo Trường Minh trong public/images */
  logoPath?: string;
  /** định dạng file trả về: jpeg (mặc định, giữ tương thích) hoặc webp (ảnh lưu trên kho, chất lượng 82) */
  format?: "jpeg" | "webp";
  /**
   * Ảnh cách điệu (D154): ảnh AI là một lưới ô, mỗi ô một kiểu khắc / cắt của cùng một chất liệu. Có trường này thì hệ thống
   * đánh số từng ô và in dưới ảnh dòng chất liệu cùng tên từng kiểu, thay cho thẻ nhãn chất liệu đặt trên ảnh (thẻ đó sẽ che
   * mất một ô). Kiểu nhãn "none" thì vẫn không vẽ gì.
   */
  panels?: { cols: number; rows: number; names: string[]; first?: number };
};

type Overlay = OverlayOptions;

/** Đường kính huy hiệu số trên mỗi ô so với chiều rộng ảnh: nhỏ vừa đủ đọc, ít che mẫu. */
const BADGE_RATIO = 0.032;

/** Màu của hai dải đầu trang và chân trang (D156): nền đen, chữ trắng. */
const BAND = "#0a0a0a";

/**
 * Kích thước đầu/chân trang theo chiều rộng ảnh (px). Dùng chung với test. Cả hai là dải đen mảnh; chân trang luôn có (mang
 * logo của xưởng), cao thêm một chút khi có cả dòng cảnh báo lẫn dòng chú thích.
 */
export function layoutMetrics(W: number, opts: { hasNote: boolean; hasDisclaimer?: boolean }) {
  const footerH = Math.round(W * (opts.hasNote && opts.hasDisclaimer ? 0.062 : 0.048));
  return { pad: Math.round(W * 0.03), headerH: Math.round(W * HEADER_RATIO), footerH, logoH: Math.round(W * 0.026) };
}

const DEFAULT_LOGO = path.join(process.cwd(), "public", "images", "logo_truongminh.png");
/** Logo đã cắt sát viền, đọc một lần cho mỗi file (null = không đọc được, chân ảnh in tên xưởng thay thế). */
const logoCache = new Map<string, Promise<Buffer | null>>();

/** Logo của xưởng thu về đúng chiều cao `height` px, giữ tỉ lệ. Không đọc được file thì null. */
async function footerLogo(file: string, height: number): Promise<TextImage | null> {
  let source = logoCache.get(file);
  if (!source) {
    source = sharp(file)
      .trim()
      .png()
      .toBuffer()
      .catch(() => null);
    logoCache.set(file, source);
  }
  const trimmed = await source;
  if (!trimmed) return null;
  const { data, info } = await sharp(trimmed).resize({ height: Math.max(8, height) }).png().toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

const svg = (w: number, h: number, body: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);

/**
 * Thẻ nhãn nhỏ gọn đặt ở một vị trí trong mỗi ô (mặc định góc dưới PHẢI): [MÃ] Tên chất liệu / Loại · Công nghệ in.
 * Nền trắng mờ, viền mảnh, không có vạch nhấn; che rất ít phần sản phẩm.
 */
async function buildLabelCard(
  cell: { x: number; y: number; w: number; h: number },
  f: FinishCell,
  W: number,
  top: number,
  pos: LabelPos,
): Promise<Overlay[]> {
  const m = Math.round(W * 0.008); // lề so với mép ô
  const padX = Math.round(W * 0.0065);
  const padY = Math.round(W * 0.0042);
  const accent = 0; // không còn vạch đen bên trái thẻ
  const gap = Math.round(W * 0.0048);
  const nameSize = Math.max(10, W * 0.0124);
  const smallSize = Math.max(8, W * 0.0092);
  const maxInner = cell.w - 2 * m - accent - 2 * padX;

  // dòng 1: chip mã + tên
  const codeImg = await renderTextFit({ text: chipText(f), size: smallSize, weight: "semibold", color: "#ffffff", maxWidth: Math.round(maxInner * 0.4) });
  const chipPadX = Math.round(smallSize * 0.55);
  const chipPadY = Math.round(smallSize * 0.28);
  const chipW = codeImg.width + 2 * chipPadX;
  const chipH = codeImg.height + 2 * chipPadY;
  const nameImg = await renderTextFit({ text: f.name, size: nameSize, weight: "semibold", color: "#141414", maxWidth: Math.max(20, maxInner - chipW - gap) });
  const line1H = Math.max(chipH, nameImg.height);
  const line1W = chipW + gap + nameImg.width;

  // dòng 2: loại chất liệu · công nghệ in
  const metaText = [f.groupName, f.printTech].filter((s): s is string => !!s && !!s.trim()).join("  ·  ");
  const meta: TextImage | null = metaText
    ? await renderTextFit({ text: metaText, size: smallSize, weight: "regular", color: "#5c5c5c", maxWidth: maxInner })
    : null;

  const innerW = Math.max(line1W, meta?.width ?? 0);
  const cardW = accent + padX + innerW + padX;
  const cardH = padY * 2 + line1H + (meta ? Math.round(gap * 0.7) + meta.height : 0);
  const origin = labelCardOrigin(pos, cell, { w: cardW, h: cardH }, m);
  const x = origin.x;
  const y = top + origin.y;
  const r = Math.round(W * 0.0045);

  const out: Overlay[] = [
    {
      input: svg(
        cardW,
        cardH,
        `<rect x="0.5" y="0.5" width="${cardW - 1}" height="${cardH - 1}" rx="${r}" fill="#ffffff" fill-opacity="0.93" stroke="#000000" stroke-opacity="0.14"/>`,
      ),
      left: x,
      top: y,
    },
    {
      input: svg(chipW, chipH, `<rect width="${chipW}" height="${chipH}" rx="${Math.round(chipH * 0.28)}" fill="#1f1f1f"/>`),
      left: x + accent + padX,
      top: y + padY + Math.round((line1H - chipH) / 2),
    },
    { input: codeImg.input, left: x + accent + padX + chipPadX, top: y + padY + Math.round((line1H - chipH) / 2) + chipPadY },
    { input: nameImg.input, left: x + accent + padX + chipW + gap, top: y + padY + Math.round((line1H - nameImg.height) / 2) },
  ];
  if (meta) {
    out.push({ input: meta.input, left: x + accent + padX, top: y + padY + line1H + Math.round(gap * 0.7) });
  }
  return out;
}

/**
 * Thẻ nhãn GỌN: hẹp (tối đa 40% bề rộng ô), xếp dọc: chip mã / tên xuống tối đa 2 dòng / loại · công nghệ in.
 * Dùng khi nhãn dài che mất logo trong ô.
 */
async function buildCompactLabelCard(
  cell: { x: number; y: number; w: number; h: number },
  f: FinishCell,
  W: number,
  top: number,
  pos: LabelPos,
): Promise<Overlay[]> {
  const m = Math.round(W * 0.008);
  const padX = Math.round(W * 0.0058);
  const padY = Math.round(W * 0.0038);
  const gap = Math.round(W * 0.0036);
  const nameSize = Math.max(9, W * 0.0108);
  const smallSize = Math.max(7, W * 0.0082);
  const maxInner = Math.max(40, Math.round(cell.w * 0.4) - 2 * padX);

  const chipPadX = Math.round(smallSize * 0.55);
  const chipPadY = Math.round(smallSize * 0.28);
  const codeImg = await renderTextFit({ text: chipText(f), size: smallSize, weight: "semibold", color: "#ffffff", maxWidth: maxInner - 2 * chipPadX });
  const chipW = codeImg.width + 2 * chipPadX;
  const chipH = codeImg.height + 2 * chipPadY;
  const nameImg = await renderTextWrap({ text: f.name, size: nameSize, weight: "semibold", color: "#141414", maxWidth: maxInner, maxLines: 2 });
  const metaText = [f.groupName, f.printTech].filter((t): t is string => !!t && !!t.trim()).join("  ·  ");
  const meta: TextImage | null = metaText
    ? await renderTextFit({ text: metaText, size: smallSize, weight: "regular", color: "#5c5c5c", maxWidth: maxInner })
    : null;

  const innerW = Math.max(chipW, nameImg.width, meta?.width ?? 0);
  const cardW = padX * 2 + innerW;
  const cardH = padY * 2 + chipH + gap + nameImg.height + (meta ? gap + meta.height : 0);
  const origin = labelCardOrigin(pos, cell, { w: cardW, h: cardH }, m);
  const x = origin.x;
  const y = top + origin.y;
  const r = Math.round(W * 0.0045);

  const out: Overlay[] = [
    {
      input: svg(
        cardW,
        cardH,
        `<rect x="0.5" y="0.5" width="${cardW - 1}" height="${cardH - 1}" rx="${r}" fill="#ffffff" fill-opacity="0.93" stroke="#000000" stroke-opacity="0.14"/>`,
      ),
      left: x,
      top: y,
    },
    { input: svg(chipW, chipH, `<rect width="${chipW}" height="${chipH}" rx="${Math.round(chipH * 0.28)}" fill="#1f1f1f"/>`), left: x + padX, top: y + padY },
    { input: codeImg.input, left: x + padX + chipPadX, top: y + padY + chipPadY },
    { input: nameImg.input, left: x + padX, top: y + padY + chipH + gap },
  ];
  if (meta) out.push({ input: meta.input, left: x + padX, top: y + padY + chipH + gap + nameImg.height + gap });
  return out;
}

/**
 * Hoàn thiện ảnh kết quả (khung D156): đầu trang là dải đen ghi "Tên khách • Thương hiệu", nhãn chất liệu (số, thẻ hoặc
 * chú giải), chân trang là dải đen có logo của xưởng và dòng cảnh báo hình do AI tạo. Mọi kích thước tính theo chiều rộng ảnh.
 * Phần chữ này do HỆ THỐNG vẽ lên, không phải do AI vẽ.
 */
export async function finishImage(input: FinishInput): Promise<Buffer> {
  const base = sharp(input.original).rotate();
  const meta = await base.metadata();
  const W = meta.width ?? 1024;
  const H = meta.height ?? 1024;
  const image = await base.flatten({ background: "#ffffff" }).png().toBuffer();

  const hasNote = !!input.footerNote.trim();
  const hasDisclaimer = !!input.footerDisclaimer?.trim();
  const { pad, headerH, footerH, logoH } = layoutMetrics(W, { hasNote, hasDisclaimer });

  const overlays: Overlay[] = [];
  const cells = computeCells({ width: W, height: H, cols: input.cols, rows: input.rows, count: input.cells.length });

  // ---- Đầu trang: dải đen, "Tên khách • Thương hiệu" chữ trắng nhỏ trên một dòng (số điện thoại lẫn trong tên bị bỏ)
  const owner = ownerParts({ customer: input.customerName, brand: input.brandName });
  const headSize = W * 0.02;
  const room = W - pad * 2;
  const sep = "  •  ";
  // tên khách tối đa gần nửa dòng, phần còn lại cho tên thương hiệu; dài hơn thì cắt và thêm "…"
  const customerText = owner.customer ? await fitString({ text: owner.customer, size: headSize, weight: "semibold", maxWidth: Math.round(room * 0.45) }) : "";
  const used = customerText ? (await renderText({ text: `${customerText}${sep}`, size: headSize, weight: "semibold" })).width + Math.round(headSize) : 0;
  const brandText = await fitString({ text: owner.brand, size: headSize, weight: "semibold", maxWidth: room - used });
  const head = await renderSpans({
    parts: [...(customerText ? [{ text: customerText, color: "#c8c8c8" }, { text: sep, color: "#7a7a7a" }] : []), { text: brandText, color: "#ffffff" }],
    size: headSize,
    weight: "semibold",
  });
  overlays.push({ input: head.input, left: pad, top: Math.round((headerH - head.height) / 2) });

  // ---- Nhãn trên ảnh
  const imageTop = headerH;
  const labelPos = input.labelPos ?? DEFAULT_LABEL_POS;
  const panels = input.panels && input.panels.names.length > 0 && input.labelMode !== "none" ? input.panels : null;
  if (panels) {
    // số của từng ô, cùng kiểu huy hiệu tròn với nhãn "chú giải" của catalog
    const badge = Math.max(16, Math.round(W * BADGE_RATIO));
    for (const cell of computeCells({ width: W, height: H, cols: panels.cols, rows: panels.rows, count: panels.names.length })) {
      const b = badgeRect(cell, badge, Math.round(badge * 0.3));
      overlays.push({
        input: svg(b.w, b.h, `<circle cx="${b.w / 2}" cy="${b.h / 2}" r="${b.w / 2}" fill="#000" fill-opacity="0.75"/>`),
        left: b.x,
        top: imageTop + b.y,
      });
      const num = await renderText({ text: String((panels.first ?? 1) + cell.index), size: b.w * 0.5, weight: "bold", color: "#ffffff" });
      overlays.push({ input: num.input, left: b.x + Math.round((b.w - num.width) / 2), top: imageTop + b.y + Math.round((b.h - num.height) / 2) });
    }
  } else if (input.labelMode === "overlay" || input.labelMode === "compact") {
    const build = input.labelMode === "compact" ? buildCompactLabelCard : buildLabelCard;
    for (const cell of cells) {
      overlays.push(...(await build(cell, input.cells[cell.index], W, imageTop, labelPos)));
    }
  }

  // số mẫu của từng ô: mỗi chất liệu một số, ô biến thể kèm chữ cái (14a, 14b...)
  const labels = cellLabels(input.cells, input.firstNumber);
  if (!panels && (input.labelMode === "legend" || input.labelMode === "number")) {
    const badge = Math.max(16, Math.round(W * BADGE_RATIO));
    for (const cell of cells) {
      const b = badgeRect(cell, badge, Math.round(badge * 0.3));
      const { text: label, suffix } = labels[cell.index];
      if (suffix) {
        // số kèm chữ cái biến thể: huy hiệu dài ra thành viên thuốc cho vừa chữ, không thu nhỏ chữ
        const num = await renderText({ text: label, size: b.h * 0.46, weight: "bold", color: "#ffffff" });
        const w = Math.max(b.w, num.width + Math.round(b.h * 0.55));
        overlays.push({
          input: svg(w, b.h, `<rect width="${w}" height="${b.h}" rx="${b.h / 2}" fill="#000" fill-opacity="0.75"/>`),
          left: b.x,
          top: imageTop + b.y,
        });
        overlays.push({ input: num.input, left: b.x + Math.round((w - num.width) / 2), top: imageTop + b.y + Math.round((b.h - num.height) / 2) });
        continue;
      }
      overlays.push({
        input: svg(b.w, b.h, `<circle cx="${b.w / 2}" cy="${b.h / 2}" r="${b.w / 2}" fill="#000" fill-opacity="0.75"/>`),
        left: b.x,
        top: imageTop + b.y,
      });
      // số từ ba chữ số trở lên thì chữ nhỏ lại cho vừa huy hiệu
      const num = await renderText({ text: label, size: b.w * (label.length >= 3 ? 0.4 : 0.5), weight: "bold", color: "#ffffff" });
      overlays.push({
        input: num.input,
        left: b.x + Math.round((b.w - num.width) / 2),
        top: imageTop + b.y + Math.round((b.h - num.height) / 2),
      });
    }
  }

  // ---- Bảng chú giải dưới ảnh (legend)
  let legendH = 0;
  if (panels) {
    // dòng chất liệu, rồi tên từng kiểu theo số; hai cột khi lưới có từ hai cột để số nằm gần đúng vị trí ô phía trên
    const rowHeight = Math.round(W * 0.052);
    const material = input.cells[0];
    const head = material
      ? await renderTextFit({
          text: `Chất liệu: ${material.code} - ${material.name}${[material.groupName, material.printTech].filter(Boolean).length ? ` (${[material.groupName, material.printTech].filter(Boolean).join(" · ")})` : ""}`,
          size: W * 0.019,
          weight: "semibold",
          color: "#1a1a1a",
          maxWidth: W - pad * 2,
        })
      : null;
    const headH = head ? rowHeight : 0;
    const legend = computeLegend({ width: W, count: panels.names.length, columns: panels.cols >= 2 ? 2 : 1, rowHeight, padding: pad });
    legendH = legend.height + headH;
    const legendTop = imageTop + H;
    if (head) overlays.push({ input: head.input, left: pad, top: legendTop + pad + Math.round((rowHeight - head.height) / 2) });
    for (const e of legend.entries) {
      const num = await renderText({ text: `${(panels.first ?? 1) + e.index}.`, size: W * 0.02, weight: "bold", color: "#1a1a1a" });
      const txt = await renderTextWrap({ text: panels.names[e.index], size: W * 0.0172, weight: "regular", color: "#333333", maxWidth: e.w - Math.round(W * 0.06), maxLines: 2 });
      overlays.push({ input: num.input, left: e.x, top: legendTop + headH + e.y + Math.round((e.h - num.height) / 2) });
      overlays.push({ input: txt.input, left: e.x + Math.round(W * 0.05), top: legendTop + headH + e.y + Math.round((e.h - txt.height) / 2) });
    }
  } else if (input.labelMode === "legend" && input.cells.length > 0) {
    const rowHeight = Math.round(W * 0.052); // đủ chỗ cho tên dài xuống tối đa 2 dòng
    // số cột chú giải: khớp đúng số cột của lưới ảnh khi còn đọc được (tối đa 2, nhiều hơn thì tên chất liệu bị chật),
    // để số thứ tự dưới chú giải nằm đúng vị trí tương ứng với ô phía trên (D107)
    const legendCols = Math.min(input.cols, input.cells.length > 4 ? 2 : 1);
    const legend = computeLegend({
      width: W,
      count: input.cells.length,
      columns: legendCols,
      rowHeight,
      padding: pad,
    });
    legendH = legend.height;
    const legendTop = imageTop + H;
    const size = W * 0.0172;
    for (const e of legend.entries) {
      const f = input.cells[e.index];
      const num = await renderText({ text: `${labels[e.index].text}.`, size: W * 0.02, weight: "bold", color: "#1a1a1a" });
      // mã và tên dài thì xuống dòng (tối đa 2 dòng) thay vì cắt mất tên
      const txt = await renderTextWrap({
        text: `${f.code} - ${f.name}${f.groupName ? ` (${f.groupName})` : ""}`,
        size,
        weight: "regular",
        color: "#333333",
        maxWidth: e.w - Math.round(W * 0.06),
        maxLines: 2,
      });
      overlays.push({ input: num.input, left: e.x, top: legendTop + e.y + Math.round((e.h - num.height) / 2) });
      overlays.push({ input: txt.input, left: e.x + Math.round(W * 0.05), top: legendTop + e.y + Math.round((e.h - txt.height) / 2) });
    }
  }

  // ---- Chân trang: dải đen, logo của xưởng bên trái, dòng cảnh báo (và chú thích thêm) chữ nhỏ bên phải
  const totalH = headerH + H + legendH + footerH;
  const footerTop = headerH + H + legendH;
  const logo = (await footerLogo(input.logoPath ?? DEFAULT_LOGO, logoH)) ?? (input.workshopName.trim() ? await renderTextFit({ text: input.workshopName, size: W * 0.02, weight: "semibold", color: "#ffffff", maxWidth: Math.round(room * 0.4) }) : null);
  if (logo) overlays.push({ input: logo.input, left: pad, top: footerTop + Math.round((footerH - logo.height) / 2) });
  const textRoom = room - (logo ? logo.width + Math.round(W * 0.03) : 0);
  const disclaimer = hasDisclaimer ? await renderTextFit({ text: input.footerDisclaimer!, size: W * 0.0145, weight: "regular", color: "#e5e5e5", maxWidth: textRoom }) : null;
  const note = hasNote ? await renderTextFit({ text: input.footerNote, size: W * 0.0125, weight: "regular", color: "#a3a3a3", maxWidth: textRoom }) : null;
  // các dòng chữ từ trên xuống, canh phải: cảnh báo "hình do AI tạo", rồi chú thích thêm
  const lines = [disclaimer, note].filter((l): l is TextImage => l !== null);
  const lineGap = Math.round(W * 0.005);
  const block = lines.reduce((h, l) => h + l.height, 0) + lineGap * Math.max(0, lines.length - 1);
  let fy = footerTop + Math.round((footerH - block) / 2);
  for (const l of lines) {
    overlays.push({ input: l.input, left: W - pad - l.width, top: fy });
    fy += l.height + lineGap;
  }

  const band = (top: number, height: number) => ({ input: svg(W, height, `<rect width="${W}" height="${height}" fill="${BAND}"/>`), left: 0, top });

  const canvas = sharp({ create: { width: W, height: totalH, channels: 3, background: "#ffffff" } }).composite([{ input: image, left: 0, top: imageTop }, band(0, headerH), band(footerTop, footerH), ...overlays]);
  return (input.format === "webp" ? canvas.webp({ quality: WEBP_QUALITY }) : canvas.jpeg({ quality: 92 })).toBuffer();
}
