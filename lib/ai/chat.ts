import "server-only";
import { getEnv } from "@/lib/env";
import { SUPPLIER_AI_MARKER } from "@/lib/fb/supplier-ai";
import { aiNotice, chatIssueKind, type NoticeVoice } from "./notice";
import { ChatError } from "./chat-error";
import { AnthropicChat, type AnthropicUsage } from "./anthropic-chat";
import { RoutingChat } from "./routing";
import { ResilientChat, type ChatPriority } from "./resilient";
import { VENDOR_LABEL, vendorHold, type ChatVendor } from "./vendor";
import { MATERIAL_PICK_MARKER } from "@/lib/materials/suggest";
import { LOGO_SHAPE_MARKER } from "@/lib/logos/badge";
import { ASSISTANT_MARKER, STEP_SUFFIX, TOOL_RESULT_PREFIX } from "@/lib/zalo/agent/protocol";
import { LEARN_MARKER } from "@/lib/zalo/care-learn";
import { PLAN_MARKER, POST_MARKER } from "@/lib/zalo/care-plan";
import { IDEAS_MARKER } from "@/lib/design/ideas";
import { LOGO_SUBJECT_MARKER } from "@/lib/design/logo-subject";
import { STYLIZE_MARKER } from "@/lib/design/stylize";
import { LEARN_STYLE_MARKER } from "@/lib/design/stylize-learn";
import { SENT_BACK_MARKER } from "@/lib/zalo/agent/continue-from";
import { SAMPLE_WAY_MARKER } from "@/lib/zalo/agent/sample-way";
import { ADVICE_MARKER, NO_ADVICE } from "@/lib/advice/result-advice";

/**
 * Chat AI qua kie.ai (kiểu OpenAI: POST {KIE_API_BASE}/{model}/v1/chat/completions, "Authorization: Bearer <key>").
 * Dùng cho bot Zalo trả lời khách và nút "AI soạn". Mọi lượt gọi trừ credit của tài khoản kie.ai.
 * Model tên "claude-..." thì KHÔNG đi qua kie.ai mà gọi thẳng Anthropic (lib/ai/anthropic-chat.ts, D179), tính tiền ở tài khoản
 * Anthropic; nhờ vậy bộ não không còn cùng một cổng và cùng hạn mức với việc tạo ảnh.
 * Khi IMAGE_PROVIDER="mock" thì dùng bản giả, không gọi mạng, không tốn tiền.
 */

export type ChatPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
/** Kết quả của một lời gọi công cụ, gửi lại cho AI ở tin kế tiếp của người dùng (D215). `id` = mã lời gọi ở ChatToolCall. Chữ và ảnh đều được. */
export type ChatToolOutput = { id: string; content: ChatPart[]; isError?: boolean };
/**
 * `raw` và `toolOutputs` chỉ dùng khi AI gọi công cụ nhiều bước trong một lượt (D215, chỉ Anthropic): `raw` = nguyên văn câu trả lời
 * trước của AI (ChatResult.raw), gửi lại y như đã nhận; `toolOutputs` = kết quả các lời gọi trong câu trả lời đó, đứng trước `content`.
 */
export type ChatMessage = { role: "system" | "user" | "assistant"; content: ChatPart[]; raw?: unknown; toolOutputs?: ChatToolOutput[] };
/**
 * Một công cụ khai báo kiểu chuẩn cho AI (cùng khuôn với MCP: tên, lời mô tả, lược đồ JSON của tham số). Chỉ Anthropic nhận;
 * kie.ai bỏ qua tham số này nên các luồng đi kie.ai vẫn dùng quy ước JSON tự đặt (lib/zalo/agent/protocol.ts).
 */
export type ChatTool = { name: string; description: string; inputSchema: Record<string, unknown> };
/** Một lời gọi công cụ AI trả về: tên công cụ và tham số (chưa kiểm, nơi dùng tự kiểm). */
export type ChatToolCall = { name: string; input: unknown; /** mã lời gọi, để trả kết quả đúng chỗ */ id?: string };
export type ChatResult = {
  text: string;
  promptTokens: number;
  completionTokens: number;
  /** các lời gọi công cụ, chỉ có khi lượt gọi khai báo `tools` và AI dừng lại để gọi công cụ */
  toolCalls?: ChatToolCall[];
  /** số token đầu vào đọc từ bộ nhớ đệm của Anthropic (đã nằm trong promptTokens); chỉ có khi lớn hơn 0 */
  cachedTokens?: number;
  /** nguyên văn câu trả lời của Anthropic (mọi khối, kể cả phần nghĩ), để gửi lại ở bước kế của cùng lượt (D215); chỉ có khi khai báo `tools` */
  raw?: unknown;
  /** số token tách theo cách Anthropic tính tiền, để tính tiền của từng lượt (D215) */
  billed?: AnthropicUsage;
};

export { ChatError };

/**
 * Câu báo lỗi cho NGƯỜI DÙNG khi một lượt gọi AI chat hỏng (lib/ai/notice.ts): hết token, máy chủ AI quá tải, cấu hình...
 * Lỗi không phải của kie.ai (CSDL, lỗi lập trình) thì báo hệ thống trục trặc. Câu lỗi gốc là việc của log, không hiện ở đây.
 */
export function chatErrorNotice(e: unknown, voice: NoticeVoice = "web"): string {
  return aiNotice(e instanceof ChatError ? chatIssueKind(e.code, e.message) : "system", voice);
}

export type ChatInput = {
  model: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  /** interactive (mặc định) = có người đang chờ câu trả lời; background = việc chạy nền, nhường chỗ cho lệnh của người (D167). */
  priority?: ChatPriority;
  /** Gọi một lần nếu lượt gọi này phải chờ ở hàng đợi chung lâu (nhiều lệnh cùng lúc), để báo người dùng "đã vào hàng". */
  onQueued?: () => void;
  /** Chỉ thử đúng model này, gọi thẳng kie.ai: không xếp hàng, không thử lại, không đổi sang model dự phòng. Dùng cho nút "Thử AI" của quản trị viên, để kết quả phản ánh đúng model đang thử. */
  direct?: boolean;
  /** Công cụ khai báo kiểu chuẩn (D200). Chỉ model của Anthropic dùng; AI tự chọn gọi hay không, kết quả nằm ở ChatResult.toolCalls. */
  tools?: ChatTool[];
  /**
   * Lời dặn hệ thống và phần khai báo công cụ giống nhau giữa các lượt: nhờ Anthropic lưu đệm phần đó (rẻ và nhanh hơn từ lượt thứ
   * hai). true = giữ 5 phút; "1h" = giữ 1 giờ (lần ghi đầu đắt hơn, hợp với việc cách nhau vài phút tới vài chục phút như lệnh của
   * sale trong nhóm).
   */
  cacheSystem?: boolean | "1h";
  /** Lưu đệm (5 phút) cả phần hội thoại tới hết tin cuối: cho lượt gọi công cụ nhiều bước, bước sau đọc lại phần trước với giá rẻ (D215). */
  cacheMessages?: boolean;
};

export interface ChatProvider {
  complete(input: ChatInput): Promise<ChatResult>;
}

export const text = (t: string): ChatPart => ({ type: "text", text: t });

/** Các địa chỉ có thể dùng cho một model (kie.ai có hai kiểu đường dẫn, thử lần lượt nếu gặp 404). */
export function buildChatUrls(apiBase: string, model: string): string[] {
  const base = apiBase.replace(/\/$/, "");
  const m = encodeURIComponent(model);
  return [`${base}/${m}/v1/chat/completions`, `${base}/api/v1/${m}/v1/chat/completions`];
}

function explain(code: number, msg?: string): ChatError {
  const detail = msg ? ` (${msg})` : "";
  switch (code) {
    case 401:
      return new ChatError(`Khóa kie.ai không hợp lệ${detail}.`, code);
    case 402:
      return new ChatError(`Tài khoản kie.ai hết token${detail}. Nạp thêm để bot trả lời.`, code);
    case 404:
      return new ChatError(`kie.ai không có model chat này${detail}. Kiểm tra tên model ở Quản trị > Zalo.`, code);
    case 422:
    case 400:
      return new ChatError(`kie.ai từ chối yêu cầu${detail}.`, code);
    case 429:
      return new ChatError(`kie.ai đang giới hạn tốc độ${detail}. Thử lại sau ít phút.`, code, true);
    default:
      return new ChatError(`kie.ai báo lỗi (mã ${code})${detail}.`, code, code >= 500);
  }
}

type RawResponse = {
  code?: number;
  msg?: string;
  error?: { message?: string; code?: number } | string;
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === "object" && "text" in p && typeof p.text === "string" ? p.text : ""))
      .join("");
  }
  return "";
}

/** Đọc phản hồi của kie.ai; lỗi có thể nằm ngay trong thân dù HTTP 200 (mã trong "code"). */
export function parseChatResponse(status: number, body: RawResponse): ChatResult {
  const choice = body.choices?.[0]?.message?.content;
  if (choice !== undefined) {
    const out = contentToText(choice).trim();
    if (!out) throw new ChatError("AI không trả về nội dung.", 200, true);
    return {
      text: out,
      promptTokens: body.usage?.prompt_tokens ?? 0,
      completionTokens: body.usage?.completion_tokens ?? 0,
    };
  }
  const errMsg = typeof body.error === "string" ? body.error : (body.error?.message ?? body.msg);
  const code = (typeof body.code === "number" && body.code !== 200 ? body.code : undefined) ?? (typeof body.error === "object" ? body.error?.code : undefined) ?? status;
  throw explain(code && code !== 200 ? code : 500, errMsg);
}

export class KieChat implements ChatProvider {
  constructor(
    private readonly apiKey: string,
    private readonly apiBase: string,
  ) {}

  async complete(input: ChatInput): Promise<ChatResult> {
    const urls = buildChatUrls(this.apiBase, input.model);
    let lastError: ChatError | undefined;
    for (const url of urls) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
          // stream=false để nhận cả câu trả lời một lần
          body: JSON.stringify({ messages: input.messages, stream: false }),
          signal: input.signal ?? AbortSignal.timeout(60_000),
        });
      } catch (e) {
        throw new ChatError(`Không kết nối được kie.ai: ${e instanceof Error ? e.name : "lỗi mạng"}.`, 0, true);
      }
      let body: RawResponse = {};
      try {
        body = (await res.json()) as RawResponse;
      } catch {
        if (res.status === 404) {
          lastError = explain(404);
          continue;
        }
        throw explain(res.status || 500);
      }
      try {
        return parseChatResponse(res.status, body);
      } catch (e) {
        if (e instanceof ChatError && e.code === 404 && url !== urls[urls.length - 1]) {
          lastError = e;
          continue; // thử kiểu đường dẫn còn lại
        }
        throw e;
      }
    }
    throw lastError ?? explain(404);
  }
}

/** Bản giả cho dev/test: trả lời cố định, không gọi mạng. Có từ "nhân viên" thì kèm dấu hiệu chuyển người. */
export class MockChat implements ChatProvider {
  async complete(input: { messages: ChatMessage[] }): Promise<ChatResult> {
    // Lên kịch bản chăm sóc: trả JSON giả theo các ngày ghi trong yêu cầu
    const sys = input.messages.find((m) => m.role === "system")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
    if (sys.includes(PLAN_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const days = /NGÀY CẦN LÊN KỊCH BẢN: ([^\n]+)/.exec(usr)?.[1].split(",").map((d) => d.trim()) ?? [];
      // ảnh đầu tiên trong danh sách tư liệu: mẫu Pinterest (M1, nguồn mặc định từ D139) hoặc ảnh xưởng đã tạo (I1)
      const code = /\b([MI]1) \(ảnh\)/.exec(usr)?.[1] ?? null;
      const posts = days.flatMap((date, i) => [
        { date, time: "08:00", kind: "TEXT", text: `(Mock) Chào buổi sáng cả nhà! Ngày ${date}, trời lạnh nhớ giữ ấm nhé.`, media: null, reason: "Trời lạnh, chào buổi sáng" },
        { date, time: "19:30", kind: code ? "IMAGE" : "TEXT", text: `(Mock) Mẫu mới tối nay (${i + 1}): logo trên mica trong suốt rất đẹp. Nhắn xưởng để được tư vấn.`, media: code, reason: "Giờ vàng buổi tối" },
      ]);
      return { text: JSON.stringify({ posts }), promptTokens: 20, completionTokens: 40 };
    }
    // Ý tưởng sản phẩm theo chất liệu (D153): trả vài món giả, viết kiểu JSON.stringify không nháy như model thật hay làm
    if (sys.includes(IDEAS_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const want = Number(/đề xuất đúng (\d+) sản phẩm/.exec(usr)?.[1] ?? 4);
      const code = /- Mã: ([^\n]+)/.exec(usr)?.[1]?.trim() ?? "";
      const all = ["ví cầm tay", "ốp điện thoại", "móc khóa", "túi tote", "mũ lưỡi trai"].map((x) => `(Mock ${code}) ${x}`);
      return { text: `<text preserveWhitespace>{JSON.stringify({products:${JSON.stringify(all.slice(0, want))}},null,2)}</text>`, promptTokens: 30, completionTokens: 30 };
    }
    // Học gu cách điệu từ một ảnh mẫu (D162): trả một gu giả, viết kiểu đối tượng JavaScript bọc thẻ như model thật
    if (sys.includes(LEARN_STYLE_MARKER)) {
      return {
        text: `<text preserveWhitespace>{JSON.stringify({usable: true, name: "(Mock) Mác da viền chỉ", desc: "(Mock) Mác chữ nhật bo góc có đường may chạy quanh, hợp quần jean.", recipe: "A horizontal rectangle with softly rounded corners. One dashed line like stitching runs just inside the edge. The logo sits centred with generous empty space around it.", cut: true, fine: false},null,2)}</text>`,
        promptTokens: 30,
        completionTokens: 60,
      };
    }
    // Cách điệu logo trên chất liệu (D154): vài kiểu giả theo hàng khắc / hàng cắt, viết kiểu đối tượng JavaScript (tên khóa
    // không nháy) bọc thẻ như model thật hay làm, để thử luôn bước vớt của bộ đọc
    if (sys.includes(STYLIZE_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const want = Number(/(?:nghĩ ra|viết lại) đúng (\d+) (?:ý tưởng cách điệu|cách xẻ bên trong|lời tả)/.exec(usr)?.[1] ?? 4);
      const inside = usr.includes("cách xẻ bên trong");
      // ý đã có thì đánh số tiếp, để mỗi lượt hỏi ra tên khác nhau như AI thật
      const had = (/ĐÃ LÀM CHO LOGO NÀY RỒI[^\n]*\n((?:- [^\n]*\n?)*)/.exec(usr)?.[1] ?? "").split("\n").filter(Boolean).length;
      const cut = usr.includes("(hàng cắt)");
      const all = inside
        ? [
            ["Sọc chéo", "Thân xẻ sọc chéo đều.", `The body carries even diagonal ${cut ? "cut-through slots" : "engraved lines"}; small features stay solid.`],
            ["Vảy lượn", "Thân xẻ vảy lượn theo dáng.", `Rows of curved scale-like ${cut ? "cut-through slots" : "engraved lines"} follow the body; small features stay solid.`],
          ]
        : cut
        ? [
            ["Cắt ôm sát", "Cắt rời đúng theo hình logo.", "A single flat layer of the FRONT material cut out exactly along the logo's own silhouette."],
            ["Dải lụa", "Nét cuối của logo kéo dài thành dải lượn ra ngoài.", "The last stroke of the logo runs on as one wide ribbon of the FRONT material, sweeping around the shape."],
            ["Chữ rỗng", "Chỉ giữ đường bao của logo.", "Only an even contour band of each logo shape remains; the interiors are cut away."],
            ["Khe sọc", "Thêm các khe sọc mảnh chạy ngang.", "The logo silhouette with a few thin parallel horizontal slits cut through it."],
          ]
        : [
            ["Viền mảnh", "Cắt ôm sát logo, viền mảnh lớp dưới.", "Piece die-cut to the logo's silhouette with a thin even border of the BACK material around every part."],
            ["Dải lụa", "Nét cuối của logo kéo dài thành dải lượn ra ngoài.", "The last stroke of the logo runs on as one wide ribbon, FRONT material with engraved edges showing the BACK material, sweeping around the shape."],
            ["Đường bao kép", "Chỉ khắc hai nét bao song song.", "The logo drawn only by two fine parallel engraved contour lines showing the BACK material; interiors untouched."],
            ["Vân sọc", "Biểu tượng có vân sọc khắc thưa.", "Sparse fine diagonal hatch lines engraved inside the symbol only; lettering stays solid FRONT material."],
          ];
      const styles = Array.from({ length: want }, (_, i) => [...all[i % all.length], had + i + 1] as const).map(([name, desc, prompt, n]) => `{huong: ${JSON.stringify(`dáng giả ${n}`)}, name: ${JSON.stringify(`(Mock) ${name} ${n}`)}, desc: ${JSON.stringify(desc)}, prompt: ${JSON.stringify(prompt)}}`);
      return { text: `<text preserveWhitespace>{JSON.stringify({summary: "(Mock) Logo nét đậm, hợp khắc nét mảnh.", styles: [${styles.join(", ")}]},null,2)}</text>`, promptTokens: 40, completionTokens: 80 };
    }
    // Logo vẽ gì (D222): hỏi trước khi nghĩ ý tưởng cách điệu
    if (sys.includes(LOGO_SUBJECT_MARKER)) return { text: "<escape>LÀ: (Mock) một hình nét đậm\nBỘ PHẬN: thân, viền và chữ</escape>", promptTokens: 20, completionTokens: 15 };
    // Ảnh mẫu khách gửi khoe phần bên trong hay tấm nền (D219): bản giả luôn trả lời "bên trong"
    if (sys.includes(SAMPLE_WAY_MARKER)) return { text: "<escape>TRONG</escape>", promptTokens: 20, completionTokens: 2 };
    // Ảnh khách gửi lại rồi bảo "tiếp tục đi" (D220): bản giả luôn trả lời là ảnh của nơi khác
    if (sys.includes(SENT_BACK_MARKER)) return { text: "<escape>NGOAI</escape>", promptTokens: 20, completionTokens: 2 };
    // Lời nhắc kỹ thuật kèm ảnh kết quả (D229): bản giả luôn trả lời là không có gì cần nhắc
    if (sys.includes(ADVICE_MARKER)) return { text: `<escape>${NO_ADVICE}</escape>`, promptTokens: 20, completionTokens: 2 };
    // Rút bài học của nhóm (D152): trả vài gạch đầu dòng giả, bọc thẻ như model thật hay làm để thử cả bộ đọc
    if (sys.includes(LEARN_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const group = /Nhóm: ([^\n]+)/.exec(usr)?.[1]?.trim() ?? "";
      return { text: `<escape>- (Mock) Nhóm ${group} phản hồi nhiều hơn với bài hỏi ý kiến đăng buổi tối\n- (Mock) Bài chỉ chữ dài ít được phản hồi, nên viết ngắn và kết bằng một câu hỏi</escape>`, promptTokens: 30, completionTokens: 40 };
    }
    // Viết hoặc viết lại một bài chăm sóc theo yêu cầu (D138): trả bài giả có nhắc lại yêu cầu để test nhận ra
    if (sys.includes(POST_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const want = /YÊU CẦU CỦA NHÂN VIÊN:\n([\s\S]*)$/.exec(usr)?.[1]?.trim() ?? "";
      const rewrite = usr.includes("BÀI ĐANG CÓ:");
      return { text: JSON.stringify({ text: `(Mock) ${rewrite ? "Bài viết lại" : "Bài mới"} theo yêu cầu: ${want.slice(0, 160)}` }), promptTokens: 20, completionTokens: 30 };
    }
    // Xét logo có phải dạng nhãn / huy hiệu không (D191): bản giả luôn trả lời "logo thường", bọc thẻ như model thật hay làm
    if (sys.includes(LOGO_SHAPE_MARKER)) {
      return { text: '<escape>{"isBadge":false,"reason":"(Mock) Logo chỉ gồm biểu tượng và chữ."}</escape>', promptTokens: 20, completionTokens: 15 };
    }
    // AI chọn chất liệu theo logo: chọn giả các chất liệu đầu danh sách, đủ số lượng được yêu cầu
    if (sys.includes(MATERIAL_PICK_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const want = Number(/Chọn đúng (\d+) chất liệu/.exec(usr)?.[1] ?? 8);
      const total = Number(/DANH SÁCH CHẤT LIỆU \((\d+) dòng\)/.exec(usr)?.[1] ?? 0);
      const picks = Array.from({ length: Math.min(want, total) }, (_, i) => ({ id: i + 1, reason: "(Mock) hợp phong cách logo" }));
      return { text: JSON.stringify({ summary: "(Mock) Logo đơn giản, nét đậm.", isBadge: false, picks }), promptTokens: 30, completionTokens: 60 };
    }
    // Lead Facebook v1.1: phân loại nhà sản xuất và soạn câu mời dùng vật liệu, đoán bằng từ khóa trong comment
    if (sys.includes(SUPPLIER_AI_MARKER)) {
      const usr = input.messages.find((m) => m.role === "user")?.content.map((p) => (p.type === "text" ? p.text : "")).join(" ") ?? "";
      const comment = /COMMENT CẦN XỬ LÝ[^\n]*\n([\s\S]*?)\n\nVẬT LIỆU GỢI Ý/.exec(usr)?.[1] ?? "";
      const page = /Có tên "([^"]+)"/.exec(usr)?.[1] ?? "bên em";
      const material = /\n1\. ([^|\n]+)/.exec(usr)?.[1]?.trim();
      const maker = /xưởng|nhà máy|gia công|nhận may|nhận in/i.test(comment);
      const broker = /môi giới|trung gian/i.test(comment);
      return {
        text: JSON.stringify({
          supplier_type: broker ? "broker" : maker ? "manufacturer" : "unknown",
          capability: maker || broker ? `(Mock) ${comment.replace(/\s+/g, " ").slice(0, 80)}` : "",
          should_reply: !/tuyển ctv/i.test(comment),
          draft: `(Mock) Dạ chào anh/chị, bên em là ${page} chuyên cung cấp vật liệu làm logo cho xưởng${material ? `, mẫu này hợp với ${material}` : ""}. Anh/chị nhắn page để em gửi bảng mẫu nhé.`,
        }),
        promptTokens: 30,
        completionTokens: 40,
      };
    }
    const last = [...input.messages].reverse().find((m) => m.role === "user");
    const said = (last?.content.map((p) => (p.type === "text" ? p.text : "[ảnh]")).join(" ") ?? "").replace(STEP_SUFFIX, "");
    // Trợ lý Zalo (D129): đoán bước đơn giản bằng từ khóa để thử luồng gọi công cụ mà không tốn token
    if (sys.includes(ASSISTANT_MARKER)) {
      const reply = (o: unknown) => ({ text: JSON.stringify(o), promptTokens: 10, completionTokens: 5 });
      // vừa nhận kết quả một công cụ: nói lại cho người ra lệnh
      if (said.startsWith(TOOL_RESULT_PREFIX)) return reply({ say: `(Mock) ${said.slice(0, 300)}` });
      const t = said.toLowerCase();
      // "số 3 và 14" hoặc "mẫu 14": số in trên ảnh catalog (D155: đánh liên tục qua mọi ảnh)
      const nums = [...t.matchAll(/(?:số|mẫu)\s*(\d+(?:\s*(?:,|và|va)\s*\d+)*)/g)].flatMap((m) => m[1].match(/\d+/g) ?? []).map(Number);
      const image = /ảnh\s*(\d+)/.exec(t)?.[1];
      const customer = /khách\s+([^,.?!]+)/.exec(said)?.[1]?.trim();
      if (/xong chưa|tiến độ/.test(t)) return reply({ tool: "tien_do", args: {} });
      if (/bao nhiêu lượt|hạn mức/.test(t)) return reply({ tool: "han_muc", args: {} });
      // kịch bản chăm sóc nhóm (D138): "lên kịch bản nhóm Gió 2 ngày, chủ đề Giáng sinh", "sửa B2 ngắn hơn", "bỏ B3", "đăng B1 ngay"
      const group = /nhóm\s+([^,.?!]+?)(?:\s+\d+\s*ngày|,|\.|$)/i.exec(said)?.[1]?.trim();
      const postCodes = [...said.matchAll(/\bB\d+\b/gi)].map((m) => m[0].toUpperCase());
      if (/lên kịch bản|soạn kịch bản/.test(t)) {
        const days = /(\d+)\s*ngày/.exec(t)?.[1];
        const brief = /(?:chủ đề|yêu cầu)\s+(.+)$/i.exec(said)?.[1]?.trim();
        return reply({ tool: "len_kich_ban", args: { ...(group ? { nhom: group } : {}), ...(days ? { so_ngay: Number(days) } : {}), ...(brief ? { yeu_cau: brief } : {}), ...(/hôm nay/.test(t) ? { tu_hom_nay: true } : {}) } });
      }
      if (/xem kịch bản|lịch đăng|kịch bản nhóm/.test(t)) return reply({ tool: "xem_kich_ban", args: group ? { nhom: group } : {} });
      if (postCodes.length && /\bbỏ\b/.test(t)) return reply({ tool: "bo_bai", args: { bai: postCodes } });
      if (postCodes.length && /\bđăng\b/.test(t)) return reply({ tool: "dang_bai", args: { bai: postCodes[0] } });
      if (postCodes.length && /sửa|đổi|viết lại/.test(t)) {
        const clock = /(\d{1,2}(?::\d{2}|h\d{0,2}))/.exec(t)?.[1];
        return reply({ tool: "sua_bai", args: { bai: postCodes[0], ...(clock ? { gio: clock } : { viet_lai: said.replace(/^.*?\bB\d+\b/i, "").trim() || "viết lại" }) } });
      }
      // tính giá (D137): "báo giá ảnh 2 số 3 rộng 5 cm 1000 cái", "tính giá chất liệu lw102 rộng 4,5cm"
      if (/lưu (lại )?(báo |bảng )?giá/.test(t)) return reply({ tool: "luu_bao_gia", args: {} });
      if (/báo giá|tính giá|giá bao nhiêu/.test(t)) {
        const width = /(\d+(?:[.,]\d+)?)\s*cm/.exec(t)?.[1];
        const code = /chất liệu\s+([\w-]+)/i.exec(said)?.[1];
        const qty = [...t.matchAll(/(\d[\d.]*)\s*cái/g)].map((m) => m[1]);
        return reply({
          tool: "tinh_gia",
          args: { ...(width ? { rong_cm: width } : {}), ...(code ? { chat_lieu: [code] } : {}), ...(nums.length ? { chon: [{ anh: image ? Number(image) : null, o: nums }] } : {}), ...(qty.length ? { so_luong: qty } : {}) },
        });
      }
      // logo theo ảnh mẫu, gắn logo lên sản phẩm (D147): "làm logo Gió theo mẫu này bằng chất liệu ZY-12", "gắn ảnh 2 lên sản phẩm này"
      if (/gắn (logo|ảnh)|ghép logo/.test(t)) {
        const product = /lên\s+(áo[^,.?!]*|túi[^,.?!]*|mũ[^,.?!]*)/i.exec(said)?.[1]?.trim();
        return reply({ tool: "gan_logo_len_san_pham", args: { ...(image ? { anh: [Number(image)] } : {}), ...(product ? { san_pham: product } : {}) } });
      }
      if (/theo (ảnh )?mẫu (này|tham chiếu|khách gửi)|giống mẫu/.test(t)) {
        const brandName = /thương hiệu\s+([^,.?!]+)/i.exec(said)?.[1]?.trim();
        const logoName = /logo\s+(?!này\b)([^,.?!]+?)\s+(?:theo|giống)/i.exec(said)?.[1]?.trim();
        const code = /chất liệu\s+([\w-]+)/i.exec(said)?.[1];
        return reply({
          tool: "tao_logo_theo_mau",
          args: { ...(logoName ? { logo: logoName } : {}), ...(customer ? { khach: customer } : {}), ...(brandName ? { thuong_hieu: brandName } : {}), ...(code ? { chat_lieu: [code] } : {}), ...(/màu logo/.test(t) ? { mau_sac: "theo_logo" } : {}) },
        });
      }
      // nêu sản phẩm thì đặt lên sản phẩm; không nêu thì để trống cho chương trình cách điệu (D154). "ảnh 14" không kèm số ô cũng là chọn mẫu.
      if (nums.length || image) {
        const product = /móc khóa/.test(t) ? "móc khóa" : /tem nhãn/.test(t) ? "tem nhãn" : null;
        return reply({ tool: "tao_thiet_ke_tu_catalog", args: { chon: [{ anh: image ? Number(image) : null, o: nums }], ...(product ? { san_pham: product } : {}) } });
      }
      if (/catalog|mẫu chất liệu|logo/.test(t)) return reply({ tool: "tao_catalog", args: { kieu: "bo_mac_dinh" } });
      if (customer) return reply({ tool: "tim_khach", args: { ten: customer } });
      if (/\?|không/.test(t)) return reply({ tool: "hoi_kien_thuc", args: { cau_hoi: said } });
      return reply({ say: `(Mock) Em đã nhận: ${said.slice(0, 120)}` });
    }
    const wantsHuman = /nhân viên|nhan vien|\[\[nhan_vien\]\]/i.test(said);
    return {
      text: wantsHuman ? "(Mock) Để em chuyển nhân viên hỗ trợ. [[NHAN_VIEN]]" : `(Mock) Em đã nhận: ${said.slice(0, 120)}`,
      promptTokens: 10,
      completionTokens: 5,
    };
  }
}

let instance: ChatProvider | undefined;
let anthropic: { key: string; chat: AnthropicChat } | undefined;

/** Khóa Anthropic đang dùng (D201): nhập ở Kết nối > Claude (Anthropic), không có thì ANTHROPIC_API_KEY trong .env. Import động: chat.ts không được kéo CSDL vào những nơi chỉ cần các hàm thuần của nó. */
async function currentAnthropicKey(): Promise<string | null> {
  return (await (await import("./anthropic-key")).resolveAnthropicKey()).key;
}

/**
 * Bộ gọi Anthropic (D179); null khi hệ thống chưa có khóa. Hỏi khóa ở MỖI lượt gọi (đã nhớ 15 giây) và dựng lại bộ gọi khi khóa
 * đổi, nên đổi khóa trên web có hiệu lực ngay, không phải khởi động lại (D201).
 */
async function anthropicProvider(env: ReturnType<typeof getEnv>): Promise<ChatProvider | null> {
  const key = await currentAnthropicKey();
  if (!key) return null;
  if (anthropic?.key !== key) {
    anthropic = {
      key,
      chat: new AnthropicChat(key, {
        effort: env.ANTHROPIC_CHAT_EFFORT,
        // ghi sổ mức dùng Claude (D207); import động vì sổ nằm ở CSDL
        onUsage: (model, usage) => void import("./anthropic-usage").then((m) => m.recordAnthropicUsage(model, usage)).catch(() => {}),
      }),
    };
  }
  return anthropic.chat;
}

/**
 * Một nhà cung cấp AI vừa ngưng vì lỗi tài khoản (hết tiền, chạm trần chi tiêu, khóa sai) hoặc vừa chạy lại (D207): ghi một dòng
 * vào Nhật ký hoạt động để quản trị viên biết bot đang chạy bằng bộ não dự phòng từ lúc nào. Không ném lỗi.
 */
function logVendorChange(vendor: ChatVendor, detail: string | null): void {
  void import("@/lib/activity")
    .then((m) => m.logActivity({ actorName: "Hệ thống", action: detail === null ? "AI_VENDOR_UP" : "AI_VENDOR_DOWN", target: VENDOR_LABEL[vendor], detail }))
    .catch(() => {});
}

/**
 * Hệ thống có gọi thẳng được Anthropic không: đã có khóa (nhập trên web hoặc trong .env) và không ở chế độ AI giả. Bước phân tích
 * yêu cầu tạo ảnh của trợ lý Zalo (D200) chỉ chạy khi điều này đúng; không thì trợ lý làm theo luồng cũ.
 */
export async function anthropicReady(): Promise<boolean> {
  if (getEnv().IMAGE_PROVIDER !== "kie") return false;
  return !!(await currentAnthropicKey());
}

/**
 * Tài khoản Anthropic vừa báo hết tiền, chạm trần chi tiêu hoặc sai khóa và chưa tới lúc thử lại (D207). Trong lúc đó bước phân
 * tích yêu cầu tạo ảnh được bỏ qua (trợ lý làm theo luồng cũ) thay vì gọi hỏng ở mỗi lệnh; vài phút sau một lệnh sẽ thử lại.
 */
export function anthropicOnHold(): boolean {
  return vendorHold("anthropic") !== null;
}

export function getChatProvider(): ChatProvider {
  if (instance) return instance;
  const env = getEnv();
  // Model "claude-..." đi thẳng Anthropic, model khác đi kie.ai (RoutingChat), rồi cả hai được bọc lớp chịu lỗi (hàng đợi chung,
  // thử lại, cầu dao, model dự phòng). Bản giả không gọi mạng nên khỏi bọc.
  instance =
    env.IMAGE_PROVIDER === "kie"
      ? new ResilientChat(
          new RoutingChat(new KieChat(env.KIE_API_KEY!, env.KIE_API_BASE), () => anthropicProvider(env), {
            onVendorDown: (hold) => {
              console.error(`Chat AI: ${VENDOR_LABEL[hold.vendor]} ngưng nhận vì lỗi tài khoản (${hold.error}). Lượt chat có model dự phòng ở nhà cung cấp khác sẽ dùng model đó.`);
              logVendorChange(hold.vendor, hold.error);
            },
            onVendorUp: (vendor) => {
              console.info(`Chat AI: ${VENDOR_LABEL[vendor]} đã trả lời được trở lại.`);
              logVendorChange(vendor, null);
            },
          }),
          {
            // đọc cài đặt bằng import động: chat.ts không được kéo CSDL vào những nơi chỉ cần các hàm thuần của nó
            fallbackModel: async () => (await import("./fallback-model")).readFallbackModel(),
          },
        )
      : new MockChat();
  return instance;
}
