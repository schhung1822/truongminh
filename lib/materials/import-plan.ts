import { csvHeaderOf, rollPriceHeader, type CsvValue, type MaterialCsvRow } from "@/lib/csv/materials";
import { parseProcesses } from "@/lib/quoting/config";
import { materialPricingSchema, materialStockSchema, parseNumberInput, type MaterialPricingInput, type MaterialStockInput } from "@/lib/quoting/schemas";
import { isStockForm } from "@/lib/quoting/types";
import { normalizeClassification, parseBoolean, type ClassifyPatch } from "./classify";
import type { OptionRow } from "./option-types";
import { parseThickness } from "./thickness";

/**
 * Lập kế hoạch nhập CSV chất liệu (thuần, không đụng CSDL): quyết định mỗi dòng sẽ thêm mới, cập nhật, bỏ qua hay lỗi.
 * Quy tắc: ô trống = giữ nguyên; "[xoa]" = xóa; khớp theo id trước rồi mới theo mã.
 *
 * Thông số tấm (stockWidthMm, stockHeightMm, stockPrice, edgeMarginMm, gapMm, allowRotate; mm và đồng) KHÔNG nằm trong `data` để ghi thẳng:
 * kế hoạch chỉ mang giá trị đã gộp trong `stock`, nơi ghi phải gọi saveMaterialStock để có lịch sử thay đổi và tăng phiên bản thông số.
 *
 * Giá vật liệu CUỘN cũng vậy: các cột "giaMet_kho<cm>cm" (giá 1 mét dài của từng khổ) và cột hao hụt được gộp vào `pricing`,
 * nơi ghi gọi saveMaterialPricing.
 */
export type ExistingMaterial = {
  id: string;
  code: string;
  name: string;
  descHuman: string;
  thicknessMm: number | null;
  isActive: boolean;
  sortOrder: number;
  groupName: string;
  printTech: string;
  baseMaterial: string | null;
  technique: string | null;
  surfaceFinish: string | null;
  surfacePattern: string | null;
  colorCount: string | null;
  /** số biến thể ảnh mẫu 1-4 (D170) */
  variantCount: number;
  frontColorName: string | null;
  frontColorFamily: string | null;
  frontColorConfidence: string | null;
  backColorName: string | null;
  backColorFamily: string | null;
  backColorConfidence: string | null;
  seriesCode: string | null;
  aiVisualNote: string | null;
  photoIssue: string | null;
  classifyConfidence: string | null;
  needsReview: boolean;
  reviewNote: string | null;
  styleTags: string[];
  // thông số tấm (mm, đồng); trống = chưa có dữ liệu
  stockWidthMm: number | null;
  stockHeightMm: number | null;
  stockPrice: number | null;
  edgeMarginMm: number | null;
  gapMm: number | null;
  allowRotate: boolean;
  // báo giá theo cuộn (D135): dạng vật liệu, hao hụt (%), công đoạn (chuỗi đang lưu, trống = theo công nghệ), các khổ và giá 1 mét
  stockForm: string;
  wastePct: number | null;
  processes: string | null;
  rollWidths: { widthMm: number; pricePerMeter: number | null }[];
};

export type ImportMode = "create-only" | "upsert";

/** Thông số tấm sau khi gộp (cột CSV để trống thì giữ giá trị hiện có), chỉ có khi có ít nhất một trường đổi. */
export type StockPlan = { input: MaterialStockInput; changed: string[] };

/** Khổ cuộn, giá 1 mét và hao hụt sau khi gộp với giá trị hiện có; chỉ có khi có ít nhất một ô đổi. `changed` ghi tên cột đã đổi. */
export type PricingPlan = { input: MaterialPricingInput; changed: string[] };

export type PlanItem =
  | { kind: "create"; line: number; code: string; data: Record<string, string | number | boolean | null>; styleTags: string[]; warnings: string[]; stock?: StockPlan; pricing?: PricingPlan }
  | { kind: "update"; line: number; id: string; code: string; data: Record<string, string | number | boolean | null>; styleTags?: string[]; changed: string[]; stock?: StockPlan; pricing?: PricingPlan }
  | { kind: "unchanged"; line: number; code: string }
  | { kind: "skip"; line: number; code: string; reason: string }
  | { kind: "error"; line: number; code: string; message: string };

const CODE_BAD = /[/\\]/;

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

const STOCK_FIELDS = ["stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm", "gapMm", "allowRotate"] as const;
const STOCK_NUMBER_FIELDS = ["stockWidthMm", "stockHeightMm", "stockPrice", "edgeMarginMm", "gapMm"] as const;

/**
 * Gộp các cột thông số tấm của một dòng CSV với giá trị hiện có rồi kiểm tra bằng materialStockSchema (số hợp lệ; > 0 với kích thước và giá, >= 0 với lề và khoảng cách).
 * Dòng không có cột tấm nào: không làm gì. Chất liệu mới: phần không có trong CSV là "chưa có dữ liệu" (allowRotate theo mặc định của CSDL là TRUE).
 */
function planStock(values: MaterialCsvRow["values"], target: ExistingMaterial | undefined): { stock?: StockPlan; problems: string[] } {
  if (!STOCK_FIELDS.some((f) => values[f] !== undefined)) return { problems: [] };

  const current: MaterialStockInput = {
    stockWidthMm: target?.stockWidthMm ?? null,
    stockHeightMm: target?.stockHeightMm ?? null,
    stockPrice: target?.stockPrice ?? null,
    edgeMarginMm: target?.edgeMarginMm ?? null,
    gapMm: target?.gapMm ?? null,
    allowRotate: target?.allowRotate ?? true,
  };
  const raw: Record<string, unknown> = { ...current };
  const problems: string[] = [];
  for (const f of STOCK_NUMBER_FIELDS) if (values[f] !== undefined) raw[f] = values[f]; // chuỗi = đặt, null ([xoa]) = xóa
  if (values.allowRotate !== undefined) {
    const b = values.allowRotate === null ? null : parseBoolean(values.allowRotate);
    if (b === null) problems.push(`Cho phép xoay (allowRotate): "${values.allowRotate ?? "[xoa]"}" không hợp lệ (TRUE hoặc FALSE, không dùng [xoa]).`);
    else raw.allowRotate = b;
  }

  const parsed = materialStockSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`${issue.message.replace(/\.$/, "")} (cột ${String(issue.path[0] ?? "")}).`);
    return { problems };
  }
  const input = { ...parsed.data };
  if (input.stockPrice !== null) {
    input.stockPrice = Math.round(input.stockPrice * 100) / 100; // cột giá trong CSDL có 2 chữ số thập phân
    if (!(input.stockPrice > 0)) problems.push("Giá một tấm: phải lớn hơn 0 (cột stockPrice).");
  }
  if (problems.length) return { problems };

  const changed = STOCK_FIELDS.filter((f) => input[f] !== current[f]);
  return { stock: changed.length ? { input, changed: [...changed] } : undefined, problems };
}

/**
 * Đọc số tiền gõ trong Excel: "100000", "100.000" hoặc "100,000" (dấu ngăn nghìn theo nhóm 3 chữ số), "1500000.5". Sai thì null.
 * Giá 1 mét luôn là số lớn nên "100.000" được hiểu là một trăm nghìn chứ không phải 100 phẩy 000.
 */
export function parseCsvMoney(text: string): number | null {
  const t = text.trim().replace(/\s+/g, "").replace(/(₫|đ|vnđ|vnd)$/i, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  if (/^\d+([.,]\d+)?$/.test(t)) return Number(t.replace(",", "."));
  return null;
}

const widthCmText = (widthMm: number): string => String(Math.round(widthMm * 1000) / 10000).replace(".", ",");

/**
 * Gộp các cột giá 1 mét theo khổ và cột hao hụt của một dòng CSV với giá trị hiện có.
 * Ô trống = giữ nguyên; số = đặt giá cho khổ đó (vật liệu chưa có khổ đó thì thêm khổ); "[xoa]" = bỏ khổ đó khỏi vật liệu.
 * Dạng vật liệu và công đoạn giữ nguyên như đang có (chất liệu mới: cuộn, công đoạn theo công nghệ).
 */
function planPricing(row: MaterialCsvRow, target: ExistingMaterial | undefined): { pricing?: PricingPlan; problems: string[] } {
  const prices = row.rollPrices ?? {};
  const waste = row.values.wastePct;
  if (Object.keys(prices).length === 0 && waste === undefined) return { problems: [] };

  const problems: string[] = [];
  const changed: string[] = [];
  const widths = new Map<number, number | null>((target?.rollWidths ?? []).map((w) => [w.widthMm, w.pricePerMeter]));
  for (const [key, value] of Object.entries(prices)) {
    const widthMm = Number(key);
    const column = rollPriceHeader(widthMm);
    if (value === undefined) continue;
    if (value === null) {
      if (widths.delete(widthMm)) changed.push(column);
      continue;
    }
    const price = parseCsvMoney(value);
    if (price === null || !(price > 0) || price > 1_000_000_000_000) {
      problems.push(`Giá 1 mét khổ ${widthCmText(widthMm)} cm: "${value}" không phải số tiền lớn hơn 0 (cột ${column}).`);
      continue;
    }
    const rounded = Math.round(price * 100) / 100; // cột giá trong CSDL có 2 chữ số thập phân
    if (widths.get(widthMm) !== rounded) {
      widths.set(widthMm, rounded);
      changed.push(column);
    }
  }

  let wastePct = target?.wastePct ?? null;
  if (waste !== undefined) {
    const next = waste === null ? null : parseNumberInput(waste);
    if (next === "invalid" || (next !== null && (next < 0 || next > 100))) problems.push(`Hao hụt: "${waste}" không hợp lệ, cần số từ 0 đến 100 (cột ${csvHeaderOf("wastePct")}).`);
    else if (next !== wastePct) {
      wastePct = next;
      changed.push(csvHeaderOf("wastePct"));
    }
  }
  if (problems.length) return { problems };
  if (changed.length === 0) return { problems: [] };

  const parsed = materialPricingSchema.safeParse({
    stockForm: target && isStockForm(target.stockForm) ? target.stockForm : "ROLL",
    wastePct,
    processes: target ? parseProcesses(target.processes) : null,
    rollWidths: [...widths].sort((a, b) => a[0] - b[0]).map(([widthMm, pricePerMeter]) => ({ widthMm, pricePerMeter })),
  });
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => i.message) };
  return { pricing: { input: parsed.data, changed }, problems: [] };
}

export function planMaterialsImport(
  rows: MaterialCsvRow[],
  existing: ExistingMaterial[],
  options: OptionRow[],
  mode: ImportMode,
  firstNewSortOrder: number,
): PlanItem[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  const byCode = new Map(existing.map((m) => [m.code.toLowerCase(), m]));
  const claimed = new Map<string, string>(); // mã (chữ thường) -> dòng đã dùng, cho mã mới/đổi mã trong cùng file
  const plan: PlanItem[] = [];
  let nextOrder = firstNewSortOrder;

  for (const row of rows) {
    const v = row.values;
    const line = row.line;
    const label = v.code ?? v.id ?? "";
    const err = (message: string) => plan.push({ kind: "error", line, code: label, message });

    // 1) tìm chất liệu đích
    let target: ExistingMaterial | undefined;
    if (mode === "upsert" && v.id) {
      target = byId.get(v.id);
      if (!target) {
        err(`Không tìm thấy chất liệu có id ${v.id}.`);
        continue;
      }
    } else if (v.code) {
      target = byCode.get(v.code.toLowerCase());
    }
    if (target && mode === "create-only") {
      plan.push({ kind: "skip", line, code: target.code, reason: "mã đã có, không ghi đè" });
      continue;
    }

    // 2) các cột cơ bản
    const data: Record<string, string | number | boolean | null> = {};
    const problems: string[] = [];

    if (v.code !== undefined) {
      if (v.code === null) problems.push("Mã không được xóa.");
      else if (v.code.length > 50) problems.push("Mã tối đa 50 ký tự.");
      else if (CODE_BAD.test(v.code)) problems.push("Mã không được chứa dấu / hoặc \\.");
      else data.code = v.code;
    }
    if (v.name !== undefined) {
      if (v.name === null) problems.push("Tên không được xóa.");
      else if (v.name.length > 100) problems.push("Tên tối đa 100 ký tự.");
      else data.name = v.name;
    }
    if (v.descHuman !== undefined) {
      if (v.descHuman !== null && v.descHuman.length > 2000) problems.push("Mô tả tối đa 2000 ký tự.");
      else data.descHuman = v.descHuman ?? "";
    }
    if (v.thicknessMm !== undefined) {
      const t = v.thicknessMm === null ? null : parseThickness(v.thicknessMm);
      if (t === undefined) problems.push(`Độ dày "${v.thicknessMm}" không phải số (mm).`);
      else data.thicknessMm = t;
    }
    if (v.isActive !== undefined) {
      const b = v.isActive === null ? null : parseBoolean(v.isActive);
      if (b === null) problems.push(`Đang bật: "${v.isActive}" không hợp lệ (TRUE hoặc FALSE).`);
      else data.isActive = b;
    }
    if (v.sortOrder !== undefined) {
      const n = v.sortOrder === null ? 0 : Number(v.sortOrder);
      if (!Number.isInteger(n) || n < 0 || n > 100000) problems.push(`Thứ tự "${v.sortOrder}" không hợp lệ (số nguyên 0 trở lên).`);
      else data.sortOrder = n;
    }

    // 3) phân loại. File cũ chỉ có nhóm / công nghệ in dạng chữ thì đối chiếu với nhãn trong danh mục.
    const patch: ClassifyPatch = {
      baseMaterial: v.baseMaterial !== undefined ? v.baseMaterial : (v.groupName ?? undefined),
      technique: v.technique !== undefined ? v.technique : (v.printTech ?? undefined),
      surfaceFinish: v.surfaceFinish,
      surfacePattern: v.surfacePattern,
      colorCount: v.colorCount,
      variantCount: v.variantCount,
      frontColorName: v.frontColorName,
      frontColorFamily: v.frontColorFamily,
      frontColorConfidence: v.frontColorConfidence,
      backColorName: v.backColorName,
      backColorFamily: v.backColorFamily,
      backColorConfidence: v.backColorConfidence,
      seriesCode: v.seriesCode,
      aiVisualNote: v.aiVisualNote,
      classifyConfidence: v.confidence,
      reviewNote: v.reviewNote,
      needsReview: v.needsReview,
      styleTags: v.styleTags,
      photoIssue: v.photoIssue,
    };
    const cls = normalizeClassification(patch, options, target ? { ...target } : {});
    problems.push(...cls.errors);
    Object.assign(data, cls.scalar);

    // 3b) thông số tấm: không đưa vào `data` (không ghi thẳng), chỉ mang giá trị đã gộp để nơi ghi gọi saveMaterialStock
    const st = planStock(v, target);
    problems.push(...st.problems);

    // 3c) giá vật liệu cuộn (giá 1 mét theo khổ) và hao hụt: cũng không ghi thẳng, nơi ghi gọi saveMaterialPricing
    const pr = planPricing(row, target);
    problems.push(...pr.problems);

    if (problems.length) {
      err(problems.join(" "));
      continue;
    }

    // 4) mã không được trùng với chất liệu khác hoặc dòng khác trong file
    const newCode = typeof data.code === "string" ? data.code : undefined;
    if (newCode) {
      const other = byCode.get(newCode.toLowerCase());
      const claimedBy = claimed.get(newCode.toLowerCase());
      if ((other && other.id !== target?.id) || (claimedBy && claimedBy !== String(line))) {
        err(`Mã ${newCode} đã được chất liệu khác dùng.`);
        continue;
      }
    }

    if (!target) {
      // thêm mới
      if (!v.code) {
        err("Thêm mới cần có mã chất liệu.");
        continue;
      }
      if (typeof data.name !== "string" || !data.name) {
        err(`Chất liệu ${v.code}: thiếu tên.`);
        continue;
      }
      const warnings: string[] = [];
      if (typeof data.groupName !== "string") {
        data.groupName = "Chưa phân nhóm";
        data.needsReview = true;
        warnings.push("chưa chọn nhóm chất liệu");
      }
      if (typeof data.printTech !== "string") {
        data.printTech = "Chưa rõ";
        data.needsReview = true;
        warnings.push("chưa chọn công nghệ in");
      }
      if (warnings.length && data.reviewNote == null) data.reviewNote = `Mới nhập từ CSV: ${warnings.join(", ")}.`;
      if (typeof data.descHuman !== "string") data.descHuman = ""; // cột bắt buộc ở CSDL
      data.sortOrder = typeof data.sortOrder === "number" ? data.sortOrder : nextOrder++;
      claimed.set(v.code.toLowerCase(), String(line));
      plan.push({ kind: "create", line, code: v.code, data, styleTags: cls.styleTags ?? [], warnings, stock: st.stock, pricing: pr.pricing });
      continue;
    }

    // cập nhật: chỉ giữ những cột thật sự đổi. Mã chỉ khác hoa/thường (khớp theo mã) thì không coi là đổi mã.
    if (newCode && newCode.toLowerCase() === target.code.toLowerCase()) delete data.code;
    else if (newCode) claimed.set(newCode.toLowerCase(), String(line));
    const changed: string[] = [];
    const delta: typeof data = {};
    for (const [k, val] of Object.entries(data)) {
      const cur = (target as unknown as Record<string, unknown>)[k] ?? null;
      if (cur !== val && !(cur === "" && val === null)) {
        delta[k] = val;
        changed.push(k);
      }
    }
    const tagsChanged = cls.styleTags !== undefined && !sameSet(cls.styleTags, target.styleTags);
    if (tagsChanged) changed.push("styleTags");
    if (st.stock) changed.push(...st.stock.changed);
    if (pr.pricing) changed.push(...pr.pricing.changed);
    if (changed.length === 0) {
      plan.push({ kind: "unchanged", line, code: target.code });
      continue;
    }
    plan.push({ kind: "update", line, id: target.id, code: target.code, data: delta, styleTags: tagsChanged ? cls.styleTags : undefined, changed, stock: st.stock, pricing: pr.pricing });
  }
  return plan;
}

export type PlanSummary = { created: number; updated: number; unchanged: number; skipped: number; errors: number };

export function summarizePlan(plan: PlanItem[]): PlanSummary {
  const s: PlanSummary = { created: 0, updated: 0, unchanged: 0, skipped: 0, errors: 0 };
  for (const p of plan) {
    if (p.kind === "create") s.created++;
    else if (p.kind === "update") s.updated++;
    else if (p.kind === "unchanged") s.unchanged++;
    else if (p.kind === "skip") s.skipped++;
    else s.errors++;
  }
  return s;
}

/** Số dòng (thêm mới hoặc cập nhật) có đổi thông số báo giá: giá 1 mét theo khổ, hao hụt, hoặc thông số tấm, lề, khe. */
export function countStockChanges(plan: PlanItem[]): number {
  return plan.filter((p) => (p.kind === "create" || p.kind === "update") && (p.stock !== undefined || p.pricing !== undefined)).length;
}

export type { CsvValue };
