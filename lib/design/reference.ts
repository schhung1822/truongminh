import { ASPECT_RATIOS, type AspectRatio } from "@/lib/image-options";
import { MAX_DESIGN_IMAGES, MAX_DESIGN_MATERIALS, MAX_VARIANTS, MIN_VARIANTS } from "./assign";

/**
 * Thông số của hai việc thêm ở D146, phép tính thuần dùng chung cho máy chủ và trình duyệt:
 * - LÀM LOGO THEO MẪU THAM CHIẾU: một ảnh mẫu + một hay nhiều logo + (không bắt buộc) vài chất liệu của xưởng;
 * - GẮN LOGO LÊN SẢN PHẨM: các ảnh logo vừa tạo x các ảnh sản phẩm (tải lên hoặc lấy từ kho mẫu Pinterest).
 */

/** Số logo tối đa làm trong một lượt (mỗi logo ra một phiên riêng, cùng một thương hiệu). */
export const REF_LOGO_MAX_LOGOS = 6;
export const REF_LOGO_DEFAULT_VARIANTS = 1;

/** Màu của logo thành phẩm lấy theo đâu khi KHÔNG chọn chất liệu của xưởng (có chất liệu thì màu theo chất liệu). */
export const REF_COLOR_SOURCES = ["sample", "logo"] as const;
export type RefColorSource = (typeof REF_COLOR_SOURCES)[number];
export const isRefColorSource = (v: unknown): v is RefColorSource => (REF_COLOR_SOURCES as readonly unknown[]).includes(v);

/** Số ảnh của MỘT logo: không chọn chất liệu thì vẫn ra một dòng "chất liệu theo mẫu". */
export function refLogoImagesPerLogo(materialCount: number, variants: number): number {
  return Math.max(1, materialCount) * variants;
}

/** Kiểm tra thông số "làm logo theo mẫu tham chiếu". Trả về lỗi tiếng Việt hoặc null. */
export function validateRefLogoRequest(input: { logoCount: number; materialCount: number; variants: number }): string | null {
  if (input.logoCount < 1) return "Vui lòng chọn ít nhất một logo cần làm.";
  if (input.logoCount > REF_LOGO_MAX_LOGOS) return `Một lượt làm tối đa ${REF_LOGO_MAX_LOGOS} logo.`;
  if (input.materialCount > MAX_DESIGN_MATERIALS) return `Một lượt chọn tối đa ${MAX_DESIGN_MATERIALS} chất liệu.`;
  if (!Number.isInteger(input.variants) || input.variants < MIN_VARIANTS || input.variants > MAX_VARIANTS) {
    return `Số phương án phải từ ${MIN_VARIANTS} đến ${MAX_VARIANTS}.`;
  }
  const total = input.logoCount * refLogoImagesPerLogo(input.materialCount, input.variants);
  if (total > MAX_DESIGN_IMAGES) {
    return `Sẽ tạo ${total} ảnh, vượt giới hạn ${MAX_DESIGN_IMAGES} ảnh mỗi lượt. Hãy chọn ít logo, ít chất liệu hoặc ít phương án hơn.`;
  }
  return null;
}

/** Số ảnh sản phẩm tối đa cho một lượt gắn logo (ảnh tải lên và mẫu Pinterest cộng lại). */
export const ON_PRODUCT_MAX_PRODUCTS = 8;

/** Kiểm tra thông số "gắn logo lên sản phẩm": mỗi logo đã tạo x mỗi sản phẩm ra một ảnh. */
export function validateOnProductRequest(input: { sourceCount: number; productCount: number }): string | null {
  if (input.sourceCount < 1) return "Vui lòng chọn ít nhất một ảnh logo đã tạo.";
  if (input.productCount < 1) return "Vui lòng tải lên ảnh sản phẩm hoặc chọn mẫu sản phẩm trong kho Pinterest.";
  if (input.productCount > ON_PRODUCT_MAX_PRODUCTS) return `Một lượt gắn tối đa ${ON_PRODUCT_MAX_PRODUCTS} sản phẩm.`;
  const total = input.sourceCount * input.productCount;
  if (total > MAX_DESIGN_IMAGES) {
    return `Sẽ tạo ${total} ảnh, vượt giới hạn ${MAX_DESIGN_IMAGES} ảnh mỗi lượt. Hãy chọn ít logo hoặc ít sản phẩm hơn.`;
  }
  return null;
}

/**
 * Khung ảnh của logo thành phẩm chụp riêng, chọn theo hình dáng logo để tấm logo chiếm phần lớn khung: logo chữ ngang thì
 * khung ngang, logo cao thì khung dọc, còn lại khung vuông. Logo gần vuông (0,8 đến 1,25) giữ khung vuông.
 */
export function pieceAspect(logoWidth: number, logoHeight: number): AspectRatio {
  if (!(logoWidth > 0) || !(logoHeight > 0)) return "1:1";
  const r = logoWidth / logoHeight;
  const pick = r >= 2.2 ? "16:9" : r >= 1.25 ? "4:3" : r <= 0.8 ? "3:4" : "1:1";
  return (ASPECT_RATIOS as readonly string[]).includes(pick) ? pick : "1:1";
}
