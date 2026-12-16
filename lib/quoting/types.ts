/**
 * Báo giá sản xuất: kiểu dữ liệu dùng chung. Thuần (không chạm CSDL).
 * Đơn vị: mm, giây, phút, đồng (VND).
 *
 * Công thức của xưởng (thiet-ke-module-dinh-muc-bao-gia.md, D135):
 *   Giá = Giá vật liệu + Phí thời gian máy
 *   Phí thời gian máy (mỗi công đoạn) = giây/cái x số lượng / 60 x đơn giá 1 phút
 * Đơn giá 1 phút là GIÁ BÁN (đã gồm lãi), nên không còn bước cộng lãi trên giá vốn.
 *
 * Quy tắc: thiếu giá vật liệu, đơn giá phút, bước làm tròn thì KHÔNG RA GIÁ (trả về danh sách thiếu, không đoán).
 * Lề, khe, hao hụt, % điều chỉnh, ngưỡng logo... có giá trị mặc định của xưởng (QUOTE_DEFAULTS).
 */

/* ---------- Công đoạn, nhóm kích thước, mức phức tạp ---------- */

/** Thứ tự làm trên máy: khắc trước, cắt sau. */
export const PROCESSES = ["ENGRAVE", "CUT"] as const;
export type Process = (typeof PROCESSES)[number];
export const PROCESS_LABEL: Record<Process, string> = { ENGRAVE: "Khắc laser", CUT: "Cắt laser" };
export const PROCESS_SHORT: Record<Process, string> = { ENGRAVE: "Khắc", CUT: "Cắt" };
export const isProcess = (v: unknown): v is Process => typeof v === "string" && (PROCESSES as readonly string[]).includes(v);

/** Logo = cả hai cạnh không vượt ngưỡng (mặc định 100 mm); ngược lại là hình to. */
export const SIZE_CLASSES = ["LOGO", "HINH_TO"] as const;
export type SizeClass = (typeof SIZE_CLASSES)[number];
export const SIZE_CLASS_LABEL: Record<SizeClass, string> = { LOGO: "Logo", HINH_TO: "Hình to" };
export const isSizeClass = (v: unknown): v is SizeClass => typeof v === "string" && (SIZE_CLASSES as readonly string[]).includes(v);

export const COMPLEXITY_LEVELS = ["DON_GIAN", "VUA", "PHUC_TAP", "RAT_PHUC_TAP"] as const;
export type ComplexityLevel = (typeof COMPLEXITY_LEVELS)[number];
export const COMPLEXITY_LABEL: Record<ComplexityLevel, string> = {
  DON_GIAN: "Đơn giản",
  VUA: "Vừa",
  PHUC_TAP: "Phức tạp",
  RAT_PHUC_TAP: "Rất phức tạp",
};
export const DEFAULT_COMPLEXITY: ComplexityLevel = "VUA";
export const isComplexityLevel = (v: unknown): v is ComplexityLevel => typeof v === "string" && (COMPLEXITY_LEVELS as readonly string[]).includes(v);

/** Dạng vật liệu: cuộn decal (tính theo mét dài của từng khổ; mặc định, vật liệu của xưởng là cuộn) hoặc tấm (xếp logo lên tấm). */
export const STOCK_FORMS = ["SHEET", "ROLL"] as const;
export type StockForm = (typeof STOCK_FORMS)[number];
export const STOCK_FORM_LABEL: Record<StockForm, string> = { SHEET: "Tấm", ROLL: "Cuộn" };
export const isStockForm = (v: unknown): v is StockForm => typeof v === "string" && (STOCK_FORMS as readonly string[]).includes(v);

/** Nguồn của giây/cái, theo thứ tự ưu tiên (mục 5.1). Không lấy được từ nguồn nào thì công đoạn "chờ đo". */
export const TIME_SOURCES = ["MEASURED", "HISTORY", "TABLE"] as const;
export type TimeSource = (typeof TIME_SOURCES)[number];
export const TIME_SOURCE_LABEL: Record<TimeSource, string> = {
  MEASURED: "Đo cho báo giá này",
  HISTORY: "Lịch sử đo của logo",
  TABLE: "Bảng mức phức tạp",
};

export const PRICE_STATUSES = ["TAM_TINH", "CHOT", "CHO_DO", "CAN_BAO_LAI"] as const;
export type PriceStatus = (typeof PRICE_STATUSES)[number];
export const PRICE_STATUS_LABEL: Record<PriceStatus, string> = {
  TAM_TINH: "Tạm tính",
  CHOT: "Chốt",
  CHO_DO: "Chờ đo",
  CAN_BAO_LAI: "Cần báo lại",
};
export const isPriceStatus = (v: unknown): v is PriceStatus => typeof v === "string" && (PRICE_STATUSES as readonly string[]).includes(v);

/** Nguồn của một lần đo thời gian máy. */
export const MEASURE_SOURCES = ["QUICK", "DESIGN_FILE", "PRODUCTION"] as const;
export type MeasureSource = (typeof MEASURE_SOURCES)[number];
export const MEASURE_SOURCE_LABEL: Record<MeasureSource, string> = {
  QUICK: "Đo nhanh",
  DESIGN_FILE: "File thiết kế",
  PRODUCTION: "Sản xuất",
};
export const isMeasureSource = (v: unknown): v is MeasureSource => typeof v === "string" && (MEASURE_SOURCES as readonly string[]).includes(v);

/* ---------- Cấu hình ---------- */

export const LAST_SHEET_POLICIES = ["WHOLE_SHEET", "PRO_RATA"] as const;
export type LastSheetPolicy = (typeof LAST_SHEET_POLICIES)[number];
export const LAST_SHEET_LABEL: Record<LastSheetPolicy, string> = {
  WHOLE_SHEET: "Tính cả tấm cuối",
  PRO_RATA: "Tính theo phần dùng của tấm cuối",
};

/** Giá trị mặc định của xưởng (mục 2, 5 và 10 của tài liệu). Admin đổi được trong Cấu hình giá. */
export const QUOTE_DEFAULTS = {
  gapMm: 5,
  edgeMarginMm: 5,
  wastePct: 0,
  sizeClassMaxMm: 100,
  priceTolerancePct: 10,
  measureDeadlineMinutes: 30,
  /** vùng làm việc của máy laser (mm): 450 x 450. Cuộn được cắt từng đoạn dài bằng chiều này, xếp hàng lối như công cụ Xếp hình decal */
  machineWorkWidthMm: 450,
  machineWorkHeightMm: 450,
  /** giờ làm tính bằng phút từ 0:00 (giờ Việt Nam): 8:00 đến 17:30 */
  workStartMinute: 8 * 60,
  workEndMinute: 17 * 60 + 30,
  /** 0 = Chủ nhật ... 6 = thứ Bảy */
  workDays: [1, 2, 3, 4, 5, 6],
  /** lịch sử đo dùng lại được khi kích thước lệch không quá số này ở mỗi chiều */
  historySizeToleranceMm: 2,
  /** số cái thợ nhân lên khi đo nhanh */
  measureSamplePieces: 10,
  /** các khổ cuộn phổ biến của xưởng (45 cm và 67 cm), dùng để điền sẵn khi nhập giá 1 mét cho vật liệu chưa có khổ nào */
  commonRollWidthsMm: [450, 670],
} as const;

/** % điều chỉnh giá theo bậc số lượng (âm = giảm). Số lượng không thuộc bậc nào thì 0%. */
export type AdjustTier = { fromQty: number; toQty: number | null; pct: number };

export type QuoteConfig = {
  /** khe giữa hai logo khi vật liệu không có riêng */
  defaultGapMm: number;
  /** lề từ mép tới logo khi vật liệu không có riêng */
  defaultEdgeMarginMm: number;
  lastSheetPolicy: LastSheetPolicy | null;
  adjustTiers: AdjustTier[];
  /** các mốc số lượng hiển thị */
  quantities: number[];
  /** làm tròn LÊN đơn giá tới bội số này (đồng) */
  roundTo: number | null;
  /** cả hai cạnh không vượt số này thì là logo, ngược lại là hình to */
  sizeClassMaxMm: number;
  /** giá chốt giữ nguyên khi giá sau đo chênh không quá ±số này (%) */
  priceTolerancePct: number;
  measureDeadlineMinutes: number;
  machineWorkWidthMm: number;
  machineWorkHeightMm: number;
  workStartMinute: number;
  workEndMinute: number;
  workDays: number[];
  /** các khổ cuộn phổ biến (mm), điền sẵn khi nhập giá cho vật liệu chưa có khổ nào */
  commonRollWidthsMm: number[];
};

/** Đơn giá 1 phút máy (giá bán, đồng/phút) theo công đoạn và nhóm kích thước. Trống = chưa có. */
export type MinuteRates = Partial<Record<Process, Partial<Record<SizeClass, number | null>>>>;

/** Giây/cái theo công đoạn, nhóm kích thước và mức phức tạp. Trống = bắt buộc đo. */
export type ComplexityTable = Partial<Record<Process, Partial<Record<SizeClass, Partial<Record<ComplexityLevel, number | null>>>>>>;

/* ---------- Vật liệu ---------- */

/** Một khổ cuộn đang dùng và giá 1 mét dài của khổ đó. */
export type RollWidth = { widthMm: number; pricePerMeter: number | null };

/** Thông số vật liệu để báo giá (tấm hoặc cuộn). */
export type MaterialStock = {
  form: StockForm;
  stockWidthMm: number | null;
  stockHeightMm: number | null;
  /** giá một tấm */
  stockPrice: number | null;
  /** các khổ cuộn (chỉ dùng khi form = ROLL) */
  rollWidths: RollWidth[];
  /** lề tới mép; trống = dùng mặc định chung */
  edgeMarginMm: number | null;
  /** khe giữa hai logo; trống = dùng mặc định chung */
  gapMm: number | null;
  allowRotate: boolean;
  /** hao hụt vật liệu (%); trống = 0 */
  wastePct: number | null;
  /** công đoạn của vật liệu: [] = không có công đoạn máy; null = chưa xác định được (thiếu thông số) */
  processes: Process[] | null;
  /** công nghệ của chất liệu (chỉ để hiển thị và khóa thông số máy cũ) */
  technique: string | null;
};

/** Thông số máy theo công nghệ. KHÔNG còn dùng trong công thức giá (D135), giữ dữ liệu cho báo cáo sau. */
export type MachineParams = {
  cutSpeedMmPerSec: number | null;
  engraveSpeedMm2PerSec: number | null;
  setupMinutesPerJob: number | null;
  sheetChangeMinutes: number | null;
  machineCostPerHour: number | null;
  laborSecondsPerPiece: number | null;
  laborCostPerHour: number | null;
  consumableCostPerM2: number | null;
};

/** Số đo của logo ở kích thước sale nhập. */
export type LogoMeasure = {
  widthMm: number;
  heightMm: number;
  /** tổng chu vi cần cắt (viền ngoài, lỗ trong, các mảnh rời); dùng khi ghi thời gian máy, không dùng trong giá */
  perimeterMm: number;
  /** diện tích nội dung logo */
  areaMm2: number;
};

export type MissingScope = "material" | "rate" | "config" | "logo";
export type MissingParam = {
  code: string;
  label: string;
  scope: MissingScope;
  /** nơi admin điền */
  hint: string;
};

/* ---------- Kết quả tính ---------- */

/** Thời gian của một công đoạn: giây/cái, lấy từ đâu, đơn giá phút đã dùng. secPerPiece = null nghĩa là chờ đo. */
export type ProcessTime = {
  process: Process;
  secPerPiece: number | null;
  source: TimeSource | null;
  minuteRate: number;
};

/** Phí của một công đoạn cho một mốc số lượng. null = chờ đo. */
export type ProcessFee = { process: Process; seconds: number | null; fee: number | null };

/** Một phương án cắt trên cuộn: khổ + hướng xếp. */
export type RollOption = {
  widthMm: number;
  rotated: boolean;
  /** số logo mỗi hàng ngang của khổ */
  perRow: number;
  /** bước hàng theo chiều dài cuộn (cao logo + khe) */
  rowPitchMm: number;
  rows: number;
  /** chiều dài đoạn cắt, gồm lề đầu và cuối */
  lengthMm: number;
  /** chiều dài tính tiền (đã cộng hao hụt) */
  billableMm: number;
  amount: number;
  /** định mức: mm chiều dài cuộn cho mỗi logo */
  mmPerLogo: number;
  logosPerMeter: number;
  /** khổ rộng hơn bề ngang vùng làm việc của máy (chỉ cảnh báo) */
  overMachineWidth: boolean;
  /**
   * Cắt từng đoạn, xếp hàng lối: cuộn được cắt lần lượt từng đoạn nằm gọn trong vùng làm việc của máy, mỗi đoạn xếp hàng lối như công cụ Xếp hình decal.
   * Khi đó `perRow` là số logo mỗi ĐOẠN, `rowPitchMm` là chiều dài một đoạn và `rows` là số đoạn. Không có = công thức hàng ngang (D135).
   */
  cut?: true;
};

/** Giá của một mốc số lượng. */
export type QuoteLine = {
  quantity: number;
  /** số tấm cần (0 với vật liệu cuộn) */
  sheetsNeeded: number;
  /** phương án cuộn đang dùng cho mốc này (null với vật liệu tấm) */
  roll: RollOption | null;
  /** mọi phương án khổ của mốc này, tốt nhất đứng đầu (rỗng với vật liệu tấm) */
  rollOptions: RollOption[];
  materialAmount: number;
  processFees: ProcessFee[];
  /** tổng giây máy; null khi có công đoạn chờ đo */
  machineSeconds: number | null;
  machineFee: number | null;
  /** vật liệu + phí máy, trước điều chỉnh */
  subtotal: number | null;
  adjustPct: number;
  unitPrice: number | null;
  totalPrice: number | null;
  status: PriceStatus;
};

/** Thêm các số chính xác (chuỗi thập phân) để lưu kèm báo giá và tính lại khi có số đo. */
export type QuoteLineFull = QuoteLine & { exact: { materialAmount: string } };

/* ---------- Dữ liệu cũ (chỉ để hiển thị báo giá và lịch sử lập trước D135) ---------- */

export const ENGRAVE_LEVEL_LABEL: Record<string, string> = {
  KHONG_KHAC: "Không khắc (chỉ cắt)",
  IT: "Khắc ít",
  VUA: "Khắc vừa",
  NHIEU: "Khắc nhiều",
};
