import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1, "Thiếu DATABASE_URL"),
  APP_URL: z.url("APP_URL phải là địa chỉ web đầy đủ, ví dụ http://localhost:3000"),
  APP_TIMEZONE: z.string().default("Asia/Ho_Chi_Minh"),
  // "local" = thư mục trên máy chủ; "r2" = Cloudflare R2 (S3-compatible, một bucket public). Xem docs/DECISIONS.md D89.
  STORAGE_DRIVER: z.enum(["local", "r2"]).default("local"),
  // Với "r2" thư mục này vẫn dùng cho file khóa nhỏ (.secret-key của tài khoản Zalo cá nhân), không còn chứa ảnh.
  STORAGE_DIR: z.string().default("./storage"),
  // "true" = máy này KHÔNG BAO GIỜ xóa file khỏi kho ảnh (lệnh xóa bị bỏ qua, file thừa nằm lại). Bật ở máy dev khi nó dùng
  // chung bucket R2 với máy chủ: nếu không, thay hay xóa ảnh ở máy dev sẽ xóa mất file mà CSDL máy chủ còn trỏ tới (D128).
  STORAGE_NEVER_DELETE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  // Cloudflare R2. R2_BUCKET_PUBLIC là tên cũ của biến này, vẫn nhận.
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_BUCKET_PUBLIC: z.string().optional(),
  // Địa chỉ công khai của bucket (https://pub-xxxx.r2.dev hoặc tên miền riêng). Đổi sang tên miền riêng chỉ cần sửa biến này.
  R2_PUBLIC_URL: z.url("R2_PUBLIC_URL phải là địa chỉ đầy đủ, ví dụ https://pub-xxxx.r2.dev").optional(),
  IMAGE_PROVIDER: z.enum(["mock", "kie"]).default("mock"),
  KIE_API_KEY: z.string().optional(),
  KIE_API_BASE: z.url().default("https://api.kie.ai"),
  KIE_UPLOAD_BASE: z.url().default("https://kieai.redpandaai.co"),
  KIE_CALLBACK_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  KIE_CALLBACK_SECRET: z.string().optional(),
  // Khóa API Anthropic, để bộ não chat gọi thẳng Claude thay vì qua kie.ai (D179). Từ D201 khóa nhập ở Hệ thống > Kết nối > Claude
  // (Anthropic) và lưu mã hóa trong CSDL; biến này chỉ là DỰ PHÒNG khi trên web chưa nhập (lib/ai/anthropic-key.ts). Tuyệt đối
  // không để lộ ra trình duyệt.
  ANTHROPIC_API_KEY: z.string().optional(),
  // Mức nỗ lực suy nghĩ của Claude cho mỗi lượt chat: low nhanh và rẻ hơn, high kỹ hơn nhưng chậm và tốn hơn.
  ANTHROPIC_CHAT_EFFORT: z.enum(["low", "medium", "high"]).default("medium"),
  // Bot Zalo (gửi ảnh vào nhóm). Bỏ trống ZALO_BOT_TOKEN = tắt tính năng.
  ZALO_BOT_TOKEN: z.string().optional(),
  ZALO_API_BASE: z.url().default("https://bot-api.zaloplatforms.com"),
  // Chuỗi bí mật (8-256 ký tự) Zalo gửi kèm mỗi webhook trong header X-Bot-Api-Secret-Token.
  ZALO_WEBHOOK_SECRET: z.string().min(8, "cần từ 8 đến 256 ký tự (không dùng bot đặt trong .env thì bỏ trống)").max(256, "tối đa 256 ký tự").optional(),
  // Khóa mã hóa cookie đăng nhập các tài khoản Zalo cá nhân (>= 16 ký tự). Bỏ trống = tự sinh file khóa trong STORAGE_DIR.
  ZALO_ACCOUNT_KEY: z.string().min(16, "cần từ 16 ký tự (bỏ trống thì hệ thống tự sinh khóa)").optional(),
  // Khóa để máy chủ (cron) gọi /api/jobs/zalo-care chạy kịch bản chăm sóc tự động. Bỏ trống = tắt đường gọi này.
  ZALO_CARE_CRON_SECRET: z.string().min(16, "cần từ 16 đến 256 ký tự (bỏ trống = tắt)").max(256, "tối đa 256 ký tự").optional(),
  // Khóa để máy chủ (cron) gọi /api/jobs/fb-retention dọn dữ liệu cũ của module Lead Facebook. Bỏ trống = tắt đường gọi này.
  FB_CRON_SECRET: z.string().min(16, "cần từ 16 đến 256 ký tự (bỏ trống = tắt)").max(256, "tối đa 256 ký tự").optional(),
  // App Pinterest Developer (developers.pinterest.com), dùng để kết nối tài khoản Pinterest của xưởng và đọc board/pin
  // đã lưu. Bỏ trống hai biến này = chưa thể kết nối/đồng bộ Pinterest, không ảnh hưởng phần còn lại. Redirect URI đăng ký ở Pinterest
  // phải là đúng "<APP_URL>/api/pinterest/oauth/callback".
  PINTEREST_CLIENT_ID: z.string().optional(),
  PINTEREST_CLIENT_SECRET: z.string().optional(),
  PINTEREST_INCLUDE_SECRET_BOARDS: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  // Khóa để máy chủ (cron) gọi /api/jobs/pinterest-sync tự động đồng bộ board/pin định kỳ. Bỏ trống = tắt đường gọi này.
  PINTEREST_SYNC_CRON_SECRET: z.string().min(16, "cần từ 16 đến 256 ký tự (bỏ trống = tắt)").max(256, "tối đa 256 ký tự").optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/**
 * Dòng `TEN=""` trong .env nghĩa là "bỏ trống". Với biến KHÔNG bắt buộc (hoặc có giá trị mặc định), bỏ trống phải giống hệt
 * không có dòng đó: file .env.example ghi sẵn các dòng `=""` kèm lời dặn "bỏ trống = tắt". Trước đây chuỗi rỗng vẫn bị kiểm
 * tra độ dài và định dạng (ZALO_WEBHOOK_SECRET tối thiểu 8 ký tự, ZALO_API_BASE phải là địa chỉ web...), nên xóa trắng token
 * Zalo trong .env làm getEnv ném lỗi và CẢ hệ thống báo lỗi (gặp trên máy chủ ngày 09/12/2026, D148).
 * Biến bắt buộc (DATABASE_URL, APP_URL) để trống thì vẫn báo lỗi như cũ.
 */
function dropBlank(raw: Record<string, string | undefined>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...raw };
  for (const [key, field] of Object.entries(schema.shape)) {
    const value = raw[key];
    if (typeof value === "string" && value.trim() === "" && field.safeParse(undefined).success) out[key] = undefined;
  }
  return out;
}

/** Đọc và kiểm tra biến môi trường (lười: chỉ chạy khi có người dùng tới, không làm hỏng lúc build). */
export function getEnv(): Env {
  return (cached ??= parseEnv(process.env));
}

/** Kiểm tra một bộ biến môi trường, ném lỗi tiếng Việt kể rõ biến nào sai. Tách khỏi getEnv (có bộ nhớ đệm) để kiểm thử. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const parsed = schema.safeParse(dropBlank(raw));
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `- ${i.path.join(".") || "(chung)"}: ${i.message}`,
    );
    throw new Error(
      `Cấu hình môi trường (.env) chưa đúng:\n${lines.join("\n")}\nXem file .env.example để biết cách điền.`,
    );
  }
  const env = parsed.data;
  if (env.IMAGE_PROVIDER === "kie" && !env.KIE_API_KEY) {
    throw new Error('IMAGE_PROVIDER="kie" nhưng chưa có KIE_API_KEY trong .env');
  }
  if (env.KIE_CALLBACK_ENABLED) {
    if (!env.KIE_CALLBACK_SECRET) throw new Error("KIE_CALLBACK_ENABLED=true nhưng chưa có KIE_CALLBACK_SECRET (lấy webhookHmacKey ở kie.ai/settings).");
    if (!env.APP_URL.startsWith("https://")) throw new Error("Callback của kie.ai cần APP_URL là địa chỉ https công khai.");
  }
  if (env.STORAGE_DRIVER === "r2") {
    const missing = (
      [
        ["R2_ACCOUNT_ID", env.R2_ACCOUNT_ID],
        ["R2_ACCESS_KEY_ID", env.R2_ACCESS_KEY_ID],
        ["R2_SECRET_ACCESS_KEY", env.R2_SECRET_ACCESS_KEY],
        ["R2_BUCKET", env.R2_BUCKET || env.R2_BUCKET_PUBLIC],
        ["R2_PUBLIC_URL", env.R2_PUBLIC_URL],
      ] as const
    )
      .filter(([, v]) => !v)
      .map(([k]) => k);
    if (missing.length > 0) throw new Error(`STORAGE_DRIVER="r2" nhưng thiếu trong .env: ${missing.join(", ")}`);
  }
  return env;
}

export type PinterestConfig = { clientId: string; clientSecret: string; redirectUri: string; scopes: readonly string[] };

/** Cấu hình App Pinterest Developer; null = chưa cấu hình nên chưa thể kết nối/đồng bộ. */
export function getPinterestConfig(env: Env = getEnv()): PinterestConfig | null {
  if (!env.PINTEREST_CLIENT_ID || !env.PINTEREST_CLIENT_SECRET) return null;
  const publicScopes = ["boards:read", "pins:read", "user_accounts:read"];
  return {
    clientId: env.PINTEREST_CLIENT_ID,
    clientSecret: env.PINTEREST_CLIENT_SECRET,
    redirectUri: `${env.APP_URL.replace(/\/+$/, "")}/api/pinterest/oauth/callback`,
    scopes: env.PINTEREST_INCLUDE_SECRET_BOARDS ? [...publicScopes, "boards:read_secret", "pins:read_secret"] : publicScopes,
  };
}

export type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string; publicUrl: string };

/** Thông tin kết nối R2 (đã kiểm tra đủ khi STORAGE_DRIVER="r2"); null nếu chưa cấu hình. */
export function getR2Config(env: Env = getEnv()): R2Config | null {
  const bucket = env.R2_BUCKET || env.R2_BUCKET_PUBLIC; // dòng R2_BUCKET trống thì dùng tên cũ R2_BUCKET_PUBLIC
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !bucket || !env.R2_PUBLIC_URL) return null;
  return { accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket, publicUrl: env.R2_PUBLIC_URL.replace(/\/+$/, "") };
}
