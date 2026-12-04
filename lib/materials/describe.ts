/**
 * Thông tin một chất liệu viết thành chữ cho người đọc (bot Zalo trả lời sale, và cả khách khi nhắn trong nhóm), cùng phép tìm
 * chất liệu theo mã hoặc tên. Hàm thuần, không đọc CSDL.
 *
 * KHÔNG có giá vật liệu, mô tả tiếng Anh cho AI, ghi chú "cần xem lại", tình trạng thiếu thông số báo giá hay tên các trang
 * mẫu: đó là việc nội bộ, mà tin này có thể được gửi trong nhóm có khách đọc.
 */
import { optionLabel, type OptionRow } from "./option-types";
import { formatThickness, thicknessClass } from "./thickness";

export type MaterialInfo = {
  code: string;
  name: string;
  groupName: string;
  printTech: string;
  descHuman: string;
  thicknessMm: number | null;
  isActive: boolean;
  baseMaterial: string | null;
  technique: string | null;
  surfaceFinish: string | null;
  surfacePattern: string | null;
  colorCount: "ONE" | "TWO" | null;
  frontColorName: string | null;
  frontColorFamily: string | null;
  backColorName: string | null;
  backColorFamily: string | null;
  seriesCode: string | null;
  styleTags: string[];
  /** "SHEET" = tấm; còn lại là cuộn (mặc định của xưởng) */
  stockForm: string;
  stockWidthMm: number | null;
  stockHeightMm: number | null;
  rollWidthsMm: number[];
};

/** 450 -> "45", 455 -> "45,5" (cm). */
const cm = (mm: number) => String(Math.round(mm) / 10).replace(".", ",");

/** Tên màu cụ thể ("đen than") nếu có, không thì họ màu ("Đen"). */
function colorText(name: string | null, family: string): string {
  return (name ?? "").trim() || family;
}

/** Khổ vật liệu: "cuộn khổ 45, 67 cm" hoặc "tấm 60 x 40 cm"; chưa nhập thì null. */
export function stockSizeText(m: Pick<MaterialInfo, "stockForm" | "stockWidthMm" | "stockHeightMm" | "rollWidthsMm">): string | null {
  if (m.stockForm === "SHEET") return m.stockWidthMm != null && m.stockHeightMm != null ? `tấm ${cm(m.stockWidthMm)} x ${cm(m.stockHeightMm)} cm` : null;
  if (m.rollWidthsMm.length === 0) return null;
  return `cuộn khổ ${[...m.rollWidthsMm].sort((a, b) => a - b).map(cm).join(", ")} cm`;
}

/** Tin trả lời đầy đủ về một chất liệu. Dòng nào không có dữ liệu thì bỏ, không in "chưa có". */
export function materialInfoText(m: MaterialInfo, options: OptionRow[]): string {
  const base = optionLabel(options, "BASE_MATERIAL", m.baseMaterial) || m.groupName;
  const tech = optionLabel(options, "TECHNIQUE", m.technique) || m.printTech;
  const t = thicknessClass(m.thicknessMm);
  const surface = [optionLabel(options, "SURFACE_FINISH", m.surfaceFinish), optionLabel(options, "SURFACE_PATTERN", m.surfacePattern), m.colorCount === "ONE" ? "1 màu" : m.colorCount === "TWO" ? "2 màu" : ""].filter(Boolean);
  const front = colorText(m.frontColorName, optionLabel(options, "COLOR_FAMILY", m.frontColorFamily));
  const back = colorText(m.backColorName, optionLabel(options, "COLOR_FAMILY", m.backColorFamily));
  const series = optionLabel(options, "SERIES", m.seriesCode);
  const styles = m.styleTags.map((v) => optionLabel(options, "STYLE_TAG", v)).filter(Boolean);
  const size = stockSizeText(m);

  const lines = [`Chất liệu ${m.code} · ${m.name}${m.isActive ? "" : " (đang tắt, tạm không dùng để tạo ảnh)"}`];
  const kind = [base, tech].filter(Boolean).join(" · ");
  if (kind) lines.push(`Loại: ${kind}`);
  if (series) lines.push(`Dòng: ${series}`);
  if (t) lines.push(`Độ dày: ${formatThickness(m.thicknessMm)} (${t.label.toLowerCase()}). ${t.rule}`);
  if (surface.length) lines.push(`Bề mặt: ${surface.join(" · ")}`);
  if (front || back) lines.push(front && back && front !== back ? `Màu: mặt trước ${front}, mặt sau ${back}` : `Màu: ${front || back}`);
  if (styles.length) lines.push(`Phong cách: ${styles.join(", ")}`);
  if (size) lines.push(`Khổ vật liệu: ${size}`);
  if (m.descHuman.trim()) lines.push(`Mô tả: ${m.descHuman.trim()}`);
  return lines.join("\n");
}

/* ---------- Tìm chất liệu theo mã hoặc tên ---------- */

export type MaterialKey = { id: string; code: string; name: string; groupName: string; printTech: string };

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
/** Bỏ dấu, khoảng trắng, gạch nối: "LW 102", "lw-102" và "lw102" là một mã. */
const key = (s: string) => fold(s).replace(/[\s\-_.]+/g, "");

/**
 * Các chất liệu khớp câu tìm, theo bậc: đúng mã → đúng tên → mã hoặc tên chứa câu tìm → mọi chữ của câu tìm đều có trong
 * mã, tên, nhóm, công nghệ in. Bậc đầu tiên có kết quả thắng (để "LW1" đúng mã không bị lẫn với "LW10", "LW11"...).
 */
export function findMaterials<T extends MaterialKey>(all: T[], query: string): T[] {
  const q = key(query);
  if (!q) return [];
  const tiers: ((m: T) => boolean)[] = [
    (m) => key(m.code) === q,
    (m) => key(m.name) === q || key(`${m.code}${m.name}`) === q,
    (m) => key(m.code).includes(q) || key(m.name).includes(q),
    (m) => {
      const hay = fold(`${m.code} ${m.name} ${m.groupName} ${m.printTech}`);
      const words = fold(query).split(/\s+/).filter(Boolean);
      return words.length > 0 && words.every((w) => hay.includes(w));
    },
  ];
  for (const t of tiers) {
    const hit = all.filter(t);
    if (hit.length > 0) return hit;
  }
  return [];
}
