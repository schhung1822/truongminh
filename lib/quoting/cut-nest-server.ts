import sharp from "sharp";
import { buildCutline, contentBox, cutlineGridSize, CutlineError, CUTLINE_ALGO_VERSION } from "@/lib/nesting/cut/cutline";
import type { QuoteCutline } from "@/lib/nesting/cut/quote-nest";
import { getStorage } from "@/lib/storage";
import { CUT_MAX_LOGO_MM, CUT_OFFSET_MM, type CutEngineState } from "./cut-nest";

/**
 * Đường cắt thật của logo cho báo giá, phía máy chủ: đọc ảnh logo, tách nền, dựng đường cắt, nhớ kết quả.
 * Xếp hàng lối (lib/nesting/cut/quote-nest.ts) rất nhẹ nên chạy ngay trong mỗi lần báo giá; chỉ phần đọc ảnh là chậm.
 * Đường cắt thật dùng để vẽ bố cục và lấy khung bao chính xác; chưa có thì báo giá vẫn ra ngay bằng khung chữ nhật quanh logo.
 *
 *   mode "cached": chỉ lấy đường cắt đã có trong bộ nhớ, thiếu thì trả "pending" (máy khách gọi lại với "run").
 *   mode "run":    dựng đường cắt còn thiếu (đọc ảnh, vài trăm mili giây tới vài giây).
 * Bộ nhớ đệm nằm trong tiến trình (mất khi khởi động lại); báo giá đã lưu giữ sẵn bố cục của nó nên không phụ thuộc đệm này.
 * Đặt QUOTE_CUT_NEST=off để tắt xếp hàng lối (quay về lưới chữ nhật như trước).
 */

const CACHE_MAX = 80;

export type CutNestMode = "cached" | "run";
export type LoadCutlineArgs = {
  logoId: string;
  normalizedPath: string;
  /** kích thước khung bao nội dung logo (mm), đúng như trong báo giá */
  widthMm: number;
  heightMm: number;
  mode: CutNestMode;
};
export type LoadCutlineResult = { cutline: QuoteCutline | null; state: CutEngineState; message?: string };

type CutlineSlot = { ok: true; value: QuoteCutline } | { ok: false; message: string };

type Cache = { cutlines: Map<string, CutlineSlot>; inflight: Map<string, Promise<unknown>> };
const g = globalThis as typeof globalThis & { __truongminhCutline?: Cache };
const cache: Cache = (g.__truongminhCutline ??= { cutlines: new Map(), inflight: new Map() });

function remember<T>(m: Map<string, T>, key: string, value: T): void {
  m.delete(key);
  m.set(key, value);
  while (m.size > CACHE_MAX) m.delete(m.keys().next().value as string);
}
function recall<T>(m: Map<string, T>, key: string): T | undefined {
  const v = m.get(key);
  if (v !== undefined) {
    m.delete(key); // dùng gần đây thì đưa xuống cuối
    m.set(key, v);
  }
  return v;
}
/** Hai người hỏi cùng một việc thì chỉ làm một lần. */
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  const running = cache.inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const p = make().finally(() => cache.inflight.delete(key));
  cache.inflight.set(key, p);
  return p;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const cutlineKey = (a: LoadCutlineArgs): string => `cl|${a.logoId}|${a.normalizedPath}|${r1(a.widthMm)}x${r1(a.heightMm)}|a${CUTLINE_ALGO_VERSION}|o${CUT_OFFSET_MM}`;

/** Dựng đường cắt của logo: cắt ảnh sát khung bao nội dung, thu về cỡ vừa đủ cho kích thước thật, rồi dò viền. */
async function buildQuoteCutline(a: LoadCutlineArgs): Promise<QuoteCutline> {
  const png = await getStorage().get(a.normalizedPath);
  const meta = await sharp(png).metadata();
  if (!meta.width || !meta.height) throw new CutlineError("Không đọc được ảnh logo.");
  const probe = await sharp(png).resize(800, 800, { fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = contentBox(probe.data, probe.info.width, probe.info.height);
  if (!box) throw new CutlineError("Không tách được hình khỏi nền.");
  const sx = meta.width / probe.info.width;
  const sy = meta.height / probe.info.height;
  const left = Math.max(0, Math.floor(box.x0 * sx));
  const top = Math.max(0, Math.floor(box.y0 * sy));
  const right = Math.min(meta.width, Math.ceil(box.x1 * sx));
  const bottom = Math.min(meta.height, Math.ceil(box.y1 * sy));
  if (right - left < 2 || bottom - top < 2) throw new CutlineError("Logo quá nhỏ để dựng đường cắt.");
  const { iw, ih } = cutlineGridSize(a.widthMm, a.heightMm);
  const { data, info } = await sharp(png)
    .extract({ left, top, width: right - left, height: bottom - top })
    .resize(iw, ih, { fit: "fill" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const cl = buildCutline(data, info.width, info.height, { widthMm: a.widthMm, heightMm: a.heightMm, offsetMm: CUT_OFFSET_MM });
  return {
    rings: cl.rings,
    widthMm: a.widthMm,
    heightMm: a.heightMm,
    areaMm2: cl.areaMm2,
    perimeterMm: cl.perimeterMm,
    offsetMm: CUT_OFFSET_MM,
    crop: [left / meta.width, top / meta.height, right / meta.width, bottom / meta.height],
  };
}

async function ensureCutline(a: LoadCutlineArgs, key: string): Promise<CutlineSlot> {
  const hit = recall(cache.cutlines, key);
  if (hit) return hit;
  return once(key, async () => {
    let slot: CutlineSlot;
    try {
      slot = { ok: true, value: await buildQuoteCutline(a) };
    } catch (e) {
      if (!(e instanceof CutlineError)) throw e; // lỗi bất ngờ (đọc kho ảnh...): không nhớ, lần sau thử lại
      slot = { ok: false, message: e.message };
    }
    remember(cache.cutlines, key, slot);
    return slot;
  });
}

/** Xếp hàng lối bật hay tắt (QUOTE_CUT_NEST=off tắt: báo giá quay về lưới chữ nhật). */
export function cutNestEnabled(): boolean {
  return process.env.QUOTE_CUT_NEST !== "off";
}

/** Lấy (hoặc dựng) đường cắt thật của logo. Không bao giờ ném lỗi: lỗi trả về state "failed" kèm lời giải thích. */
export async function loadCutline(a: LoadCutlineArgs): Promise<LoadCutlineResult> {
  if (!cutNestEnabled()) return { cutline: null, state: "off" };
  if (Math.max(a.widthMm, a.heightMm) > CUT_MAX_LOGO_MM) return { cutline: null, state: "none" };
  const key = cutlineKey(a);
  try {
    let slot = recall(cache.cutlines, key);
    if (!slot) {
      if (a.mode === "cached") return { cutline: null, state: "pending" };
      slot = await ensureCutline(a, key);
    }
    if (!slot.ok) return { cutline: null, state: "failed", message: slot.message };
    return { cutline: slot.value, state: "done" };
  } catch (e) {
    console.error("[cut-nest] không dựng được đường cắt của logo:", e);
    // chỉ chuyển lời của các lỗi đã biết (tiếng Việt) ra màn hình; lỗi lạ chỉ ghi nhật ký
    return { cutline: null, state: "failed", message: e instanceof CutlineError ? e.message : "Lỗi không rõ." };
  }
}
