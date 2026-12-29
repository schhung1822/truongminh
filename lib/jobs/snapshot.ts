import type { Approach } from "@/lib/design/stylize-approaches";
import type { OnProductSource } from "@/lib/design/on-product";
import { cleanWish, type LogoSize, type SizeSkipped } from "@/lib/design/logo-size";
import type { LogoPlacement } from "@/lib/design/placement";
import type { LabelPos, LabelStyle } from "@/lib/imaging/label-pos";
import type { VariantLetter } from "@/lib/materials/variants";

/** Bản chụp bố cục lưu cùng mỗi ảnh (cột "layoutSnapshot"), để sau này sửa trang mẫu không làm sai ảnh cũ. */
export type LayoutSnapshot = {
  cols: number;
  rows: number;
  /** tên trang mẫu (ảnh catalog) hoặc tên chất liệu (ảnh thiết kế) */
  title: string;
  /** số thứ tự ảnh trong phiên (1, 2, 3...), in ở đầu ảnh dạng "Ảnh 1"; giữ nguyên khi tạo lại */
  imageNumber?: number;
  /**
   * Số của Ô ĐẦU TIÊN trong ảnh catalog này (D155): các mẫu của một phiên được đánh số LIÊN TỤC qua mọi ảnh (ảnh 1 là 1-8,
   * ảnh 2 là 9-16...), để người xem chỉ cần nhớ "mẫu 14". Ô thứ i (tính từ 0) mang số firstNumber + i. Không có trường
   * này = ảnh tạo trước D155, đánh số riêng từng ảnh từ 1 (dùng hàm cellNumber để đọc).
   */
  firstNumber?: number;
  /**
   * Phiên bản khung (đầu trang, chân trang) của ảnh hoàn thiện ĐANG LƯU, ghi mỗi lần vẽ (D156). Không có = khung cũ, đầu
   * trang trắng cao hơn. Giao diện dùng headerRatioOf (lib/imaging/geometry.ts) để đặt vùng bấm lên từng ô.
   */
  frame?: number;
  /** trang mẫu dài được chia thành nhiều ảnh: đây là ảnh thứ index trong total ảnh của trang (title đã có "(2/10)") */
  part?: { index: number; total: number };
  /** vị trí thẻ nhãn chất liệu do người dùng chọn cho ảnh này; chưa chọn thì dùng mặc định trong Cấu hình */
  labelPos?: LabelPos;
  /** kiểu nhãn do người dùng chọn cho ảnh này (thẻ đầy đủ, thẻ gọn, chú giải, ẩn); chưa chọn thì dùng kiểu trong Cấu hình */
  labelStyle?: LabelStyle;
  /** true = ảnh tạo ở chế độ chất lượng cao (D120): AI vẽ từng mảnh 4 ô rồi ghép; `cols`/`rows` là lưới SAU khi ghép */
  quality?: boolean;
  /**
   * Cỡ thật của logo (cm) khi người ra lệnh nói cỡ (D225). Có trường này là ảnh ĐÚNG CỠ: máy chủ ghép từ ảnh chụp tấm decal mẫu một
   * bản mà mỗi ô là đúng mẩu decal cỡ đó. Từ D227 bản ghép là ảnh dẫn bố cục cho AI vẽ lại (tốn lượt như mọi ảnh AI); ảnh tạo trước
   * D227 là chính bản ghép, không qua AI, cột model ghi SIZED_MODEL (lib/jobs/sized.ts). Đọc bằng sizedOf().
   */
  logoSize?: LogoSize;
  /** ảnh đúng cỡ được tạo lại lần thứ mấy: mỗi lần cắt ở một chỗ khác trên tấm mẫu */
  cutRound?: number;
  /** họ có nói cỡ nhưng logo này không ghép đúng cỡ được nên AI vẽ như ảnh thường, không theo cỡ; để nói lại lý do */
  sizeSkipped?: SizeSkipped;
  /** các ô theo thứ tự đọc; ảnh thiết kế chỉ có một ô */
  cells: {
    materialId: string;
    code: string;
    name: string;
    /** loại chất liệu (nhóm: vải, nhựa...) và công nghệ in, in trên nhãn */
    groupName?: string;
    printTech?: string;
    /**
     * Chữ cái biến thể (D170): chất liệu có biến thể chiếm vài ô liền nhau với cùng materialId, mỗi ô một vị trí cắt, đánh số
     * chung một số mẫu kèm chữ a, b, c, d (14a, 14b...). Ô không có trường này là ô thường. Đọc số bằng cellLabels
     * (lib/imaging/cell-labels.ts), đừng tự cộng firstNumber + vị trí ô.
     */
    variant?: VariantLetter;
  }[];
  design?: {
    productType: string;
    styleName: string;
    note: string;
    /** @deprecated giữ lại để đọc ảnh cũ tạo trước khi cho chọn nhiều ảnh (docs/DECISIONS.md D99); dùng getStyleRefPinIds() thay vì đọc trực tiếp */
    pinterestPinId?: string;
    /** PinterestPin.id (CSDL của ta) dùng làm ảnh phong cách tham khảo thêm cho AI, tối đa MAX_STYLE_REF_PINS; không chọn thì bỏ trống */
    pinterestPinIds?: string[];
    /**
     * Ảnh "logo làm theo mẫu tham chiếu" (D146): key ảnh mẫu người dùng tải lên và màu lấy theo mẫu hay theo logo. Ảnh tham
     * chiếu gửi AI: 1 = logo, 2 = ảnh mẫu, 3 = chất liệu (nếu có chọn). Xem lib/jobs/ref-logo.ts.
     * `logoIds` (D192) chỉ có ở ẢNH GỘP: nhiều logo của một khách vẽ chung một ảnh, mỗi logo một tấm. Khi đó ảnh tham chiếu gửi AI
     * là các logo này theo đúng thứ tự, rồi tới ảnh mẫu. Đọc bằng getRefLogoGroupIds().
     */
    refLogo?: {
      samplePath: string;
      colorFrom: "sample" | "logo";
      /** BIẾN TẤU THEO MẪU (D204): logo được sắp xếp lại theo bố cục của mẫu thay vì giữ nguyên; "Tạo lại" giữ đúng kiểu này */
      restyle?: boolean;
      /**
       * D211: lời dặn biến tấu coi ảnh 1 là tấm mẫu, ảnh 2 là logo, nên gửi AI ảnh MẪU trước logo. Ảnh biến tấu tạo trước đó
       * không có cờ này: lời dặn đã lưu của nó vẫn đánh số logo trước, mẫu sau.
       */
      sampleFirst?: boolean;
      /** ảnh gộp (D192) và ảnh ghép nhiều kiểu (D193): các logo vẽ trong ảnh. Bộ "mỗi logo một ảnh" (D205): đúng MỘT logo, có thể không phải logo của phiên. Đọc bằng getRefLogoOwnIds(). */
      logoIds?: string[];
      /**
       * ẢNH GHÉP NHIỀU KIỂU (D193): key các mẫu đã cắt từ ảnh mẫu `samplePath`. Có trường này thì ảnh tham chiếu gửi AI là
       * các logo rồi tới các mẫu cắt này (không gửi cả tấm mẫu).
       */
      styles?: string[];
      /** chữ phụ sale muốn đặt vào các dòng nhỏ của mẫu (D193) */
      extraText?: string;
    };
    /**
     * Ảnh "gắn logo lên sản phẩm" (D146, mở rộng D194). Nguồn hình: `source` (ảnh AI đã tạo, logo gốc, hay ảnh trong kho); ảnh
     * cũ trước D194 chỉ có `sourceImageId` (= source kiểu image). Sản phẩm: ảnh tải lên (`productPath`), mẫu Pinterest (`pinId`),
     * hoặc một ảnh sản phẩm do AI tạo (`productImageId`, GeneratedImage trong cùng phiên hoặc lượt trước; chờ nó xong mới gắn).
     * `placement` là vị trí người dùng chỉ; có khung vẽ thì `markerPath` là bản sao ảnh sản phẩm đã vẽ khung đỏ, gửi thay ảnh gốc.
     * Ảnh tham chiếu gửi AI: 1 = hình nguồn, 2 = ảnh sản phẩm (hoặc bản có khung); KHÔNG gửi lại chất liệu. Xem lib/jobs/on-product.ts.
     */
    onProduct?: {
      sourceImageId?: string;
      source?: OnProductSource;
      /** vai của hình nguồn trong lời dặn (D194), để "Tạo lại" dùng đúng lời dặn như lúc tạo; thiếu = bản chụp cũ, là tấm logo */
      sourceKind?: "piece" | "artwork" | "any";
      productPath?: string;
      pinId?: string;
      productImageId?: string;
      /** sản phẩm do AI TỰ VẼ theo mô tả này trong cùng ảnh với logo (D194 một bước): không có ảnh sản phẩm nào gửi AI */
      generate?: string;
      placement?: LogoPlacement;
      markerPath?: string;
    };
    /** Ảnh SẢN PHẨM do AI tự tạo theo mô tả (D194), chưa có logo, để các ảnh gắn của cùng lượt dùng làm ảnh 2. */
    productGen?: { description: string };
    /**
     * Ảnh "cách điệu logo trên chất liệu" (D154): một ảnh gồm `count` ô (lưới `cols` x `rows` BÊN TRONG ảnh AI, khác với
     * cols / rows của bản chụp vốn luôn là 1 x 1 vì ảnh chỉ có một chất liệu), mỗi ô một kiểu khắc / cắt. `ideas` trống
     * nghĩa là AI chat CHƯA phân tích: việc đó chạy ngay trước khi gửi ảnh đi vẽ (lib/jobs/stylize.ts) rồi ghi kết quả
     * vào đây. `source`: "ai" = AI đề xuất, "default" = AI không đề xuất được nên dùng bộ kiểu dựng sẵn.
     */
    stylize?: {
      /** số ô trong ảnh này */
      count: number;
      cols: number;
      rows: number;
      ideas?: { name: string; desc: string; prompt: string; direction?: string; approach?: Approach }[];
      summary?: string;
      source?: "ai" | "default";
      /** các ý tưởng do AI tự nghĩ cho riêng logo này (D218); ảnh cũ và ảnh dùng kiểu dự phòng không có */
      free?: boolean;
      /** các mẫu khách chọn để phát triển tiếp (D218): `path` = ảnh cắt của mẫu trong kho, gửi cho AI chat xem lúc nghĩ ý tưởng */
      from?: { path: string; number: number; name: string; desc: string; prompt: string; approach?: Approach }[];
      /** chỉ đổi phần cắt khắc BÊN TRONG hình logo, giữ nguyên đường bao, không tấm nền (D219) */
      inside?: boolean;
      /** họ xin đặt logo trên tấm, nhãn, khung (D222). Không có cả hai cờ = tự do, mỗi ý một lối (`approach`); ảnh trước D222 không có `approach` */
      plate?: boolean;
      /** ảnh mẫu khách gửi để làm theo phong cách của nó (D219): đường dẫn trong kho, gửi cho AI chat xem lúc nghĩ ý tưởng */
      refs?: string[];
      /** ảnh SỬA mẫu đã gửi (D221): mỗi ô là bản sửa của một mẫu ở `from`, đúng thứ tự; ảnh các mẫu đó cũng gửi cho AI vẽ */
      fix?: boolean;
      /** các mẫu khách bảo bỏ: ý tưởng mới tránh kiểu của chúng (D221) */
      avoid?: { name: string; desc: string }[];
      /** các kiểu theo gu xưởng học từ mẫu thật (D162) */
      curated?: boolean;
      /** số in trên ô đầu tiên; các mẫu đánh số liên tục qua mọi ảnh của phiên (D160). Ảnh cũ không có = đánh số từ 1 */
      first?: number;
      /** ảnh là một phần của bộ trên 4 mẫu cùng chất liệu: các ảnh chia nhau thư viện hướng thiết kế để không mẫu nào trùng (D160) */
      batch?: { seed: string; sizes: number[]; index: number };
    };
  };
};

/**
 * Số in trên ô thứ `index` (tính từ 0) của một ảnh catalog KHÔNG có biến thể: liên tục cả phiên nếu ảnh có firstNumber (D155),
 * không thì từ 1. Ảnh có chất liệu biến thể (D170) thì một số ứng với nhiều ô: dùng cellLabels(snap.cells, snap.firstNumber).
 */
export function cellNumber(snap: Pick<LayoutSnapshot, "firstNumber">, index: number): number {
  return (snap.firstNumber && snap.firstNumber > 0 ? snap.firstNumber : 1) + index;
}

/**
 * Cột model của ảnh đúng cỡ KIỂU CŨ (D225, trước D227): máy chủ tự ghép từ ảnh decal rồi gửi thẳng, không phải ảnh AI nên không tính
 * vào hạn mức hay tỉ lệ lỗi của model nào. Từ D227 không dòng mới nào mang giá trị này: ảnh đúng cỡ do AI vẽ, cột model là model thật.
 */
export const SIZED_MODEL = "ghep-anh-decal";

/** Cỡ logo của ảnh đúng cỡ thật (D225, D227); null = ảnh thường, AI tự bày họa tiết. */
export function sizedOf(raw: unknown): LogoSize | null {
  const s = cleanWish((raw as Pick<LayoutSnapshot, "logoSize"> | null | undefined)?.logoSize);
  return s?.w && s.h ? { w: s.w, h: s.h } : null;
}

export { cellLabels, numberCount, type CellLabel } from "@/lib/imaging/cell-labels";

/** Mọi PinterestPin.id một ảnh đã dùng (ảnh phong cách, hoặc mẫu sản phẩm để gắn logo), để ghi thống kê pin được dùng. */
export function getUsedPinIds(snap: Pick<LayoutSnapshot, "design">): string[] {
  const product = snap.design?.onProduct?.pinId;
  return [...getStyleRefPinIds(snap), ...(product ? [product] : [])];
}

/**
 * Danh sách PinterestPin.id dùng làm ảnh phong cách tham khảo của một ảnh thiết kế, đọc được cả ảnh cũ (field số ít
 * `pinterestPinId` trước D99) lẫn ảnh mới (`pinterestPinIds`). Luôn dùng hàm này thay vì đọc trực tiếp field.
 */
export function getStyleRefPinIds(snap: Pick<LayoutSnapshot, "design">): string[] {
  if (snap.design?.pinterestPinIds?.length) return snap.design.pinterestPinIds;
  return snap.design?.pinterestPinId ? [snap.design.pinterestPinId] : [];
}

/** Các logo vẽ chung trong một ảnh gộp "logo theo mẫu" (D192), đúng thứ tự gửi AI. Ảnh chỉ có một logo thì trả null. */
export function getRefLogoGroupIds(snap: Pick<LayoutSnapshot, "design"> | null | undefined): string[] | null {
  const ids = snap?.design?.refLogo?.logoIds;
  if (!Array.isArray(ids)) return null;
  const clean = ids.filter((x): x is string => typeof x === "string" && x.length > 0);
  return clean.length > 1 ? clean : null;
}

/**
 * Các logo CỦA RIÊNG ảnh "logo theo mẫu" này, đúng thứ tự gửi AI: ảnh gộp (D192), ảnh ghép nhiều kiểu (D193) và bộ "mỗi logo một ảnh"
 * (D205) ghi logo ngay trong bản chụp, vì một phiên có thể mỗi ảnh một logo khác nhau. null = ảnh dùng logo của phiên.
 */
export function getRefLogoOwnIds(snap: Pick<LayoutSnapshot, "design"> | null | undefined): string[] | null {
  const ids = snap?.design?.refLogo?.logoIds;
  if (!Array.isArray(ids)) return null;
  const clean = ids.filter((x): x is string => typeof x === "string" && x.length > 0);
  return clean.length > 0 ? clean : null;
}

/** Số ảnh tối đa trong một phiên (một trang mẫu dài có thể ra nhiều ảnh). */
export const MAX_IMAGES_PER_SESSION = 20;
export const MAX_ATTEMPTS = 2; // lần đầu + 1 lần tự thử lại
