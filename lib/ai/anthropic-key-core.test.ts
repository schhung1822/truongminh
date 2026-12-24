import { describe, expect, it } from "vitest";
import { anthropicKeySchema, cleanAnthropicKey, keyHint, parseStoredKey, publicKeyInfo, readKeyState } from "./anthropic-key-core";

const WEB = "sk-ant-api03-khoa-nhap-tren-web-AAAA";
const ENV = "sk-ant-api03-khoa-trong-file-env-BBBB";
/** "Mã hóa" giả cho kiểm thử: bọc chuỗi lại, giải mã thì gỡ ra; dữ liệu lạ thì ném lỗi như secret-box thật. */
const box = (s: string) => `v1:${s}`;
const unbox = (s: string) => {
  if (!s.startsWith("v1:")) throw new Error("Không giải mã được.");
  return s.slice(3);
};
const stored = (key: string) => ({ enc: box(key), hint: keyHint(key), savedAt: "2026-12-23T03:00:00.000Z", savedBy: "Quản trị" });

describe("cleanAnthropicKey: dọn thứ người dùng dán vào ô khóa", () => {
  it("bỏ khoảng trắng và xuống dòng ở hai đầu", () => {
    expect(cleanAnthropicKey(`  ${WEB}\n`)).toBe(WEB);
  });

  it("dán cả dòng trong .env thì chỉ lấy phần khóa, bỏ cả dấu nháy", () => {
    expect(cleanAnthropicKey(`ANTHROPIC_API_KEY="${WEB}"`)).toBe(WEB);
    expect(cleanAnthropicKey(`export ANTHROPIC_API_KEY='${WEB}'`)).toBe(WEB);
    expect(cleanAnthropicKey(`anthropic_api_key = ${WEB}`)).toBe(WEB);
  });

  it("khóa bình thường giữ nguyên", () => {
    expect(cleanAnthropicKey(WEB)).toBe(WEB);
  });
});

describe("anthropicKeySchema: chặn thứ chắc chắn không phải khóa", () => {
  it("nhận khóa bình thường", () => {
    expect(anthropicKeySchema.safeParse(WEB).success).toBe(true);
  });

  it("không bắt phải bắt đầu bằng sk-ant-: đúng sai do Anthropic trả lời lúc kiểm tra", () => {
    expect(anthropicKeySchema.safeParse("mot-chuoi-khoa-kieu-khac-du-dai-123456").success).toBe(true);
  });

  it("từ chối khóa quá ngắn, có khoảng trắng, có chữ có dấu, hoặc dán hai khóa liền nhau", () => {
    expect(anthropicKeySchema.safeParse("sk-ant-ngan").success).toBe(false);
    expect(anthropicKeySchema.safeParse("sk-ant-api03-co khoang trang o giua").success).toBe(false);
    expect(anthropicKeySchema.safeParse("sk-ant-api03-khóa-có-dấu-tiếng-việt").success).toBe(false);
    expect(anthropicKeySchema.safeParse(`${WEB}\n${ENV}`).success).toBe(false);
    expect(anthropicKeySchema.safeParse("x".repeat(301)).success).toBe(false);
  });

  it("câu báo lỗi là tiếng Việt cho người dùng đọc", () => {
    const r = anthropicKeySchema.safeParse("ngan");
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toMatch(/Khóa quá ngắn/);
  });
});

describe("parseStoredKey: đọc dòng đã lưu trong bảng settings", () => {
  it("đọc được dòng đúng hình dạng", () => {
    expect(parseStoredKey(stored(WEB))).toEqual({ enc: box(WEB), hint: "AAAA", savedAt: "2026-12-23T03:00:00.000Z", savedBy: "Quản trị" });
  });

  it("thiếu thông tin phụ thì vẫn đọc được khóa", () => {
    expect(parseStoredKey({ enc: box(WEB) })).toEqual({ enc: box(WEB), hint: "", savedAt: null, savedBy: null });
  });

  it("dòng sai hình dạng coi như chưa có", () => {
    for (const bad of [null, undefined, "", "v1:abc", 5, [], {}, { enc: "" }, { enc: 5 }]) expect(parseStoredKey(bad)).toBeNull();
  });
});

describe("readKeyState: chọn khóa đang dùng", () => {
  it("chưa có ở đâu: không có khóa", () => {
    expect(readKeyState({ stored: null, envKey: undefined, decrypt: unbox })).toEqual({ key: null, source: null, hint: null, savedAt: null, savedBy: null, broken: false, envSet: false });
  });

  it("chỉ có trong .env: dùng khóa .env", () => {
    const s = readKeyState({ stored: null, envKey: ` ${ENV} `, decrypt: unbox });
    expect(s).toMatchObject({ key: ENV, source: "env", hint: "BBBB", broken: false, envSet: true });
  });

  it(".env để trống (chuỗi rỗng) cũng là chưa có", () => {
    expect(readKeyState({ stored: null, envKey: "   ", decrypt: unbox })).toMatchObject({ key: null, source: null, envSet: false });
  });

  it("có cả hai: khóa nhập trên web đứng trước, .env để dự phòng", () => {
    const s = readKeyState({ stored: stored(WEB), envKey: ENV, decrypt: unbox });
    expect(s).toEqual({ key: WEB, source: "web", hint: "AAAA", savedAt: "2026-12-23T03:00:00.000Z", savedBy: "Quản trị", broken: false, envSet: true });
  });

  it("chỉ nhập trên web: dùng khóa web, ghi rõ .env không có", () => {
    expect(readKeyState({ stored: stored(WEB), envKey: undefined, decrypt: unbox })).toMatchObject({ key: WEB, source: "web", envSet: false });
  });

  it("khóa trên web không giải mã được: báo hỏng và dùng tạm khóa .env", () => {
    const s = readKeyState({ stored: { enc: "hong", hint: "AAAA", savedAt: "2026-12-23T03:00:00.000Z", savedBy: "Quản trị" }, envKey: ENV, decrypt: unbox });
    expect(s).toMatchObject({ key: ENV, source: "env", hint: "BBBB", broken: true, envSet: true, savedBy: "Quản trị" });
  });

  it("khóa trên web không giải mã được và .env trống: không có khóa, vẫn báo hỏng để trang Kết nối bảo dán lại", () => {
    const s = readKeyState({ stored: { enc: "hong" }, envKey: undefined, decrypt: unbox });
    expect(s).toMatchObject({ key: null, source: null, hint: null, broken: true, envSet: false });
  });

  it("giải mã ra chuỗi rỗng cũng coi là hỏng", () => {
    expect(readKeyState({ stored: { enc: box("  ") }, envKey: ENV, decrypt: unbox })).toMatchObject({ key: ENV, source: "env", broken: true });
  });

  it("dòng lưu thiếu 4 ký tự cuối thì tự lấy từ khóa", () => {
    expect(readKeyState({ stored: { enc: box(WEB) }, envKey: undefined, decrypt: unbox }).hint).toBe("AAAA");
  });
});

describe("publicKeyInfo: phần đưa ra giao diện", () => {
  it("không bao giờ chứa chính khóa", () => {
    const info = publicKeyInfo(readKeyState({ stored: stored(WEB), envKey: ENV, decrypt: unbox }));
    expect(info).toEqual({ source: "web", hint: "AAAA", savedAt: "2026-12-23T03:00:00.000Z", savedBy: "Quản trị", broken: false, envSet: true });
    expect(JSON.stringify(info)).not.toContain(WEB);
    expect(JSON.stringify(info)).not.toContain(ENV);
    expect("key" in info).toBe(false);
  });

  it("4 ký tự cuối không đủ để đoán khóa", () => {
    expect(keyHint(WEB)).toBe("AAAA");
    expect(keyHint(WEB).length).toBe(4);
  });
});
