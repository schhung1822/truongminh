import { beforeEach, describe, expect, it, vi } from "vitest";

const WEB = "sk-ant-api03-khoa-nhap-tren-web-AAAA";
const WEB2 = "sk-ant-api03-khoa-moi-vua-doi-xong-CCCC";
const ENV = "sk-ant-api03-khoa-trong-file-env-BBBB";

const m = vi.hoisted(() => ({
  row: null as { key: string; value: unknown } | null,
  envKey: undefined as string | undefined,
  reads: 0,
  failRead: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ ANTHROPIC_API_KEY: m.envKey }) }));
// mã hóa giả: đủ để thấy thứ ghi vào CSDL KHÔNG phải khóa trần, và giải mã sai thì ném lỗi như bản thật
vi.mock("@/lib/crypto/secret-box", () => ({
  encryptSecret: (plain: string) => `v1:${Buffer.from(plain).toString("base64")}`,
  decryptSecret: (boxed: string) => {
    if (!boxed.startsWith("v1:")) throw new Error("Không giải mã được.");
    return Buffer.from(boxed.slice(3), "base64").toString("utf8");
  },
}));
vi.mock("@/lib/db", () => ({
  db: {
    setting: {
      findUnique: vi.fn(async () => {
        m.reads++;
        if (m.failRead) throw new Error("CSDL không trả lời");
        return m.row;
      }),
      upsert: vi.fn(async ({ where, create }: { where: { key: string }; create: { key: string; value: unknown } }) => {
        m.row = { key: where.key, value: create.value };
        return m.row;
      }),
      deleteMany: vi.fn(async () => {
        const count = m.row ? 1 : 0;
        m.row = null;
        return { count };
      }),
    },
  },
}));

import { ANTHROPIC_KEY_SETTING } from "./anthropic-key-core";
import { clearAnthropicKey, forgetAnthropicKey, resolveAnthropicKey, saveAnthropicKey } from "./anthropic-key";

beforeEach(() => {
  m.row = null;
  m.envKey = undefined;
  m.reads = 0;
  m.failRead = false;
  forgetAnthropicKey();
});

describe("khóa Anthropic nhập trên web (D201)", () => {
  it("chưa nhập ở đâu: không có khóa", async () => {
    expect(await resolveAnthropicKey()).toMatchObject({ key: null, source: null, broken: false, envSet: false });
  });

  it("chỉ có trong .env: dùng khóa .env như trước", async () => {
    m.envKey = ENV;
    expect(await resolveAnthropicKey()).toMatchObject({ key: ENV, source: "env", hint: "BBBB" });
  });

  it("lưu khóa: ghi vào đúng dòng cấu hình, đã MÃ HÓA, kèm 4 ký tự cuối và người lưu", async () => {
    await saveAnthropicKey(WEB, "Quản trị");
    expect(m.row?.key).toBe(ANTHROPIC_KEY_SETTING);
    const value = m.row?.value as { enc: string; hint: string; savedAt: string; savedBy: string };
    expect(value.hint).toBe("AAAA");
    expect(value.savedBy).toBe("Quản trị");
    expect(Number.isNaN(new Date(value.savedAt).getTime())).toBe(false);
    // khóa trần không được nằm trong thứ ghi vào CSDL
    expect(JSON.stringify(m.row)).not.toContain(WEB);
    expect(value.enc.startsWith("v1:")).toBe(true);
  });

  it("lưu xong là dùng được NGAY, không chờ hết hạn nhớ và đứng trước khóa .env", async () => {
    m.envKey = ENV;
    expect((await resolveAnthropicKey()).key).toBe(ENV); // đã nhớ "đang dùng khóa .env"
    await saveAnthropicKey(WEB, "Quản trị");
    expect(await resolveAnthropicKey()).toMatchObject({ key: WEB, source: "web", hint: "AAAA", savedBy: "Quản trị", envSet: true });
  });

  it("đổi khóa: lượt đọc kế tiếp thấy khóa mới", async () => {
    await saveAnthropicKey(WEB, "Quản trị");
    expect((await resolveAnthropicKey()).key).toBe(WEB);
    await saveAnthropicKey(WEB2, "Quản trị");
    expect(await resolveAnthropicKey()).toMatchObject({ key: WEB2, hint: "CCCC" });
  });

  it("gỡ khóa: quay về khóa .env, không có .env thì hết khóa", async () => {
    m.envKey = ENV;
    await saveAnthropicKey(WEB, "Quản trị");
    await clearAnthropicKey();
    expect(m.row).toBeNull();
    expect(await resolveAnthropicKey()).toMatchObject({ key: ENV, source: "env" });
    m.envKey = undefined;
    forgetAnthropicKey();
    expect(await resolveAnthropicKey()).toMatchObject({ key: null, source: null });
  });

  it("nhớ kết quả 15 giây: nhiều lượt chat liền nhau chỉ hỏi CSDL một lần, quá hạn thì hỏi lại", async () => {
    await saveAnthropicKey(WEB, "Quản trị");
    const t0 = 1_000_000;
    await resolveAnthropicKey(t0);
    await resolveAnthropicKey(t0 + 5_000);
    await resolveAnthropicKey(t0 + 14_999);
    expect(m.reads).toBe(1);
    await resolveAnthropicKey(t0 + 15_000);
    expect(m.reads).toBe(2);
  });

  it("tiến trình khác đổi khóa (không gọi forget ở đây): thấy khóa mới sau khi hết hạn nhớ", async () => {
    await saveAnthropicKey(WEB, "Quản trị");
    const t0 = 2_000_000;
    expect((await resolveAnthropicKey(t0)).key).toBe(WEB);
    // tiến trình khác ghi thẳng vào CSDL
    m.row = { key: ANTHROPIC_KEY_SETTING, value: { enc: `v1:${Buffer.from(WEB2).toString("base64")}`, hint: "CCCC", savedAt: null, savedBy: null } };
    expect((await resolveAnthropicKey(t0 + 10_000)).key).toBe(WEB);
    expect((await resolveAnthropicKey(t0 + 16_000)).key).toBe(WEB2);
  });

  it("khóa đã lưu không giải mã được: báo hỏng, dùng tạm khóa .env", async () => {
    m.envKey = ENV;
    m.row = { key: ANTHROPIC_KEY_SETTING, value: { enc: "du-lieu-ma-hoa-bang-khoa-cu", hint: "AAAA", savedAt: null, savedBy: null } };
    expect(await resolveAnthropicKey()).toMatchObject({ key: ENV, source: "env", broken: true });
  });

  it("CSDL không đọc được: giữ khóa đang nhớ; chưa từng đọc được thì dùng khóa .env, và lượt sau hỏi lại", async () => {
    m.envKey = ENV;
    await saveAnthropicKey(WEB, "Quản trị");
    const t0 = 3_000_000;
    expect((await resolveAnthropicKey(t0)).key).toBe(WEB);
    m.failRead = true;
    expect((await resolveAnthropicKey(t0 + 20_000)).key).toBe(WEB); // hết hạn nhớ, CSDL lỗi: giữ khóa cũ
    forgetAnthropicKey();
    expect(await resolveAnthropicKey(t0 + 21_000)).toMatchObject({ key: ENV, source: "env" }); // chưa có gì để giữ: dùng .env
    m.failRead = false;
    expect((await resolveAnthropicKey(t0 + 22_000)).key).toBe(WEB); // không nhớ kết quả lỗi: lượt sau đọc lại được ngay
  });
});
