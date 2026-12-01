import { csvHeaderOf, MATERIAL_CSV_COLUMNS, rollPriceHeader, SHEET_ONLY_CSV_FIELDS, type MaterialCsvField } from "@/lib/csv/materials";
import { csvLine } from "@/lib/stats/csv";
import type { ExistingMaterial } from "./import-plan";

/**
 * Nội dung file CSV xuất chất liệu (thuần, tách riêng để test xuất rồi nhập lại không đổi gì).
 * Giá vật liệu cuộn: mỗi khổ một cột "giaMet_kho<cm>cm", ô là giá 1 mét dài (đồng, số thường không dấu ngăn nghìn).
 * Lề, khe xuất bằng mm; thông số tấm xuất đúng đơn vị lưu trữ (mm, đồng). Chưa có dữ liệu thì để ô trống.
 */
export function materialCsvCell(m: ExistingMaterial, f: MaterialCsvField): string | number {
  switch (f) {
    case "styleTags":
      return [...m.styleTags].sort().join("|");
    case "confidence":
      return m.classifyConfidence ?? "";
    case "needsReview":
      return m.needsReview ? "TRUE" : "FALSE";
    case "isActive":
      return m.isActive ? "TRUE" : "FALSE";
    case "allowRotate":
      return m.allowRotate ? "TRUE" : "FALSE";
    default:
      return m[f] ?? "";
  }
}

/** Giá 1 mét của một khổ; vật liệu không có khổ đó hoặc khổ chưa có giá thì ô trống. */
export function rollPriceCell(m: ExistingMaterial, widthMm: number): number | "" {
  return m.rollWidths.find((w) => w.widthMm === widthMm)?.pricePerMeter ?? "";
}

/**
 * Các cột cố định của file xuất. Ba cột chỉ dùng cho vật liệu dạng tấm (rộng, cao, giá một tấm) được bỏ khi không vật liệu nào
 * là tấm hay có số liệu tấm, để file của xưởng toàn vật liệu cuộn không có cột thừa gây nhầm. File nhập vẫn nhận ba cột đó.
 */
export function exportFields(rows: ExistingMaterial[]): MaterialCsvField[] {
  const anySheet = rows.some((m) => m.stockForm === "SHEET" || m.stockWidthMm !== null || m.stockHeightMm !== null || m.stockPrice !== null);
  return MATERIAL_CSV_COLUMNS.filter((f) => anySheet || !SHEET_ONLY_CSV_FIELDS.includes(f));
}

/** Các khổ có cột giá trong file xuất: khổ phổ biến của xưởng cộng mọi khổ đang có ở vật liệu, tăng dần. */
export function exportRollWidths(rows: ExistingMaterial[], commonWidthsMm: readonly number[]): number[] {
  return [...new Set([...commonWidthsMm, ...rows.flatMap((m) => m.rollWidths.map((w) => w.widthMm))])].sort((a, b) => a - b);
}

export function materialsCsvText(rows: ExistingMaterial[], commonWidthsMm: readonly number[]): string {
  const fields = exportFields(rows);
  const widths = exportRollWidths(rows, commonWidthsMm);
  const lines = [csvLine([...fields.map(csvHeaderOf), ...widths.map(rollPriceHeader)])];
  for (const m of rows) lines.push(csvLine([...fields.map((f) => materialCsvCell(m, f)), ...widths.map((w) => rollPriceCell(m, w))]));
  // BOM để Excel mở đúng tiếng Việt có dấu
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}
