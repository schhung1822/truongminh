import { parsePlacement, type LogoPlacement } from "./placement";

/**
 * GẮN LOGO LÊN SẢN PHẨM, bản mở rộng (docs/DECISIONS.md D194): phần thuần (kiểu dữ liệu, bộ đọc, kiểm tra) dùng chung cho
 * máy chủ, trình duyệt và trợ lý Zalo. Phần tạo phiên ở lib/jobs/on-product.ts.
 *
 * NGUỒN HÌNH để gắn (trước D194 chỉ có ảnh logo đã tạo trong một phiên "logo theo mẫu"):
 *  - image: một ảnh AI đã tạo (logo theo mẫu, thiết kế, gắn lên sản phẩm...) của cùng thương hiệu, lấy ảnh gốc AI;
 *  - logo: chính logo gốc của khách (bản đã chuẩn hóa), AI in / thêu / khắc hình đó lên sản phẩm;
 *  - path: một ảnh bất kỳ đã nằm trong kho của thương hiệu: ảnh sale tải lên, hoặc ảnh cắt riêng một mẫu trong Yêu thích (D190).
 * SẢN PHẨM:
 *  - upload: ảnh sản phẩm tải lên; pin: mẫu trong kho Pinterest; image: một ảnh sản phẩm AI đã tạo ở lượt trước;
 *  - generate: chưa có ảnh, AI tự tạo ảnh sản phẩm theo mô tả rồi mới gắn (hai bước, tốn thêm một ảnh cho mỗi sản phẩm).
 * Mỗi sản phẩm có thể kèm vị trí gắn riêng (lib/design/placement.ts).
 */

export type OnProductSource =
  | { kind: "image"; imageId: string }
  /** MỘT Ô của ảnh cách điệu nhiều ô (D154): cắt riêng mẫu đó từ ảnh gốc AI rồi gắn như một tấm logo */
  | { kind: "panel"; imageId: string; panel: number }
  | { kind: "logo"; logoId: string }
  | { kind: "path"; path: string };

export type OnProductProduct =
  | { kind: "upload"; path: string; placement?: LogoPlacement }
  | { kind: "pin"; pinId: string; placement?: LogoPlacement }
  | { kind: "image"; imageId: string; placement?: LogoPlacement }
  | { kind: "generate"; description: string; placement?: LogoPlacement };

export const PRODUCT_DESCRIPTION_MAX = 300;
/** Số nguồn hình tối đa một lượt (mỗi nguồn x mỗi sản phẩm là một ảnh, tổng vẫn bị MAX_DESIGN_IMAGES chặn). */
export const ON_PRODUCT_MAX_SOURCES = 12;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Đọc danh sách nguồn hình từ dữ liệu trình duyệt / JSON đã lưu: bỏ mục sai dạng, bỏ trùng. */
export function parseSources(raw: unknown): OnProductSource[] {
  if (!Array.isArray(raw)) return [];
  const out: OnProductSource[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as { kind?: unknown; imageId?: unknown; panel?: unknown; logoId?: unknown; path?: unknown };
    let s: OnProductSource | null = null;
    const panel = Number(o.panel);
    if (o.kind === "image" && str(o.imageId, 191)) s = { kind: "image", imageId: str(o.imageId, 191) };
    else if (o.kind === "panel" && str(o.imageId, 191) && Number.isInteger(panel) && panel >= 0 && panel < 64) s = { kind: "panel", imageId: str(o.imageId, 191), panel };
    else if (o.kind === "logo" && str(o.logoId, 191)) s = { kind: "logo", logoId: str(o.logoId, 191) };
    else if (o.kind === "path" && str(o.path, 500)) s = { kind: "path", path: str(o.path, 500) };
    if (!s) continue;
    const key = JSON.stringify(s);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** Đọc danh sách sản phẩm: bỏ mục sai dạng, bỏ trùng (cùng ảnh nhưng khác vị trí thì vẫn là hai sản phẩm). */
export function parseProducts(raw: unknown): OnProductProduct[] {
  if (!Array.isArray(raw)) return [];
  const out: OnProductProduct[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as { kind?: unknown; path?: unknown; pinId?: unknown; imageId?: unknown; description?: unknown; placement?: unknown };
    const placement = parsePlacement(o.placement);
    const place: { placement?: LogoPlacement } = placement ? { placement } : {};
    let p: OnProductProduct | null = null;
    if (o.kind === "upload" && str(o.path, 500)) p = { kind: "upload", path: str(o.path, 500), ...place };
    else if (o.kind === "pin" && str(o.pinId, 191)) p = { kind: "pin", pinId: str(o.pinId, 191), ...place };
    else if (o.kind === "image" && str(o.imageId, 191)) p = { kind: "image", imageId: str(o.imageId, 191), ...place };
    else if (o.kind === "generate" && str(o.description, PRODUCT_DESCRIPTION_MAX)) {
      // ảnh chưa có nên không vẽ khung được: chỉ giữ vùng và cỡ
      const place = placement ? { ...(placement.zone ? { zone: placement.zone } : {}), ...(placement.size ? { size: placement.size } : {}) } : undefined;
      p = { kind: "generate", description: str(o.description, PRODUCT_DESCRIPTION_MAX), ...(place && (place.zone || place.size) ? { placement: place } : {}) };
    }
    if (!p) continue;
    const key = JSON.stringify(p);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

/** Số ảnh một lượt sẽ tạo: mỗi nguồn x mỗi sản phẩm, cộng một ảnh sản phẩm cho mỗi sản phẩm AI tự tạo. */
export function countOnProductImages(sourceCount: number, products: Pick<OnProductProduct, "kind">[]): { composites: number; generated: number; total: number } {
  const generated = products.filter((p) => p.kind === "generate").length;
  const composites = sourceCount * products.length;
  return { composites, generated, total: composites + generated };
}

/** Nhãn ngắn của một sản phẩm cho giao diện và câu xác nhận của bot. */
export function productLabel(p: OnProductProduct, index: number): string {
  if (p.kind === "generate") return `AI tạo: ${p.description}`;
  if (p.kind === "pin") return `Mẫu Pinterest ${index + 1}`;
  if (p.kind === "image") return `Ảnh sản phẩm AI đã tạo ${index + 1}`;
  return `Ảnh sản phẩm ${index + 1}`;
}
