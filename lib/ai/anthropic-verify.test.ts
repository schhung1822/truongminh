import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { verifyAnthropicKey } from "./anthropic-verify";

type Client = NonNullable<NonNullable<Parameters<typeof verifyAnthropicKey>[2]>["client"]>;

/** Máy khách giả: `list` và `retrieve` do từng bài kiểm thử quyết định. */
function fake(list: () => Promise<unknown>, retrieve: (id: string) => Promise<unknown> = async () => ({})) {
  const client = { models: { list: vi.fn(list), retrieve: vi.fn(retrieve) } };
  return { client: client as unknown as Client, list: client.models.list, retrieve: client.models.retrieve };
}

function apiError(status: number, message: string) {
  return Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message } }, message, new Headers());
}

describe("verifyAnthropicKey: hỏi Anthropic trước khi lưu khóa (D201)", () => {
  it("khóa dùng được: chỉ gọi lệnh đọc danh sách model (không tính tiền)", async () => {
    const f = fake(async () => ({ data: [] }));
    expect(await verifyAnthropicKey("sk-ant-x", [], { client: f.client })).toEqual({ ok: true, missing: [] });
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.list).toHaveBeenCalledWith({ limit: 1 });
    expect(f.retrieve).not.toHaveBeenCalled();
  });

  it("khóa sai (401): báo không dùng được bằng câu tiếng Việt, kèm mã để nơi gọi gợi ý thêm", async () => {
    const f = fake(async () => {
      throw apiError(401, "invalid x-api-key");
    });
    const r = await verifyAnthropicKey("sk-ant-sai", ["claude-opus-5-6"], { client: f.client });
    expect(r).toMatchObject({ ok: false, code: 401 });
    if (!r.ok) expect(r.error).toMatch(/Khóa Anthropic không hợp lệ/);
    // khóa đã sai thì không hỏi tiếp từng model
    expect(f.retrieve).not.toHaveBeenCalled();
  });

  it("không gọi được Anthropic (mất mạng): cũng là chưa dùng được, mã 0", async () => {
    const f = fake(async () => {
      throw new Anthropic.APIConnectionError({ message: "Connection error." });
    });
    const r = await verifyAnthropicKey("sk-ant-x", [], { client: f.client });
    expect(r).toMatchObject({ ok: false, code: 0 });
    if (!r.ok) expect(r.error).toMatch(/Không kết nối được Anthropic/);
  });

  it("khóa đúng nhưng một model đang đặt không có ở Anthropic: khóa vẫn tính là dùng được, model lạ được nêu tên", async () => {
    const f = fake(
      async () => ({ data: [] }),
      async (id) => {
        if (id === "claude-khong-co") throw apiError(404, "model: claude-khong-co");
        return { id };
      },
    );
    const r = await verifyAnthropicKey("sk-ant-x", ["claude-opus-5-6", "claude-khong-co"], { client: f.client });
    expect(r).toEqual({ ok: true, missing: ["claude-khong-co"] });
  });

  it("hỏi mỗi model một lần, bỏ tên trống và tên trùng", async () => {
    const f = fake(async () => ({ data: [] }));
    await verifyAnthropicKey("sk-ant-x", ["claude-opus-5-6", " claude-opus-5-6 ", "", "claude-haiku-5-5"], { client: f.client });
    expect(f.retrieve.mock.calls.map((c) => c[0])).toEqual(["claude-opus-5-6", "claude-haiku-5-5"]);
  });

  it("hỏi model mà gặp lỗi khác 404 (quá tải, giới hạn tốc độ): không kết luận model thiếu", async () => {
    const f = fake(
      async () => ({ data: [] }),
      async () => {
        throw apiError(529, "Overloaded");
      },
    );
    expect(await verifyAnthropicKey("sk-ant-x", ["claude-opus-5-6"], { client: f.client })).toEqual({ ok: true, missing: [] });
  });
});
