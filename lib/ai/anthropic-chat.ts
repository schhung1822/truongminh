import Anthropic from "@anthropic-ai/sdk";
import { ChatError } from "./chat-error";
import type { ChatInput, ChatMessage, ChatProvider, ChatResult } from "./chat";

/**
 * Chat AI gọi THẲNG Anthropic (Claude), không qua kie.ai (D179). Dùng làm "bộ não" độc lập với kie.ai: kie.ai chỉ còn tạo ảnh.
 * Cùng giao diện `ChatProvider` với KieChat nên lớp chịu lỗi (resilient.ts: hàng đợi, thử lại, cầu dao, model dự phòng) bọc được
 * y nguyên. Mã lỗi quy về cùng bộ mã với KieChat (401 khóa sai, 402 hết tiền, 404 sai model, 429/5xx/0 là quá tải) để các câu
 * báo cho người dùng (notice.ts) không phải đổi.
 *
 * Phần thuần (đổi tin nhắn, đọc ảnh, xếp loại lỗi) tách ra export để có kiểm thử; lượt gọi mạng nằm gọn trong `complete`.
 */

/** Mức nỗ lực suy nghĩ gửi kèm (chỉ họ model 5.x nhận). Thấp = nhanh và rẻ hơn, cao = kỹ hơn. Đặt ở ANTHROPIC_CHAT_EFFORT. */
export type ChatEffort = "low" | "medium" | "high";

/** Số token của một lượt gọi như Anthropic tính tiền: phần đọc thường, phần ghi vào bộ đệm (giữ 5 phút / 1 giờ), phần đọc từ bộ đệm, phần trả lời. */
export type AnthropicUsage = { input: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number; output: number };

export type AnthropicChatOptions = {
  effort?: ChatEffort;
  /** Gọi sau mỗi lượt trả lời được, để ghi sổ mức dùng (D207). Lỗi trong hàm này bị bỏ qua. */
  onUsage?: (model: string, usage: AnthropicUsage) => void;
  /** Chỉ để kiểm thử: máy khách thay thế. */
  client?: Pick<Anthropic, "messages">;
  /** Chỉ để kiểm thử: hàm lấy ảnh thay thế. */
  resolveImage?: ImageResolver;
};

type ImageSource = Anthropic.ImageBlockParam["source"];
export type ImageResolver = (url: string) => Promise<ImageSource>;

/** Trần số token trả lời của một lượt. Đủ rộng cho kịch bản chăm sóc nhiều ngày và 12 kiểu cách điệu; câu lệnh của trợ lý chỉ vài trăm. */
const MAX_TOKENS = 16_000;
/** Ảnh lớn hơn mức này (Anthropic giới hạn 5 MB mỗi ảnh) thì không tự tải về, để nguyên địa chỉ cho Anthropic tự quyết. */
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;

/** Tên model của Anthropic: cả hệ thống chỉ cần nhìn đầu tên để chọn đường gọi (kie.ai không có model nào tên "claude-..." theo kiểu chat này). */
export function isAnthropicModel(model: string): boolean {
  return /^claude-/i.test(model.trim());
}

/** Họ model 5.x nhận `output_config.effort`; model cũ hơn báo lỗi nếu gửi, nên chỉ gửi cho họ này. */
export function supportsEffort(model: string): boolean {
  return /^claude-(haiku|sonnet|opus|fable|mythos)-5/i.test(model.trim());
}

// ---------------------------------------------------------------------------------------------------------------- ảnh

/** Nhận ra định dạng ảnh Anthropic nhận từ vài byte đầu (kho ảnh tạm có thể trả "application/octet-stream"). */
export function sniffImageType(b: Uint8Array): "image/jpeg" | "image/png" | "image/gif" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

const DATA_URL = /^data:(image\/(?:jpeg|png|gif|webp));base64,([\s\S]+)$/;

/**
 * Ảnh đưa cho AI hiện là địa chỉ công khai (kho ảnh tạm của kie.ai). Tự tải về rồi gửi dạng base64 cho chắc, vì Anthropic tải địa
 * chỉ từ máy của họ và có kho từ chối; tải không được hoặc quá lớn thì gửi nguyên địa chỉ để Anthropic thử.
 */
export async function fetchImageSource(url: string, fetcher: typeof fetch = fetch): Promise<ImageSource> {
  const asUrl: ImageSource = { type: "url", url };
  const data = DATA_URL.exec(url);
  if (data) return { type: "base64", media_type: data[1] as "image/jpeg", data: data[2] };
  if (!/^https?:\/\//i.test(url)) return asUrl;
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS) });
    if (!res.ok) return asUrl;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0 || bytes.length > IMAGE_MAX_BYTES) return asUrl;
    const type = sniffImageType(bytes);
    if (!type) return asUrl;
    return { type: "base64", media_type: type, data: Buffer.from(bytes).toString("base64") };
  } catch {
    return asUrl;
  }
}

// ---------------------------------------------------------------------------------------------------------------- tin nhắn

/**
 * Đổi tin nhắn kiểu của hệ thống (system / user / assistant, mỗi tin nhiều phần chữ và ảnh) sang kiểu Anthropic:
 * lời dặn hệ thống gộp thành một chuỗi `system`; khối chữ rỗng bị bỏ (Anthropic từ chối khối rỗng); ảnh chỉ đi trong tin của người
 * dùng. Anthropic đòi tin đầu là của người dùng và model mới không nhận tin cuối của AI (bắt AI nói tiếp), nên thiếu thì đệm một
 * câu ngắn.
 */
export async function toAnthropicRequest(
  messages: ChatMessage[],
  resolveImage: ImageResolver,
): Promise<{ system: string; messages: Anthropic.MessageParam[] }> {
  const system = messages
    .filter((m) => m.role === "system")
    .flatMap((m) => m.content.flatMap((p) => (p.type === "text" ? [p.text] : [])))
    .join("\n\n")
    .trim();

  const out: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    // câu trả lời trước của AI trong cùng lượt gọi công cụ: gửi lại nguyên văn, không sửa khối nào (khối nghĩ bị sửa là Anthropic từ chối)
    if (m.role === "assistant" && Array.isArray(m.raw)) {
      out.push({ role: "assistant", content: m.raw as Anthropic.ContentBlockParam[] });
      continue;
    }
    const blocks: Anthropic.ContentBlockParam[] = [];
    // kết quả công cụ phải đứng trước mọi khối khác của tin
    for (const r of m.role === "user" ? (m.toolOutputs ?? []) : []) {
      const content: (Anthropic.TextBlockParam | Anthropic.ImageBlockParam)[] = [];
      for (const p of r.content) {
        if (p.type === "image_url") content.push({ type: "image", source: await resolveImage(p.image_url.url) });
        else if (p.text.trim()) content.push({ type: "text", text: p.text });
      }
      blocks.push({ type: "tool_result", tool_use_id: r.id, ...(content.length > 0 ? { content } : {}), ...(r.isError ? { is_error: true } : {}) });
    }
    for (const p of m.content) {
      if (p.type === "text") {
        if (p.text.trim()) blocks.push({ type: "text", text: p.text });
      } else if (m.role === "user") {
        blocks.push({ type: "image", source: await resolveImage(p.image_url.url) });
      }
    }
    if (blocks.length > 0) out.push({ role: m.role, content: blocks });
  }
  if (out.length === 0) throw new ChatError("Không có nội dung nào để gửi cho AI.", 400);
  if (out[0].role !== "user") out.unshift({ role: "user", content: [{ type: "text", text: "(bắt đầu cuộc trò chuyện)" }] });
  if (out[out.length - 1].role !== "user") out.push({ role: "user", content: [{ type: "text", text: "Tiếp tục." }] });
  return { system, messages: out };
}

/** Đặt mốc lưu đệm ở khối cuối của tin cuối: bước sau của cùng lượt đọc lại toàn bộ phần trước từ bộ đệm (D215). */
export function withCachedTail(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const last = messages.at(-1);
  if (!last || last.role !== "user" || !Array.isArray(last.content) || last.content.length === 0) return messages;
  const content = [...last.content];
  content[content.length - 1] = { ...content[content.length - 1], cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam;
  return [...messages.slice(0, -1), { ...last, content }];
}

/**
 * Đổi khai báo công cụ của hệ thống (cùng khuôn với MCP: name, description, inputSchema) sang kiểu Anthropic (input_schema). Không
 * bật chế độ kiểm lược đồ chặt (strict): các lệnh của trợ lý có nhiều tham số tùy chọn hơn mức chế độ đó cho phép, và máy chủ đã tự
 * kiểm tham số bằng zod trước khi chạy lệnh.
 */
export function toAnthropicTools(tools: ChatInput["tools"]): Anthropic.Tool[] | undefined {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((t) => ({ name: t.name, description: t.description, input_schema: { type: "object", ...t.inputSchema } as Anthropic.Tool["input_schema"] }));
}

// ---------------------------------------------------------------------------------------------------------------- lỗi

/** Câu lỗi gốc của Anthropic (trong thân phản hồi), cắt ngắn; không có thì lấy câu của SDK. */
function detailOf(e: Anthropic.APIError): string {
  const body = e.error as { error?: { message?: unknown } } | undefined;
  const msg = typeof body?.error?.message === "string" ? body.error.message : e.message;
  return msg.replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Quy lỗi của SDK Anthropic về ChatError cùng bộ mã với KieChat: `retryable` chỉ với lỗi quá tải, giới hạn tốc độ, 5xx, mất kết
 * nối hay hết thời gian (lớp chịu lỗi dựa vào đó để thử lại và đổi model dự phòng). Anthropic báo hết tiền bằng HTTP 400 kèm câu
 * "credit balance is too low": đổi thành 402 để người dùng nhận đúng câu "hệ thống AI đã hết token".
 */
export function toChatError(e: unknown): ChatError {
  if (e instanceof ChatError) return e;
  if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) {
    return new ChatError("Không kết nối được Anthropic: quá thời gian.", 0, true);
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return new ChatError(`Không kết nối được Anthropic: ${e.cause instanceof Error ? e.cause.name : "lỗi mạng"}.`, 0, true);
  }
  if (e instanceof Anthropic.APIError) {
    const status = e.status ?? 500;
    const detail = detailOf(e);
    const note = detail ? ` (${detail})` : "";
    // Trần chi tiêu tháng của tài khoản: Anthropic trả 429 như giới hạn tốc độ nhưng chờ vài giây không hết, nên xếp cùng loại
    // với hết tiền (402, không thử lại) để lớp chịu lỗi chuyển ngay sang model dự phòng của nhà cung cấp khác (D207).
    if (e.errorCode === "enforced_spend_limit_reached") return new ChatError(`Tài khoản Anthropic đã chạm trần chi tiêu tháng${note}. Nâng trần ở trang của Anthropic hoặc chờ sang kỳ mới.`, 402);
    if (/credit balance|billing|purchase credits/i.test(detail)) return new ChatError(`Tài khoản Anthropic hết tiền${note}. Nạp thêm để bot trả lời.`, 402);
    switch (status) {
      case 401:
        return new ChatError(`Khóa Anthropic không hợp lệ${note}.`, 401);
      case 402:
        return new ChatError(`Tài khoản Anthropic hết tiền${note}. Nạp thêm để bot trả lời.`, 402);
      case 403:
        return new ChatError(`Khóa Anthropic không có quyền dùng model này${note}.`, 403);
      case 404:
        return new ChatError(`Anthropic không có model chat này${note}. Kiểm tra tên model ở Quản trị > Zalo.`, 404);
      case 429:
        return new ChatError(`Anthropic đang giới hạn tốc độ${note}. Thử lại sau ít phút.`, 429, true);
      case 400:
      case 413:
      case 422:
        return new ChatError(`Anthropic từ chối yêu cầu${note}.`, 400);
      default:
        return new ChatError(`Anthropic báo lỗi (mã ${status})${note}.`, status, status >= 500);
    }
  }
  return new ChatError(`Lỗi khi gọi Anthropic: ${e instanceof Error ? e.name : "không rõ"}.`, 500, false);
}

// ---------------------------------------------------------------------------------------------------------------- gọi

export class AnthropicChat implements ChatProvider {
  private readonly client: Pick<Anthropic, "messages">;
  private readonly effort: ChatEffort;
  private readonly resolveImage: ImageResolver;
  private readonly onUsage: AnthropicChatOptions["onUsage"];

  constructor(apiKey: string, opts: AnthropicChatOptions = {}) {
    // maxRetries: 0 vì ResilientChat đã tự thử lại có hạn mức thời gian; để SDK thử thêm sẽ nhân số lần và vượt ngân sách đó.
    this.client = opts.client ?? new Anthropic({ apiKey, maxRetries: 0 });
    this.effort = opts.effort ?? "medium";
    this.resolveImage = opts.resolveImage ?? ((url) => fetchImageSource(url));
    this.onUsage = opts.onUsage;
  }

  async complete(input: ChatInput): Promise<ChatResult> {
    const { system, messages } = await toAnthropicRequest(input.messages, this.resolveImage);
    const tools = toAnthropicTools(input.tools);
    let res: Anthropic.Message;
    try {
      res = await this.client.messages.create(
        {
          model: input.model,
          max_tokens: MAX_TOKENS,
          // Anthropic dựng yêu cầu theo thứ tự tools → system → messages, nên một mốc lưu đệm đặt ở lời dặn hệ thống giữ được cả
          // phần khai báo công cụ đứng trước nó (D200). Phần đó phải giống hệt nhau giữa các lượt thì mới đọc lại được từ bộ đệm.
          ...(system ? { system: input.cacheSystem ? [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const, ...(input.cacheSystem === "1h" ? { ttl: "1h" as const } : {}) } }] : system } : {}),
          messages: input.cacheMessages ? withCachedTail(messages) : messages,
          // Không ép AI phải gọi công cụ (tool_choice any / tool): họ model 5.5 trở lên từ chối tham số đó. AI tự chọn; lời dặn
          // bảo nó luôn gọi, và nơi dùng kiểm lại là đã có lời gọi.
          ...(tools ? { tools } : {}),
          ...(supportsEffort(input.model) ? { output_config: { effort: this.effort } } : {}),
        },
        { signal: input.signal ?? AbortSignal.timeout(60_000) },
      );
    } catch (e) {
      throw toChatError(e);
    }
    const stop = res.stop_reason as string | null;
    // "refusal" là chuỗi hợp lệ của stop_reason từ họ model 5.x: lớp bộ lọc an toàn từ chối, không có chữ để đọc
    if (stop === "refusal") {
      throw new ChatError("Anthropic từ chối yêu cầu vì lý do an toàn (safety).", 400);
    }
    // chỉ lấy khối chữ: khối "thinking" là phần nghĩ của model, không phải câu trả lời
    const out = res.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    // Lời gọi công cụ chỉ đáng tin khi lượt dừng lại ĐỂ gọi công cụ: dừng vì lý do khác (hết số token, bị cắt) có thể để lại một
    // lời gọi viết dở, không được chạy.
    const toolCalls = stop === "tool_use" ? res.content.flatMap((b) => (b.type === "tool_use" ? [{ name: b.name, input: b.input as unknown, id: b.id }] : [])) : [];
    if (!out && toolCalls.length === 0) throw new ChatError("AI không trả về nội dung.", 200, true);
    const u = res.usage;
    const cached = u?.cache_read_input_tokens ?? 0;
    // Anthropic tách phần ghi bộ đệm theo thời hạn giữ (giá khác nhau); không tách thì coi là loại 5 phút
    const billed: AnthropicUsage | null = u
      ? {
          input: u.input_tokens ?? 0,
          cacheWrite5m: u.cache_creation ? (u.cache_creation.ephemeral_5m_input_tokens ?? 0) : (u.cache_creation_input_tokens ?? 0),
          cacheWrite1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
          cacheRead: cached,
          output: u.output_tokens ?? 0,
        }
      : null;
    if (billed && this.onUsage) {
      try {
        this.onUsage(input.model, billed);
      } catch {
        /* ghi sổ hỏng không được làm hỏng lượt chat */
      }
    }
    return {
      text: out,
      promptTokens: (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + cached,
      completionTokens: u?.output_tokens ?? 0,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(cached > 0 ? { cachedTokens: cached } : {}),
      ...(tools ? { raw: res.content as unknown } : {}),
      ...(billed ? { billed } : {}),
    };
  }
}
