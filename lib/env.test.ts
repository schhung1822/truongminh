import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const base = { DATABASE_URL: "mysql://u:p@127.0.0.1:3306/db", APP_URL: "https://web.example.test" };

describe("parseEnv", () => {
  it("chỉ cần các biến bắt buộc, phần còn lại lấy mặc định", () => {
    const env = parseEnv(base);
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(env.IMAGE_PROVIDER).toBe("mock");
    expect(env.ZALO_API_BASE).toBe("https://bot-api.zaloplatforms.com");
    expect(env.ZALO_BOT_TOKEN).toBeUndefined();
    expect(env.KIE_CALLBACK_ENABLED).toBe(false);
  });

  it('biến không bắt buộc để trống (TEN="") giống hệt không có dòng đó: bỏ token Zalo khỏi .env không làm sập hệ thống', () => {
    // đúng tình huống đã gặp trên máy chủ: xóa trắng token và chuỗi bí mật webhook của bot đặt trong .env
    const env = parseEnv({ ...base, ZALO_BOT_TOKEN: "", ZALO_WEBHOOK_SECRET: "" });
    expect(env.ZALO_BOT_TOKEN).toBeUndefined();
    expect(env.ZALO_WEBHOOK_SECRET).toBeUndefined();
    // mọi dòng mà file .env.example ghi sẵn là "" đều phải qua
    const blank = parseEnv({
      ...base,
      ZALO_ACCOUNT_KEY: "",
      ZALO_CARE_CRON_SECRET: "  ",
      FB_CRON_SECRET: "",
      PINTEREST_SYNC_CRON_SECRET: "",
      PINTEREST_CLIENT_ID: "",
      KIE_API_KEY: "",
      KIE_CALLBACK_SECRET: "",
      R2_PUBLIC_URL: "",
    });
    expect(blank.ZALO_ACCOUNT_KEY).toBeUndefined();
    expect(blank.ZALO_CARE_CRON_SECRET).toBeUndefined();
    expect(blank.R2_PUBLIC_URL).toBeUndefined();
  });

  it("biến có giá trị mặc định mà để trống thì dùng mặc định", () => {
    const env = parseEnv({ ...base, ZALO_API_BASE: "", KIE_API_BASE: "", STORAGE_DRIVER: "", STORAGE_NEVER_DELETE: "", APP_TIMEZONE: "" });
    expect(env.ZALO_API_BASE).toBe("https://bot-api.zaloplatforms.com");
    expect(env.KIE_API_BASE).toBe("https://api.kie.ai");
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(env.STORAGE_NEVER_DELETE).toBe(false);
    expect(env.APP_TIMEZONE).toBe("Asia/Ho_Chi_Minh");
  });

  it("biến bắt buộc để trống vẫn báo lỗi, kể rõ tên biến", () => {
    expect(() => parseEnv({ ...base, DATABASE_URL: "" })).toThrow(/DATABASE_URL: Thiếu DATABASE_URL/);
    expect(() => parseEnv({ ...base, APP_URL: "" })).toThrow(/APP_URL/);
    expect(() => parseEnv({})).toThrow(/Cấu hình môi trường \(\.env\) chưa đúng/);
  });

  it("giá trị CÓ điền nhưng sai vẫn bị bắt, câu báo bằng tiếng Việt và nói cách sửa", () => {
    expect(() => parseEnv({ ...base, ZALO_WEBHOOK_SECRET: "ngan" })).toThrow(/ZALO_WEBHOOK_SECRET: cần từ 8 đến 256 ký tự/);
    expect(() => parseEnv({ ...base, ZALO_ACCOUNT_KEY: "ngan" })).toThrow(/ZALO_ACCOUNT_KEY: cần từ 16 ký tự/);
    expect(() => parseEnv({ ...base, ZALO_CARE_CRON_SECRET: "ngan" })).toThrow(/bỏ trống = tắt/);
    expect(() => parseEnv({ ...base, ZALO_API_BASE: "không phải địa chỉ" })).toThrow(/ZALO_API_BASE/);
    expect(parseEnv({ ...base, ZALO_WEBHOOK_SECRET: "du-dai-8-ky-tu" }).ZALO_WEBHOOK_SECRET).toBe("du-dai-8-ky-tu");
  });

  it("các kiểm tra chéo vẫn chạy sau khi bỏ giá trị trống", () => {
    expect(() => parseEnv({ ...base, IMAGE_PROVIDER: "kie", KIE_API_KEY: "" })).toThrow(/chưa có KIE_API_KEY/);
    expect(() => parseEnv({ ...base, STORAGE_DRIVER: "r2", R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "", R2_SECRET_ACCESS_KEY: "c", R2_BUCKET: "d", R2_PUBLIC_URL: "" })).toThrow(/thiếu trong \.env: R2_ACCESS_KEY_ID, R2_PUBLIC_URL/);
    expect(() => parseEnv({ ...base, KIE_CALLBACK_ENABLED: "true", KIE_CALLBACK_SECRET: "" })).toThrow(/chưa có KIE_CALLBACK_SECRET/);
  });
});
