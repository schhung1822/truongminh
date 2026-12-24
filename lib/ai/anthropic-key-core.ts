import { z } from "zod";

/**
 * Phần THUẦN của việc giữ khóa Anthropic (D201): khóa nhập ở Hệ thống > Kết nối > Claude (Anthropic) được lưu MÃ HÓA trong bảng
 * settings; khóa trong .env (ANTHROPIC_API_KEY) chỉ còn là dự phòng khi trên web chưa nhập. File này không đụng CSDL hay khóa mã hóa
 * nên có kiểm thử riêng; phần đọc ghi nằm ở anthropic-key.ts.
 */

/** Dòng trong bảng settings giữ khóa đã mã hóa. Không có tiền tố "zalo." nên không lẫn vào cấu hình Zalo. */
export const ANTHROPIC_KEY_SETTING = "ai.anthropicKey";

/** Thứ nằm trong CSDL: khóa đã mã hóa (lib/crypto/secret-box.ts) và vài thông tin để nhận ra khóa mà không cần giải mã. */
export type StoredAnthropicKey = { enc: string; hint: string; savedAt: string | null; savedBy: string | null };

export type AnthropicKeyState = {
  /** Khóa đang dùng. CHỈ ở máy chủ: không bao giờ gửi xuống trình duyệt, không ghi vào nhật ký. */
  key: string | null;
  /** Khóa đang dùng lấy từ đâu: "web" = nhập ở trang Kết nối, "env" = file .env của máy chủ. */
  source: "web" | "env" | null;
  /** Vài ký tự cuối của khóa đang dùng, đủ để nhận ra, không đủ để dùng. */
  hint: string | null;
  /** Khóa nhập trên web được lưu lúc nào, bởi ai (kể cả khi khóa đó đang không đọc được). */
  savedAt: string | null;
  savedBy: string | null;
  /** Trên web có lưu khóa nhưng không giải mã được (đổi ZALO_ACCOUNT_KEY hoặc mất file .secret-key): phải dán lại khóa. */
  broken: boolean;
  /** File .env có ANTHROPIC_API_KEY. */
  envSet: boolean;
};

/** Thông tin về khóa đưa được ra giao diện: mọi thứ trừ chính khóa. */
export type AnthropicKeyInfo = Omit<AnthropicKeyState, "key">;

export function publicKeyInfo(state: AnthropicKeyState): AnthropicKeyInfo {
  return { source: state.source, hint: state.hint, savedAt: state.savedAt, savedBy: state.savedBy, broken: state.broken, envSet: state.envSet };
}

/** Bốn ký tự cuối của khóa. */
export function keyHint(key: string): string {
  return key.slice(-4);
}

/**
 * Dọn thứ người dùng dán vào: bỏ khoảng trắng đầu cuối, bỏ phần `ANTHROPIC_API_KEY=` nếu lỡ sao chép cả dòng trong .env, bỏ cặp
 * dấu nháy bọc ngoài.
 */
export function cleanAnthropicKey(raw: string): string {
  const s = raw
    .trim()
    .replace(/^(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*/i, "")
    .trim();
  const quoted = /^(["'])(.*)\1$/.exec(s);
  return (quoted ? quoted[2] : s).trim();
}

/**
 * Kiểm sơ bộ hình dạng khóa. Cố ý KHÔNG bắt phải bắt đầu bằng "sk-ant-": khóa đúng hay sai do Anthropic trả lời khi kiểm tra trước
 * lúc lưu, còn ở đây chỉ chặn thứ chắc chắn không phải khóa (quá ngắn, có khoảng trắng, có chữ có dấu).
 */
export const anthropicKeySchema = z
  .string()
  .min(20, "Khóa quá ngắn. Hãy dán nguyên khóa lấy ở trang quản lý của Anthropic.")
  .max(300, "Khóa quá dài. Hãy dán đúng một khóa.")
  .regex(/^[\x21-\x7e]+$/, "Khóa không được chứa khoảng trắng, xuống dòng hay chữ có dấu. Hãy sao chép lại nguyên khóa.");

/** Đọc dòng trong bảng settings; sai hình dạng thì coi như chưa có. */
export function parseStoredKey(value: unknown): StoredAnthropicKey | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.enc !== "string" || !v.enc) return null;
  return {
    enc: v.enc,
    hint: typeof v.hint === "string" ? v.hint.slice(0, 12) : "",
    savedAt: typeof v.savedAt === "string" ? v.savedAt : null,
    savedBy: typeof v.savedBy === "string" ? v.savedBy : null,
  };
}

/**
 * Chọn khóa đang dùng: khóa nhập trên web đứng trước (đó là nơi đổi khóa hằng ngày), không có hoặc không đọc được thì dùng khóa
 * trong .env. `decrypt` ném lỗi khi khóa mã hóa đã đổi.
 */
export function readKeyState(input: { stored: unknown; envKey: string | null | undefined; decrypt: (boxed: string) => string }): AnthropicKeyState {
  const env = input.envKey?.trim() || null;
  const fromEnv = { key: env, source: env ? ("env" as const) : null, hint: env ? keyHint(env) : null, envSet: !!env };
  const row = parseStoredKey(input.stored);
  if (!row) return { ...fromEnv, savedAt: null, savedBy: null, broken: false };
  try {
    const key = input.decrypt(row.enc).trim();
    if (key) return { key, source: "web", hint: row.hint || keyHint(key), savedAt: row.savedAt, savedBy: row.savedBy, broken: false, envSet: !!env };
  } catch {
    // không giải mã được: rơi xuống dùng khóa .env và báo "broken" để trang Kết nối bảo dán lại
  }
  return { ...fromEnv, savedAt: row.savedAt, savedBy: row.savedBy, broken: true };
}
