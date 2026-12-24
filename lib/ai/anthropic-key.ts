import "server-only";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { ANTHROPIC_KEY_SETTING, keyHint, readKeyState, type AnthropicKeyState, type StoredAnthropicKey } from "./anthropic-key-core";

/**
 * Khóa Anthropic đang dùng (D201). Quản trị viên nhập và đổi khóa ở Hệ thống > Kết nối > Claude (Anthropic); khóa lưu MÃ HÓA
 * (AES-256-GCM, lib/crypto/secret-box.ts, cùng cách với token bot Zalo) ở dòng "ai.anthropicKey" của bảng settings. Trên web chưa
 * nhập thì dùng ANTHROPIC_API_KEY trong .env như trước.
 *
 * Đổi khóa có hiệu lực NGAY, không phải khởi động lại: lượt gọi Claude nào cũng hỏi khóa ở đây. Kết quả được nhớ 15 giây để mỗi
 * lượt chat không phải hỏi CSDL; bộ nhớ đó gắn vào globalThis vì Next đóng gói trang quản trị và phần nghe Zalo thành các nhóm mã
 * riêng (xem sharedChatState ở resilient.ts), lưu xong là mọi nhóm mã trong cùng tiến trình thấy khóa mới. Tiến trình khác (nếu
 * có) thấy sau tối đa 15 giây.
 */
const TTL_MS = 15_000;

type Cache = { at: number; state: AnthropicKeyState };
const g = globalThis as unknown as { __truongminhAnthropicKey?: Cache | null };

/** Bỏ kết quả đang nhớ (sau khi lưu hoặc gỡ khóa; kiểm thử cũng dùng). */
export function forgetAnthropicKey(): void {
  g.__truongminhAnthropicKey = null;
}

export async function resolveAnthropicKey(now = Date.now()): Promise<AnthropicKeyState> {
  const hit = g.__truongminhAnthropicKey;
  if (hit && now - hit.at < TTL_MS) return hit.state;
  const envKey = getEnv().ANTHROPIC_API_KEY;
  let stored: unknown;
  try {
    stored = (await db.setting.findUnique({ where: { key: ANTHROPIC_KEY_SETTING } }))?.value ?? null;
  } catch {
    // CSDL không đọc được: giữ khóa đang nhớ (dù đã cũ), chưa từng đọc được thì dùng khóa .env. Không nhớ kết quả này để lượt sau hỏi lại.
    return hit?.state ?? readKeyState({ stored: null, envKey, decrypt: (boxed) => decryptSecret(boxed) });
  }
  const state = readKeyState({ stored, envKey, decrypt: (boxed) => decryptSecret(boxed) });
  g.__truongminhAnthropicKey = { at: now, state };
  return state;
}

/** Lưu khóa nhập trên web (đã được kiểm với Anthropic ở nơi gọi). `savedBy` là tên người lưu, để trang Kết nối ghi lại. */
export async function saveAnthropicKey(key: string, savedBy: string | null): Promise<void> {
  const value: StoredAnthropicKey = { enc: encryptSecret(key), hint: keyHint(key), savedAt: new Date().toISOString(), savedBy };
  await db.setting.upsert({ where: { key: ANTHROPIC_KEY_SETTING }, create: { key: ANTHROPIC_KEY_SETTING, value }, update: { value } });
  forgetAnthropicKey();
}

/** Gỡ khóa nhập trên web: hệ thống quay về khóa trong .env (nếu có). */
export async function clearAnthropicKey(): Promise<void> {
  await db.setting.deleteMany({ where: { key: ANTHROPIC_KEY_SETTING } });
  forgetAnthropicKey();
}
