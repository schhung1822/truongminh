import { isRefColorSource, type RefColorSource } from "@/lib/design/reference";
import { STYLIZE_LABEL } from "@/lib/design/stylize";

/**
 * Hai kiểu phiên thêm ở D146, đều là phiên DESIGN và ghi dấu ở cột consult_sessions.aiAnalysis (cùng cách với phiên thiết kế
 * theo chất liệu chỉ định `{ direct: true }` của D129, nên không phải đổi cấu trúc CSDL):
 * - `{ refLogo: { samplePath, colorFrom, batch } }`: LÀM LOGO THEO MẪU THAM CHIẾU, phiên không có phiên cha. `batch` là các
 *   phiên cùng lượt (một lượt nhiều logo thì mỗi logo một phiên), gồm cả phiên này. Có thêm `logoIds` khi là phiên ẢNH GỘP
 *   (D192, "mẫu mới" gửi nhóm Zalo): nhiều logo của một khách vẽ chung một ảnh, phiên gắn với logo đầu tiên.
 * - `{ onProduct: { productPaths, pinIds } }`: GẮN LOGO LÊN SẢN PHẨM, phiên con của một phiên "logo theo mẫu".
 * File này chỉ có kiểu và phép đọc thuần, dùng được ở máy chủ lẫn trình duyệt.
 */
export type RefLogoMode = { kind: "refLogo"; samplePath: string; colorFrom: RefColorSource; batch: string[]; logoIds: string[]; /** ảnh ghép nhiều kiểu (D193): số mẫu đã chọn */ styles?: number };
/**
 * GẮN LOGO LÊN SẢN PHẨM. Từ D194 phiên không bắt buộc có phiên cha; có thêm `productImageIds` (ảnh sản phẩm AI đã tạo ở lượt
 * trước được dùng lại) và `generated` (mô tả các sản phẩm AI tự tạo trong chính lượt này).
 */
export type OnProductMode = { kind: "onProduct"; productPaths: string[]; pinIds: string[]; productImageIds: string[]; generated: string[] };
/** CÁCH ĐIỆU LOGO TRÊN CHẤT LIỆU (D154): `{ stylize: { count } }`, phiên con của một phiên catalog hoặc đi thẳng từ logo (kèm `direct: true`). */
export type StylizeMode = { kind: "stylize"; count: number; /** chỉ đổi phần cắt khắc bên trong logo (D219) */ inside?: boolean; /** đặt logo trên tấm, nhãn, khung (D222) */ plate?: boolean };
export type SessionMode = RefLogoMode | OnProductMode | StylizeMode;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);

/** Đọc cột aiAnalysis (JSON bất kỳ). Không phải hai kiểu phiên trên, hoặc dữ liệu lạ, thì null. */
export function readSessionMode(raw: unknown): SessionMode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as { refLogo?: unknown; onProduct?: unknown; stylize?: unknown };
  if (o.refLogo && typeof o.refLogo === "object") {
    const r = o.refLogo as { samplePath?: unknown; colorFrom?: unknown; batch?: unknown; logoIds?: unknown; styles?: unknown };
    if (typeof r.samplePath !== "string" || !r.samplePath) return null;
    return { kind: "refLogo", samplePath: r.samplePath, colorFrom: isRefColorSource(r.colorFrom) ? r.colorFrom : "sample", batch: strings(r.batch), logoIds: strings(r.logoIds), ...(typeof r.styles === "number" && r.styles > 1 ? { styles: r.styles } : {}) };
  }
  if (o.onProduct && typeof o.onProduct === "object") {
    const p = o.onProduct as { productPaths?: unknown; pinIds?: unknown; productImageIds?: unknown; generated?: unknown };
    return { kind: "onProduct", productPaths: strings(p.productPaths), pinIds: strings(p.pinIds), productImageIds: strings(p.productImageIds), generated: strings(p.generated) };
  }
  if (o.stylize && typeof o.stylize === "object") {
    const s = o.stylize as { count?: unknown; inside?: unknown; plate?: unknown };
    const n = Number(s.count);
    return { kind: "stylize", count: Number.isFinite(n) && n > 0 ? Math.round(n) : 0, ...(s.inside === true ? { inside: true } : s.plate === true ? { plate: true } : {}) };
  }
  return null;
}

export const REF_LOGO_LABEL = "Logo theo mẫu tham chiếu";
export const ON_PRODUCT_LABEL = "Gắn logo lên sản phẩm";

/** Tên gọi của kiểu phiên, hoặc null nếu không phải hai kiểu trên. */
export function sessionModeLabel(raw: unknown): string | null {
  const mode = readSessionMode(raw);
  return mode ? (mode.kind === "refLogo" ? REF_LOGO_LABEL : mode.kind === "onProduct" ? ON_PRODUCT_LABEL : STYLIZE_LABEL) : null;
}
