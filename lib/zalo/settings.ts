import "server-only";
import { BOT_ROLES } from "./bot-roles";
import { z } from "zod";
import { db } from "@/lib/db";
import { DEFAULT_PIN_FEED_CAPTION, DEFAULT_PIN_FEED_INTERVAL_SEC, PIN_FEED_INTERVAL_MAX_SEC, PIN_FEED_INTERVAL_MIN_SEC } from "@/lib/pinterest/feed";
import {
  DEFAULT_GROUP_FEED_DAILY,
  DEFAULT_GROUP_FEED_SLOTS,
  DEFAULT_GROUP_FEED_TEXT,
  GROUP_FEED_DAILY_MAX,
  GROUP_FEED_DAILY_MIN,
  GROUP_FEED_SLOTS_MAX,
  GROUP_FEED_TEXT_MAX,
  normalizeFeedText,
  normalizeSlots,
  SLOT_PATTERN,
} from "@/lib/pinterest/group-feed-plan";
import { ALERT_DEFAULTS } from "./alerts/rules";
import { DEFAULT_GUEST_DAILY_IMAGES, GUEST_DAILY_IMAGES_MAX } from "./personal/commander";
import { isZaloConfigured } from "./index";

/**
 * Cấu hình các chức năng Zalo, lưu trong bảng settings với khóa "zalo.<tên>".
 * Mỗi chức năng có công tắc bật/tắt riêng. Token bot và chuỗi bí mật webhook vẫn nằm trong .env (không lưu CSDL).
 */
export const zaloSettingsSchema = z.object({
  /** Công tắc tổng: tắt thì không gửi, không nhận, không làm gì qua Zalo. */
  enabled: z.boolean(),
  /** Hộp thư Zalo trên web: nhân viên xem hội thoại và trả lời khách. */
  inbox: z.boolean(),
  /** Cho nhân viên bấm "AI soạn" để lấy câu trả lời nháp (duyệt rồi mới gửi). */
  aiDraft: z.boolean(),
  /** Gửi ảnh mẫu vào nhóm Zalo (khi nhân viên tag bot giao việc, hoặc gửi tay từ Hộp thư). */
  groupSend: z.boolean(),
  /** Nhân viên gõ /ghepnoi để ghép tài khoản Zalo, admin bấm Cho phép. */
  pairing: z.boolean(),
  /** Lệnh gõ nhanh cho tài khoản đã ghép nối (/help, /status...). */
  commands: z.boolean(),
  /**
   * Trợ lý nhận lệnh: nhân viên đã ghép nối (và gắn tài khoản web) tag bot trong nhóm hoặc nhắn riêng để ra lệnh làm catalog, thiết kế,
   * hoặc hỏi kỹ thuật; bot làm rồi gửi kết quả lại đúng cuộc chat. Bot KHÔNG tự trả lời khách.
   */
  agent: z.boolean(),

  /** Vai trò của bot đặt trong file .env (bot đó không có dòng trong bảng zalo_bots); xem lib/zalo/bot-roles.ts (D138). */
  envBotRole: z.enum(BOT_ROLES),
  /**
   * Tên bot hiển thị trên Zalo (để nhận ra và bỏ chữ @tag); nhiều bot thì ghi các tên cách nhau bằng dấu phẩy (D149). Có tên
   * thì chỉ tin nhắc đến một trong các tên này (hoặc tag đúng tên gợi nhớ của bot đang nhận tin) mới là lệnh; bỏ trống thì mọi
   * tin bot nhận được từ nhân viên đều là lệnh.
   */
  agentTagName: z.string().trim().max(200),
  /** Model chat: "claude-..." gọi thẳng Anthropic (D179), tên khác gọi qua kie.ai, ví dụ gpt-5-2. */
  chatModel: z.string().trim().min(1, "Vui lòng nhập tên model chat.").max(100),
  /** Model chat dự phòng (D167): model chính quá tải hoặc lỗi hết cách thì thử model này. Trống = không dùng. Đọc ở lib/ai/fallback-model.ts. */
  chatFallbackModel: z.string().trim().max(100),
  /**
   * Phân tích yêu cầu tạo ảnh trước khi làm (D200): trong nhóm của tài khoản Zalo cá nhân, một model của Claude đọc hội thoại (kèm
   * ảnh), đối chiếu với bản khai năng lực (lib/zalo/agent/mcp/manifest.ts) rồi mới chọn lệnh. Chỉ chạy khi hệ thống có khóa Anthropic (nhập ở Kết nối > Claude (Anthropic), D201).
   */
  requestAnalysis: z.boolean(),
  /**
   * Tự nhắc lưu ý kỹ thuật kèm ảnh kết quả (D229): giao xong catalog, ảnh thiết kế hay ảnh cách điệu thì AI xem logo và ảnh, đối chiếu
   * với các bài "Lưu ý kỹ thuật khi tư vấn mẫu" của kho kiến thức và nhắn thêm một lời nhắc ngắn khi dính. Mỗi lần giao tốn một lượt
   * chat có ảnh; kho chưa có bài lưu ý nào thì không gọi AI.
   */
  resultAdvice: z.boolean(),
  /** Model làm bước phân tích đó: phải là model của Claude (gọi thẳng Anthropic, nhận công cụ kiểu chuẩn và nhìn được ảnh). */
  analysisModel: z
    .string()
    .trim()
    .max(100)
    .regex(/^claude-/i, 'Model phân tích phải là model của Claude (tên bắt đầu bằng "claude-").'),
  /** Trò chuyện tự nhiên (D216): mỗi nhóm mỗi ngày tối đa ngần này tin trả lời bằng Claude, quá thì trả lời theo kiểu lệnh tới hết ngày. 0 = không giới hạn. */
  chatDailyMax: z.coerce.number().int("Phải là số nguyên.").min(0, "Tối thiểu 0.").max(2000, "Tối đa 2000."),
  /** Lệnh gõ nhanh nào đang dùng được (ghép nối /ghepnoi bật riêng ở công tắc Ghép nối). */
  enabledCommands: z.array(z.enum(["help", "status", "today", "reset"])),
  /** Số tin gần nhất AI đọc làm ngữ cảnh khi soạn nháp. */
  contextMessages: z.coerce.number().int("Phải là số nguyên.").min(1).max(40),

  /** Kịch bản chăm sóc nhóm: AI lên kịch bản đăng 2-3 lượt mỗi ngày, người dùng chỉnh rồi đăng. */
  care: z.boolean(),
  /** Cho AI biết dự báo thời tiết của địa điểm bên dưới (lấy từ Open-Meteo, miễn phí, chỉ gửi tọa độ) để chọn nội dung hợp thời tiết. */
  careWeather: z.boolean(),
  /** Tự động lên kịch bản và đăng đúng giờ khi có máy chủ gọi /api/jobs/zalo-care (chỉ dùng trên VPS). */
  careAutoRun: z.boolean(),
  careLocationName: z.string().trim().min(1, "Vui lòng nhập tên địa điểm.").max(100),
  careLatitude: z.coerce.number().min(-90, "Vĩ độ từ -90 đến 90.").max(90, "Vĩ độ từ -90 đến 90."),
  careLongitude: z.coerce.number().min(-180, "Kinh độ từ -180 đến 180.").max(180, "Kinh độ từ -180 đến 180."),
  /** Lên kịch bản trước bao nhiêu ngày. */
  careHorizonDays: z.coerce.number().int("Phải là số nguyên.").min(1).max(3),
  /** Số ảnh logo khách tối đa dựng cho kịch bản trong 24 giờ, cộng mọi nhóm (D180). 0 = không dựng. */
  careLogoDailyMax: z.coerce.number().int("Phải là số nguyên.").min(0, "Không được âm.").max(100, "Tối đa 100."),

  /**
   * Chữ đi kèm mỗi ảnh gửi vào nhóm. Dùng {thuong_hieu} {khach} {nhan} {sale}; dòng nào chỉ có chỗ trống không điền được thì tự bỏ
   * (gồm dòng {link} của mẫu cũ: nhóm Zalo không hiện link web, D158).
   */
  captionTemplate: z.string().trim().min(1, "Mẫu chữ đi kèm ảnh không được để trống.").max(1000),
  /** Khoảng nghỉ giữa hai ảnh gửi vào nhóm (mili giây), để không dồn dập. */
  sendGapMs: z.coerce.number().int("Phải là số nguyên.").min(200, "Tối thiểu 200 ms.").max(10000, "Tối đa 10000 ms."),

  /**
   * Gửi mẫu Pinterest mới vào nhóm (D127): pin vừa lưu vào board đang theo dõi (bật ở Hệ thống > Kết nối > Pinterest) được bot gửi
   * ngay vào các nhóm bật "Nhận mẫu Pinterest". Bật lại sau khi tắt là bắt đầu lại từ đầu: pin lưu trong lúc tắt không được gửi.
   */
  pinFeed: z.boolean(),
  /** Chữ đi kèm mỗi pin. Dùng {board} {tieu_de} {mo_ta} {link}; để trống = chỉ gửi ảnh. */
  pinFeedCaption: z.string().trim().max(1000, "Chữ đi kèm tối đa 1000 ký tự."),
  /** Cách bao nhiêu giây thì hỏi Pinterest một lần xem có pin mới không (mỗi lần hỏi tốn một lượt gọi API của Pinterest). */
  pinFeedIntervalSec: z.coerce
    .number()
    .int("Phải là số nguyên.")
    .min(PIN_FEED_INTERVAL_MIN_SEC, `Tối thiểu ${PIN_FEED_INTERVAL_MIN_SEC} giây.`)
    .max(PIN_FEED_INTERVAL_MAX_SEC, `Tối đa ${PIN_FEED_INTERVAL_MAX_SEC} giây.`),

  /**
   * "Mẫu mới → vẽ lại logo của khách" (D172): pin mới ở board bật "Làm lại logo của khách" (Kết nối > Pinterest) được AI vẽ lại các logo
   * trong thư mục khách của các nhóm Zalo cá nhân đang nhận mẫu, rồi gửi vào nhóm. Câu mở đầu gửi vào nhóm trước ảnh.
   */
  groupFeedText: z.string().trim().min(1, "Câu mở đầu không được để trống.").max(GROUP_FEED_TEXT_MAX, `Tối đa ${GROUP_FEED_TEXT_MAX} ký tự.`),
  /** Số ảnh tối đa tự vẽ lại trong 24 giờ cho mọi nhóm cộng lại (mỗi nhóm, mỗi pin một ảnh, tốn tiền AI): chặn lưu hàng loạt pin. */
  groupFeedDailyMax: z.coerce
    .number()
    .int("Phải là số nguyên.")
    .min(GROUP_FEED_DAILY_MIN, `Tối thiểu ${GROUP_FEED_DAILY_MIN}.`)
    .max(GROUP_FEED_DAILY_MAX, `Tối đa ${GROUP_FEED_DAILY_MAX}.`),
  /** Màu của logo thành phẩm: "logo" = giữ màu logo của khách, "sample" = lấy màu của ảnh mẫu. */
  groupFeedColorFrom: z.enum(["logo", "sample"]),
  /**
   * LÀM THEO THIẾT KẾ CỦA MẪU (D205, cách của D204): logo của khách được sắp xếp lại theo bố cục của mẫu (tên vào chỗ tên của mẫu,
   * biểu tượng vào chỗ biểu tượng của mẫu, giữ sọc, chấm, đường kẻ), miễn vẫn nhận ra thương hiệu. Tắt = giữ nguyên logo, chỉ lấy tấm
   * và chất liệu của mẫu như trước D205. Dùng cho "mẫu mới" gửi nhóm và bài chăm sóc mang logo của khách.
   */
  groupFeedRestyle: z.boolean(),
  /**
   * Giờ gửi vào nhóm (D197), dạng "HH:MM" theo múi giờ hệ thống: ảnh vẽ xong nằm chờ, tới giờ thì mọi ảnh đang chờ của một nhóm đi chung
   * một album kèm một câu mở đầu. Để trống = vẽ xong gửi ngay.
   */
  groupFeedSlots: z
    .array(z.string().trim().regex(SLOT_PATTERN, "Giờ gửi phải có dạng giờ:phút, ví dụ 09:00."))
    .max(GROUP_FEED_SLOTS_MAX, `Tối đa ${GROUP_FEED_SLOTS_MAX} giờ gửi mỗi ngày.`)
    .transform((list) => normalizeSlots(list)),

  /**
   * Ai trong nhóm cũng ra lệnh được cho trợ lý trên tài khoản Zalo cá nhân (D199). Mức quyền của người CHƯA ghép nối khi @tag tài khoản
   * trong một nhóm đã bật: FULL = như nhân viên (tạo ảnh được), LOOKUP = chỉ tra cứu, NONE = không nhận (chỉ nhân viên đã ghép nối, như
   * trước). Lệnh của họ chạy dưới tài khoản của người phụ trách nhóm.
   */
  groupGuestAccess: z.enum(["FULL", "LOOKUP", "NONE"]),
  /** Số lượt tạo ảnh mỗi ngày, mỗi nhóm, cho lệnh của người chưa ghép nối (0 = không cho tạo ảnh). Chặn việc cả nhóm xin ảnh không giới hạn. */
  groupGuestDailyImages: z.coerce.number().int("Phải là số nguyên.").min(0, "Tối thiểu 0.").max(GUEST_DAILY_IMAGES_MAX, `Tối đa ${GUEST_DAILY_IMAGES_MAX}.`),

  /**
   * Cảnh báo cho quản lý qua Zalo (D187): bot nhắn vào Zalo của các tài khoản web được chọn khi token kie.ai xuống thấp, một Zalo
   * cá nhân mất kết nối, kie.ai báo lỗi quá nhiều hoặc máy chủ có vấn đề. Mặc định TẮT cho tới khi chọn người nhận.
   */
  alertEnabled: z.boolean(),
  /** Tài khoản web (quản lý) nhận cảnh báo; mỗi người nhận qua Zalo đã ghép nối của mình (bot trước, Zalo cá nhân sau). */
  alertUserIds: z.array(z.string().trim().min(1).max(40)).max(20, "Tối đa 20 người nhận cảnh báo."),
  /** Sự cố chưa hết thì nhắc lại sau mỗi bao nhiêu giờ. */
  alertRepeatHours: z.coerce.number().int("Phải là số nguyên.").min(1, "Tối thiểu 1 giờ.").max(72, "Tối đa 72 giờ."),
  alertCredits: z.boolean(),
  /** Báo khi số dư kie.ai thấp hơn mức này (token). */
  alertCreditsBelow: z.coerce.number().min(0, "Không được âm.").max(100_000_000, "Quá lớn."),
  alertAccounts: z.boolean(),
  /** Zalo cá nhân mất kết nối quá bao nhiêu phút mới báo (kết nối thường tự nối lại trong vài giây). */
  alertAccountGraceMin: z.coerce.number().int("Phải là số nguyên.").min(1, "Tối thiểu 1 phút.").max(120, "Tối đa 120 phút."),
  alertKie: z.boolean(),
  /** Báo khi có từ chừng này ảnh lỗi do kie.ai trong khoảng theo dõi... */
  alertKieErrors: z.coerce.number().int("Phải là số nguyên.").min(2, "Tối thiểu 2 ảnh lỗi.").max(500, "Tối đa 500 ảnh lỗi."),
  /** ...tính trong bao nhiêu phút gần nhất... */
  alertKieWindowMin: z.coerce.number().int("Phải là số nguyên.").min(5, "Tối thiểu 5 phút.").max(1440, "Tối đa 1440 phút."),
  /** ...và chiếm từ chừng này phần trăm số ảnh đã có kết quả trong khoảng đó. */
  alertKieRatePct: z.coerce.number().int("Phải là số nguyên.").min(10, "Tối thiểu 10%.").max(100, "Tối đa 100%."),
  alertSystem: z.boolean(),
});

export type ZaloSettings = z.infer<typeof zaloSettingsSchema>;

export const ZALO_SETTING_DEFAULTS: ZaloSettings = {
  enabled: true,
  inbox: false, // tạm ẩn Hộp thư Zalo (D117); bật lại bằng công tắc ở Hệ thống > Cấu hình hoặc Kết nối > Zalo > Cài đặt chung > Trợ lý AI
  aiDraft: true,
  groupSend: true,
  pairing: true,
  commands: true,
  agent: false,
  envBotRole: "FULL",
  agentTagName: "",
  chatModel: "gpt-5-2",
  chatFallbackModel: "",
  requestAnalysis: true, // chưa có khóa Anthropic thì bật cũng không làm gì: trợ lý chạy như trước
  analysisModel: "claude-opus-5-6",
  resultAdvice: true, // kho kiến thức chưa có bài "Lưu ý kỹ thuật" nào thì bật cũng không làm gì
  chatDailyMax: 100,
  enabledCommands: ["help", "status", "today", "reset"],
  contextMessages: 12,
  care: false,
  careWeather: true,
  careAutoRun: false,
  careLocationName: "Hà Nội",
  careLatitude: 21.0285,
  careLongitude: 105.8542,
  careHorizonDays: 2,
  careLogoDailyMax: 5,
  captionTemplate: "{thuong_hieu} · {khach}\n{nhan}\nSale: {sale}",
  sendGapMs: 600,
  pinFeed: true, // không có board và nhóm nào được đánh dấu thì bật cũng không làm gì
  pinFeedCaption: DEFAULT_PIN_FEED_CAPTION,
  pinFeedIntervalSec: DEFAULT_PIN_FEED_INTERVAL_SEC,
  groupFeedText: DEFAULT_GROUP_FEED_TEXT,
  groupFeedDailyMax: DEFAULT_GROUP_FEED_DAILY,
  groupFeedColorFrom: "logo",
  groupFeedRestyle: true,
  groupFeedSlots: DEFAULT_GROUP_FEED_SLOTS,
  groupGuestAccess: "FULL",
  groupGuestDailyImages: DEFAULT_GUEST_DAILY_IMAGES,
  alertEnabled: false,
  alertUserIds: [],
  alertRepeatHours: ALERT_DEFAULTS.repeatHours,
  alertCredits: true,
  alertCreditsBelow: ALERT_DEFAULTS.creditsBelow,
  alertAccounts: true,
  alertAccountGraceMin: ALERT_DEFAULTS.accountGraceMin,
  alertKie: true,
  alertKieErrors: ALERT_DEFAULTS.kieErrors,
  alertKieWindowMin: ALERT_DEFAULTS.kieWindowMin,
  alertKieRatePct: ALERT_DEFAULTS.kieRatePct,
  alertSystem: true,
};

const KEY_PREFIX = "zalo.";

/** Đọc cấu hình Zalo; giá trị thiếu hoặc sai thì dùng mặc định. */
export async function getZaloSettings(): Promise<ZaloSettings> {
  const rows = await db.setting.findMany({ where: { key: { startsWith: KEY_PREFIX } } });
  const merged: Record<string, unknown> = { ...ZALO_SETTING_DEFAULTS };
  for (const row of rows) {
    const name = row.key.slice(KEY_PREFIX.length);
    if (name in ZALO_SETTING_DEFAULTS) {
      const field = zaloSettingsSchema.shape[name as keyof ZaloSettings];
      if (field.safeParse(row.value).success) merged[name] = row.value;
    }
  }
  const settings = merged as ZaloSettings;
  settings.groupFeedText = normalizeFeedText(settings.groupFeedText);
  return settings;
}

export async function saveZaloSettings(values: ZaloSettings): Promise<void> {
  await db.$transaction(
    Object.entries(values).map(([name, value]) =>
      db.setting.upsert({
        where: { key: KEY_PREFIX + name },
        create: { key: KEY_PREFIX + name, value: value as never },
        update: { value: value as never },
      }),
    ),
  );
}

/**
 * Cập nhật một phần cấu hình (mỗi trang cài đặt chỉ gửi phần của mình). Trộn với giá trị hiện tại, kiểm tra cả bộ rồi chỉ lưu phần được gửi.
 * Trả về thông báo lỗi đầu tiên nếu không hợp lệ.
 */
export async function updateZaloSettings(patch: Partial<ZaloSettings>): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = await getZaloSettings();
  const parsed = zaloSettingsSchema.safeParse({ ...current, ...patch });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const names = Object.keys(patch).filter((k) => k in ZALO_SETTING_DEFAULTS) as (keyof ZaloSettings)[];
  await db.$transaction(
    names.map((name) =>
      db.setting.upsert({
        where: { key: KEY_PREFIX + name },
        create: { key: KEY_PREFIX + name, value: parsed.data[name] as never },
        update: { value: parsed.data[name] as never },
      }),
    ),
  );
  return { ok: true };
}

/** Gửi ảnh vào nhóm Zalo dùng được = có ít nhất một bot đã kết nối + công tắc tổng + công tắc "gửi nhóm" đều bật. */
export async function groupSendEnabled(): Promise<boolean> {
  if (!(await isZaloConfigured())) return false;
  const s = await getZaloSettings();
  return s.enabled && s.groupSend;
}
