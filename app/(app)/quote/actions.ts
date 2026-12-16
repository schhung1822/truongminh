"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import type { CutNestMode } from "@/lib/quoting/cut-nest-server";
import {
  acknowledgeRequote,
  compareMaterials,
  deleteDraftQuote,
  listQuotes,
  probeLogo,
  quoteForTimeEntry,
  quoteForUser,
  requestMeasure,
  saveQuote,
  setManualPrice,
  setQuoteStatus,
  submitMeasurement,
  type Actor,
  type MeasureOutcome,
  type QuoteRequest,
  type QuoteResponse,
} from "@/lib/quoting/store";
import { COMPLEXITY_LEVELS, MEASURE_SOURCES, type ComplexityLevel, type PriceStatus, type ProcessTime, type StockForm } from "@/lib/quoting/types";
import type { AdminQuoteView, SaleQuoteView } from "@/lib/quoting/view";
import { measureRowsToEntries, type MeasureRowRaw } from "../admin/quoting/time-form";
import { parseGrouped } from "../admin/quoting/parse";
import { unionQuantities } from "./format";

/**
 * Các Server Action của công cụ báo giá. Mọi action đều gọi requireUser() ở máy chủ và chỉ đi qua lớp
 * lib/quoting/store.ts (store tự kiểm tra quyền trên từng báo giá và trả đúng góc nhìn theo vai).
 * Ở đây KHÔNG tự truy vấn bảng giá hay cấu hình, và không tự tính giá.
 */

const MAX_MM = 100_000;
const GENERIC_ERROR = "Chưa xử lý được do lỗi hệ thống. Vui lòng thử lại, nếu vẫn lỗi hãy báo quản trị viên.";
const BAD_INPUT = "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại kích thước, mức phức tạp và số lượng.";

const idSchema = z.string().trim().min(1).max(60);
const requestSchema = z.object({
  logoId: idSchema,
  materialId: idSchema,
  widthMm: z.number().positive().max(MAX_MM),
  heightMm: z.number().positive().max(MAX_MM).nullish(),
  complexity: z.enum(COMPLEXITY_LEVELS),
  quantities: z.array(z.number().int().min(1).max(10_000_000)).max(12).optional(),
  /** sale tự chọn khổ + hướng cho vật liệu cuộn; bỏ trống = tự chọn rẻ nhất */
  rollChoice: z.object({ widthMm: z.number().positive().max(MAX_MM), rotated: z.boolean(), cut: z.boolean().optional() }).nullish(),
});

const calcSchema = requestSchema.extend({
  /** true = tính cả các mốc chuẩn của xưởng cùng với các số lượng tùy chọn */
  includeStandard: z.boolean().optional(),
});

const compareSchema = requestSchema.omit({ materialId: true, rollChoice: true }).extend({
  materialIds: z.array(idSchema).min(1).max(4),
});

const saveSchema = requestSchema.extend({
  sessionId: idSchema.nullish(),
  note: z.string().max(2000).nullish(),
});

const statusSchema = z.enum(["DRAFT", "SENT", "WON"]);

function actorOf(user: { id: string; role: Actor["role"] }): Actor {
  return { id: user.id, role: user.role };
}

function toRequest(p: z.infer<typeof requestSchema>): QuoteRequest {
  return {
    logoId: p.logoId,
    materialId: p.materialId,
    widthMm: p.widthMm,
    heightMm: p.heightMm ?? null,
    complexity: p.complexity,
    quantities: p.quantities && p.quantities.length > 0 ? p.quantities : undefined,
    rollChoice: p.rollChoice ? { widthMm: p.rollChoice.widthMm, rotated: p.rollChoice.rotated, ...(p.rollChoice.cut ? { cut: true } : {}) } : null,
  };
}

function fail(e: unknown): { error: string } {
  console.error("quote action lỗi:", e);
  return { error: GENERIC_ERROR };
}

function refreshQuotes() {
  revalidatePath("/quote", "layout");
  revalidatePath("/admin/quoting", "layout");
}

/* ---------- Tính giá ---------- */

export type CalculateResult = { error: string } | { data: QuoteResponse; quantities: number[] | null };

export async function calculateQuoteAction(input: unknown): Promise<CalculateResult> {
  return calculate(input, "cached");
}

/**
 * Tính lại báo giá với đường cắt thật của logo (đọc ảnh, chậm vài giây, mỗi lần một việc). Máy khách gọi sau khi
 * calculateQuoteAction trả engine.state = "pending"; kết quả thay cho bản tính bằng khung chữ nhật quanh logo và được nhớ cho các lần sau.
 */
export async function refineQuoteAction(input: unknown): Promise<CalculateResult> {
  return calculate(input, "run");
}

async function calculate(input: unknown, cut: CutNestMode): Promise<CalculateResult> {
  const user = await requireUser();
  const parsed = calcSchema.safeParse(input);
  if (!parsed.success) return { error: BAD_INPUT };
  const actor = actorOf(user);
  try {
    const req = toRequest(parsed.data);
    let quantities = req.quantities ?? null;

    // "Thêm số lượng khác": lấy các mốc chuẩn từ chính kết quả của máy chủ rồi gộp với số lượng tùy chọn
    if (quantities && parsed.data.includeStandard) {
      const base = await quoteForUser(actor, { ...req, quantities: undefined }, { suggest: false });
      if ("error" in base) return base;
      if (base.view.ok) {
        quantities = unionQuantities([base.view.lines.map((l) => l.quantity), quantities]);
        if (quantities.length > 12) return { error: "Tổng số mốc số lượng tối đa là 12. Hãy bớt số lượng tùy chọn." };
      }
    }

    const res = await quoteForUser(actor, { ...req, quantities: quantities ?? undefined }, { cut });
    if ("error" in res) return res;
    return { data: res, quantities };
  } catch (e) {
    return fail(e);
  }
}

/** Lấy tỉ lệ khung bao thật và cảnh báo của logo trước khi sale tính giá (không trả con số giá nào). */
export type ProbeResult = { error: string } | { ratio: number; warnings: string[]; fallbackRect: boolean; backgroundRemoved: boolean };

export async function probeLogoAction(logoId: string): Promise<ProbeResult> {
  await requireUser();
  const parsed = idSchema.safeParse(logoId);
  if (!parsed.success) return { error: BAD_INPUT };
  try {
    return await probeLogo(parsed.data);
  } catch (e) {
    return fail(e);
  }
}

/* ---------- So sánh chất liệu ---------- */

export type CompareItem = { materialId: string; materialLabel: string; view: SaleQuoteView | AdminQuoteView };
export type CompareResult = { error: string } | { items: CompareItem[] };

export async function compareMaterialsAction(input: unknown): Promise<CompareResult> {
  const user = await requireUser();
  const parsed = compareSchema.safeParse(input);
  if (!parsed.success) return { error: BAD_INPUT };
  try {
    const { materialIds, ...rest } = parsed.data;
    const res = await compareMaterials(actorOf(user), {
      logoId: rest.logoId,
      widthMm: rest.widthMm,
      heightMm: rest.heightMm ?? null,
      complexity: rest.complexity,
      quantities: rest.quantities && rest.quantities.length > 0 ? rest.quantities : undefined,
      materialIds,
    });
    if ("error" in res) return res;
    return { items: res };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Lưu và quản lý ---------- */

export type SaveResult = { error: string } | { id: string; measureRequested: boolean };

export async function saveQuoteAction(input: unknown): Promise<SaveResult> {
  const user = await requireUser();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: BAD_INPUT };
  try {
    let sessionId: string | null = parsed.data.sessionId ?? null;
    if (sessionId) {
      const s = await db.consultSession.findUnique({ where: { id: sessionId }, select: { id: true } });
      if (!s) return { error: "Không tìm thấy phiên tư vấn để gắn báo giá." };
      sessionId = s.id;
    }
    const res = await saveQuote(actorOf(user), { ...toRequest(parsed.data), sessionId, note: parsed.data.note ?? null });
    if (!("error" in res)) refreshQuotes();
    return res;
  } catch (e) {
    return fail(e);
  }
}

export type QuoteListItem = {
  id: string;
  status: "DRAFT" | "SENT" | "WON";
  priceStatus: PriceStatus | null;
  form: StockForm;
  materialLabel: string;
  logoWidthMm: number;
  perSheet: number;
  firstUnitPrice: number | null;
  createdByName: string;
  createdAtText: string;
};

export async function listLogoQuotesAction(logoId: string): Promise<{ error: string } | { items: QuoteListItem[] }> {
  await requireUser();
  const parsed = idSchema.safeParse(logoId);
  if (!parsed.success) return { items: [] };
  try {
    const rows = await listQuotes({ logoId: parsed.data, limit: 20 });
    const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
    return {
      items: rows.map((r) => ({
        id: r.id,
        status: r.status,
        priceStatus: r.priceStatus,
        form: r.form,
        materialLabel: r.materialLabel,
        logoWidthMm: r.logoWidthMm,
        perSheet: r.perSheet,
        firstUnitPrice: r.firstUnitPrice,
        createdByName: r.createdByName,
        createdAtText: fmt.format(r.createdAt),
      })),
    };
  } catch (e) {
    return fail(e);
  }
}

export async function setQuoteStatusAction(id: string, status: string): Promise<{ ok: true } | { error: string }> {
  const user = await requireUser();
  const parsedId = idSchema.safeParse(id);
  const parsedStatus = statusSchema.safeParse(status);
  if (!parsedId.success || !parsedStatus.success) return { error: BAD_INPUT };
  try {
    const r = await setQuoteStatus(actorOf(user), parsedId.data, parsedStatus.data);
    if ("ok" in r) refreshQuotes();
    return r;
  } catch (e) {
    return fail(e);
  }
}

export async function deleteQuoteAction(id: string): Promise<{ ok: true } | { error: string }> {
  const user = await requireUser();
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { error: BAD_INPUT };
  try {
    const r = await deleteDraftQuote(actorOf(user), parsedId.data);
    if ("ok" in r) refreshQuotes();
    return r;
  } catch (e) {
    return fail(e);
  }
}

/** Sale đã báo lại giá mới cho khách: các mốc "cần báo lại" thành chốt. */
export async function acknowledgeRequoteAction(id: string): Promise<{ ok: true } | { error: string }> {
  const user = await requireUser();
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { error: BAD_INPUT };
  try {
    const r = await acknowledgeRequote(actorOf(user), parsedId.data);
    if ("ok" in r) refreshQuotes();
    return r;
  } catch (e) {
    return fail(e);
  }
}

/** Ghi giá sale tính tay theo cách cũ cho một mốc (để so khi chạy song song). Ô trống = xóa. */
export async function setManualPriceAction(id: string, quantity: number, priceText: string): Promise<{ ok: true } | { error: string }> {
  const user = await requireUser();
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success || !Number.isInteger(quantity) || quantity < 1) return { error: BAD_INPUT };
  const price = parseGrouped(typeof priceText === "string" ? priceText : "");
  if (price === "invalid") return { error: "Giá tính tay không phải số hợp lệ." };
  try {
    const r = await setManualPrice(actorOf(user), parsedId.data, quantity, price);
    if ("ok" in r) refreshQuotes();
    return r;
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Yêu cầu đo và nhập số đo ---------- */

export async function requestMeasureAction(quoteId: string): Promise<{ ok: true; created: boolean } | { error: string }> {
  const user = await requireUser();
  const parsedId = idSchema.safeParse(quoteId);
  if (!parsedId.success) return { error: BAD_INPUT };
  try {
    const r = await requestMeasure(actorOf(user), parsedId.data);
    if ("ok" in r) refreshQuotes();
    return r;
  } catch (e) {
    return fail(e);
  }
}

const measureSchema = z.object({
  requestId: idSchema.nullish(),
  quoteId: idSchema.nullish(),
  source: z.enum(MEASURE_SOURCES),
  rows: z.array(z.object({ process: z.string().max(20), totalSeconds: z.string().max(30), pieces: z.string().max(30) })).min(1).max(4),
});

export type MeasureInput = { requestId?: string | null; quoteId?: string | null; source: string; rows: MeasureRowRaw[] };

/**
 * Nhập số đo thời gian máy cho một báo giá (từ Hàng chờ đo hoặc trang Thời gian máy thực tế). Ai đăng nhập và vào được mục
 * Báo giá đều nhập được: xưởng chưa có vai riêng cho thợ. Máy chủ tự tính giây/cái và tính lại giá của báo giá.
 */
export async function submitMeasurementAction(input: MeasureInput): Promise<{ outcome: MeasureOutcome } | { error: string }> {
  const user = await requireUser();
  const parsed = measureSchema.safeParse(input);
  if (!parsed.success) return { error: "Số đo chưa hợp lệ. Kiểm tra lại tổng giây và số cái." };
  if (!parsed.data.requestId && !parsed.data.quoteId) return { error: "Thiếu mã báo giá." };
  const rows = measureRowsToEntries(parsed.data.rows);
  if ("error" in rows) return rows;
  try {
    const r = await submitMeasurement(actorOf(user), { requestId: parsed.data.requestId ?? null, quoteId: parsed.data.quoteId ?? null, source: parsed.data.source, entries: rows.entries });
    if ("error" in r) return r;
    refreshQuotes();
    return { outcome: r };
  } catch (e) {
    return fail(e);
  }
}

export type QuoteTimeInfo = { quoteId: string; label: string; processes: ProcessTime[]; widthMm: number; heightMm: number; complexity: ComplexityLevel | null };

/** Thông tin của một báo giá để điền form nhập thời gian thực tế (không có con số giá nào). */
export async function quoteTimeInfoAction(quoteId: string): Promise<{ info: QuoteTimeInfo } | { error: string }> {
  await requireUser();
  const parsedId = idSchema.safeParse(quoteId);
  if (!parsedId.success) return { error: "Vui lòng nhập mã báo giá." };
  try {
    const r = await quoteForTimeEntry(parsedId.data);
    if ("error" in r) return r;
    return { info: { quoteId: parsedId.data, ...r } };
  } catch (e) {
    return fail(e);
  }
}
