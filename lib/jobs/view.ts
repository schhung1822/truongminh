import type { LabelPos, LabelStyle } from "@/lib/imaging/label-pos";
import type { ErrorHint } from "./error-hint";

/** Dạng dữ liệu ảnh gửi xuống trình duyệt (không có thông tin nhạy cảm). Dùng chung cho server và client. */
export type ImageStatusValue = "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED";

/**
 * Các ô của một ảnh catalog, để chọn chất liệu bằng cách bấm vào số trên ảnh. `number` là số in trên ô: liên tục qua mọi
 * ảnh của phiên khi `continuous` (D155), còn ảnh tạo trước đó đánh số riêng từng ảnh từ 1.
 */
export type PickInfo = {
  cols: number;
  rows: number;
  aspectRatio: string;
  /** chiều cao đầu trang của ảnh đang lưu so với chiều rộng ảnh (khung cũ và khung D156 khác nhau), để đặt vùng bấm lên ô */
  headerRatio: number;
  continuous: boolean;
  /** `suffix` = chữ cái biến thể (D170): chất liệu vẽ nhiều ô dùng chung `number`, mỗi ô một chữ ("14a", "14b"); rỗng nếu ô thường */
  cells: { number: number; suffix?: string; materialId: string; code: string; name: string; groupName?: string }[];
};

export type ImageView = {
  id: string;
  kind: "SHEET" | "DESIGN";
  status: ImageStatusValue;
  /** nhãn hiển thị: tên trang mẫu, hoặc "chất liệu - kiểu thiết kế" */
  label: string;
  /** ảnh hoàn thiện (có đầu trang, nhãn, chân trang) */
  finalUrl: string | null;
  downloadUrl: string | null;
  /** thông báo lỗi chi tiết, chỉ gửi cho admin */
  errorDetail: string | null;
  /** diễn giải lỗi dễ hiểu cho mọi người xem (null khi ảnh chưa FAILED) */
  errorHint: ErrorHint | null;
  attempt: number;
  /** thời gian đã trôi qua kể từ lúc ảnh được tạo (ms), tính lúc server trả lời; dùng cho thanh tiến trình */
  ageMs: number;
  /** thời gian chờ điển hình (ms) theo độ phân giải, để chỉnh tốc độ thanh tiến trình */
  expectedMs: number;
  materialId: string | null;
  canRetry: boolean;
  /** vị trí nhãn người dùng đã chọn cho ảnh này (null = dùng mặc định trong Cấu hình) */
  labelPos: LabelPos | null;
  /** kiểu nhãn người dùng đã chọn cho ảnh này (null = dùng kiểu trong Cấu hình) */
  labelStyle: LabelStyle | null;
  /** ảnh catalog: các ô để chọn chất liệu (ảnh thiết kế không có) */
  pick: PickInfo | null;
  /** ảnh tạo ở chế độ chất lượng cao (D120): AI vẽ từng mảnh 4 chất liệu rồi ghép */
  quality: boolean;
  /** ảnh đúng cỡ thật (D225, D227): "3 x 2,1 cm", họa tiết trên ảnh ở đúng cỡ đó; null = ảnh thường, không theo cỡ */
  size: string | null;
  /** người ra lệnh có nói cỡ mà không ghép được: lý do */
  sizeNote: string | null;
  /**
   * Ảnh cách điệu (D154): các kiểu khắc / cắt theo đúng số in trên ảnh. `styles` rỗng = AI chưa phân tích xong;
   * `byAi` = false khi AI không đề xuất được nên hệ thống dùng bộ kiểu dựng sẵn. Ảnh khác thì null.
   */
  stylize: { styles: { name: string; desc: string }[]; summary: string; byAi: boolean; first: number } | null;
};

export const FINAL_STATUSES: ImageStatusValue[] = ["SUCCESS", "FAILED"];

export function isFinished(status: ImageStatusValue): boolean {
  return FINAL_STATUSES.includes(status);
}
