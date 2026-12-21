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

/**
 * Kiểm tra thông số "gắn logo lên sản phẩm": mỗi nguồn hình x mỗi sản phẩm ra một ảnh; sản phẩm AI tự tạo (D194) tốn thêm
 * một ảnh mỗi sản phẩm (`generatedCount`, nằm trong productCount).
 */
export function validateOnProductRequest(input: { sourceCount: number; productCount: number; generatedCount?: number }): string | null {
  if (input.sourceCount < 1) return "Vui lòng chọn ít nhất một hình để gắn (ảnh logo đã tạo, logo gốc hoặc ảnh tải lên).";
  if (input.productCount < 1) return "Vui lòng tải lên ảnh sản phẩm, chọn mẫu sản phẩm trong kho Pinterest hoặc mô tả sản phẩm để AI tự tạo.";
  if (input.productCount > ON_PRODUCT_MAX_PRODUCTS) return `Một lượt gắn tối đa ${ON_PRODUCT_MAX_PRODUCTS} sản phẩm.`;
  const generated = Math.max(0, Math.min(input.generatedCount ?? 0, input.productCount));
  const total = input.sourceCount * input.productCount + generated;
  if (total > MAX_DESIGN_IMAGES) {
    return `Sẽ tạo ${total} ảnh${generated ? ` (gồm ${generated} ảnh sản phẩm AI tự tạo)` : ""}, vượt giới hạn ${MAX_DESIGN_IMAGES} ảnh mỗi lượt. Hãy chọn ít hình hoặc ít sản phẩm hơn.`;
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

/** Khoảng hở giữa hai tấm khi ước lượng khung ảnh gộp, tính theo cạnh của một tấm vuông cùng diện tích. */
const GROUP_GAP = 0.25;
/** Khung dọc 9:16 không dùng cho ảnh gộp: vào khung chat Zalo thì ảnh quá hẹp, tấm nào cũng nhỏ. */
const GROUP_ASPECTS = ASPECT_RATIOS.filter((r) => r !== "9:16");

/**
 * Khung ảnh khi vẽ NHIỀU tấm logo chung một ảnh (D192, "mẫu mới" gửi nhóm Zalo). Model ảnh tự xếp bố cục, nhưng khung phải do ta
 * chọn trước khi gửi: coi mỗi tấm có cùng diện tích và có dáng của logo nó mang, thử mọi cách chia các tấm thành hàng (tấm dài xếp
 * trước), với mỗi cách thử mọi khung, rồi lấy khung mà các tấm chiếm nhiều diện tích nhất. Ba dòng chữ ngang ra khung vuông (xếp
 * chồng), ba biểu tượng vuông ra khung ngang, một dòng chữ với hai biểu tượng ra 4:3. Một logo thì dùng pieceAspect.
 */
export function groupAspect(logos: { width: number; height: number }[]): AspectRatio {
  if (logos.length === 0) return "1:1";
  if (logos.length === 1) return pieceAspect(logos[0].width, logos[0].height);
  const boxes = logos
    .map((l) => (l.width > 0 && l.height > 0 ? Math.min(4, Math.max(0.5, l.width / l.height)) : 1))
    .sort((a, b) => b - a)
    .map((a) => ({ w: Math.sqrt(a), h: 1 / Math.sqrt(a) }));
  const n = boxes.length;
  let best: AspectRatio = "1:1";
  let bestFill = 0;
  // mỗi bit của `cuts` = có xuống hàng sau tấm thứ i hay không
  for (let cuts = 0; cuts < 1 << (n - 1); cuts++) {
    let width = 0;
    let height = 0;
    let rowW = 0;
    let rowH = 0;
    let rows = 0;
    for (let i = 0; i < n; i++) {
      rowW += boxes[i].w + (rowW > 0 ? GROUP_GAP : 0);
      rowH = Math.max(rowH, boxes[i].h);
      if (i === n - 1 || cuts & (1 << i)) {
        width = Math.max(width, rowW);
        height += rowH;
        rows++;
        rowW = 0;
        rowH = 0;
      }
    }
    height += GROUP_GAP * (rows - 1);
    for (const r of GROUP_ASPECTS) {
      const [rw, rh] = r.split(":").map(Number);
      const c = rw / rh;
      // khung nhỏ nhất có tỉ lệ c chứa trọn cách xếp này
      const area = width / height > c ? (width * width) / c : height * height * c;
      const fill = n / area;
      if (fill > bestFill + 1e-9) {
        bestFill = fill;
        best = r;
      }
    }
  }
  return best;
}
