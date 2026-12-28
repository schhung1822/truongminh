/**
 * Vòng nói chuyện và gọi công cụ của chế độ TRÒ CHUYỆN (docs/DECISIONS.md D215). Không đụng CSDL: việc chạy công cụ do nơi gọi đưa vào
 * (`exec`), nên cả vòng có kiểm thử với AI giả.
 *
 * Hội thoại với AI chỉ được NỐI THÊM: câu trả lời của AI gửi lại nguyên văn (`raw`), kết quả của mọi lời gọi trong một lượt nằm chung
 * một tin. Sửa hay bỏ khối nào ở giữa là Anthropic từ chối, và mất luôn phần đã lưu đệm.
 */
import { ChatError } from "@/lib/ai/chat-error";
import type { ChatInput, ChatMessage, ChatPart, ChatResult, ChatTool, ChatToolOutput } from "@/lib/ai/chat";
import { clip, DODGE_FALLBACK, skipsTools } from "../protocol";
import { converseFault, nudgeText, PRICE_FALLBACK, type ConverseFault } from "./guards";
import { CONTINUE_KEY } from "./prompt";

/** Số lần hỏi AI tối đa cho một tin. */
export const TALK_MAX_STEPS = 8;
/** Số công cụ chạy tối đa cho một lần AI trả lời; quá thì các lời gọi sau được trả lại cho AI. */
export const TALK_MAX_CALLS = 6;
const MAX_NUDGES = 2;
const RETRY_AFTER_MS = 1500;

/** Kết quả một công cụ. `final` = công cụ đã tự viết câu gửi họ (rỗng = kết quả tới bằng đường khác, ví dụ ảnh). */
export type ToolReply = { kind: "final"; text: string } | { kind: "data" | "error"; text: string; images?: ChatPart[] };

export type TalkFinal = { tool: string; text: string };
export type TalkResult =
  /** `text` = lời của chính AI (có thể rỗng khi công cụ đã tự trả lời); `forget` = câu máy chủ nói thay, đừng cất vào trí nhớ */
  { finals: TalkFinal[] } & ({ ok: true; text: string; forget?: boolean } | { ok: false; detail: string });

export type TalkInput = {
  complete: (input: ChatInput) => Promise<ChatResult>;
  model: string;
  system: string;
  tools: ChatTool[];
  /** tin đầu của người dùng: bối cảnh, ảnh, câu vừa nhận */
  first: ChatPart[];
  exec: (name: string, args: Record<string, unknown>) => Promise<ToolReply>;
  /** gộp các lời gọi là một việc bị AI chia nhỏ (joinStylizeCalls, D217); `into` = đã gộp vào lời gọi thứ mấy, không chạy nữa */
  join?: (calls: { name: string; args: Record<string, unknown> }[]) => { args: Record<string, unknown>; into?: number }[];
  /** nhóm có thể có khách đọc: giá không có nguồn thì không bao giờ được gửi */
  guarded: boolean;
  timeoutMs: number;
  onResult?: (r: ChatResult) => void;
  onFault?: (f: { kind: ConverseFault; detail: string }, answer: string) => Promise<void> | void;
  /** chỉ để kiểm thử */
  sleep?: (ms: number) => Promise<void>;
};

const t = (text: string): ChatPart => ({ type: "text", text });
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** AI được dặn viết một dấu chấm khi không còn gì để nói thêm. */
const NOTHING_MORE = /^[\s.…]*$/;

export async function talk(input: TalkInput): Promise<TalkResult> {
  const messages: ChatMessage[] = [
    { role: "system", content: [t(input.system)] },
    { role: "user", content: input.first },
  ];
  /** mọi chữ AI được đọc trong lượt này: số tiền nó nêu phải có ở đây */
  const sources = input.first.flatMap((p) => (p.type === "text" ? [p.text] : []));
  const finals: TalkFinal[] = [];
  const nudged = new Set<ConverseFault>();
  let ran = 0;

  const ask = async (): Promise<ChatResult> => {
    const once = () =>
      input.complete({
        model: input.model,
        messages,
        tools: input.tools,
        // lời dặn và bộ công cụ giống nhau ở mọi lượt: giữ 1 giờ. Phần hội thoại chỉ dùng lại giữa các bước của lượt này: 5 phút.
        cacheSystem: "1h",
        cacheMessages: true,
        // gọi thẳng đúng model này: model dự phòng của kie.ai không nhận công cụ kiểu chuẩn. Hỏng thì vòng lệnh cũ làm thay.
        direct: true,
        signal: AbortSignal.timeout(input.timeoutMs),
      });
    try {
      return await once();
    } catch (e) {
      if (!(e instanceof ChatError) || !e.retryable) throw e;
      await (input.sleep ?? wait)(RETRY_AFTER_MS);
      return once();
    }
  };

  for (let step = 0; step < TALK_MAX_STEPS; step++) {
    let r: ChatResult;
    try {
      r = await ask();
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e), finals };
    }
    input.onResult?.(r);
    messages.push({ role: "assistant", content: r.text ? [t(r.text)] : [], ...(r.raw ? { raw: r.raw } : {}) });

    const calls = r.toolCalls ?? [];
    if (calls.length === 0) {
      const answer = NOTHING_MORE.test(r.text) ? "" : r.text.trim();
      if (!answer) return finals.length > 0 ? { ok: true, text: "", finals } : { ok: false, detail: "AI trả lời rỗng.", finals };
      const fault = converseFault(answer, sources, ran > 0);
      if (!fault) return { ok: true, text: answer, finals };
      await input.onFault?.(fault, answer);
      if (!nudged.has(fault.kind) && nudged.size < MAX_NUDGES) {
        nudged.add(fault.kind);
        messages.push({ role: "user", content: [t(nudgeText(fault))] });
        continue;
      }
      // nhắc rồi vẫn vậy: giá không nguồn thì không tới tay khách; hứa suông thì máy chủ nói thay; còn lại là lời kể hợp lệ
      if (fault.kind === "price" && input.guarded) return { ok: true, text: finals.some((f) => f.text) ? "" : PRICE_FALLBACK, finals, forget: true };
      if (fault.kind === "claim" && skipsTools(answer)) return { ok: true, text: DODGE_FALLBACK, finals, forget: true };
      if (fault.kind === "format") return { ok: false, detail: `AI viết lệnh bằng chữ: ${clip(answer, 300)}`, finals };
      return { ok: true, text: answer, finals };
    }

    const outputs: ChatToolOutput[] = [];
    let goOn = false;
    const asked = calls.map((call) => {
      const raw = call.input && typeof call.input === "object" && !Array.isArray(call.input) ? (call.input as Record<string, unknown>) : {};
      const { [CONTINUE_KEY]: more, ...args } = raw;
      return { name: call.name, args, more: more === true || more === "true" };
    });
    const joined = input.join?.(asked.map(({ name, args }) => ({ name, args })));
    for (const [i, call] of calls.entries()) {
      const id = call.id ?? `call_${step}_${i}`;
      if (joined?.[i].into !== undefined) {
        if (asked[i].more) goOn = true;
        outputs.push({ id, content: [t("Đã gộp vào lời gọi cùng việc ở trên, kết quả nằm ở đó.")] });
        continue;
      }
      if (i >= TALK_MAX_CALLS) {
        goOn = true;
        outputs.push({ id, content: [t(`Chưa chạy: mỗi lượt tối đa ${TALK_MAX_CALLS} công cụ. Còn cần thì gọi lại.`)], isError: true });
        continue;
      }
      const reply = await input.exec(call.name, joined?.[i].args ?? asked[i].args);
      if (reply.kind === "final") {
        ran++;
        finals.push({ tool: call.name, text: reply.text });
        if (asked[i].more) goOn = true;
        const said = reply.text ? `Đã xong. Hệ thống sẽ gửi họ nguyên văn:\n«${reply.text}»\nĐừng chép lại.` : "Đã xong, kết quả tự gửi vào nhóm.";
        sources.push(reply.text);
        outputs.push({ id, content: [t(`${said} Không còn gì để nói thêm thì viết đúng một dấu chấm.`)] });
        continue;
      }
      if (reply.kind === "data") ran++;
      goOn = true;
      sources.push(reply.text);
      outputs.push({ id, content: [t(reply.text), ...(reply.images ?? [])], ...(reply.kind === "error" ? { isError: true } : {}) });
    }
    // mọi công cụ đã tự trả lời họ và AI không xin nói tiếp: xong, khỏi hỏi AI thêm một lần
    if (!goOn) return { ok: true, text: "", finals };
    messages.push({ role: "user", content: [], toolOutputs: outputs });
  }
  return { ok: false, detail: `Quá ${TALK_MAX_STEPS} bước mà chưa trả lời xong.`, finals };
}
