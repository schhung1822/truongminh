import "server-only";
import { chatErrorNotice, text as textPart, type ChatMessage, type ChatProvider } from "@/lib/ai/chat";
import {
  buildSystemPrompt,
  clip,
  commandJson,
  confirmIntent,
  DODGE_FALLBACK,
  FORMAT_REMINDER,
  lastSaid,
  parseAction,
  refLegend,
  skipsTools,
  spoken,
  STEP_SUFFIX,
  TOOL_NUDGE,
  TOOL_RESULT_PREFIX,
  toolResultMessage,
  type PromptFacts,
  type ThreadMsg,
} from "./protocol";
import type { IssueKind } from "./issue-kinds";
import { CREATE_TOOLS } from "../access";
import { guardCall } from "./call-guard";
import { converseTurn } from "./converse/run";
import { lastQuoteSummary, priceOnlyQuestion, quoteAlive, saveIntent } from "./quote-text";
import { logIssue } from "./issues";
import { isStaleImage } from "./image-note";
import { parseQuick, quickCall, templateAsk, templateFor, TEMPLATE_TOOL, unfilledSlots, unfilledText } from "./quick";
import { promptNotesFor, recentImageCount, runTool, SIGHT_TOOLS, TOOL_NAMES, toolSpecsFor, type ToolCtx } from "./tools";
import { isRefStart, parseFlowNames } from "./ref-flow";
import { addFlowImage, refFlowText, startRefFlow } from "./ref-flow-run";
import { analysisNote, kindsFromAnalysis, leftoverLine, rolesFromAnalysis } from "./mcp/analysis";
import { lostInBatchNote, mentionsLostImage } from "./image-batch";
import { manifestFor } from "./mcp/manifest";
import { analyzeImageRequest } from "./mcp/run";
import { keptMessages } from "./thread";
import { getEnv } from "@/lib/env";

/**
 * Một lượt của trợ lý Zalo (docs/DECISIONS.md D129): nhận một tin của người ra lệnh, cho AI chọn công cụ từng bước cho tới
 * khi có câu trả lời, hoặc tới khi một công cụ tự báo người ra lệnh. Trí nhớ của mạch (ctx.thread) được cập nhật tại chỗ;
 * nơi gọi lưu lại sau khi lượt kết thúc.
 *
 * Trí nhớ lưu giữa các tin giữ lại CÁC BƯỚC AI đã chọn và lời đã nói với người ra lệnh, nhưng bỏ phần dữ liệu của kết quả
 * công cụ (thay bằng một dòng "đã lược bỏ"). Các điều dưới đây đều rút ra khi thử với model thật của kie.ai, vốn hay bắt
 * chước chính các lượt trước của nó:
 *  - dữ liệu cũ nằm lại thì AI lấy nó ra trả lời thay vì tra lại (đã gặp: báo sai số lượt còn lại);
 *  - chỉ giữ lời nói mà bỏ hẳn các bước gọi công cụ thì các tin sau AI toàn "nói" chứ không gọi công cụ nữa;
 *  - một lần AI tự bảo "em chưa kết nối được công cụ" mà được cất lại thì mọi tin sau nó lặp lại đúng câu đó. Vì vậy lượt
 *    AI né công cụ (skipsTools) được nhắc một lần, vẫn né thì máy chủ tự trả lời và KHÔNG cất lượt đó vào trí nhớ.
 * Đối tượng đã tra (khách, logo...) vẫn gọi lại được ở tin sau nhờ bảng mã tham chiếu trong lời dặn.
 */

/** Số lần hỏi AI tối đa cho một tin (mỗi lần là một bước: gọi công cụ hoặc trả lời). */
export const MAX_STEPS = 6;

export type TurnUsage = { promptTokens: number; completionTokens: number; steps: number };

const NOT_UNDERSTOOD = 'Em chưa hiểu ý anh/chị. Nói rõ hơn giúp em, ví dụ "tạo ảnh cho khách Minh theo mẫu khách từng ưng" hoặc "làm catalog cho logo này". Chưa chắc gõ sao thì nhắn "mẫu lệnh", em gửi sẵn tin để chép.';
/** Nhiều lệnh cùng lúc làm lượt hỏi AI phải xếp hàng lâu (D167): báo một lần để người ra lệnh biết bot không bỏ quên. */
const QUEUED_NOTICE = "Em đang nhận nhiều việc cùng lúc nên lệnh của anh/chị đã vào hàng chờ, em làm ngay khi tới lượt ạ.";
const TOO_LONG = "Việc này em xử lý chưa xong trong một lượt. Anh/chị nhắn lại ngắn gọn từng bước giúp em nhé.";
const DELIVERED = " hệ thống đã ";
const OLD_RESULT = "(dữ liệu cũ đã lược bỏ; cần số liệu thì gọi lại công cụ)";

/** Cách ghi giờ của lời nói đã cũ trong mạch chung của nhóm (D214). */
function oldStamp(): { now: number; clock: (d: Date) => string } {
  const f = new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  return { now: Date.now(), clock: (d) => f.format(d) };
}

/** Đổi các bước thành tin gửi AI, gắn câu nhắc quy ước vào cuối tin sau cùng. */
function toChat(messages: ThreadMsg[]): ChatMessage[] {
  const old = oldStamp();
  return messages.map((m, i) => ({ role: m.r === "a" ? "assistant" : "user", content: [textPart(i === messages.length - 1 && m.r !== "a" ? spoken(m, old) + STEP_SUFFIX : spoken(m, old))] }));
}

/** Dòng kết quả công cụ sau khi lượt đã xong: chỉ còn tên công cụ, phần dữ liệu được lược bỏ. */
function stubResult(c: string): string {
  const end = c.startsWith(TOOL_RESULT_PREFIX) ? c.indexOf("]") : -1;
  // lời công cụ đã gửi họ không phải dữ liệu tra cứu: giữ lại, như lời của chính trợ lý
  if (end > 0 && c.startsWith(DELIVERED, end + 1)) return c;
  return end > 0 ? `${c.slice(0, end + 1)} ${OLD_RESULT}` : c;
}

/** Thu gọn các bước của một lượt đã xong để cất vào trí nhớ: bỏ dữ liệu kết quả công cụ, bỏ các lần AI trả lời hỏng và câu nhắc. */
function compactTurn(turn: ThreadMsg[]): ThreadMsg[] {
  const out: ThreadMsg[] = [];
  for (const m of turn) {
    if (m.r === "t" && (m.c === FORMAT_REMINDER || m.c === TOOL_NUDGE)) {
      if (out.at(-1)?.r === "a") out.pop(); // câu trả lời hỏng / câu né công cụ đứng ngay trước câu nhắc
      continue;
    }
    out.push(m.r === "t" ? { r: "t", c: stubResult(m.c) } : m);
  }
  return out;
}

export async function runAssistantTurn(input: {
  chat: ChatProvider;
  model: string;
  ctx: ToolCtx;
  /** tin của người ra lệnh (đã bỏ @tag) */
  text: string;
  /** tin này là chú thích của một ảnh gửi kèm */
  image?: boolean;
  /** bối cảnh để dựng lời dặn; việc đang chờ và bảng mã tham chiếu được điền ở đây theo trạng thái hiện tại của mạch */
  facts: Omit<PromptFacts, "pending" | "knownRefs" | "lastQuote" | "notes">;
  /** báo "đang soạn tin" trước mỗi lần hỏi AI (không bắt buộc) */
  typing?: () => Promise<void>;
  /**
   * Bước phân tích yêu cầu tạo ảnh (D200): trước vòng lệnh, model này của Claude đọc hội thoại (kèm ảnh), đối chiếu với bản khai
   * năng lực (mcp/manifest.ts) rồi quyết định bước đầu tiên. Bỏ trống = không phân tích, vòng lệnh chạy như trước.
   */
  analysis?: { model: string } | null;
  /**
   * Chế độ TRÒ CHUYỆN của nhóm (D215): model này của Claude trả lời tự do và tự gọi lệnh, thay cho bước phân tích và vòng lệnh. Bỏ
   * trống = nhóm chưa bật, hoặc Claude đang không dùng được. Claude hỏng giữa chừng thì vòng lệnh bên dưới làm nốt.
   */
  converse?: { model: string } | null;
}): Promise<TurnUsage> {
  const { ctx, chat, model } = input;
  const usage: TurnUsage = { promptTokens: 0, completionTokens: 0, steps: 0 };
  /** model của các bước trong vòng lệnh: model chat thường; bước phân tích (D200) đã ra lệnh thì chính model đó làm tiếp phần còn lại của lượt */
  let stepModel = model;
  const thread = ctx.thread;
  const history = thread.state.messages;
  /** các bước của riêng lượt này: lời người ra lệnh, bước AI chọn, kết quả công cụ */
  // mạch việc chung của nhóm (D199): lời này ghi kèm tên người nói, để người sau nói tiếp mà AI vẫn biết ai nói gì
  const turn: ThreadMsg[] = [ctx.asker ? { r: "u", c: input.text, w: ctx.asker.name, at: Date.now() } : { r: "u", c: input.text }];
  /** ghi một sự cố của lượt này vào nhật ký để quản trị viên xem lại ở Kết nối > Zalo > Hoạt động (D130); không bao giờ ném lỗi */
  const note = (kind: IssueKind, extra: { detail?: string | null; tool?: string; model?: string } = {}) =>
    logIssue({ kind, chatId: ctx.chat.chatId, isGroup: ctx.isGroup, chatName: ctx.groupName, staffName: ctx.user.name, command: input.text, model: stepModel, ...extra });

  /** việc người ra lệnh nhờ thêm mà lời gọi của bước phân tích không làm (D208): nói lại ở cuối câu trả lời của lượt, để không việc nào lặng lẽ biến mất */
  let leftover = "";
  /** có ảnh gửi cùng đợt với các ảnh đang dùng bị tải hỏng (D208): báo một lần ở cuối câu trả lời; `at` = giờ gửi ảnh đó, để không báo lại ở lượt sau */
  let lostNote: { text: string; at: number } | null = null;

  /**
   * Kết thúc lượt: nói với người ra lệnh (nếu có lời) và cất lượt vào trí nhớ. `byTool` = tên công cụ đã tự viết lời này
   * (ghi thành kết quả của công cụ đó); bỏ trống = lời của chính AI. `forget` = không cất lượt này (lượt hỏng). `own` = trong `said` chỉ
   * phần này là lời của AI (có thể rỗng), phần còn lại đã nằm trong các bước của lượt (chế độ trò chuyện).
   */
  const finish = async (said: string, opts: { byTool?: string; forget?: boolean; own?: string } = {}) => {
    // lời nói thêm của bước phân tích (D208), chỉ nói một lần: việc họ nhờ mà lượt này chưa làm, và ảnh cùng đợt tải hỏng
    const botText = [said, leftover, lostNote && !mentionsLostImage(said) ? lostNote.text : ""].filter(Boolean).join("\n");
    if (lostNote && !opts.forget) thread.state.lostNoted = lostNote.at;
    leftover = "";
    lostNote = null;
    if (!opts.forget) {
      const done = compactTurn(turn);
      if (opts.byTool) done.push({ r: "t", c: `${TOOL_RESULT_PREFIX} ${opts.byTool}] hệ thống đã ${botText ? `gửi người ra lệnh: ${clip(botText, 700)}` : "bắt đầu gửi ảnh vào cuộc chat"}` });
      else if (opts.own !== "") done.push({ r: "a", c: JSON.stringify({ say: opts.own ?? botText }) });
      history.push(...done);
    }
    if (botText) await ctx.say(botText, usage);
    return usage;
  };

  // Đồng ý / từ chối việc đang chờ bằng một tin ngắn: làm thẳng, khỏi hỏi AI (nhanh hơn và không thể hiểu nhầm).
  if (thread.pending) {
    const answer = confirmIntent(input.text);
    if (answer) {
      const tool = answer === "yes" ? "xac_nhan" : "huy";
      turn.push({ r: "a", c: commandJson(tool) });
      if (answer === "no") {
        thread.pending = null;
        return finish("Dạ, em bỏ việc đó rồi ạ.", { byTool: tool });
      }
      // Đồng ý: chạy qua runTool để vai trò của bot và quyền của người ra lệnh vẫn được kiểm (D138), như khi AI ra lệnh xac_nhan
      const outcome = await runTool(ctx, "xac_nhan", {});
      return finish("final" in outcome ? outcome.final : "error" in outcome ? outcome.error : "", { byTool: tool });
    }
  }

  // "lưu báo giá" ngay sau một bảng giá vừa tính: lưu thẳng (qua runTool để vẫn kiểm tra quyền), khỏi hỏi AI.
  if (quoteAlive(thread.state.quote) && saveIntent(input.text)) {
    turn.push({ r: "a", c: commandJson("luu_bao_gia") });
    const outcome = await runTool(ctx, "luu_bao_gia", {});
    return finish("final" in outcome ? outcome.final : "error" in outcome ? outcome.error : "Em chưa lưu được báo giá này.", { byTool: "luu_bao_gia" });
  }

  // Tin mẫu chép về mà chưa thay chỗ trống (D161): nói ngay, không để một khách tên "[tên khách]" lọt vào hệ thống.
  const slots = unfilledSlots(input.text);
  if (slots.length > 0) return finish(unfilledText(slots), { forget: true });

  const quick = parseQuick(input.text);
  const topic = templateAsk(input.text);
  const mayUse = (name: string) => toolSpecsFor(ctx).some((t) => t.name === name);

  // Làm logo theo mẫu từng bước (D164): "theo mẫu" không kèm tên, hoặc hỏi cách làm, thì bot dẫn gửi ảnh mẫu, ảnh logo, tên.
  const bareStart = !input.image && (isRefStart(input.text) || (quick?.kind === "theo_mau" && !quick.khach && !quick.thuongHieu));
  if ((bareStart || topic === "ref") && mayUse("tao_logo_theo_mau")) {
    const reply = await startRefFlow(ctx, quick?.guiNhom);
    return finish(reply, { forget: !reply });
  }

  // Hỏi CÁCH ra lệnh (D161): gửi tin mẫu để chép, khỏi hỏi AI. Bot hay người này không dùng được lệnh đó thì để AI trả lời.
  if (topic && topic !== "ref" && mayUse(TEMPLATE_TOOL[topic])) {
    const hasImage = topic === "catalog" && !!ctx.logoMsg?.createdAt && !isStaleImage(ctx.logoMsg.createdAt);
    const template = templateFor(topic, { isGroup: ctx.isGroup, hasImage });
    await ctx.say(template.intro);
    return finish(template.body);
  }

  let lastCall = "";

  // Đang nhận từng phần cho một logo theo mẫu: tin này có thể là phần còn thiếu. Lệnh gõ tắt kiểu khác = chuyển sang việc khác.
  if (thread.state.flow) {
    if (quick && quick.kind !== "theo_mau") thread.state.flow = null;
    else {
      if (input.image && (parseFlowNames(input.text) || isRefStart(input.text))) addFlowImage(ctx);
      const step = await refFlowText(ctx, input.text);
      if (step) {
        if ("reply" in step) return finish(step.reply, { forget: !step.reply });
        // lệnh chạy chưa được (sai khách, hết quyền...): đưa lý do cho AI ở vòng dưới để nói lại cho người ra lệnh
        lastCall = step.call;
        turn.push({ r: "a", c: step.call }, { r: "t", c: toolResultMessage("tao_logo_theo_mau", { loi: step.error }) });
      }
    }
  }

  // Lệnh rút gọn "toàn bộ chất liệu, anh Hùng, adidas" (D161): đổi thẳng thành lệnh thật và chạy qua runTool (vẫn kiểm vai
  // trò, quyền, hạn mức, hỏi xác nhận). Chưa chạy được thì đưa kết quả cho AI ở vòng dưới để nó hỏi lại cho rõ.
  if (quick && !lastCall) {
    const newestAt = ctx.logoMsg?.createdAt ?? ctx.lostImageAt;
    const planned = quickCall(quick, {
      freshImage: !!newestAt && !isStaleImage(newestAt),
      anyImage: !!ctx.logoMsg || !!ctx.lostImageAt,
      recentImages: quick.kind === "theo_mau" ? await recentImageCount(ctx.chat, ctx.staff, ctx.pinnedImage) : 0,
      pending: !!thread.pending,
    });
    if (planned) {
      lastCall = commandJson(planned.tool, planned.args);
      turn.push({ r: "a", c: lastCall });
      const outcome = await runTool(ctx, planned.tool, planned.args);
      if ("final" in outcome) return finish(outcome.final, { byTool: planned.tool });
      turn.push({ r: "t", c: toolResultMessage(planned.tool, "error" in outcome ? { loi: outcome.error } : outcome.data) });
    }
  }

  // Chế độ TRÒ CHUYỆN (D215): các lối tắt ở trên (đồng ý việc đang chờ, lưu báo giá, lệnh gõ theo mẫu...) vẫn chạy trước, còn lại giao cho
  // Claude. Nó hỏng thì không báo lỗi: các bước đã làm nằm trong `turn`, vòng lệnh bên dưới làm nốt bằng model chat thường.
  let converseFailed = false;
  if (input.converse) {
    const r = await converseTurn({ chat, model: input.converse.model, ctx, facts: input.facts, command: input.text, old: oldStamp(), done: turn.slice(1), note });
    usage.promptTokens += r.usage.promptTokens;
    usage.completionTokens += r.usage.completionTokens;
    usage.steps += r.usage.steps;
    turn.push(...r.steps);
    if (r.lost && r.lost.at > (thread.state.lostNoted ?? 0)) {
      lostNote = { text: lostInBatchNote(r.lost.count, r.lost.sentAt), at: r.lost.at };
      await note("IMAGE_LOST", { detail: `Loạt ảnh gửi lúc ${r.lost.sentAt} có ${r.lost.count} ảnh không tải được; trợ lý trả lời theo các ảnh còn lại.`, model: input.converse.model });
    }
    if (r.ok) return finish([...r.finals.map((f) => f.text), r.text].filter(Boolean).join("\n\n"), { own: r.text, forget: r.forget && r.finals.length === 0 });
    console.error(`Zalo agent (model ${input.converse.model}): chế độ trò chuyện không chạy được:`, r.detail.slice(0, 500));
    await note("CONVERSE_FAILED", { detail: r.detail, model: input.converse.model });
    converseFailed = true;
    // công cụ đã làm xong việc (gửi ảnh...) mà không có câu nào để nói: làm lại từ đầu là làm trùng
    if (r.finals.length > 0) return finish("", { own: "" });
    lastCall = turn.findLast((m) => m.r === "a")?.c ?? "";
  }

  // Bước PHÂN TÍCH yêu cầu tạo ảnh (D200), chỉ ở nơi đã bật (nhóm của tài khoản Zalo cá nhân): model của Claude đọc hội thoại và
  // NHÌN các ảnh mà lệnh có thể lấy, đối chiếu với bản khai năng lực, rồi chọn một trong bốn: gọi một lệnh, hỏi lại, nói thật là
  // chưa làm được, hoặc giao lại cho vòng lệnh thường (không phải yêu cầu tạo ảnh). Lệnh nó chọn vẫn chạy qua runTool, đủ mọi chốt
  // chặn. Bước này hỏng (Anthropic lỗi, quyết định viết hỏng) thì vòng lệnh bên dưới làm như chưa hề có nó.
  // Không phân tích: lệnh gõ theo mẫu đã chạy ở trên (đã rõ từng tham số), và tin chỉ hỏi giá (vòng lệnh đã có chốt riêng, D137).
  /** bước phân tích cho rằng tin này KHÔNG phải yêu cầu tạo ảnh: vòng lệnh thường vẫn định tạo ảnh thì phải hỏi xác nhận trước */
  let notImageRequest = false;
  /** bước phân tích đã NHÌN ảnh và đã gọi một lệnh ở lượt này: chỉ khi đó vòng lệnh bên dưới mới được thấy lệnh cần nhìn ảnh (D202) */
  let sawImages = false;
  if (input.analysis && !converseFailed && !lastCall && !priceOnlyQuestion(input.text)) {
    const offered = manifestFor(new Set(toolSpecsFor(ctx).map((t) => t.name)));
    // người ra lệnh (hoặc bot này) không tạo được ảnh thì không có gì để phân tích: runTool tự từ chối đúng lý do như cũ
    if (offered.some((t) => CREATE_TOOLS.has(t.name))) {
      const analyst = input.analysis.model;
      const res = await analyzeImageRequest({
        chat,
        model: analyst,
        ctx,
        workshopName: input.facts.workshopName,
        offered,
        facts: { ...input.facts, pending: thread.pending?.summary ?? null, knownRefs: refLegend(thread.state) },
        history: keptMessages(thread),
        old: oldStamp(),
        command: input.text,
      });
      usage.promptTokens += res.usage.promptTokens;
      usage.completionTokens += res.usage.completionTokens;
      if (res.usage.promptTokens > 0) usage.steps++;
      if (!res.ok) {
        console.error(`Zalo agent (model ${analyst}): bước phân tích không chạy được:`, res.detail.slice(0, 500));
        await note("ANALYSIS_FAILED", { detail: res.detail, model: analyst });
      } else {
        const d = res.decision;
        const seen = analysisNote(d.analysis);
        console.info(`Zalo agent (model ${analyst}): phân tích → ${d.kind === "call" ? d.tool : d.kind} | ${seen.slice(0, 600)} | token ${res.usage.promptTokens} (đệm ${res.usage.cachedTokens}) + ${res.usage.completionTokens}`);
        // loạt ảnh có ảnh tải hỏng (D208): các ảnh tải được vẫn dùng, còn người ra lệnh được báo một lần là thiếu ảnh nào
        if (d.kind !== "pass" && res.lostInBatch && res.lostInBatch.at > (thread.state.lostNoted ?? 0)) {
          lostNote = { text: lostInBatchNote(res.lostInBatch.count, res.lostInBatch.sentAt), at: res.lostInBatch.at };
          await note("IMAGE_LOST", { detail: `Loạt ảnh gửi lúc ${res.lostInBatch.sentAt} có ${res.lostInBatch.count} ảnh không tải được; lệnh vẫn chạy với các ảnh còn lại.`, model: analyst });
        }
        if (d.kind === "ask" || d.kind === "cannot") return finish(d.text);
        if (d.kind === "pass") notImageRequest = true;
        if (d.kind === "call") {
          leftover = leftoverLine(d.analysis);
          const unsure = d.analysis.chac_chan === "thap";
          // chưa chắc mà lại định ĐỒNG Ý THAY một việc đang chờ: không chạy, nhắc lại việc đó để chính họ trả lời
          if (unsure && d.tool === "xac_nhan" && thread.pending) {
            await note("ANALYSIS_UNSURE", { tool: d.tool, detail: seen, model: analyst });
            return finish(`Dạ, em chưa chắc anh/chị đã đồng ý việc này chưa: ${thread.pending.summary}\nAnh/chị nhắn "ok" để em làm, hoặc nói cần đổi gì ạ.`);
          }
          lastCall = commandJson(d.tool, d.args);
          turn.push({ r: "a", c: lastCall });
          // chưa chắc về một lệnh tạo ảnh: việc lập xong được lưu lại và hỏi xác nhận, không chạy luôn (planOrRun)
          ctx.forceConfirm = unsure && CREATE_TOOLS.has(d.tool);
          // vai của từng ảnh theo điều AI đã nhìn thấy: lệnh gắn logo dùng luôn, khỏi nhờ AI nhìn lại (D195)
          ctx.seenRoles = rolesFromAnalysis(d.analysis, res.imageIds);
          // các ảnh đã đưa cho AI nhìn, theo thứ tự "Ảnh 1, Ảnh 2...": lệnh catalog từ ảnh chụp chỉ ảnh bằng số đó (D202). Giữ tới hết
          // lượt, để chính model này sửa tham số rồi gọi lại được ở vòng lệnh bên dưới.
          ctx.seenImages = res.imageIds;
          // loại từng ảnh (logo, mẫu tham chiếu...): lệnh làm logo theo mẫu biết ảnh nào là logo, ảnh nào là mẫu (D203). Cũng giữ tới hết lượt.
          ctx.seenKinds = kindsFromAnalysis(d.analysis, res.imageIds);
          if (ctx.forceConfirm) await note("ANALYSIS_UNSURE", { tool: d.tool, detail: seen, model: analyst });
          let outcome: Awaited<ReturnType<typeof runTool>>;
          try {
            outcome = await runTool(ctx, d.tool, d.args);
          } finally {
            ctx.forceConfirm = false;
            ctx.seenRoles = undefined;
          }
          if ("final" in outcome) {
            if (CREATE_TOOLS.has(d.tool) && d.tool !== "tao_logo_theo_mau") thread.state.flow = null;
            return finish(outcome.final, { byTool: d.tool });
          }
          if ("error" in outcome && outcome.fault) await note(outcome.fault === "crash" ? "TOOL_CRASH" : "BAD_ARGS", { tool: d.tool, detail: outcome.detail, model: analyst });
          // lệnh trả dữ liệu hoặc báo chưa làm được (thiếu tên, nhiều logo trùng...): vòng lệnh bên dưới đọc kết quả rồi nói lại hoặc
          // sửa tham số, do chính model đã phân tích làm tiếp
          turn.push({ r: "t", c: toolResultMessage(d.tool, "error" in outcome ? { loi: outcome.error } : outcome.data) });
          stepModel = analyst;
          sawImages = true;
        }
      }
    }
  }

  let queuedNoticeSent = false;
  let formatRemindersLeft = 1;
  let nudgesLeft = 1;
  for (let step = 0; step < MAX_STEPS; step++) {
    const lastQuote = quoteAlive(thread.state.quote) ? lastQuoteSummary(thread.state.quote) : null;
    // lệnh catalog từ ảnh chụp phải NHÌN ảnh mới điền được: model chỉ đọc chữ không được thấy lệnh đó
    const specs = sawImages ? toolSpecsFor(ctx) : toolSpecsFor(ctx).filter((t) => !SIGHT_TOOLS.has(t.name));
    const system = buildSystemPrompt(specs, { ...input.facts, pending: thread.pending?.summary ?? null, knownRefs: refLegend(thread.state), lastQuote, notes: promptNotesFor(ctx) });
    let raw: string;
    try {
      await input.typing?.();
      const r = await chat.complete({
        model: stepModel,
        messages: [{ role: "system", content: [textPart(system)] }, ...toChat([...keptMessages(thread), ...turn])],
        onQueued: () => {
          if (queuedNoticeSent) return;
          queuedNoticeSent = true;
          void ctx.say(QUEUED_NOTICE).catch(() => {});
        },
      });
      usage.promptTokens += r.promptTokens;
      usage.completionTokens += r.completionTokens;
      usage.steps++;
      raw = r.text;
    } catch (e) {
      await note("AI_UNREACHABLE", { detail: e instanceof Error ? e.message : String(e) });
      console.error(`Zalo agent (model ${stepModel}): không gọi được AI:`, e instanceof Error ? e.message : e);
      return finish(`Dạ em xin lỗi, em chưa xử lý được yêu cầu này. ${chatErrorNotice(e, "zalo")}`, { forget: true });
    }

    const action = parseAction(raw, TOOL_NAMES);
    if (!action) {
      console.error(`Zalo agent (model ${stepModel}): câu trả lời không đúng quy ước:`, raw.slice(0, 1000));
      const remind = formatRemindersLeft-- > 0;
      await note(remind ? "BAD_FORMAT" : "NOT_UNDERSTOOD", { detail: raw });
      if (remind) {
        turn.push({ r: "a", c: raw.slice(0, 1500) }, { r: "t", c: FORMAT_REMINDER });
        continue;
      }
      return finish(NOT_UNDERSTOOD, { forget: true });
    }
    if (action.kind === "say") {
      // AI né công cụ ("để em kiểm tra", "em chưa kết nối được công cụ") khi chưa gọi công cụ nào: nhắc một lần cho gọi
      // luôn; vẫn né thì máy chủ tự trả lời và bỏ lượt này khỏi trí nhớ.
      const usedTool = turn.some((m) => m.r === "t" && m.c.startsWith(TOOL_RESULT_PREFIX));
      if (!usedTool && skipsTools(action.text)) {
        console.error(`Zalo agent (model ${stepModel}): AI né công cụ:`, action.text.slice(0, 300));
        const nudge = nudgesLeft-- > 0;
        await note(nudge ? "DODGE" : "DODGE_FALLBACK", { detail: action.text });
        if (nudge) {
          turn.push({ r: "a", c: JSON.stringify({ say: action.text }) }, { r: "t", c: TOOL_NUDGE });
          continue;
        }
        return finish(DODGE_FALLBACK, { forget: true });
      }
      // đã phải nhắc mà lượt vẫn kết thúc không có lệnh nào: vẫn chuyển lời (có thể là một câu hỏi lại hợp lý) nhưng không cất
      // lượt này vào trí nhớ, để một lần AI lưỡng lự không thành thói quen của cả mạch
      return finish(action.text, { forget: !usedTool && nudgesLeft < 1 });
    }

    const call = commandJson(action.tool, action.args);
    if (call === lastCall) break; // AI gọi lại y hệt bước vừa rồi: dừng để khỏi lặp vô ích (và khỏi tốn token)
    lastCall = call;
    turn.push({ r: "a", c: call });

    // ba chốt xét lời của chính người ra lệnh: chỉ hỏi giá, ảnh đã tạo trong kịch bản, duyệt bài (call-guard.ts)
    const checked = guardCall(action.tool, action.args, { command: input.text, before: lastSaid(history) });
    if ("block" in checked) {
      await note("WRONG_TOOL", { tool: action.tool, detail: call });
      turn.push({ r: "t", c: toolResultMessage(action.tool, { loi: checked.block }) });
      continue;
    }

    // Bước phân tích (D200) đã cho rằng tin này KHÔNG phải yêu cầu tạo ảnh mà model chat thường vẫn chọn một lệnh tạo ảnh: hai
    // bên hiểu khác nhau, nên việc lập xong được lưu lại và hỏi người ra lệnh xác nhận, không chạy luôn. (xac_nhan là chạy một
    // việc họ đã được hỏi rồi, không thuộc diện này.)
    const unvetted = notImageRequest && CREATE_TOOLS.has(action.tool) && action.tool !== "xac_nhan";
    if (unvetted) await note("ANALYSIS_UNSURE", { tool: action.tool, detail: `Bước phân tích coi tin này không phải yêu cầu tạo ảnh, model chat thường chọn: ${call}` });
    ctx.forceConfirm = unvetted;
    let outcome: Awaited<ReturnType<typeof runTool>>;
    try {
      outcome = await runTool(ctx, action.tool, checked.args);
    } finally {
      ctx.forceConfirm = false;
    }
    if ("final" in outcome) {
      // đã giao một việc tạo ảnh khác: bỏ việc logo theo mẫu đang chờ, để tên nhắn sau đó không bị hiểu là của nó (D164)
      if (CREATE_TOOLS.has(action.tool) && action.tool !== "tao_logo_theo_mau") thread.state.flow = null;
      return finish(outcome.final, { byTool: action.tool });
    }
    if ("error" in outcome && outcome.fault) await note(outcome.fault === "crash" ? "TOOL_CRASH" : "BAD_ARGS", { tool: action.tool, detail: outcome.detail });
    turn.push({ r: "t", c: toolResultMessage(action.tool, "error" in outcome ? { loi: outcome.error } : outcome.data) });
  }
  await note("TOO_LONG", { detail: lastCall ? `Lệnh cuối: ${lastCall}` : null });
  return finish(TOO_LONG, { forget: true });
}
