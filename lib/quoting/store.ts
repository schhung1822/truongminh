import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { canEditCustomer } from "@/lib/permissions";
import { contourForNesting, measureGeometry, type LogoGeometry } from "@/lib/nesting";
import { loadLogoGeometry } from "@/lib/nesting/logo-image";
import type { QuoteCutline } from "@/lib/nesting/cut/quote-nest";
import type { CutPayload } from "@/lib/nesting/types";
import { finishKindOf } from "@/lib/prompts/finish";
import { getStorage } from "@/lib/storage";
import { calibrate, type CalibrationResult } from "./calibration";
import { complexityCells, formatProcesses, parseComplexityTable, parseMinuteRates, parseProcesses, parseQuoteConfig, parseRollWidths } from "./config";
import type { CutEngineState, QuoteLayoutMode } from "./cut-nest";
import { cutNestEnabled, loadCutline, type CutNestMode } from "./cut-nest-server";
import { PricingError } from "./decimal";
import { settleAfterMeasure } from "./price";
import type { ComplexityTimesInput, MachineProfileInput, MaterialPricingInput, MaterialStockInput, MinuteRatesInput, QuoteSettingsInput } from "./schemas";
import { computeQuote, repriceWithMeasure, type QuoteComputation } from "./quote";
import { rollKey, rollWidthText } from "./roll";
import { suggestSizes, type SizeSuggestion } from "./suggest";
import { complexityReport, measureDueAt, secPerPieceFromMeasure, sizeClassOf, type CellReport, type TimeHistoryEntry } from "./time";
import {
  isComplexityLevel,
  isMeasureSource,
  isPriceStatus,
  isProcess,
  isSizeClass,
  isStockForm,
  PROCESS_LABEL,
  type ComplexityLevel,
  type ComplexityTable,
  type MachineParams,
  type MaterialStock,
  type MeasureSource,
  type MinuteRates,
  type PriceStatus,
  type Process,
  type ProcessFee,
  type ProcessTime,
  type QuoteConfig,
  type QuoteLineFull,
  type RollOption,
  type SizeClass,
  type StockForm,
  type TimeSource,
} from "./types";
import { cutPayloadView, rollOptionView, toAdminView, toSaleView, type AdminQuoteView, type LayoutView, type SaleQuoteView } from "./view";

/**
 * Lớp máy chủ của báo giá: đọc và lưu thông số (có lịch sử thay đổi), hình học logo (có cache), tính giá, lưu báo giá,
 * yêu cầu đo và ghi số đo thời gian máy (tính lại giá của báo giá đã lưu theo mục 5.4).
 * Mọi hàm GHI thông số chỉ được gọi sau khi người gọi đã kiểm tra là ADMIN.
 */

export const QUOTE_SETTINGS_ID = "main";
export const GEOMETRY_ALGO_VERSION = 1;
const MAX_LOGO_MM = 100_000;
/** giới hạn của cột INT trong CSDL (quote_lines.unitPrice, totalPrice) */
const INT_MAX = 2_147_483_647;

const num = (d: { toString(): string } | number | null | undefined): number | null => (d === null || d === undefined ? null : Number(d.toString()));

type Json = Prisma.InputJsonValue;
type Tx = Prisma.TransactionClient;

/* ---------- Cấu hình chung, đơn giá phút, bảng mức phức tạp ---------- */

export type QuoteConfigState = { config: QuoteConfig; configVersion: number; updatedAt: Date | null };

export async function getQuoteConfig(): Promise<QuoteConfigState> {
  const row = await db.quoteSettings.findUnique({ where: { id: QUOTE_SETTINGS_ID } });
  return { config: parseQuoteConfig(row), configVersion: row?.configVersion ?? 0, updatedAt: row?.updatedAt ?? null };
}

export type PricingTables = { rates: MinuteRates; table: ComplexityTable };

export async function loadPricingTables(): Promise<PricingTables> {
  const [rates, times] = await Promise.all([db.quoteMinuteRate.findMany(), db.quoteComplexityTime.findMany()]);
  return { rates: parseMinuteRates(rates), table: parseComplexityTable(times) };
}

/* ---------- Lịch sử thay đổi ---------- */

function diffFields(before: Record<string, unknown> | null, after: Record<string, unknown>): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const x = before ? before[k] : undefined;
    if (JSON.stringify(x ?? null) !== JSON.stringify(after[k] ?? null)) {
      b[k] = x ?? null;
      a[k] = after[k] ?? null;
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

export type ChangeEntity = "MATERIAL_STOCK" | "MACHINE_PROFILE" | "QUOTE_SETTINGS" | "MINUTE_RATE" | "COMPLEXITY_TIME";

async function bumpVersion(tx: Tx, userId: string) {
  // mọi thay đổi ảnh hưởng giá đều tăng phiên bản thông số
  await tx.quoteSettings.upsert({
    where: { id: QUOTE_SETTINGS_ID },
    create: { id: QUOTE_SETTINGS_ID, marginTiers: [], displayQuantities: [], engraveLevels: {}, configVersion: 1, updatedById: userId },
    update: { configVersion: { increment: 1 } },
  });
}

async function logAndBump(tx: Tx, entity: ChangeEntity, entityId: string, entityLabel: string, d: { before: Record<string, unknown>; after: Record<string, unknown> }, userId: string) {
  await tx.configChangeLog.create({ data: { entity, entityId, entityLabel, before: d.before as Json, after: d.after as Json, userId } });
  await bumpVersion(tx, userId);
}

export type ChangeLogRow = { id: string; entity: string; entityId: string; entityLabel: string; before: unknown; after: unknown; userName: string; createdAt: Date };

export async function listChangeLogs(opts?: { entity?: string; limit?: number }): Promise<ChangeLogRow[]> {
  const rows = await db.configChangeLog.findMany({ where: opts?.entity ? { entity: opts.entity } : {}, orderBy: { createdAt: "desc" }, take: Math.min(opts?.limit ?? 100, 500) });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ id: r.id, entity: r.entity, entityId: r.entityId, entityLabel: r.entityLabel, before: r.before, after: r.after, userName: names.get(r.userId) ?? "(đã xóa)", createdAt: r.createdAt }));
}

/* ---------- Ghi thông số (ADMIN) ---------- */

export async function saveQuoteSettings(input: QuoteSettingsInput, userId: string): Promise<{ changed: boolean }> {
  const existing = await db.quoteSettings.findUnique({ where: { id: QUOTE_SETTINGS_ID } });
  const next = {
    defaultGapMm: input.defaultGapMm,
    defaultEdgeMarginMm: input.defaultEdgeMarginMm,
    lastSheetPolicy: input.lastSheetPolicy,
    adjustTiers: [...input.adjustTiers].sort((a, b) => a.fromQty - b.fromQty),
    displayQuantities: [...new Set(input.displayQuantities)].sort((a, b) => a - b),
    roundTo: input.roundTo,
    sizeClassMaxMm: input.sizeClassMaxMm,
    priceTolerancePct: input.priceTolerancePct,
    measureDeadlineMinutes: input.measureDeadlineMinutes,
    machineWorkWidthMm: input.machineWorkWidthMm,
    machineWorkHeightMm: input.machineWorkHeightMm,
    workStartMinute: input.workStartMinute,
    workEndMinute: input.workEndMinute,
    workDays: input.workDays ? [...new Set(input.workDays)].sort((a, b) => a - b) : null,
    commonRollWidthsMm: input.commonRollWidthsMm && input.commonRollWidthsMm.length > 0 ? [...new Set(input.commonRollWidthsMm)].sort((a, b) => a - b) : null,
  };
  const before = existing ? (Object.fromEntries(Object.keys(next).map((k) => [k, (existing as unknown as Record<string, unknown>)[k]])) as Record<string, unknown>) : null;
  // bậc điều chỉnh chưa từng lưu (null) và danh sách rỗng là một: không coi là thay đổi
  if (before && before.adjustTiers === null) before.adjustTiers = [];
  const d = diffFields(before, next);
  if (!d) return { changed: false };
  const data = { ...next, adjustTiers: next.adjustTiers as Json, workDays: next.workDays ?? Prisma.DbNull, commonRollWidthsMm: next.commonRollWidthsMm ?? Prisma.DbNull, updatedById: userId };
  await db.$transaction(async (tx) => {
    await tx.configChangeLog.create({ data: { entity: "QUOTE_SETTINGS", entityId: QUOTE_SETTINGS_ID, entityLabel: "Cấu hình giá", before: d.before as Json, after: d.after as Json, userId } });
    await tx.quoteSettings.upsert({
      where: { id: QUOTE_SETTINGS_ID },
      create: { id: QUOTE_SETTINGS_ID, ...data, marginTiers: [], engraveLevels: {}, configVersion: 1 },
      update: { ...data, configVersion: { increment: 1 } },
    });
  });
  return { changed: true };
}

export type MinuteRateRow = { process: Process; sizeClass: SizeClass; pricePerMinute: number | null };

export async function listMinuteRates(): Promise<MinuteRateRow[]> {
  const rows = await db.quoteMinuteRate.findMany();
  return rows.filter((r) => isProcess(r.process) && isSizeClass(r.sizeClass)).map((r) => ({ process: r.process as Process, sizeClass: r.sizeClass as SizeClass, pricePerMinute: num(r.pricePerMinute) }));
}

export async function saveMinuteRates(input: MinuteRatesInput, userId: string): Promise<{ changed: number }> {
  const current = new Map((await listMinuteRates()).map((r) => [`${r.process}:${r.sizeClass}`, r.pricePerMinute]));
  const changes = input.filter((r) => (current.get(`${r.process}:${r.sizeClass}`) ?? null) !== r.pricePerMinute);
  if (changes.length === 0) return { changed: 0 };
  await db.$transaction(async (tx) => {
    for (const r of changes) {
      const key = `${r.process}:${r.sizeClass}`;
      await tx.quoteMinuteRate.upsert({
        where: { process_sizeClass: { process: r.process, sizeClass: r.sizeClass } },
        create: { process: r.process, sizeClass: r.sizeClass, pricePerMinute: r.pricePerMinute, updatedById: userId },
        update: { pricePerMinute: r.pricePerMinute, updatedById: userId },
      });
      await tx.configChangeLog.create({
        data: { entity: "MINUTE_RATE", entityId: key, entityLabel: `Đơn giá phút: ${PROCESS_LABEL[r.process]}, ${r.sizeClass === "LOGO" ? "logo" : "hình to"}`, before: { pricePerMinute: current.get(key) ?? null } as Json, after: { pricePerMinute: r.pricePerMinute } as Json, userId },
      });
    }
    await bumpVersion(tx, userId);
  });
  return { changed: changes.length };
}

export type ComplexityTimeRow = { process: Process; sizeClass: SizeClass; level: ComplexityLevel; secondsPerPiece: number | null };

export async function listComplexityTimes(): Promise<ComplexityTimeRow[]> {
  const rows = await db.quoteComplexityTime.findMany();
  return rows
    .filter((r) => isProcess(r.process) && isSizeClass(r.sizeClass) && isComplexityLevel(r.level))
    .map((r) => ({ process: r.process as Process, sizeClass: r.sizeClass as SizeClass, level: r.level as ComplexityLevel, secondsPerPiece: r.secondsPerPiece }));
}

export async function saveComplexityTimes(input: ComplexityTimesInput, userId: string): Promise<{ changed: number }> {
  const current = new Map((await listComplexityTimes()).map((r) => [`${r.process}:${r.sizeClass}:${r.level}`, r.secondsPerPiece]));
  const changes = input.filter((r) => (current.get(`${r.process}:${r.sizeClass}:${r.level}`) ?? null) !== r.secondsPerPiece);
  if (changes.length === 0) return { changed: 0 };
  await db.$transaction(async (tx) => {
    for (const r of changes) {
      const key = `${r.process}:${r.sizeClass}:${r.level}`;
      await tx.quoteComplexityTime.upsert({
        where: { process_sizeClass_level: { process: r.process, sizeClass: r.sizeClass, level: r.level } },
        create: { process: r.process, sizeClass: r.sizeClass, level: r.level, secondsPerPiece: r.secondsPerPiece, updatedById: userId },
        update: { secondsPerPiece: r.secondsPerPiece, updatedById: userId },
      });
      await tx.configChangeLog.create({
        data: { entity: "COMPLEXITY_TIME", entityId: key, entityLabel: `Bảng mức phức tạp: ${PROCESS_LABEL[r.process]}, ${r.sizeClass === "LOGO" ? "logo" : "hình to"}, ${r.level}`, before: { secondsPerPiece: current.get(key) ?? null } as Json, after: { secondsPerPiece: r.secondsPerPiece } as Json, userId },
      });
    }
    await bumpVersion(tx, userId);
  });
  return { changed: changes.length };
}

export type MachineProfileRow = MachineParams & { id: string; technique: string; updatedAt: Date };

function profileRow(r: { id: string; technique: string; updatedAt: Date; cutSpeedMmPerSec: number | null; engraveSpeedMm2PerSec: number | null; setupMinutesPerJob: number | null; sheetChangeMinutes: number | null; machineCostPerHour: unknown; laborSecondsPerPiece: number | null; laborCostPerHour: unknown; consumableCostPerM2: unknown }): MachineProfileRow {
  return {
    id: r.id,
    technique: r.technique,
    updatedAt: r.updatedAt,
    cutSpeedMmPerSec: r.cutSpeedMmPerSec,
    engraveSpeedMm2PerSec: r.engraveSpeedMm2PerSec,
    setupMinutesPerJob: r.setupMinutesPerJob,
    sheetChangeMinutes: r.sheetChangeMinutes,
    machineCostPerHour: num(r.machineCostPerHour as never),
    laborSecondsPerPiece: r.laborSecondsPerPiece,
    laborCostPerHour: num(r.laborCostPerHour as never),
    consumableCostPerM2: num(r.consumableCostPerM2 as never),
  };
}

export async function listMachineProfiles(): Promise<MachineProfileRow[]> {
  return (await db.machineProfile.findMany({ orderBy: { technique: "asc" } })).map(profileRow);
}

export async function getMachineProfile(technique: string): Promise<MachineProfileRow | null> {
  const r = await db.machineProfile.findUnique({ where: { technique } });
  return r ? profileRow(r) : null;
}

/** Thông số máy theo công nghệ. Không còn ảnh hưởng giá (D135); vẫn ghi lịch sử nhưng không tăng phiên bản thông số. */
export async function saveMachineProfile(technique: string, input: MachineProfileInput, userId: string): Promise<{ changed: boolean }> {
  const t = technique.trim();
  if (!t || t.length > 60) throw new Error("Công nghệ không hợp lệ.");
  const existing = await getMachineProfile(t);
  const next: Record<string, unknown> = { ...input };
  const before = existing ? (Object.fromEntries(Object.keys(next).map((k) => [k, (existing as Record<string, unknown>)[k]])) as Record<string, unknown>) : null;
  const d = diffFields(before, next);
  if (!d && existing) return { changed: false };
  await db.$transaction(async (tx) => {
    await tx.machineProfile.upsert({ where: { technique: t }, create: { technique: t, ...input, updatedById: userId }, update: { ...input, updatedById: userId } });
    const change = d ?? { before: {}, after: { tao_moi: true } };
    await tx.configChangeLog.create({ data: { entity: "MACHINE_PROFILE", entityId: t, entityLabel: `Máy: ${t}`, before: change.before as Json, after: change.after as Json, userId } });
  });
  return { changed: true };
}

/* ---------- Vật liệu ---------- */

type MaterialRowLike = {
  stockWidthMm: number | null;
  stockHeightMm: number | null;
  stockPrice: unknown;
  edgeMarginMm: number | null;
  gapMm: number | null;
  allowRotate: boolean;
  technique: string | null;
  printTech?: string | null;
  stockForm?: string | null;
  wastePct?: number | null;
  processes?: string | null;
  rollWidths?: { widthMm: number; pricePerMeter: unknown }[];
};

/**
 * Công đoạn của vật liệu: lấy danh sách admin đã đặt; chưa đặt thì suy từ công nghệ (cắt laser = chỉ cắt, khắc laser = khắc + cắt).
 * Không có cả hai thì null (bộ tính giá sẽ báo thiếu).
 */
export function processesOf(m: Pick<MaterialRowLike, "processes" | "technique" | "printTech">): Process[] | null {
  const explicit = parseProcesses(m.processes);
  if (explicit) return explicit;
  if (!m.technique && !m.printTech?.trim()) return null;
  return finishKindOf(m) === "CUT" ? ["CUT"] : ["ENGRAVE", "CUT"];
}

export function materialStockOf(m: MaterialRowLike): MaterialStock {
  return {
    form: isStockForm(m.stockForm) ? m.stockForm : "ROLL",
    stockWidthMm: m.stockWidthMm,
    stockHeightMm: m.stockHeightMm,
    stockPrice: num(m.stockPrice as never),
    rollWidths: parseRollWidths(m.rollWidths ?? []),
    edgeMarginMm: m.edgeMarginMm,
    gapMm: m.gapMm,
    allowRotate: m.allowRotate,
    wastePct: m.wastePct ?? null,
    processes: processesOf(m),
    technique: m.technique,
  };
}

/** Một chất liệu trong danh sách chọn của công cụ báo giá. */
export type MaterialChoice = {
  id: string;
  code: string;
  name: string;
  groupName: string;
  printTech: string;
  thicknessMm: number | null;
  /** key ảnh tham chiếu (ghép lớp 1 + lớp 2); chưa có thì lấy ảnh lớp 1; không có ảnh nào thì null */
  imagePath: string | null;
  form: StockForm;
  /** công đoạn máy; null = admin chưa đặt và không suy được từ công nghệ */
  processes: Process[] | null;
  /** khổ cuộn và giá 1 mét, khổ tăng dần; rỗng với vật liệu tấm */
  rollWidths: { widthMm: number; pricePerMeter: number | null }[];
  /** kích thước và giá một tấm; null với vật liệu cuộn */
  sheet: { widthMm: number | null; heightMm: number | null; price: number | null } | null;
};

/**
 * Chất liệu ĐANG BẬT để chọn khi báo giá, kèm thứ người báo giá cần để chọn cho nhanh: ảnh, độ dày, công đoạn (chỉ cắt hay
 * khắc + cắt) và giá vật liệu (giá 1 mét từng khổ, hoặc giá một tấm). Giá vật liệu vốn đã hiện trong bảng giá của sale (D135)
 * nên không phải số ẩn; hao hụt, lề, khe và cấu hình giá KHÔNG nằm trong danh sách này.
 */
export async function listMaterialChoices(): Promise<MaterialChoice[]> {
  const rows = await db.material.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: {
      id: true,
      code: true,
      name: true,
      groupName: true,
      printTech: true,
      thicknessMm: true,
      referencePath: true,
      layer1Path: true,
      technique: true,
      processes: true,
      stockForm: true,
      stockWidthMm: true,
      stockHeightMm: true,
      stockPrice: true,
      rollWidths: { select: { widthMm: true, pricePerMeter: true } },
    },
  });
  return rows.map((m) => {
    const form: StockForm = isStockForm(m.stockForm) ? m.stockForm : "ROLL";
    return {
      id: m.id,
      code: m.code,
      name: m.name,
      groupName: m.groupName,
      printTech: m.printTech,
      thicknessMm: m.thicknessMm,
      imagePath: m.referencePath ?? m.layer1Path ?? null,
      form,
      processes: processesOf(m),
      rollWidths: form === "ROLL" ? parseRollWidths(m.rollWidths) : [],
      sheet: form === "SHEET" ? { widthMm: m.stockWidthMm, heightMm: m.stockHeightMm, price: num(m.stockPrice) } : null,
    };
  });
}

/** Thông số tấm (rộng, cao, giá tấm, lề, khe, cho xoay). Lề và khe dùng chung cho cả vật liệu cuộn. */
export async function saveMaterialStock(materialId: string, input: MaterialStockInput, userId: string): Promise<{ changed: boolean }> {
  const m = await db.material.findUnique({ where: { id: materialId } });
  if (!m) throw new Error("Không tìm thấy chất liệu.");
  const before = { stockWidthMm: m.stockWidthMm, stockHeightMm: m.stockHeightMm, stockPrice: num(m.stockPrice), edgeMarginMm: m.edgeMarginMm, gapMm: m.gapMm, allowRotate: m.allowRotate };
  const d = diffFields(before, { ...input });
  if (!d) return { changed: false };
  await db.$transaction(async (tx) => {
    await tx.material.update({ where: { id: materialId }, data: { ...input } });
    await logAndBump(tx, "MATERIAL_STOCK", materialId, `${m.code} · ${m.name}`, d, userId);
  });
  return { changed: true };
}

/** Dạng vật liệu (tấm, cuộn), hao hụt, công đoạn và các khổ cuộn kèm giá 1 mét. */
export async function saveMaterialPricing(materialId: string, input: MaterialPricingInput, userId: string): Promise<{ changed: boolean }> {
  const m = await db.material.findUnique({ where: { id: materialId }, include: { rollWidths: true } });
  if (!m) throw new Error("Không tìm thấy chất liệu.");
  const widths = [...input.rollWidths].sort((a, b) => a.widthMm - b.widthMm);
  const next = { stockForm: input.stockForm, wastePct: input.wastePct, processes: input.processes === null ? null : formatProcesses(input.processes), rollWidths: widths };
  const before = {
    stockForm: m.stockForm,
    wastePct: m.wastePct,
    processes: m.processes,
    rollWidths: [...m.rollWidths].sort((a, b) => a.widthMm - b.widthMm).map((w) => ({ widthMm: w.widthMm, pricePerMeter: num(w.pricePerMeter) })),
  };
  const d = diffFields(before, next);
  if (!d) return { changed: false };
  await db.$transaction(async (tx) => {
    await tx.material.update({ where: { id: materialId }, data: { stockForm: next.stockForm, wastePct: next.wastePct, processes: next.processes } });
    if ("rollWidths" in d.after) {
      await tx.materialRollWidth.deleteMany({ where: { materialId } });
      if (widths.length > 0) await tx.materialRollWidth.createMany({ data: widths.map((w) => ({ materialId, widthMm: w.widthMm, pricePerMeter: w.pricePerMeter })) });
    }
    await logAndBump(tx, "MATERIAL_STOCK", materialId, `${m.code} · ${m.name}`, d, userId);
  });
  return { changed: true };
}

/* ---------- Hình học logo (cache) ---------- */

function validGeometry(g: unknown): g is LogoGeometry {
  if (!g || typeof g !== "object") return false;
  const o = g as Record<string, unknown>;
  return typeof o.widthHeightRatio === "number" && Array.isArray(o.outers) && Array.isArray(o.holes) && typeof o.areaFraction === "number" && typeof o.fallbackRect === "boolean";
}

export async function getLogoGeometry(logoId: string, normalizedPath: string): Promise<LogoGeometry> {
  const cached = await db.logoGeometry.findUnique({ where: { logoId } });
  if (cached && cached.algoVersion === GEOMETRY_ALGO_VERSION && validGeometry(cached.geometry)) return cached.geometry;
  const g = await loadLogoGeometry(await getStorage().get(normalizedPath));
  await db.logoGeometry
    .upsert({ where: { logoId }, create: { logoId, geometry: g as unknown as Json, algoVersion: GEOMETRY_ALGO_VERSION }, update: { geometry: g as unknown as Json, algoVersion: GEOMETRY_ALGO_VERSION } })
    .catch(() => {}); // cache hỏng không làm hỏng việc tính giá
  return g;
}

/* ---------- Tính báo giá ---------- */

export type Actor = Pick<SessionUser, "id" | "role">;

export type QuoteRequest = {
  logoId: string;
  materialId: string;
  widthMm: number;
  /** chiều cao (mm); bỏ trống thì tính theo tỉ lệ khung bao thật của logo */
  heightMm?: number | null;
  complexity: ComplexityLevel;
  quantities?: number[];
  /** sale tự chọn khổ + hướng (hoặc cắt từng đoạn, xếp hàng lối) cho vật liệu cuộn */
  rollChoice?: { widthMm: number; rotated: boolean; cut?: boolean } | null;
};

/** Tình trạng đường cắt thật của logo trong một lần báo giá: "pending" = chưa dựng xong (giá đang tính theo khung chữ nhật quanh logo), máy khách nên gọi lại. */
export type EngineInfo = { state: CutEngineState; message?: string };

export type LogoInfo = {
  widthMm: number;
  heightMm: number;
  /** rộng / cao của khung bao thật */
  ratio: number;
  perimeterMm: number;
  areaMm2: number;
  fallbackRect: boolean;
  backgroundRemoved: boolean;
  warnings: string[];
};

export type QuoteResponse = {
  view: SaleQuoteView | AdminQuoteView;
  logo: LogoInfo;
  suggestions: SizeSuggestion[];
  materialLabel: string;
  configVersion: number;
  engine: EngineInfo;
};

type Prepared = { computation: QuoteComputation; logo: LogoInfo; materialLabel: string; configVersion: number; stockInput: MaterialStock; config: QuoteConfig; engine: EngineInfo };

function validateRequest(req: QuoteRequest): string | null {
  if (!isComplexityLevel(req.complexity)) return "Mức phức tạp không hợp lệ.";
  if (!Number.isFinite(req.widthMm) || req.widthMm <= 0 || req.widthMm > MAX_LOGO_MM) return "Chiều rộng logo phải là số lớn hơn 0.";
  if (req.heightMm != null && (!Number.isFinite(req.heightMm) || req.heightMm <= 0 || req.heightMm > MAX_LOGO_MM)) return "Chiều cao logo phải là số lớn hơn 0.";
  if (req.quantities && (req.quantities.length > 12 || req.quantities.some((q) => !Number.isInteger(q) || q < 1 || q > 10_000_000))) return "Số lượng phải là số nguyên lớn hơn 0.";
  return null;
}

/** Các lần đo đã lưu của một logo (để dùng lại khi khách đặt lại đúng cỡ). */
async function loadHistory(logoId: string): Promise<TimeHistoryEntry[]> {
  const rows = await db.machineTimeLog.findMany({
    where: { logoId, secPerPiece: { not: null }, process: { not: null } },
    select: { process: true, logoWidthMm: true, logoHeightMm: true, secPerPiece: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const out: TimeHistoryEntry[] = [];
  for (const r of rows) {
    if (!isProcess(r.process) || r.logoWidthMm === null || r.logoHeightMm === null || r.secPerPiece === null) continue;
    out.push({ logoId, process: r.process, widthMm: r.logoWidthMm, heightMm: r.logoHeightMm, secPerPiece: r.secPerPiece, measuredAt: r.createdAt.getTime() });
  }
  return out;
}

async function prepare(req: QuoteRequest, cutMode: CutNestMode): Promise<Prepared | { error: string }> {
  const bad = validateRequest(req);
  if (bad) return { error: bad };
  const [logo, material, state, tables, history] = await Promise.all([
    db.logo.findUnique({ where: { id: req.logoId }, select: { id: true, normalizedPath: true } }),
    db.material.findUnique({ where: { id: req.materialId }, include: { rollWidths: true } }),
    getQuoteConfig(),
    loadPricingTables(),
    loadHistory(req.logoId),
  ]);
  if (!logo) return { error: "Không tìm thấy logo." };
  if (!material) return { error: "Không tìm thấy chất liệu." };

  const geometry = await getLogoGeometry(logo.id, logo.normalizedPath);
  const widthMm = req.widthMm;
  const heightMm = req.heightMm ?? widthMm / geometry.widthHeightRatio;
  const measure = measureGeometry(geometry, widthMm, heightMm);
  const stock = materialStockOf(material);

  // Số logo mỗi tấm / mỗi đoạn cuộn tính bằng xếp hàng lối (cách xếp của công cụ Xếp hình decal). Đường cắt thật (đọc ảnh, chậm) chỉ để lấy
  // khung bao chính xác và vẽ bố cục: chưa có thì báo giá vẫn ra ngay bằng khung chữ nhật quanh logo, máy khách gọi lại để có đường cắt thật.
  const layout: QuoteLayoutMode = cutNestEnabled() ? "grid" : "classic";
  let cutline: QuoteCutline | null = null;
  let engine: EngineInfo = { state: layout === "grid" ? "none" : "off" };
  if (layout === "grid" && !geometry.fallbackRect) {
    const r = await loadCutline({ logoId: logo.id, normalizedPath: logo.normalizedPath, widthMm, heightMm, mode: cutMode });
    cutline = r.cutline;
    engine = r.message ? { state: r.state, message: r.message } : { state: r.state };
  }

  const computation = computeQuote({
    material: stock,
    config: state.config,
    rates: tables.rates,
    complexityTable: tables.table,
    logo: { widthMm, heightMm, perimeterMm: measure.perimeterMm, areaMm2: measure.areaMm2 },
    logoId: logo.id,
    contour: stock.form === "SHEET" ? contourForNesting(geometry, widthMm, heightMm) : undefined,
    complexity: req.complexity,
    history,
    rollChoice: req.rollChoice ?? null,
    layout,
    cutline,
    quantities: req.quantities,
  });
  return {
    computation,
    logo: { widthMm, heightMm, ratio: geometry.widthHeightRatio, perimeterMm: measure.perimeterMm, areaMm2: measure.areaMm2, fallbackRect: geometry.fallbackRect, backgroundRemoved: geometry.backgroundRemoved, warnings: geometry.warnings },
    materialLabel: `${material.code} · ${material.name}`,
    configVersion: state.configVersion,
    stockInput: stock,
    config: state.config,
    engine,
  };
}

/**
 * Tính báo giá và trả về góc nhìn theo vai: admin thấy thêm bảng thông số đã dùng.
 * `cut`: "cached" (mặc định) chỉ dùng kết quả xếp theo viền đã có; "run" tính nốt phần thiếu (chậm vài giây, chạy trong worker).
 */
export async function quoteForUser(user: Actor, req: QuoteRequest, opts?: { suggest?: boolean; cut?: CutNestMode }): Promise<QuoteResponse | { error: string }> {
  const p = await prepare(req, opts?.cut ?? "cached");
  if ("error" in p) return p;
  const c = p.computation;
  const view = user.role === "ADMIN" ? toAdminView(c) : toSaleView(c);
  let suggestions: SizeSuggestion[] = [];
  if (c.ok && c.stock && opts?.suggest !== false) {
    suggestions = suggestSizes({
      stockWidthMm: c.stock.widthMm,
      stockHeightMm: c.stock.heightMm,
      edgeMarginMm: c.stock.edgeMarginMm,
      gapMm: c.stock.gapMm,
      logoWidthMm: p.logo.widthMm,
      logoHeightMm: p.logo.heightMm,
      allowRotate: p.stockInput.allowRotate,
    });
  }
  return { view, logo: p.logo, suggestions, materialLabel: p.materialLabel, configVersion: p.configVersion, engine: p.engine };
}

/** Tỉ lệ khung bao thật và cảnh báo của logo (không tính giá, không cần chất liệu). */
export async function probeLogo(logoId: string): Promise<{ ratio: number; warnings: string[]; fallbackRect: boolean; backgroundRemoved: boolean } | { error: string }> {
  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { id: true, normalizedPath: true } });
  if (!logo) return { error: "Không tìm thấy logo." };
  const g = await getLogoGeometry(logo.id, logo.normalizedPath);
  return { ratio: g.widthHeightRatio, warnings: g.warnings, fallbackRect: g.fallbackRect, backgroundRemoved: g.backgroundRemoved };
}

/** So sánh nhanh cùng một logo trên vài chất liệu (tối đa 4). */
export async function compareMaterials(user: Actor, req: Omit<QuoteRequest, "materialId" | "rollChoice"> & { materialIds: string[] }): Promise<{ materialId: string; materialLabel: string; view: SaleQuoteView | AdminQuoteView }[] | { error: string }> {
  const ids = [...new Set(req.materialIds)].slice(0, 4);
  if (ids.length === 0) return { error: "Chưa chọn chất liệu nào." };
  const out: { materialId: string; materialLabel: string; view: SaleQuoteView | AdminQuoteView }[] = [];
  for (const materialId of ids) {
    const r = await quoteForUser(user, { ...req, materialId }, { suggest: false });
    if ("error" in r) return r;
    out.push({ materialId, materialLabel: r.materialLabel, view: r.view });
  }
  return out;
}

/* ---------- Lưu và đọc báo giá ---------- */

async function canUseLogo(user: Actor, logoId: string): Promise<boolean> {
  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { brand: { select: { customer: { select: { ownerId: true, createdById: true } } } } } });
  return !!logo && canEditCustomer(user, logo.brand.customer);
}

const STATUS_WEIGHT: Record<PriceStatus, number> = { CHOT: 0, TAM_TINH: 1, CHO_DO: 2, CAN_BAO_LAI: 3 };

/** Trạng thái giá chung của báo giá = trạng thái nặng nhất trong các mốc (cần báo lại > chờ đo > tạm tính > chốt). */
export function worstStatus(statuses: readonly (PriceStatus | null)[]): PriceStatus | null {
  let worst: PriceStatus | null = null;
  for (const s of statuses) if (s && (worst === null || STATUS_WEIGHT[s] > STATUS_WEIGHT[worst])) worst = s;
  return worst;
}

function rollLabel(lines: QuoteLineFull[]): string {
  const keys = new Set(lines.map((l) => (l.roll ? rollKey(l.roll) : "")));
  const first = lines[0]?.roll;
  if (!first) return "Cuộn";
  if (keys.size !== 1) return "Cuộn, khổ theo từng mốc số lượng";
  if (first.cut) return `Cuộn khổ ${rollWidthText(first.widthMm)}, cắt từng đoạn, xếp hàng lối: ${first.perRow} logo mỗi đoạn dài ${first.rowPitchMm} mm`;
  return `Cuộn khổ ${rollWidthText(first.widthMm)}, ${first.perRow} logo mỗi hàng${first.rotated ? ", xoay 90°" : ""}`;
}

async function createMeasureRequest(tx: Tx, a: { quoteId: string; logoId: string; widthMm: number; heightMm: number; quantity: number; processes: Process[]; reason: string | null; auto: boolean; userId: string; config: QuoteConfig }): Promise<string> {
  const now = new Date();
  const r = await tx.measureRequest.create({
    data: {
      quoteId: a.quoteId,
      logoId: a.logoId,
      logoWidthMm: a.widthMm,
      logoHeightMm: a.heightMm,
      quantity: a.quantity,
      processes: formatProcesses(a.processes),
      reason: a.reason?.slice(0, 300) ?? null,
      auto: a.auto,
      requestedById: a.userId,
      dueAt: measureDueAt(now, a.config),
    },
    select: { id: true },
  });
  return r.id;
}

/** Tính lại trên máy chủ (không tin số từ trình duyệt) rồi lưu báo giá nháp. Cần đo thì tự tạo yêu cầu đo. */
export async function saveQuote(user: Actor, req: QuoteRequest & { sessionId?: string | null; note?: string | null }): Promise<{ id: string; measureRequested: boolean } | { error: string }> {
  if (!(await canUseLogo(user, req.logoId))) return { error: "Bạn không có quyền lập báo giá cho khách hàng này." };
  const p = await prepare(req, "run"); // lưu thì tính đủ: kết quả vừa xem thường đã nằm sẵn trong bộ nhớ đệm
  if ("error" in p) return p;
  const c = p.computation;
  if (!c.ok) return { error: c.reason === "MISSING" ? "Thiếu thông số, chưa tính được giá." : c.error };
  if (c.lines.some((l) => (l.totalPrice ?? 0) > INT_MAX || (l.unitPrice ?? 0) > INT_MAX)) return { error: "Thành tiền vượt quá giới hạn lưu được (khoảng 2,1 tỷ đồng mỗi mốc). Hãy giảm số lượng của mốc lớn nhất." };
  const note = req.note?.trim().slice(0, 2000) || null;
  const pending = c.processes.filter((x) => x.source !== "MEASURED" && x.source !== "HISTORY").map((x) => x.process);

  const id = await db.$transaction(async (tx) => {
    const q = await tx.quote.create({
      data: {
        sessionId: req.sessionId || null,
        logoId: req.logoId,
        materialId: req.materialId,
        logoWidthMm: p.logo.widthMm,
        logoHeightMm: p.logo.heightMm,
        engraveLevel: "",
        perSheet: c.perSheet,
        efficiencyPct: c.efficiencyPct,
        nestingStrategy: c.nesting ? c.nesting.strategy : c.rollCut ? "roll-cut" : "roll",
        nestingLabel: (c.nesting ? c.nesting.label : rollLabel(c.lines)).slice(0, 300),
        // bố cục kèm kích thước tấm để xem lại đúng như lúc lập, kể cả khi thông số tấm đổi sau này; có đường cắt thật thì kèm đường cắt
        placements: (c.nesting && c.stock
          ? { stock: c.stock, items: c.nesting.placements, ...(c.nesting.cut ? { cut: c.nesting.cut } : {}) }
          : c.rollCut
            ? { stock: c.rollCut.stock, items: c.rollCut.placements, ...(c.rollCut.cut ? { cut: c.rollCut.cut } : {}) }
            : {}) as unknown as Json,
        configVersion: p.configVersion,
        note,
        createdById: user.id,
        stockForm: c.form,
        complexity: c.complexity,
        sizeClass: c.sizeClass,
        priceStatus: c.status,
        processDetail: c.processes as unknown as Json,
        roundTo: p.config.roundTo,
        tolerancePct: p.config.priceTolerancePct,
        lines: {
          create: c.lines.map((l) => ({
            quantity: l.quantity,
            sheetsNeeded: l.sheetsNeeded,
            machineMinutes: (l.machineSeconds ?? 0) / 60,
            unitPrice: l.unitPrice,
            totalPrice: l.totalPrice,
            priceStatus: l.status,
            materialAmount: l.materialAmount,
            materialExact: l.exact.materialAmount.slice(0, 80),
            machineFee: l.machineFee,
            processFees: l.processFees as unknown as Json,
            adjustPct: l.adjustPct,
            ...(l.roll ? { rollOption: l.roll as unknown as Json, rollOptions: l.rollOptions as unknown as Json } : {}),
          })),
        },
        cost: { create: { paramsSnapshot: c.params as unknown as Json, costDetail: c.lines.map((l) => ({ quantity: l.quantity, materialAmount: l.exact.materialAmount, machineFee: l.machineFee, subtotal: l.subtotal, adjustPct: l.adjustPct })) as unknown as Json } },
      },
      select: { id: true },
    });
    if (c.needsMeasure && pending.length > 0) {
      await createMeasureRequest(tx, { quoteId: q.id, logoId: req.logoId, widthMm: p.logo.widthMm, heightMm: p.logo.heightMm, quantity: Math.max(...c.lines.map((l) => l.quantity)), processes: pending, reason: c.measureReason, auto: true, userId: user.id, config: p.config });
    }
    return q.id;
  });
  return { id, measureRequested: c.needsMeasure && pending.length > 0 };
}

/* ----- đọc lại các cột JSON đã lưu (dữ liệu cũ hoặc hỏng thì trả rỗng, không ném lỗi) ----- */

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const TIME_SOURCE_SET = new Set<string>(["MEASURED", "HISTORY", "TABLE"]);

export function readProcessDetail(raw: unknown): ProcessTime[] {
  if (!Array.isArray(raw)) return [];
  const out: ProcessTime[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (!isProcess(o.process) || !isNum(o.minuteRate)) continue;
    out.push({ process: o.process, secPerPiece: numOrNull(o.secPerPiece), source: typeof o.source === "string" && TIME_SOURCE_SET.has(o.source) ? (o.source as TimeSource) : null, minuteRate: o.minuteRate });
  }
  return out;
}

function readProcessFees(raw: unknown): ProcessFee[] {
  if (!Array.isArray(raw)) return [];
  const out: ProcessFee[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (isProcess(o.process)) out.push({ process: o.process, seconds: numOrNull(o.seconds), fee: numOrNull(o.fee) });
  }
  return out;
}

function readRollOption(raw: unknown): RollOption | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = ["widthMm", "perRow", "rowPitchMm", "rows", "lengthMm", "billableMm", "amount", "mmPerLogo", "logosPerMeter"] as const;
  if (!keys.every((k) => isNum(o[k]))) return null;
  return rollOptionView({ ...(o as unknown as RollOption), rotated: o.rotated === true, overMachineWidth: o.overMachineWidth === true });
}

const readRollOptions = (raw: unknown): RollOption[] => (Array.isArray(raw) ? raw.map(readRollOption).filter((o): o is RollOption => o !== null) : []);

const isPt = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/** Đọc đường cắt đã lưu của bố cục xếp theo viền thật; sai dạng thì bỏ (chỉ còn khung chữ nhật), không ném lỗi. */
export function readCutPayload(raw: unknown): CutPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.rings) || !o.rings.every((r) => Array.isArray(r) && r.length >= 3 && r.every(isPt))) return null;
  if (!isNum(o.widthMm) || !isNum(o.heightMm) || !isNum(o.offsetMm)) return null;
  if (!Array.isArray(o.crop) || o.crop.length !== 4 || !o.crop.every(isNum)) return null;
  if (!Array.isArray(o.items) || !o.items.every((i) => !!i && typeof i === "object" && isNum((i as Record<string, unknown>).deg) && isNum((i as Record<string, unknown>).tx) && isNum((i as Record<string, unknown>).ty))) return null;
  return cutPayloadView(o as unknown as CutPayload);
}

/** Đọc cột bố cục đã lưu: { stock, items, cut? }. */
function readLayout(raw: unknown): { stock: LayoutView["stock"] | null; items: LayoutView["placements"]; cut: CutPayload | null } {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as { stock?: LayoutView["stock"]; items?: LayoutView["placements"]; cut?: unknown };
    return { stock: o.stock ?? null, items: Array.isArray(o.items) ? o.items : [], cut: readCutPayload(o.cut) };
  }
  return { stock: null, items: Array.isArray(raw) ? (raw as LayoutView["placements"]) : [], cut: null };
}

export type StoredLine = {
  quantity: number;
  sheetsNeeded: number;
  unitPrice: number | null;
  totalPrice: number | null;
  /** null ở báo giá lập theo công thức cũ */
  status: PriceStatus | null;
  materialAmount: number | null;
  machineFee: number | null;
  processFees: ProcessFee[];
  adjustPct: number | null;
  roll: RollOption | null;
  rollOptions: RollOption[];
  sentUnitPrice: number | null;
  measuredUnitPrice: number | null;
  diffPct: number | null;
  manualUnitPrice: number | null;
};

export type StoredMeasureRequest = { id: string; status: "OPEN" | "DONE" | "CANCELLED"; auto: boolean; reason: string | null; dueAt: Date; createdAt: Date; doneAt: Date | null };

export type StoredQuote = {
  id: string;
  status: "DRAFT" | "SENT" | "WON";
  /** báo giá lập theo công thức cũ (trước D135): chỉ có số lượng, đơn giá, thành tiền */
  legacy: boolean;
  priceStatus: PriceStatus | null;
  form: StockForm;
  complexity: ComplexityLevel | null;
  sizeClass: SizeClass | null;
  processes: ProcessTime[];
  tolerancePct: number | null;
  sessionId: string | null;
  logoId: string;
  materialId: string;
  materialLabel: string;
  logoWidthMm: number;
  logoHeightMm: number;
  /** mức khắc của công thức cũ ("" ở báo giá mới) */
  engraveLevel: string;
  perSheet: number;
  efficiencyPct: number;
  layout: Pick<LayoutView, "strategy" | "label" | "placements"> & { stock: LayoutView["stock"] | null; cut?: CutPayload };
  lines: StoredLine[];
  measureRequests: StoredMeasureRequest[];
  configVersion: number;
  note: string | null;
  createdById: string;
  createdByName: string;
  createdAt: Date;
  sentAt: Date | null;
  wonAt: Date | null;
  /** CHỈ có khi người xem là admin */
  cost?: { params: unknown; lines: unknown };
};

export async function getQuote(user: Actor, id: string): Promise<StoredQuote | null> {
  const isAdmin = user.role === "ADMIN";
  const q = await db.quote.findUnique({
    where: { id },
    include: {
      lines: { orderBy: { quantity: "asc" } },
      material: { select: { code: true, name: true } },
      createdBy: { select: { name: true } },
      measureRequests: { orderBy: { createdAt: "desc" }, take: 10 },
      // bảng thông số lúc tính chỉ được tải khi là admin
      ...(isAdmin ? { cost: true } : {}),
    },
  });
  if (!q) return null;
  const cost = isAdmin ? (q as unknown as { cost: { paramsSnapshot: unknown; costDetail: unknown } | null }).cost : null;
  const layout = readLayout(q.placements);
  return {
    id: q.id,
    status: q.status,
    legacy: q.priceStatus === null,
    priceStatus: isPriceStatus(q.priceStatus) ? q.priceStatus : null,
    form: isStockForm(q.stockForm) ? q.stockForm : "SHEET",
    complexity: isComplexityLevel(q.complexity) ? q.complexity : null,
    sizeClass: isSizeClass(q.sizeClass) ? q.sizeClass : null,
    processes: readProcessDetail(q.processDetail),
    tolerancePct: q.tolerancePct,
    sessionId: q.sessionId,
    logoId: q.logoId,
    materialId: q.materialId,
    materialLabel: `${q.material.code} · ${q.material.name}`,
    logoWidthMm: q.logoWidthMm,
    logoHeightMm: q.logoHeightMm,
    engraveLevel: q.engraveLevel,
    perSheet: q.perSheet,
    efficiencyPct: q.efficiencyPct,
    layout: { strategy: q.nestingStrategy, label: q.nestingLabel, placements: layout.items, stock: layout.stock, ...(layout.cut ? { cut: layout.cut } : {}) },
    lines: q.lines.map((l) => ({
      quantity: l.quantity,
      sheetsNeeded: l.sheetsNeeded,
      unitPrice: l.unitPrice,
      totalPrice: l.totalPrice,
      status: isPriceStatus(l.priceStatus) ? l.priceStatus : null,
      materialAmount: num(l.materialAmount),
      machineFee: num(l.machineFee),
      processFees: readProcessFees(l.processFees),
      adjustPct: l.adjustPct,
      roll: readRollOption(l.rollOption),
      rollOptions: readRollOptions(l.rollOptions),
      sentUnitPrice: l.sentUnitPrice,
      measuredUnitPrice: l.measuredUnitPrice,
      diffPct: l.diffPct,
      manualUnitPrice: l.manualUnitPrice,
    })),
    measureRequests: q.measureRequests.map((r) => ({ id: r.id, status: r.status, auto: r.auto, reason: r.reason, dueAt: r.dueAt, createdAt: r.createdAt, doneAt: r.doneAt })),
    configVersion: q.configVersion,
    note: q.note,
    createdById: q.createdById,
    createdByName: q.createdBy.name,
    createdAt: q.createdAt,
    sentAt: q.sentAt,
    wonAt: q.wonAt,
    ...(isAdmin && cost ? { cost: { params: cost.paramsSnapshot, lines: cost.costDetail } } : {}),
  };
}

export type QuoteListRow = { id: string; status: "DRAFT" | "SENT" | "WON"; priceStatus: PriceStatus | null; form: StockForm; materialLabel: string; logoWidthMm: number; perSheet: number; firstUnitPrice: number | null; createdByName: string; createdAt: Date };

/** Danh sách báo giá của một logo hoặc một phiên (ai cũng xem được, theo quy tắc chung của dự án). */
export async function listQuotes(filter: { logoId?: string; sessionId?: string; limit?: number }): Promise<QuoteListRow[]> {
  const rows = await db.quote.findMany({
    where: { ...(filter.logoId ? { logoId: filter.logoId } : {}), ...(filter.sessionId ? { sessionId: filter.sessionId } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(filter.limit ?? 50, 200),
    include: { material: { select: { code: true, name: true } }, createdBy: { select: { name: true } }, lines: { orderBy: { quantity: "asc" }, take: 1 } },
  });
  return rows.map((q) => ({
    id: q.id,
    status: q.status,
    priceStatus: isPriceStatus(q.priceStatus) ? q.priceStatus : null,
    form: isStockForm(q.stockForm) ? q.stockForm : "SHEET",
    materialLabel: `${q.material.code} · ${q.material.name}`,
    logoWidthMm: q.logoWidthMm,
    perSheet: q.perSheet,
    firstUnitPrice: q.lines[0]?.unitPrice ?? null,
    createdByName: q.createdBy.name,
    createdAt: q.createdAt,
  }));
}

const canManage = (user: Actor, createdById: string) => user.role === "ADMIN" || createdById === user.id;

/**
 * Đổi trạng thái báo giá. Chuyển "Đã gửi khách" hoặc "Khách chốt" thì ghi lại đơn giá đã gửi của từng mốc (mục 5.4) và chỉ
 * cho phép khi mọi mốc đã có giá. Trả về "Nháp" thì xóa giá đã gửi; mốc đang "cần báo lại" trở lại chốt theo giá sau đo.
 */
export async function setQuoteStatus(user: Actor, id: string, status: "DRAFT" | "SENT" | "WON"): Promise<{ ok: true } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id }, select: { createdById: true, status: true, priceStatus: true, lines: true } });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (!canManage(user, q.createdById)) return { error: "Chỉ người lập báo giá hoặc quản trị viên mới đổi được trạng thái." };
  if (status !== "DRAFT" && q.lines.some((l) => l.unitPrice === null)) return { error: "Báo giá đang chờ đo thời gian máy nên chưa có giá để gửi khách. Chờ thợ nhập số đo ở Hàng chờ đo." };
  const now = new Date();
  await db.$transaction(async (tx) => {
    const statuses: (PriceStatus | null)[] = [];
    for (const l of q.lines) {
      const current = isPriceStatus(l.priceStatus) ? l.priceStatus : null;
      if (status === "DRAFT") {
        const next = current === "CAN_BAO_LAI" ? "CHOT" : current;
        statuses.push(next);
        if (l.sentUnitPrice !== null || next !== current) await tx.quoteLine.update({ where: { id: l.id }, data: { sentUnitPrice: null, priceStatus: next } });
      } else {
        statuses.push(current);
        if (l.sentUnitPrice === null && l.unitPrice !== null) await tx.quoteLine.update({ where: { id: l.id }, data: { sentUnitPrice: l.unitPrice } });
      }
    }
    await tx.quote.update({
      where: { id },
      data: {
        status,
        ...(q.priceStatus !== null ? { priceStatus: worstStatus(statuses) } : {}),
        ...(status === "SENT" ? { sentAt: now } : {}),
        ...(status === "WON" ? { wonAt: now } : {}),
        ...(status === "DRAFT" ? { sentAt: null, wonAt: null } : {}),
      },
    });
  });
  return { ok: true };
}

export async function deleteDraftQuote(user: Actor, id: string): Promise<{ ok: true } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id }, select: { createdById: true, status: true } });
  if (!q) return { ok: true };
  if (!canManage(user, q.createdById)) return { error: "Chỉ người lập báo giá hoặc quản trị viên mới xóa được." };
  if (q.status !== "DRAFT") return { error: "Chỉ xóa được báo giá đang là nháp." };
  await db.quote.delete({ where: { id } }); // yêu cầu đo của báo giá bị xóa theo (cascade)
  return { ok: true };
}

/** Sale đã báo lại giá mới cho khách: các mốc "cần báo lại" thành chốt, giá đã gửi = giá mới. */
export async function acknowledgeRequote(user: Actor, id: string): Promise<{ ok: true } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id }, select: { createdById: true, lines: true } });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (!canManage(user, q.createdById)) return { error: "Chỉ người lập báo giá hoặc quản trị viên mới xác nhận được." };
  const targets = q.lines.filter((l) => l.priceStatus === "CAN_BAO_LAI");
  if (targets.length === 0) return { error: "Báo giá này không có mốc nào cần báo lại." };
  await db.$transaction(async (tx) => {
    for (const l of targets) await tx.quoteLine.update({ where: { id: l.id }, data: { priceStatus: "CHOT", sentUnitPrice: l.unitPrice } });
    const statuses = q.lines.map((l) => (l.priceStatus === "CAN_BAO_LAI" ? "CHOT" : isPriceStatus(l.priceStatus) ? l.priceStatus : null));
    await tx.quote.update({ where: { id }, data: { priceStatus: worstStatus(statuses) } });
  });
  return { ok: true };
}

/** Ghi giá sale tính tay theo cách cũ cho một mốc, để so với giá hệ thống khi chạy song song. null = xóa. */
export async function setManualPrice(user: Actor, id: string, quantity: number, price: number | null): Promise<{ ok: true } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id }, select: { createdById: true } });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (!canManage(user, q.createdById)) return { error: "Chỉ người lập báo giá hoặc quản trị viên mới ghi được giá tính tay." };
  if (price !== null && (!Number.isInteger(price) || price < 1 || price > INT_MAX)) return { error: "Giá tính tay phải là số nguyên lớn hơn 0." };
  const r = await db.quoteLine.updateMany({ where: { quoteId: id, quantity }, data: { manualUnitPrice: price } });
  if (r.count === 0) return { error: "Báo giá này không có mốc số lượng đó." };
  return { ok: true };
}

/* ---------- Yêu cầu đo và số đo thời gian máy ---------- */

/** Sale bấm "Yêu cầu đo" khi khách cần giá chốt. Đã có yêu cầu đang mở thì dùng lại. */
export async function requestMeasure(user: Actor, quoteId: string): Promise<{ ok: true; created: boolean } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { lines: { select: { quantity: true } }, measureRequests: { where: { status: "OPEN" }, select: { id: true } } } });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (!canManage(user, q.createdById)) return { error: "Chỉ người lập báo giá hoặc quản trị viên mới yêu cầu đo được." };
  if (q.priceStatus === null) return { error: "Báo giá này lập theo công thức cũ, không đo lại được. Hãy lập báo giá mới." };
  const pending = readProcessDetail(q.processDetail).filter((p) => p.source !== "MEASURED").map((p) => p.process);
  if (pending.length === 0) return { error: "Báo giá này không có công đoạn nào cần đo (đã có số đo, hoặc vật liệu không có công đoạn máy)." };
  if (q.measureRequests.length > 0) return { ok: true, created: false };
  const { config } = await getQuoteConfig();
  await db.$transaction((tx) =>
    createMeasureRequest(tx, { quoteId, logoId: q.logoId, widthMm: q.logoWidthMm, heightMm: q.logoHeightMm, quantity: Math.max(1, ...q.lines.map((l) => l.quantity)), processes: pending, reason: "Sale yêu cầu đo để có giá chốt.", auto: false, userId: user.id, config }),
  );
  return { ok: true, created: true };
}

export type MeasureQueueRow = {
  id: string;
  status: "OPEN" | "DONE" | "CANCELLED";
  auto: boolean;
  reason: string | null;
  quoteId: string;
  quoteStatus: "DRAFT" | "SENT" | "WON";
  brandName: string;
  customerName: string;
  materialLabel: string;
  logoPath: string;
  logoOriginalPath: string;
  logoWidthMm: number;
  logoHeightMm: number;
  quantity: number;
  processes: Process[];
  /** giây/cái đang dùng trong báo giá (null = chờ đo) theo công đoạn */
  quoted: ProcessTime[];
  complexity: ComplexityLevel | null;
  requestedByName: string;
  handledByName: string | null;
  createdAt: Date;
  dueAt: Date;
  doneAt: Date | null;
};

/** Hàng chờ đo: yêu cầu đang mở (hạn sớm nhất trước) hoặc đã xong gần đây. */
export async function listMeasureRequests(filter: { status: "OPEN" | "DONE"; limit?: number }): Promise<MeasureQueueRow[]> {
  const rows = await db.measureRequest.findMany({
    where: { status: filter.status },
    orderBy: filter.status === "OPEN" ? { dueAt: "asc" } : { doneAt: "desc" },
    take: Math.min(filter.limit ?? 100, 300),
    include: {
      quote: {
        select: {
          status: true,
          complexity: true,
          processDetail: true,
          material: { select: { code: true, name: true } },
          logo: { select: { normalizedPath: true, originalPath: true, brand: { select: { name: true, customer: { select: { name: true } } } } } },
        },
      },
    },
  });
  const userIds = [...new Set(rows.flatMap((r) => [r.requestedById, r.handledById]).filter((x): x is string => !!x))];
  const names = new Map((await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    auto: r.auto,
    reason: r.reason,
    quoteId: r.quoteId,
    quoteStatus: r.quote.status,
    brandName: r.quote.logo.brand.name,
    customerName: r.quote.logo.brand.customer.name,
    materialLabel: `${r.quote.material.code} · ${r.quote.material.name}`,
    logoPath: r.quote.logo.normalizedPath,
    logoOriginalPath: r.quote.logo.originalPath,
    logoWidthMm: r.logoWidthMm,
    logoHeightMm: r.logoHeightMm,
    quantity: r.quantity,
    processes: parseProcesses(r.processes) ?? [],
    quoted: readProcessDetail(r.quote.processDetail),
    complexity: isComplexityLevel(r.quote.complexity) ? r.quote.complexity : null,
    requestedByName: names.get(r.requestedById) ?? "(đã xóa)",
    handledByName: r.handledById ? (names.get(r.handledById) ?? "(đã xóa)") : null,
    createdAt: r.createdAt,
    dueAt: r.dueAt,
    doneAt: r.doneAt,
  }));
}

export async function countOpenMeasureRequests(): Promise<{ open: number; overdue: number }> {
  const now = new Date();
  const [open, overdue] = await Promise.all([db.measureRequest.count({ where: { status: "OPEN" } }), db.measureRequest.count({ where: { status: "OPEN", dueAt: { lt: now } } })]);
  return { open, overdue };
}

export type MeasureEntry = { process: Process; totalSeconds: number; pieces: number };

export type MeasureOutcome = {
  quoteId: string;
  /** trạng thái giá chung của báo giá sau khi áp số đo */
  priceStatus: PriceStatus | null;
  lines: { quantity: number; unitPrice: number | null; status: PriceStatus | null; sentUnitPrice: number | null; measuredUnitPrice: number | null; diffPct: number | null }[];
};

/**
 * Ghi số đo thời gian máy cho một báo giá đã lưu (từ Hàng chờ đo hoặc trang Thời gian máy thực tế) rồi tính lại giá:
 *  - mỗi công đoạn một dòng trong machine_time_logs (đủ các trường của mục 5.5);
 *  - giây/cái thật thay cho số đã dùng lúc báo, giữ nguyên giá vật liệu, đơn giá phút, % điều chỉnh và bước làm tròn lúc báo;
 *  - phiếu nháp: cập nhật thẳng giá mới; phiếu đã gửi: chênh trong dung sai thì giữ giá đã gửi và chốt, ngoài thì "cần báo lại".
 */
export async function submitMeasurement(user: Actor, input: { quoteId?: string | null; requestId?: string | null; source: MeasureSource; entries: MeasureEntry[]; description?: string | null }): Promise<MeasureOutcome | { error: string }> {
  if (!isMeasureSource(input.source)) return { error: "Nguồn số đo không hợp lệ." };
  if (input.entries.length === 0) return { error: "Chưa nhập số đo của công đoạn nào." };
  const measured: Partial<Record<Process, number>> = {};
  try {
    for (const e of input.entries) {
      if (!isProcess(e.process)) return { error: "Công đoạn không hợp lệ." };
      if (measured[e.process] !== undefined) return { error: `Công đoạn ${PROCESS_LABEL[e.process]} bị nhập hai lần.` };
      measured[e.process] = secPerPieceFromMeasure(e.totalSeconds, e.pieces);
    }
  } catch (e) {
    if (e instanceof PricingError) return { error: e.message };
    throw e;
  }

  const request = input.requestId ? await db.measureRequest.findUnique({ where: { id: input.requestId } }) : null;
  if (input.requestId && !request) return { error: "Không tìm thấy yêu cầu đo." };
  if (request && request.status !== "OPEN") return { error: "Yêu cầu đo này đã được xử lý hoặc đã hủy. Tải lại trang để xem danh sách mới." };
  const quoteId = request?.quoteId ?? input.quoteId ?? null;
  if (!quoteId) return { error: "Thiếu mã báo giá." };

  const q = await db.quote.findUnique({
    where: { id: quoteId },
    include: { lines: { orderBy: { quantity: "asc" } }, material: { select: { code: true, technique: true } }, logo: { select: { id: true, normalizedPath: true, brand: { select: { name: true } } } } },
  });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (q.priceStatus === null || q.roundTo === null) return { error: "Báo giá này lập theo công thức cũ, không áp số đo được. Hãy lập báo giá mới." };
  const processes = readProcessDetail(q.processDetail);
  for (const p of Object.keys(measured) as Process[]) {
    if (!processes.some((x) => x.process === p)) return { error: `Vật liệu của báo giá này không có công đoạn ${PROCESS_LABEL[p]}.` };
  }
  if (q.lines.some((l) => !l.materialExact)) return { error: "Báo giá thiếu số liệu vật liệu lúc lập, không tính lại được." };

  let re: ReturnType<typeof repriceWithMeasure>;
  try {
    re = repriceWithMeasure({ roundTo: q.roundTo, processes, lines: q.lines.map((l) => ({ quantity: l.quantity, materialAmount: l.materialExact as string, adjustPct: l.adjustPct ?? 0 })) }, measured);
  } catch (e) {
    if (e instanceof PricingError) return { error: e.message };
    throw e;
  }
  if (re.lines.some((l) => (l.totalPrice ?? 0) > INT_MAX)) return { error: "Thành tiền sau đo vượt quá giới hạn lưu được." };

  // chu vi và diện tích logo để giữ cho việc ước lượng sau này (mục 5.5); không lấy được thì ghi 0, không chặn việc nhập số đo
  let perimeterMm = 0;
  let areaMm2 = 0;
  try {
    const g = measureGeometry(await getLogoGeometry(q.logo.id, q.logo.normalizedPath), q.logoWidthMm, q.logoHeightMm);
    perimeterMm = g.perimeterMm;
    areaMm2 = g.areaMm2;
  } catch {
    /* bỏ qua */
  }

  const tolerance = q.tolerancePct ?? (await getQuoteConfig()).config.priceTolerancePct;
  const sent = q.status !== "DRAFT";
  const outcome: MeasureOutcome["lines"] = [];
  const lineUpdates = q.lines.map((l, i) => {
    const r = re.lines[i];
    const base = { processFees: r.processFees as unknown as Json, machineFee: r.machineFee, machineMinutes: (r.machineSeconds ?? 0) / 60 };
    if (r.unitPrice === null) {
      // vẫn còn công đoạn chưa có thời gian
      outcome.push({ quantity: l.quantity, unitPrice: null, status: "CHO_DO", sentUnitPrice: l.sentUnitPrice, measuredUnitPrice: null, diffPct: null });
      return { id: l.id, data: { ...base, unitPrice: null, totalPrice: null, priceStatus: "CHO_DO" } };
    }
    const s = settleAfterMeasure({ quantity: l.quantity, sentUnitPrice: sent ? (l.sentUnitPrice ?? l.unitPrice) : null, measuredUnitPrice: r.unitPrice, tolerancePct: tolerance });
    // còn công đoạn lấy thời gian từ bảng mức thì giá vẫn là tạm tính, trừ khi đã lệch quá dung sai
    const status: PriceStatus = s.status === "CHOT" && re.status === "TAM_TINH" ? "TAM_TINH" : s.status;
    outcome.push({ quantity: l.quantity, unitPrice: s.unitPrice, status, sentUnitPrice: s.sentUnitPrice, measuredUnitPrice: s.measuredUnitPrice, diffPct: s.diffPct });
    return { id: l.id, data: { ...base, unitPrice: s.unitPrice, totalPrice: s.totalPrice, priceStatus: status, sentUnitPrice: s.sentUnitPrice, measuredUnitPrice: s.measuredUnitPrice, diffPct: s.diffPct } };
  });
  const priceStatus = worstStatus(outcome.map((o) => o.status));
  const sizeClass = isSizeClass(q.sizeClass) ? q.sizeClass : null;
  const label = (input.description?.trim() || `${q.logo.brand.name} · ${q.material.code}`).slice(0, 300);
  const now = new Date();

  await db.$transaction(async (tx) => {
    for (const e of input.entries) {
      const quoted = processes.find((p) => p.process === e.process);
      await tx.machineTimeLog.create({
        data: {
          quoteId,
          description: label,
          technique: (q.material.technique ?? "").slice(0, 60),
          totalCutMm: e.process === "CUT" ? perimeterMm * e.pieces : 0,
          engraveAreaMm2: e.process === "ENGRAVE" ? areaMm2 * e.pieces : 0,
          sheets: 0,
          actualMinutes: e.totalSeconds / 60,
          createdById: user.id,
          logoId: q.logoId,
          process: e.process,
          logoWidthMm: q.logoWidthMm,
          logoHeightMm: q.logoHeightMm,
          sizeClass,
          complexity: q.complexity,
          quotedSecPerPiece: quoted?.secPerPiece ?? null,
          totalSeconds: e.totalSeconds,
          pieces: e.pieces,
          secPerPiece: measured[e.process] as number,
          source: input.source,
          measureRequestId: request?.id ?? null,
        },
      });
    }
    for (const u of lineUpdates) await tx.quoteLine.update({ where: { id: u.id }, data: u.data });
    await tx.quote.update({ where: { id: quoteId }, data: { processDetail: re.processes as unknown as Json, priceStatus } });
    // mọi công đoạn đã có số đo thì đóng hết yêu cầu đang mở của báo giá; chưa đủ thì chỉ đóng yêu cầu vừa xử lý
    const allMeasured = re.processes.every((p) => p.source === "MEASURED");
    const closing = { status: "DONE" as const, handledById: user.id, doneAt: now };
    if (allMeasured) await tx.measureRequest.updateMany({ where: { quoteId, status: "OPEN" }, data: closing });
    else if (request) await tx.measureRequest.update({ where: { id: request.id }, data: closing });
  });
  return { quoteId, priceStatus, lines: outcome };
}

/**
 * Ghi một số đo KHÔNG gắn báo giá (thợ đo các logo cũ để dựng bảng mức phức tạp, mục 5.2): chỉ dùng để hiệu chỉnh,
 * không đổi giá của báo giá nào.
 */
export async function addCalibrationSample(user: Actor, input: { description: string; process: Process; widthMm: number; heightMm: number; complexity: ComplexityLevel; totalSeconds: number; pieces: number; source: MeasureSource }): Promise<{ id: string } | { error: string }> {
  if (!isProcess(input.process) || !isComplexityLevel(input.complexity) || !isMeasureSource(input.source)) return { error: "Dữ liệu không hợp lệ." };
  let sec: number;
  let sizeClass: SizeClass;
  try {
    sec = secPerPieceFromMeasure(input.totalSeconds, input.pieces);
    sizeClass = sizeClassOf(input.widthMm, input.heightMm, (await getQuoteConfig()).config.sizeClassMaxMm);
  } catch (e) {
    if (e instanceof PricingError) return { error: e.message };
    throw e;
  }
  const r = await db.machineTimeLog.create({
    data: {
      description: input.description.trim().slice(0, 300),
      technique: "",
      totalCutMm: 0,
      engraveAreaMm2: 0,
      sheets: 0,
      actualMinutes: input.totalSeconds / 60,
      createdById: user.id,
      process: input.process,
      logoWidthMm: input.widthMm,
      logoHeightMm: input.heightMm,
      sizeClass,
      complexity: input.complexity,
      totalSeconds: input.totalSeconds,
      pieces: input.pieces,
      secPerPiece: sec,
      source: input.source,
    },
    select: { id: true },
  });
  return r;
}

/** Thông tin của một báo giá để điền sẵn form nhập thời gian thực tế. */
export async function quoteForTimeEntry(quoteId: string): Promise<{ label: string; processes: ProcessTime[]; widthMm: number; heightMm: number; complexity: ComplexityLevel | null } | { error: string }> {
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { priceStatus: true, processDetail: true, logoWidthMm: true, logoHeightMm: true, complexity: true, material: { select: { code: true } }, logo: { select: { brand: { select: { name: true } } } } } });
  if (!q) return { error: "Không tìm thấy báo giá." };
  if (q.priceStatus === null) return { error: "Báo giá này lập theo công thức cũ, không áp số đo được." };
  const processes = readProcessDetail(q.processDetail);
  if (processes.length === 0) return { error: "Vật liệu của báo giá này không có công đoạn máy nào." };
  return { label: `${q.logo.brand.name} · ${q.material.code}`, processes, widthMm: q.logoWidthMm, heightMm: q.logoHeightMm, complexity: isComplexityLevel(q.complexity) ? q.complexity : null };
}

export async function listMachineTimeLogs(opts?: { limit?: number }) {
  return db.machineTimeLog.findMany({ orderBy: { createdAt: "desc" }, take: Math.min(opts?.limit ?? 200, 1000) });
}

/** Xóa một số đo nhập nhầm. Giá của báo giá đã tính lại theo số đo đó KHÔNG tự đổi lại. */
export async function deleteMachineTimeLog(id: string): Promise<void> {
  await db.machineTimeLog.deleteMany({ where: { id } });
}

/* ---------- Hiệu chỉnh ---------- */

/** Báo cáo từng ô của bảng mức phức tạp: số lần đo, trung vị giây/cái thật và sai số của số đang dùng. */
export async function complexityCalibration(): Promise<{ cells: CellReport[]; samples: number }> {
  const [logs, tables] = await Promise.all([
    db.machineTimeLog.findMany({ where: { secPerPiece: { not: null }, process: { not: null }, sizeClass: { not: null }, complexity: { not: null } }, select: { process: true, sizeClass: true, complexity: true, secPerPiece: true }, take: 20_000, orderBy: { createdAt: "desc" } }),
    loadPricingTables(),
  ]);
  const samples = logs.flatMap((l) => (isProcess(l.process) && isSizeClass(l.sizeClass) && isComplexityLevel(l.complexity) && l.secPerPiece !== null ? [{ process: l.process, sizeClass: l.sizeClass, complexity: l.complexity, secPerPiece: l.secPerPiece }] : []));
  return { cells: complexityReport(samples, tables.table, complexityCells()), samples: samples.length };
}

export type CalibrationView = { technique: string; result: CalibrationResult; current: MachineProfileRow | null };

/** Hồi quy tốc độ cắt/khắc từ số đo (số liệu cũ, không ảnh hưởng giá; nền cho việc ước lượng giây/cái từ chu vi và diện tích). */
export async function calibrationFor(technique: string): Promise<CalibrationView> {
  const [logs, current] = await Promise.all([db.machineTimeLog.findMany({ where: { technique } }), getMachineProfile(technique)]);
  const result = calibrate(logs.map((l) => ({ totalCutMm: l.totalCutMm, engraveAreaMm2: l.engraveAreaMm2, sheets: l.sheets, actualMinutes: l.actualMinutes })));
  return { technique, result, current };
}

export type { QuoteComputation, QuoteLineFull };
