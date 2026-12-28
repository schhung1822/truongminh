import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { AnthropicChat, fetchImageSource, isAnthropicModel, sniffImageType, supportsEffort, toAnthropicRequest, toAnthropicTools, toChatError } from "./anthropic-chat";
import { ChatError } from "./chat-error";
import { chatIssueKind } from "./notice";
import { RoutingChat } from "./routing";
import type { ChatMessage, ChatProvider } from "./chat";

const t = (text: string) => ({ type: "text" as const, text });
const img = (url: string) => ({ type: "image_url" as const, image_url: { url } });
const fakeImage = async (url: string) => ({ type: "url" as const, url });

describe("chọn đường gọi theo tên model", () => {
  it("chỉ tên bắt đầu bằng claude- đi Anthropic", () => {
    expect(isAnthropicModel("claude-haiku-5-5")).toBe(true);
    expect(isAnthropicModel("  Claude-Sonnet-5-5 ")).toBe(true);
    expect(isAnthropicModel("gpt-5-2")).toBe(false);
    expect(isAnthropicModel("gemini-4-argon")).toBe(false);
  });

  it("chỉ họ model 5.x nhận tham số effort", () => {
    for (const m of ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-5", "claude-opus-5-5", "claude-fable-5-2"]) expect(supportsEffort(m)).toBe(true);
    for (const m of ["claude-haiku-4-5", "claude-sonnet-4-6", "claude-opus-4-8", "gpt-5-2"]) expect(supportsEffort(m)).toBe(false);
  });
});

describe("toAnthropicRequest", () => {
  it("gộp lời dặn hệ thống thành một chuỗi, giữ thứ tự tin của người dùng và AI", async () => {
    const msgs: ChatMessage[] = [
      { role: "system", content: [t("Bạn là trợ lý."), t("Trả lời JSON.")] },
      { role: "user", content: [t("làm catalog")] },
      { role: "assistant", content: [t('{"tool":"tao_catalog"}')] },
      { role: "user", content: [t("kết quả: xong")] },
    ];
    const r = await toAnthropicRequest(msgs, fakeImage);
    expect(r.system).toBe("Bạn là trợ lý.\n\nTrả lời JSON.");
    expect(r.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("đổi ảnh trong tin người dùng thành khối ảnh, bỏ ảnh nằm trong tin của AI", async () => {
    const resolve = vi.fn(async (url: string) => ({ type: "url" as const, url }));
    const r = await toAnthropicRequest(
      [
        { role: "user", content: [t("đây là logo"), img("https://x/logo.jpg")] },
        { role: "assistant", content: [t("ok"), img("https://x/khong-gui.jpg")] },
        { role: "user", content: [t("tiếp")] },
      ],
      resolve,
    );
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(r.messages[0].content).toEqual([
      { type: "text", text: "đây là logo" },
      { type: "image", source: { type: "url", url: "https://x/logo.jpg" } },
    ]);
    expect(r.messages[1].content).toEqual([{ type: "text", text: "ok" }]);
  });

  it("bỏ khối chữ rỗng (Anthropic từ chối) và tin chỉ có khối rỗng", async () => {
    const r = await toAnthropicRequest(
      [
        { role: "user", content: [t("   "), t("a")] },
        { role: "assistant", content: [t("")] },
        { role: "user", content: [t("b")] },
      ],
      fakeImage,
    );
    expect(r.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "a" }] },
      { role: "user", content: [{ type: "text", text: "b" }] },
    ]);
  });

  it("thiếu tin người dùng ở đầu hoặc thừa tin AI ở cuối thì đệm một câu ngắn", async () => {
    const r = await toAnthropicRequest([{ role: "assistant", content: [t("xin chào")] }], fakeImage);
    expect(r.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("không có gì để gửi thì báo lỗi rõ ràng, không gọi mạng", async () => {
    await expect(toAnthropicRequest([{ role: "system", content: [t("chỉ có lời dặn")] }], fakeImage)).rejects.toMatchObject({ code: 400 });
  });
});

describe("đọc ảnh", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

  it("nhận ra định dạng từ byte đầu", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(png)).toBe("image/png");
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe("image/gif");
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImageType(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("tải địa chỉ công khai về gửi dạng base64, kể cả khi máy chủ khai sai kiểu tệp", async () => {
    const fetcher = vi.fn(async () => new Response(png, { status: 200, headers: { "content-type": "application/octet-stream" } }));
    const s = await fetchImageSource("https://kie.example/f/a.png", fetcher as unknown as typeof fetch);
    expect(s).toEqual({ type: "base64", media_type: "image/png", data: Buffer.from(png).toString("base64") });
  });

  it("tải không được, không phải ảnh hoặc quá lớn thì gửi nguyên địa chỉ", async () => {
    const url = "https://kie.example/f/a.bin";
    const notOk = vi.fn(async () => new Response("no", { status: 403 }));
    expect(await fetchImageSource(url, notOk as unknown as typeof fetch)).toEqual({ type: "url", url });
    const notImage = vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4])));
    expect(await fetchImageSource(url, notImage as unknown as typeof fetch)).toEqual({ type: "url", url });
    const boom = vi.fn(async () => {
      throw new Error("mạng đứt");
    });
    expect(await fetchImageSource(url, boom as unknown as typeof fetch)).toEqual({ type: "url", url });
  });

  it("ảnh dạng data URL đi thẳng, không gọi mạng", async () => {
    const fetcher = vi.fn();
    const s = await fetchImageSource("data:image/jpeg;base64,AAAA", fetcher as unknown as typeof fetch);
    expect(s).toEqual({ type: "base64", media_type: "image/jpeg", data: "AAAA" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("toChatError: cùng bộ mã với KieChat để câu báo cho người dùng không đổi", () => {
  const api = (status: number, message: string) =>
    Anthropic.APIError.generate(status, { type: "error", error: { type: "x", message } }, message, new Headers());

  it("khóa sai, sai model, thiếu quyền", () => {
    expect(toChatError(api(401, "invalid x-api-key"))).toMatchObject({ code: 401, retryable: false });
    expect(toChatError(api(404, "model: claude-xyz"))).toMatchObject({ code: 404, retryable: false });
    expect(toChatError(api(403, "forbidden"))).toMatchObject({ code: 403, retryable: false });
    expect(chatIssueKind(401)).toBe("setup");
    expect(chatIssueKind(404)).toBe("setup");
  });

  it("hết tiền: Anthropic báo bằng HTTP 400 nên phải đổi thành 402", () => {
    const e = toChatError(api(400, "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."));
    expect(e).toMatchObject({ code: 402, retryable: false });
    expect(chatIssueKind(e.code, e.message)).toBe("tokens");
  });

  it("yêu cầu sai: báo thẳng, không thử lại", () => {
    expect(toChatError(api(400, "messages: text content blocks must be non-empty"))).toMatchObject({ code: 400, retryable: false });
    expect(chatIssueKind(400)).toBe("rejected");
  });

  it("giới hạn tốc độ, quá tải (529), lỗi 5xx: thử lại được và xếp loại 'máy chủ AI quá tải'", () => {
    for (const status of [429, 500, 503, 529]) {
      const e = toChatError(api(status, "overloaded"));
      expect(e.retryable).toBe(true);
      expect(chatIssueKind(e.code, e.message)).toBe("busy");
    }
  });

  it("mất kết nối và hết thời gian: mã 0, thử lại được", () => {
    expect(toChatError(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ code: 0, retryable: true });
    expect(toChatError(new Anthropic.APIUserAbortError())).toMatchObject({ code: 0, retryable: true });
    expect(toChatError(new Anthropic.APIConnectionError({ message: "x", cause: new TypeError("fetch failed") }))).toMatchObject({ code: 0, retryable: true });
  });

  it("lỗi không phải của SDK thì không bao giờ thử lại; ChatError có sẵn giữ nguyên", () => {
    expect(toChatError(new TypeError("bug"))).toMatchObject({ code: 500, retryable: false });
    const own = new ChatError("x", 429, true);
    expect(toChatError(own)).toBe(own);
  });
});

describe("AnthropicChat.complete", () => {
  const reply = (over: Record<string, unknown> = {}) => ({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: ' {"say":"xong"} ' }],
    usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...over,
  });
  const make = (res: unknown, effort?: "low" | "medium" | "high") => {
    const create = vi.fn<(body: Record<string, unknown>, opts: { signal: AbortSignal }) => Promise<unknown>>(async () => {
      if (res instanceof Error) throw res;
      return res;
    });
    const chat = new AnthropicChat("sk-test", { client: { messages: { create } } as unknown as Anthropic, resolveImage: fakeImage, effort });
    return { chat, create };
  };
  const input = (model: string) => ({ model, messages: [{ role: "system" as const, content: [t("dặn")] }, { role: "user" as const, content: [t("chào")] }] });

  it("gửi đúng yêu cầu: system riêng, effort cho model 5.x, không có tham số lấy mẫu", async () => {
    const { chat, create } = make(reply(), "low");
    const r = await chat.complete(input("claude-haiku-5-5"));
    expect(r).toEqual({ text: '{"say":"xong"}', promptTokens: 100, completionTokens: 20, billed: { input: 100, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 20 } });
    const [body, opts] = create.mock.calls[0];
    expect(body).toMatchObject({ model: "claude-haiku-5-5", system: "dặn", output_config: { effort: "low" } });
    expect(body.max_tokens).toBeGreaterThanOrEqual(8000);
    for (const k of ["temperature", "top_p", "top_k", "thinking", "prefill"]) expect(body).not.toHaveProperty(k);
    expect(opts.signal).toBeInstanceOf(AbortSignal);
  });

  it("model cũ hơn 5.x không bị gửi effort (sẽ bị Anthropic từ chối)", async () => {
    const { chat, create } = make(reply());
    await chat.complete(input("claude-haiku-4-5"));
    expect(create.mock.calls[0][0]).not.toHaveProperty("output_config");
  });

  it("bỏ phần 'thinking', chỉ lấy chữ trả lời", async () => {
    const { chat } = make(reply({ content: [{ type: "thinking", thinking: "...", signature: "s" }, { type: "text", text: "A" }, { type: "text", text: "B" }] }));
    expect((await chat.complete(input("claude-haiku-5-5"))).text).toBe("AB");
  });

  it("tính cả token đọc từ bộ nhớ đệm vào số token đầu vào", async () => {
    const { chat } = make(reply({ usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 20, cache_read_input_tokens: 70 } }));
    expect(await chat.complete(input("claude-haiku-5-5"))).toMatchObject({ promptTokens: 100, completionTokens: 5 });
  });

  it("báo số token của từng lượt cho sổ mức dùng, tách phần ghi đệm 5 phút và 1 giờ (D207)", async () => {
    const seen: unknown[] = [];
    const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 50, cache_read_input_tokens: 70, cache_creation: { ephemeral_5m_input_tokens: 20, ephemeral_1h_input_tokens: 30 } };
    const create = vi.fn(async () => reply({ usage }));
    const chat = new AnthropicChat("sk-test", { client: { messages: { create } } as unknown as Anthropic, resolveImage: fakeImage, onUsage: (model, u) => seen.push([model, u]) });
    await chat.complete(input("claude-opus-5-6"));
    expect(seen).toEqual([["claude-opus-5-6", { input: 10, cacheWrite5m: 20, cacheWrite1h: 30, cacheRead: 70, output: 5 }]]);
    // Anthropic không tách thì coi phần ghi đệm là loại 5 phút; hàm ghi sổ hỏng không làm hỏng lượt chat
    const plain = new AnthropicChat("sk-test", {
      client: { messages: { create: vi.fn(async () => reply({ usage: { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 9, cache_read_input_tokens: 0 } })) } } as unknown as Anthropic,
      resolveImage: fakeImage,
      onUsage: (_m, u) => {
        seen.push(u);
        throw new Error("sổ hỏng");
      },
    });
    await expect(plain.complete(input("claude-haiku-5-5"))).resolves.toMatchObject({ completionTokens: 2 });
    expect(seen[1]).toEqual({ input: 1, cacheWrite5m: 9, cacheWrite1h: 0, cacheRead: 0, output: 2 });
  });

  it("trả rỗng thì thử lại được; bị từ chối an toàn thì báo thẳng", async () => {
    await expect(make(reply({ content: [] })).chat.complete(input("claude-haiku-5-5"))).rejects.toMatchObject({ code: 200, retryable: true });
    const refused = make(reply({ stop_reason: "refusal", content: [] })).chat.complete(input("claude-haiku-5-5"));
    await expect(refused).rejects.toMatchObject({ code: 400, retryable: false });
    await expect(refused).rejects.toThrow(/safety/);
  });

  it("lỗi của SDK được quy về ChatError", async () => {
    const e = Anthropic.APIError.generate(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, "Overloaded", new Headers());
    await expect(make(e).chat.complete(input("claude-haiku-5-5"))).rejects.toMatchObject({ code: 529, retryable: true });
  });

  describe("công cụ kiểu chuẩn (bước phân tích yêu cầu tạo ảnh, D200)", () => {
    const tools = [{ name: "tao_catalog", description: "Làm catalog", inputSchema: { type: "object", properties: { logo: { type: "string" } }, additionalProperties: false } }];
    const toolUse = (over: Record<string, unknown> = {}) =>
      reply({ stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "toolu_1", name: "tao_catalog", input: { logo: "Gió" } }], ...over });

    it("không khai công cụ thì yêu cầu không có tools, lời dặn vẫn là một chuỗi (các nơi gọi cũ không đổi gì)", async () => {
      const { chat, create } = make(reply());
      await chat.complete(input("claude-opus-5-6"));
      const body = create.mock.calls[0][0];
      expect(body).not.toHaveProperty("tools");
      expect(body).not.toHaveProperty("tool_choice");
      expect(body.system).toBe("dặn");
    });

    it("đổi inputSchema thành input_schema, không bật strict, không ép tool_choice (model 5.5 trở lên từ chối)", async () => {
      const { chat, create } = make(toolUse());
      await chat.complete({ ...input("claude-opus-5-6"), tools });
      const body = create.mock.calls[0][0];
      expect(body.tools).toEqual([{ name: "tao_catalog", description: "Làm catalog", input_schema: { type: "object", properties: { logo: { type: "string" } }, additionalProperties: false } }]);
      expect(body).not.toHaveProperty("tool_choice");
      expect(toAnthropicTools([])).toBeUndefined();
      expect(toAnthropicTools(undefined)).toBeUndefined();
    });

    it("cacheSystem: lời dặn thành một khối có mốc lưu đệm (giữ được cả phần công cụ đứng trước)", async () => {
      const { chat, create } = make(toolUse());
      await chat.complete({ ...input("claude-opus-5-6"), tools, cacheSystem: true });
      expect(create.mock.calls[0][0].system).toEqual([{ type: "text", text: "dặn", cache_control: { type: "ephemeral" } }]);
    });

    it('cacheSystem "1h": mốc lưu đệm giữ 1 giờ', async () => {
      const { chat, create } = make(toolUse());
      await chat.complete({ ...input("claude-opus-5-6"), tools, cacheSystem: "1h" });
      expect(create.mock.calls[0][0].system).toEqual([{ type: "text", text: "dặn", cache_control: { type: "ephemeral", ttl: "1h" } }]);
    });

    it("trả lời gọi công cụ kèm tham số, kể cả khi AI không viết chữ nào", async () => {
      const { chat } = make(toolUse());
      const r = await chat.complete({ ...input("claude-opus-5-6"), tools });
      expect(r.text).toBe("");
      expect(r.toolCalls).toEqual([{ name: "tao_catalog", input: { logo: "Gió" }, id: "toolu_1" }]);
    });

    it("nhiều bước (D215): gửi lại nguyên văn câu trước, kết quả công cụ đứng đầu tin kế, mốc lưu đệm ở khối cuối", async () => {
      const first = make(toolUse());
      const r = await first.chat.complete({ ...input("claude-opus-5-6"), tools });
      const { chat, create } = make(reply());
      await chat.complete({
        model: "claude-opus-5-6",
        tools,
        cacheSystem: "1h",
        cacheMessages: true,
        messages: [
          ...input("claude-opus-5-6").messages,
          { role: "assistant", content: [], raw: r.raw },
          {
            role: "user",
            content: [t("nói tiếp đi")],
            toolOutputs: [
              { id: "toolu_1", content: [t("đây là ảnh"), { type: "image_url", image_url: { url: "https://x/a.jpg" } }] },
              { id: "toolu_2", content: [t("sai tên")], isError: true },
            ],
          },
        ],
      });
      const messages = create.mock.calls[0][0].messages as { role: string; content: Record<string, unknown>[] }[];
      expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
      // khối nghĩ và lời gọi công cụ giữ y nguyên: sửa một khối là Anthropic từ chối
      expect(messages[1].content).toEqual(toolUse().content);
      expect(messages[2].content.map((b) => b.type)).toEqual(["tool_result", "tool_result", "text"]);
      expect(messages[2].content[0]).toMatchObject({ tool_use_id: "toolu_1", content: [{ type: "text" }, { type: "image" }] });
      expect(messages[2].content[0]).not.toHaveProperty("is_error");
      expect(messages[2].content[1]).toMatchObject({ tool_use_id: "toolu_2", is_error: true });
      // đúng một mốc lưu đệm trong hội thoại, ở khối cuối
      expect(messages.flatMap((m) => m.content).filter((b) => "cache_control" in b)).toEqual([messages[2].content[2]]);
    });

    it("lượt dừng vì lý do khác (hết token, bị cắt) thì không nhận lời gọi công cụ viết dở", async () => {
      const cut = make(toolUse({ stop_reason: "max_tokens" })).chat.complete({ ...input("claude-opus-5-6"), tools });
      await expect(cut).rejects.toMatchObject({ code: 200, retryable: true });
      const { chat } = make(toolUse({ stop_reason: "max_tokens", content: [{ type: "text", text: "em đang" }, { type: "tool_use", id: "toolu_1", name: "tao_catalog", input: {} }] }));
      const r = await chat.complete({ ...input("claude-opus-5-6"), tools });
      expect(r.text).toBe("em đang");
      expect(r.toolCalls).toBeUndefined();
    });

    it("bị từ chối an toàn thì báo lỗi, không chạy công cụ nào", async () => {
      await expect(make(toolUse({ stop_reason: "refusal" })).chat.complete({ ...input("claude-opus-5-6"), tools })).rejects.toMatchObject({ code: 400, retryable: false });
    });

    it("báo số token đọc lại từ bộ đệm để kiểm tra việc lưu đệm có chạy", async () => {
      const { chat } = make(toolUse({ usage: { input_tokens: 300, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000 } }));
      expect(await chat.complete({ ...input("claude-opus-5-6"), tools, cacheSystem: true })).toMatchObject({ promptTokens: 9300, completionTokens: 50, cachedTokens: 9000 });
    });
  });
});

describe("RoutingChat", () => {
  const stub = (label: string): ChatProvider => ({ complete: vi.fn(async () => ({ text: label, promptTokens: 1, completionTokens: 1 })) });
  const messages: ChatMessage[] = [{ role: "user", content: [t("hi")] }];

  it("claude-... đi Anthropic, model khác đi kie.ai", async () => {
    const kie = stub("kie");
    const claude = stub("claude");
    const router = new RoutingChat(kie, () => claude);
    expect((await router.complete({ model: "claude-haiku-5-5", messages })).text).toBe("claude");
    expect((await router.complete({ model: "gpt-5-2", messages })).text).toBe("kie");
  });

  it("chưa có khóa Anthropic: model claude-... báo thiếu cấu hình (loại 'setup'), model khác vẫn chạy bình thường", async () => {
    const kie = stub("kie");
    const router = new RoutingChat(kie, () => null);
    const err = await router.complete({ model: "claude-haiku-5-5", messages }).catch((e) => e);
    expect(err).toBeInstanceOf(ChatError);
    // câu lỗi chỉ đúng chỗ nhập khóa trên web (D201), không còn bảo sửa file .env
    expect(err.message).toMatch(/Kết nối > Claude \(Anthropic\)/);
    expect(err.message).not.toMatch(/\.env/);
    expect(chatIssueKind(err.code, err.message)).toBe("setup");
    expect((await router.complete({ model: "gpt-5-2", messages })).text).toBe("kie");
  });

  it("hỏi bộ gọi Anthropic ở MỖI lượt (D201): vừa nhập khóa trên web là lượt kế tiếp chạy được, đổi khóa là đổi bộ gọi", async () => {
    const kie = stub("kie");
    let current: ChatProvider | null = null;
    const ask = vi.fn(async () => current);
    const router = new RoutingChat(kie, ask);
    await expect(router.complete({ model: "claude-haiku-5-5", messages })).rejects.toBeInstanceOf(ChatError);
    current = stub("khoa-1");
    expect((await router.complete({ model: "claude-haiku-5-5", messages })).text).toBe("khoa-1");
    current = stub("khoa-2");
    expect((await router.complete({ model: "claude-haiku-5-5", messages })).text).toBe("khoa-2");
    expect(ask).toHaveBeenCalledTimes(3);
    // model đi kie.ai không hỏi tới khóa Anthropic
    await router.complete({ model: "gpt-5-2", messages });
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
