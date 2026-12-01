/**
 * Thông tin chất liệu để CHỌN khi báo giá: kiểu dữ liệu của một ô trong popup chọn chất liệu, cách gọi tên công đoạn
 * (chỉ cắt / khắc + cắt), chữ độ dày, chữ giá và bộ lọc của popup.
 * File thuần (không "use client", không import mã máy chủ) để trang máy chủ, popup và test cùng dùng được.
 */
import { formatDong } from "@/lib/materials/stock";
import { thicknessClass } from "@/lib/materials/thickness";
import { rollWidthText } from "@/lib/quoting/roll";
import type { Process, StockForm } from "@/lib/quoting/types";
import { fold } from "./format";

/** Chất liệu đang bật, đủ thông tin để người báo giá nhận ra và chọn. */
export type MaterialOption = {
  id: string;
  code: string;
  name: string;
  groupName: string;
  printTech: string;
  thicknessMm: number | null;
  /** địa chỉ ảnh mẫu của chất liệu; chưa có ảnh thì null */
  imageUrl: string | null;
  form: StockForm;
  /** công đoạn máy; null = chưa đặt và không suy được từ công nghệ */
  processes: Process[] | null;
  /** khổ cuộn và giá 1 mét, khổ tăng dần; rỗng với vật liệu tấm */
  rollWidths: { widthMm: number; pricePerMeter: number | null }[];
  /** kích thước và giá một tấm; null với vật liệu cuộn */
  sheet: { widthMm: number | null; heightMm: number | null; price: number | null } | null;
};

export const materialLabel = (m: Pick<MaterialOption, "code" | "name">) => `${m.code} · ${m.name}`;

/* ---------- Phân loại theo cắt / khắc ---------- */

export type ProcessKind = "CUT" | "ENGRAVE_CUT" | "ENGRAVE" | "NONE" | "UNKNOWN";

export const PROCESS_KIND_LABEL: Record<ProcessKind, string> = {
  CUT: "Chỉ cắt",
  ENGRAVE_CUT: "Khắc + cắt",
  ENGRAVE: "Chỉ khắc",
  NONE: "Không qua máy",
  UNKNOWN: "Chưa rõ cắt hay khắc",
};

export function processKindOf(processes: readonly Process[] | null): ProcessKind {
  if (processes === null) return "UNKNOWN";
  const cut = processes.includes("CUT");
  const engrave = processes.includes("ENGRAVE");
  if (cut && engrave) return "ENGRAVE_CUT";
  if (engrave) return "ENGRAVE";
  return cut ? "CUT" : "NONE";
}

/** Bộ lọc cắt / khắc của popup: "Chỉ cắt" là vật liệu chỉ có công đoạn cắt; "Có khắc" là mọi vật liệu có công đoạn khắc. */
export type ProcessFilter = "ALL" | "CUT" | "ENGRAVE";
export const PROCESS_FILTERS: ProcessFilter[] = ["ALL", "CUT", "ENGRAVE"];
export const PROCESS_FILTER_LABEL: Record<ProcessFilter, string> = { ALL: "Tất cả", CUT: "Chỉ cắt", ENGRAVE: "Có khắc" };

function matchesProcess(m: MaterialOption, f: ProcessFilter): boolean {
  if (f === "ALL") return true;
  const kind = processKindOf(m.processes);
  return f === "CUT" ? kind === "CUT" : kind === "ENGRAVE_CUT" || kind === "ENGRAVE";
}

/* ---------- Độ dày ---------- */

/** "0,32 mm" (dấu phẩy kiểu Việt, bỏ số 0 thừa); chưa có số đo thì null. */
export function thicknessText(mm: number | null): string | null {
  if (mm === null || !Number.isFinite(mm) || mm <= 0) return null;
  return `${String(Number(mm.toFixed(2))).replace(".", ",")} mm`;
}

/** Nhãn độ dày cho một ô: "Mỏng · 0,32 mm" và lời nhắc làm được gì với độ dày đó. Chưa có số đo thì null. */
export function thicknessBadge(mm: number | null): { text: string; rule: string } | null {
  const text = thicknessText(mm);
  const cls = thicknessClass(mm);
  if (!text || !cls) return null;
  return { text: `${cls.label} · ${text}`, rule: `${cls.label} (${cls.range}): ${cls.rule}` };
}

/* ---------- Giá vật liệu ---------- */

/** Một dòng giá của chất liệu: "Khổ 45 cm" + "95.000 đ/m". `price` null = dòng đó chưa có giá. */
export type PriceLine = { label: string; price: string | null };

const cm = (mm: number): string => String(Math.round(mm * 10) / 100).replace(".", ",");

/** Các dòng giá để hiện trong ô chất liệu. Vật liệu cuộn chưa có khổ nào thì trả mảng rỗng. */
export function priceLines(m: Pick<MaterialOption, "form" | "rollWidths" | "sheet">): PriceLine[] {
  if (m.form === "SHEET") {
    const s = m.sheet;
    if (!s) return [];
    const size = s.widthMm !== null && s.heightMm !== null ? `Tấm ${cm(s.widthMm)} x ${cm(s.heightMm)} cm` : "Tấm";
    return [{ label: size, price: s.price === null ? null : `${formatDong(s.price)} đ/tấm` }];
  }
  return m.rollWidths.map((w) => ({ label: `Khổ ${rollWidthText(w.widthMm)}`, price: w.pricePerMeter === null ? null : `${formatDong(w.pricePerMeter)} đ/m` }));
}

/** Đủ giá để tính được tiền vật liệu: cuộn có ít nhất một khổ và mọi khổ đều có giá; tấm có rộng, cao và giá tấm. */
export function isPriced(m: Pick<MaterialOption, "form" | "rollWidths" | "sheet">): boolean {
  if (m.form === "SHEET") return !!m.sheet && m.sheet.widthMm !== null && m.sheet.heightMm !== null && m.sheet.price !== null;
  return m.rollWidths.length > 0 && m.rollWidths.every((w) => w.pricePerMeter !== null);
}

/** Một dòng tóm tắt giá cho ô chất liệu đang chọn: "45 cm: 95.000 đ/m · 67 cm: 130.000 đ/m"; chưa có dòng nào thì "Chưa có giá". */
export function priceSummary(m: Pick<MaterialOption, "form" | "rollWidths" | "sheet">): string {
  const lines = priceLines(m);
  if (lines.length === 0) return "Chưa có giá";
  return lines.map((l) => `${l.label.replace(/^Khổ /, "")}: ${l.price ?? "chưa có giá"}`).join(" · ");
}

/* ---------- Tìm và lọc trong popup ---------- */

export type MaterialFilter = {
  /** chữ gõ trong ô tìm: mã, tên, nhóm, công nghệ, cắt/khắc, độ dày (không phân biệt dấu, hoa thường) */
  q: string;
  process: ProcessFilter;
  /** tên nhóm chất liệu; null = mọi nhóm */
  group: string | null;
  /** chỉ lấy chất liệu đã đủ giá */
  pricedOnly: boolean;
};

export const EMPTY_FILTER: MaterialFilter = { q: "", process: "ALL", group: null, pricedOnly: false };

const haystack = (m: MaterialOption): string => fold([m.code, m.name, m.groupName, m.printTech, PROCESS_KIND_LABEL[processKindOf(m.processes)], thicknessBadge(m.thicknessMm)?.text ?? ""].join(" "));

/** Lọc danh sách theo ô tìm và các nút lọc; giữ nguyên thứ tự sắp xếp của xưởng. */
export function filterMaterials(materials: MaterialOption[], f: MaterialFilter): MaterialOption[] {
  const tokens = fold(f.q).split(/\s+/).filter(Boolean);
  return materials.filter((m) => {
    if (!matchesProcess(m, f.process)) return false;
    if (f.group !== null && m.groupName !== f.group) return false;
    if (f.pricedOnly && !isPriced(m)) return false;
    if (tokens.length === 0) return true;
    const hay = haystack(m);
    return tokens.every((t) => hay.includes(t));
  });
}

/** Số chất liệu của từng lựa chọn lọc cắt / khắc (để ghi cạnh nút lọc). */
export function processCounts(materials: MaterialOption[]): Record<ProcessFilter, number> {
  return { ALL: materials.length, CUT: materials.filter((m) => matchesProcess(m, "CUT")).length, ENGRAVE: materials.filter((m) => matchesProcess(m, "ENGRAVE")).length };
}

/** Các nhóm chất liệu đang có, nhóm nhiều chất liệu đứng trước. */
export function groupCounts(materials: MaterialOption[]): { name: string; count: number }[] {
  const by = new Map<string, number>();
  for (const m of materials) by.set(m.groupName, (by.get(m.groupName) ?? 0) + 1);
  return [...by].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi"));
}
