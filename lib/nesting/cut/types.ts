/**
 * Xếp hình theo VIỀN THẬT của logo (cấp 3 của D88), dùng cho cả báo giá lẫn công cụ xếp hình sản xuất.
 * Toàn bộ thuần (không DOM, không CSDL) để chạy được ở máy chủ, worker và trình duyệt. Đơn vị mm, trục y hướng xuống.
 */

/** Một điểm [x, y] (mm). */
export type Pt = [number, number];
/** Đường cắt khép kín (không lặp điểm đầu ở cuối). */
export type Ring = Pt[];

/** Kết quả tách viền của MỘT logo: các đường cắt trong hệ tọa độ của logo (gốc ở góc trên-trái của ảnh). */
export type Cutline = {
  rings: Ring[];
  widthMm: number;
  heightMm: number;
  /** diện tích vùng bên trong các đường cắt (mm2) */
  areaMm2: number;
  /** tổng chiều dài đường cắt (mm) */
  perimeterMm: number;
  /** cách tách nền đã dùng */
  bgMode: "alpha" | "color";
  bgColor: [number, number, number] | null;
  warnings: string[];
};

/** Thông số tạo đường cắt (mm). Mặc định lấy từ CUTLINE_DEFAULTS. */
export type CutlineOptions = {
  widthMm: number;
  /** nới đường cắt ra khỏi mép hình */
  offsetMm?: number;
  /** các nét rời cách nhau dưới mức này thì gộp thành một khối */
  bridgeMm?: number;
  /** khe tối thiểu giữa hai đường cắt; dùng để lấp các khe hẹp hơn mức này trên viền */
  gapMm?: number;
  /** độ nhạy tách nền theo màu (khoảng cách màu RGB), chỉ dùng khi ảnh không trong suốt */
  tolerance?: number;
};

/** Một lần xoay đã chuyển sang lưới ô (để xếp). rs/d: các đoạn ô bị chiếm theo từng dòng, rs[h] = d.length. */
export type RasterRot = {
  w: number;
  h: number;
  rs: Int32Array;
  d: Int32Array;
  /** số ô bị chiếm */
  cnt: number;
  /** số ô phủ kín (hình + lớp đệm nửa khe), dùng tính trần lý thuyết */
  full: number;
  /** tọa độ mm của góc trên-trái lưới, trong hệ đã xoay */
  ox: number;
  oy: number;
  /** góc xoay (radian) */
  th: number;
  deg: number;
};

/** Một vị trí đã xếp: logo `logo` xoay `deg` độ rồi dời (tx, ty) mm; điểm p -> R(deg)·p + (tx, ty). */
export type CutPlacement = {
  /** chỉ số logo (trong danh sách đưa vào) */
  logo: number;
  deg: number;
  tx: number;
  ty: number;
  /** bản sao thêm lúc lấp đầy tấm (không thuộc số lượng yêu cầu) */
  extra: boolean;
};

export type CutSheet = { placements: CutPlacement[] };

/** Khổ tấm và các khoảng cách, tính theo ĐƯỜNG CẮT (không phải theo hình in). */
export type CutSheetSpec = {
  widthMm: number;
  heightMm: number;
  /** lề: khoảng cách tối thiểu từ mép tấm tới đường cắt */
  marginMm: number;
  /** khe: khoảng cách tối thiểu giữa hai đường cắt */
  gapMm: number;
};
