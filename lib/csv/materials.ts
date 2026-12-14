/** Đọc CSV (hỗ trợ dấu phẩy hoặc chấm phẩy, ô có dấu ngoặc kép, BOM của Excel). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Ô chứa đúng chữ này nghĩa là "xóa giá trị" (ô trống nghĩa là "giữ nguyên"). */
export const CSV_CLEAR_TOKEN = "[xoa]";

/**
 * Các cột của file CSV chất liệu. Một nơi duy nhất để cả nhập lẫn xuất dùng chung, nên file xuất ra nhập lại được ngay.
 * Tên cột đọc không phân biệt hoa thường, dấu, khoảng trắng (có thêm các tên tiếng Việt cũ).
 */
export const MATERIAL_CSV_COLUMNS = [
  "id", "code", "name", "thicknessMm", "groupName", "printTech", "baseMaterial", "technique", "surfaceFinish", "surfacePattern",
  "colorCount", "variantCount", "frontColorName", "frontColorFamily", "frontColorConfidence", "backColorName", "backColorFamily", "backColorConfidence",
  "seriesCode", "styleTags", "aiVisualNote", "descHuman", "photoIssue", "confidence", "needsReview", "reviewNote", "isActive", "sortOrder",
  // Thông số tấm để báo giá, DÙNG ĐÚNG ĐƠN VỊ LƯU TRỮ (khác form nhập, nơi kích thước tấm tính bằng cm): kích thước, lề, khoảng cách bằng mm; giá bằng đồng.
  "stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm", "gapMm", "allowRotate",
  // Hao hụt vật liệu (%). Giá vật liệu CUỘN không nằm trong danh sách cố định này: mỗi khổ là một cột riêng "giaMet_kho<cm>cm"
  // (giá 1 mét dài, đồng), xem rollPriceHeader và parseRollPriceHeader bên dưới.
  "wastePct",
] as const;
export type MaterialCsvField = (typeof MATERIAL_CSV_COLUMNS)[number];

/** Ba cột chỉ dùng cho vật liệu dạng TẤM (rộng, cao, giá một tấm). Vật liệu cuộn không dùng tới. */
export const SHEET_ONLY_CSV_FIELDS: readonly MaterialCsvField[] = ["stockWidthMm", "stockHeightMm", "stockPrice"];

/** Tiêu đề cột khi xuất file. Hầu hết là tên trường; riêng cột mới dùng tên tiếng Việt cho dễ hiểu khi mở bằng Excel. */
export const csvHeaderOf = (field: MaterialCsvField): string => (field === "wastePct" ? "haoHut_phanTram" : field);

const HEADER_ALIASES: Record<MaterialCsvField, string[]> = {
  id: ["id"],
  code: ["ma", "mavatlieu", "machatlieu", "code", "sku"],
  name: ["ten", "tengoi", "tenchatlieu", "name"],
  thicknessMm: ["doday", "dodaymm", "thickness", "thicknessmm"],
  groupName: ["nhom", "nhomchatlieu", "group", "groupname"],
  printTech: ["congnghein", "congnghe", "kythuatin", "printtech", "tech", "technology"],
  baseMaterial: ["basematerial", "nhomchatlieuma"],
  technique: ["technique"],
  surfaceFinish: ["surfacefinish", "chatbemat"],
  surfacePattern: ["surfacepattern", "hoatiet"],
  colorCount: ["colorcount", "somau"],
  variantCount: ["variantcount", "sobienthe", "bienthe"],
  frontColorName: ["frontcolorname", "tenmaumattruoc"],
  frontColorFamily: ["frontcolorfamily", "homaumattruoc"],
  frontColorConfidence: ["frontcolorconfidence"],
  backColorName: ["backcolorname", "tenmaumatsau"],
  backColorFamily: ["backcolorfamily", "homaumatsau"],
  backColorConfidence: ["backcolorconfidence"],
  seriesCode: ["seriescode", "dongnhacungcap"],
  styleTags: ["styletags", "phongcach"],
  aiVisualNote: ["aivisualnote"],
  descHuman: ["mota", "motachonguoidoc", "description", "desc", "deschuman"],
  photoIssue: ["photoissue", "vandeanh"],
  confidence: ["confidence", "dotincay"],
  needsReview: ["needsreview", "canxemlai"],
  reviewNote: ["reviewnote", "ghichuxemlai"],
  isActive: ["isactive", "dangbat"],
  sortOrder: ["sortorder", "thutu"],
  // tên tiếng Việt cố ý ghi rõ đơn vị (mm, đồng) để không ai nhập nhầm cm vào cột mm
  stockWidthMm: ["stockwidthmm", "rongtammm", "chieurongtammm"],
  stockHeightMm: ["stockheightmm", "caotammm", "chieucaotammm"],
  stockPrice: ["stockprice", "giatam", "giamottam", "giatamdong"],
  edgeMarginMm: ["edgemarginmm", "letammm", "letam"],
  gapMm: ["gapmm", "khoangcach", "khoangcachmm", "khoangcachgiualogomm"],
  allowRotate: ["allowrotate", "chophepxoay"],
  wastePct: ["wastepct", "haohut", "haohutpct", "haohutphantram", "haohutvatlieu"],
};

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Tiêu đề cột giá 1 mét dài của một khổ cuộn. Khổ lưu mm, tên cột ghi cm: 450 mm → "giaMet_kho45cm". */
export function rollPriceHeader(widthMm: number): string {
  return `giaMet_kho${round4(widthMm / 10)}cm`;
}

/**
 * Nhận ra cột giá 1 mét của một khổ cuộn và trả về khổ đó (mm); không phải cột giá mét thì null.
 * Nhận "giaMet_kho45cm", "Giá 1 mét khổ 45 cm", "giá mét 45,5cm", "rollPrice45"... Số trong tên cột là khổ tính bằng cm.
 */
export function parseRollPriceHeader(header: string): number | null {
  const h = header
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9.,]/g, "");
  const m = /^(?:rollprice|gia1?met(?:dai)?)(?:kho)?(\d+(?:[.,]\d+)?)(?:cm)?(?:dm|dongm|vndm)?$/.exec(h);
  if (!m) return null;
  const cm = Number(m[1].replace(",", "."));
  return Number.isFinite(cm) && cm > 0 && cm <= 10_000 ? round4(cm * 10) : null;
}

function normalizeHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** undefined = giữ nguyên (cột không có hoặc ô trống), null = xóa ("[xoa]"), chuỗi = đặt giá trị. */
export type CsvValue = string | null | undefined;

export type MaterialCsvRow = {
  line: number; // số dòng trong file (dòng tiêu đề là 1)
  values: Partial<Record<MaterialCsvField, CsvValue>>;
  /** giá 1 mét dài theo khổ cuộn, khóa là khổ tính bằng mm (chỉ có khi dòng có ít nhất một ô giá mét không trống) */
  rollPrices?: Record<string, CsvValue>;
};

export type MaterialCsvParse = {
  rows: MaterialCsvRow[];
  errors: { line: number; message: string }[];
  /** các cột đọc được (để báo cho người dùng) */
  columns: MaterialCsvField[];
  /** các khổ cuộn (mm) có cột giá 1 mét trong file */
  rollWidthsMm: number[];
};

/** Đọc file CSV chất liệu (cả file xuất ra từ hệ thống lẫn file cũ chỉ có mã, tên, nhóm, công nghệ in, mô tả). */
export function parseMaterialsCsv(text: string): MaterialCsvParse {
  const table = parseCsv(text);
  const errors: MaterialCsvParse["errors"] = [];
  if (table.length === 0) return { rows: [], errors: [{ line: 1, message: "File rỗng." }], columns: [], rollWidthsMm: [] };

  // cột giá 1 mét của từng khổ cuộn (tên cột có số cm của khổ)
  const rollColumns: { index: number; widthMm: number }[] = [];
  table[0].forEach((h, i) => {
    const widthMm = parseRollPriceHeader(h);
    if (widthMm === null) return;
    if (rollColumns.some((c) => c.widthMm === widthMm)) errors.push({ line: 1, message: `Cột giá 1 mét của khổ ${round4(widthMm / 10)} cm bị lặp, chỉ dùng cột đầu tiên.` });
    else rollColumns.push({ index: i, widthMm });
  });

  const header = table[0].map(normalizeHeader);
  const index: Partial<Record<MaterialCsvField, number>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [MaterialCsvField, string[]][]) {
    const i = header.findIndex((h) => aliases.includes(h));
    if (i >= 0) index[field] = i;
  }
  if (index.id === undefined && index.code === undefined) {
    return {
      rows: [],
      errors: [{ line: 1, message: 'Dòng đầu tiên phải có tiêu đề cột, ít nhất gồm "mã" (code) hoặc "id".' }],
      columns: [],
      rollWidthsMm: [],
    };
  }
  const columns = Object.keys(index) as MaterialCsvField[];

  const rows: MaterialCsvRow[] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const values: MaterialCsvRow["values"] = {};
    for (const field of columns) {
      const raw = (cells[index[field]!] ?? "").trim();
      if (raw === "") continue; // trống = giữ nguyên
      values[field] = raw.toLowerCase() === CSV_CLEAR_TOKEN ? null : raw;
    }
    const id = values.id ?? "";
    const code = values.code ?? "";
    if (!id && !code) return errors.push({ line, message: "Thiếu cả id lẫn mã chất liệu." });
    const key = id ? `id:${id}` : `code:${code.toLowerCase()}`;
    if (seen.has(key)) return errors.push({ line, message: `${id ? `id ${id}` : `Mã ${code}`} bị lặp trong file.` });
    seen.add(key);
    const rollPrices: Record<string, CsvValue> = {};
    for (const c of rollColumns) {
      const raw = (cells[c.index] ?? "").trim();
      if (raw === "") continue; // trống = giữ nguyên
      rollPrices[String(c.widthMm)] = raw.toLowerCase() === CSV_CLEAR_TOKEN ? null : raw;
    }
    rows.push(Object.keys(rollPrices).length > 0 ? { line, values, rollPrices } : { line, values });
  });
  return { rows, errors, columns, rollWidthsMm: rollColumns.map((c) => c.widthMm) };
}
