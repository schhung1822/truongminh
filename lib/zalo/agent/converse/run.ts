import "server-only";
import type { ChatPart, ChatProvider } from "@/lib/ai/chat";
import { addCells, costUsd, type UsageCell } from "@/lib/ai/anthropic-usage-core";
import { recordKnowledgeUse } from "@/lib/knowledge";
import { extractUnknown } from "@/lib/knowledge/rules";
import { CREATE_TOOLS } from "../../access";
import { guardCall, joinStylizeCalls, stylizeLedger } from "../call-guard";
import type { IssueKind } from "../issue-kinds";
import { imageLabel, kindsFromAnalysis, LOOK_TOOL, readAnalysis, rolesFromAnalysis, buildBrief, type BriefInput } from "../mcp/analysis";
import { ANALYSIS_KEY } from "../mcp/manifest";
import { gatherImages, imageDataUrls, imageFacts, type GatheredImages } from "../mcp/run";
import { clip, commandJson, lastSaid, refLegend, TOOL_RESULT_PREFIX, toolResultMessage, type ThreadMsg } from "../protocol";
import { lastQuoteSummary, priceOnlyQuestion, quoteAlive } from "../quote-text";
import { keptMessages } from "../thread";
import { guarded, promptNotesFor, runTool, toolInputSchema, toolSpecsFor, type ToolCtx, type ToolOutcome } from "../tools";
import { attachImages, converseSystemPrompt, converseTools, needsSight } from "./prompt";
import { talk, type TalkFinal, type ToolReply } from "./talk";
import { recordChatTurn } from "./usage";

/**
 * Một lượt TRÒ CHUYỆN trong nhóm Zalo đã bật chế độ này (docs/DECISIONS.md D215): gom bối cảnh và ảnh, cho Claude trả lời tự do kèm bộ
 * công cụ, chạy từng công cụ nó gọi qua runTool (đủ quyền, hạn mức, thư mục khách, hỏi xác nhận), rồi trả lại lời cần gửi. Không tự gửi
 * gì vào nhóm và không ném lỗi: Claude hỏng thì trả `ok: false` cùng các bước đã làm, vòng lệnh cũ (loop.ts) làm nốt.
 */

const TIMEOUT_MS = 120_000;
/** Mỗi lời trong mạch việc giữ tới ngần này ký tự: câu trả lời dài của lượt trước còn được hỏi tiếp. */
const HISTORY_LINE_MAX = 1500;
const DATA_MAX = 12_000;
/** Tài liệu của xưởng dài hơn dữ liệu tra cứu thường. */
const KNOWLEDGE_MAX = 40_000;
const ANSWER_MAX = 3500;

export type ConverseOutcome = {
  finals: TalkFinal[];
  /** các bước đã làm, đúng dạng của mạch việc, để cất vào trí nhớ hoặc để vòng lệnh cũ làm tiếp */
  steps: ThreadMsg[];
  usage: { promptTokens: number; completionTokens: number; steps: number };
  /** ảnh cùng đợt tải hỏng, chỉ khi lượt này có nhìn ảnh (D208) */
  lost: GatheredImages["lost"];
} & ({ ok: true; text: string; forget: boolean } | { ok: false; detail: string });

export async function converseTurn(input: {
  chat: ChatProvider;
  model: string;
  ctx: ToolCtx;
  facts: Omit<BriefInput["facts"], "pending" | "knownRefs">;
  command: string;
  old: BriefInput["old"];
  /** các bước máy chủ đã chạy cho tin này trước khi tới đây */
  done: readonly ThreadMsg[];
  note: (kind: IssueKind, extra?: { detail?: string | null; tool?: string; model?: string }) => Promise<void>;
}): Promise<ConverseOutcome> {
  const { ctx, model } = input;
  const thread = ctx.thread;
  const startedAt = Date.now();
  const steps: ThreadMsg[] = [];
  const usage = { promptTokens: 0, completionTokens: 0, steps: 0 };
  let billed: UsageCell | undefined;
  let images: GatheredImages | null = null;
  let urls: string[] | null = null;
  const used: string[] = [];

  /** ảnh kèm nhãn "Ảnh 1", "Ảnh 2"; null = không đọc được ảnh nào cho đúng thứ tự */
  const look = async (): Promise<ChatPart[] | null> => {
    if (!images) return null;
    const g = images;
    try {
      urls ??= await imageDataUrls(g);
    } catch (e) {
      console.error("Zalo agent (trò chuyện): không đọc được ảnh:", e instanceof Error ? e.message : e);
      return null;
    }
    ctx.seenImages = g.ids;
    return urls.flatMap((url, i): ChatPart[] => [
      { type: "text", text: imageLabel(i, g.labelled[i], g.freshMinutes) },
      { type: "image_url", image_url: { url } },
    ]);
  };

  const offered = new Set(toolSpecsFor(ctx).map((s) => s.name));
  const pendingAtStart = thread.pending;
  const calledBefore = new Set<string>();
  const stylized = stylizeLedger();
  const before = lastSaid(thread.state.messages);

  const exec = async (name: string, raw: Record<string, unknown>): Promise<ToolReply> => {
    const no = (text: string): ToolReply => ({ kind: "error", text });
    if (name === LOOK_TOOL) {
      if (!images || images.ids.length === 0) return { kind: "data", text: "Không có ảnh nào hệ thống dùng được trong 24 giờ qua." };
      if (ctx.seenImages) return { kind: "data", text: "Các ảnh đã đính kèm ở trên rồi." };
      const parts = await look();
      return parts ? { kind: "data", text: `${images.ids.length} ảnh, theo thứ tự hệ thống sẽ lấy:`, images: parts } : no("Hệ thống không đọc được ảnh. Nhờ họ gửi lại ảnh.");
    }
    if (!offered.has(name)) return no(`Không có công cụ "${name}".`);
    const { [ANALYSIS_KEY]: rawAnalysis, ...rest } = raw;
    const analysis = readAnalysis(rawAnalysis);

    const call = commandJson(name, rest);
    if (calledBefore.has(call)) return no("Đã gọi y hệt lệnh này trong lượt này rồi, kết quả ở trên. Dùng kết quả đó.");
    // việc vừa lập ở chính lượt này phải để HỌ trả lời: AI không tự đồng ý thay, cũng không lập việc khác đè lên
    if (thread.pending && thread.pending !== pendingAtStart) {
      if (name === "xac_nhan" || name === "huy") return no("Việc này vừa lập xong ở lượt này và đang hỏi họ: chờ họ trả lời ở tin sau.");
      if (CREATE_TOOLS.has(name)) return no(`Chưa chạy: đang chờ họ xác nhận việc vừa lập (${thread.pending.summary}). Nói với họ là việc này em làm tiếp sau khi họ trả lời.`);
    }
    const checked = guardCall(name, rest, { command: input.command, before });
    if ("block" in checked) {
      await input.note("WRONG_TOOL", { tool: name, detail: call, model });
      return no(checked.block);
    }
    const tooMany = stylized.check(name, checked.args);
    if (tooMany) return no(tooMany);
    // lệnh lấy ảnh trong nhóm mà AI chưa nhìn ảnh nào: đưa ảnh cho nó nhìn rồi gọi lại
    if (images && images.ids.length > 0 && !ctx.seenImages && needsSight(name, rest)) {
      const parts = await look();
      return parts ? { kind: "error", text: "Chưa chạy: lệnh này lấy ảnh trong nhóm mà bạn chưa nhìn. Đây là các ảnh đó, xem rồi gọi lại cho đúng.", images: parts } : no("Hệ thống không đọc được ảnh nên chưa chạy lệnh. Nhờ họ gửi lại ảnh.");
    }

    calledBefore.add(call);
    used.push(name);
    steps.push({ r: "a", c: call });
    ctx.forceConfirm = analysis?.chac_chan === "thap" && CREATE_TOOLS.has(name) && name !== "xac_nhan";
    if (ctx.forceConfirm) await input.note("ANALYSIS_UNSURE", { tool: name, detail: `${analysis!.yeu_cau} | ${call}`, model });
    if (analysis && ctx.seenImages) {
      ctx.seenRoles = rolesFromAnalysis(analysis, ctx.seenImages);
      ctx.seenKinds = kindsFromAnalysis(analysis, ctx.seenImages);
    }
    let outcome: ToolOutcome;
    try {
      outcome = await runTool(ctx, name, checked.args);
    } finally {
      ctx.forceConfirm = false;
      ctx.seenRoles = undefined;
    }
    if ("final" in outcome) {
      stylized.add(name, checked.args);
      // đã giao một việc tạo ảnh khác: bỏ việc logo theo mẫu đang chờ, để tên nhắn sau đó không bị hiểu là của nó (D164)
      if (CREATE_TOOLS.has(name) && name !== "tao_logo_theo_mau") thread.state.flow = null;
      steps.push({ r: "t", c: `${TOOL_RESULT_PREFIX} ${name}] hệ thống đã ${outcome.final ? `gửi người ra lệnh: ${clip(outcome.final, 700)}` : "bắt đầu gửi ảnh vào cuộc chat"}` });
      return { kind: "final", text: outcome.final };
    }
    if ("error" in outcome) {
      if (outcome.fault) await input.note(outcome.fault === "crash" ? "TOOL_CRASH" : "BAD_ARGS", { tool: name, detail: outcome.detail, model });
      steps.push({ r: "t", c: toolResultMessage(name, { loi: outcome.error }) });
      return no(outcome.error);
    }
    steps.push({ r: "t", c: toolResultMessage(name, outcome.data) });
    return { kind: "data", text: clip(JSON.stringify(outcome.data), name === "hoi_kien_thuc" ? KNOWLEDGE_MAX : DATA_MAX) };
  };

  ctx.converse = { used: [] };
  ctx.seenImages = undefined;
  try {
    images = await gatherImages(ctx);
    const priceOnly = priceOnlyQuestion(input.command);
    const attached = attachImages(input.command, images.labelled, images.freshMinutes, priceOnly) ? await look() : null;
    const lastQuote = quoteAlive(thread.state.quote) ? lastQuoteSummary(thread.state.quote) : null;
    const brief = buildBrief({
      facts: { ...input.facts, pending: thread.pending?.summary ?? null, knownRefs: refLegend(thread.state) },
      history: keptMessages(thread),
      ...(input.old ? { old: input.old } : {}),
      historyMax: HISTORY_LINE_MAX,
      command: input.command,
      extra: [...(lastQuote ? [`BẢNG GIÁ VỪA TÍNH, chưa lưu: ${lastQuote}. Họ bảo lưu thì gọi luu_bao_gia.`] : []), ...promptNotesFor(ctx)],
      ...imageFacts(images),
      images: attached ? images.labelled : [],
      talk: { unseen: attached ? 0 : images.ids.length, done: input.done },
    });
    const r = await talk({
      complete: (i) => input.chat.complete(i),
      model,
      system: converseSystemPrompt(input.facts.workshopName),
      tools: converseTools(toolSpecsFor(ctx), toolInputSchema),
      first: [{ type: "text", text: brief.before }, ...(attached ?? []), { type: "text", text: brief.after }],
      exec,
      join: joinStylizeCalls,
      guarded: guarded(ctx),
      timeoutMs: TIMEOUT_MS,
      onResult: (res) => {
        usage.promptTokens += res.promptTokens;
        usage.completionTokens += res.completionTokens;
        usage.steps++;
        if (res.billed) billed = addCells(billed, { calls: 1, ...res.billed });
      },
      onFault: async (f, answer) => {
        console.error(`Zalo agent (trò chuyện, model ${model}): câu trả lời bị giữ lại (${f.kind}):`, answer.slice(0, 300));
        await input.note(f.kind === "price" ? "PRICE_UNSOURCED" : f.kind === "claim" ? "DODGE" : "BAD_FORMAT", { detail: `${f.detail} | ${answer.slice(0, 1000)}`, model });
      },
    });
    const lost = ctx.seenImages ? images.lost : null;
    // Claude hỏng giữa chừng mà công cụ đã tự trả lời họ rồi: gửi phần đó, không làm lại từ đầu bằng vòng lệnh cũ
    if (!r.ok && !r.finals.some((f) => f.text)) return { ok: false, detail: r.detail, finals: r.finals, steps, usage, lost };
    if (!r.ok) await input.note("CONVERSE_FAILED", { detail: `Hỏng sau khi đã chạy ${used.join(", ")}: ${r.detail}`, model });
    const { text, unknown } = extractUnknown(r.ok ? r.text : "");
    for (const k of ctx.converse.used) await recordKnowledgeUse({ ...k, unknown });
    return { ok: true, text: clip(text, ANSWER_MAX), forget: r.ok && !!r.forget, finals: r.finals, steps, usage, lost };
  } catch (e) {
    // không để lỗi của chế độ này làm mất câu trả lời: vòng lệnh cũ làm thay
    return { ok: false, detail: e instanceof Error ? e.message : String(e), finals: [], steps, usage, lost: null };
  } finally {
    ctx.converse = null;
    if (billed) {
      const cell = billed;
      console.info(`Zalo agent (trò chuyện, model ${model}): ${usage.steps} bước, công cụ: ${used.join(", ") || "không"} | token ${usage.promptTokens} (đệm ${cell.cacheRead}) + ${usage.completionTokens}`);
      await recordChatTurn({ contactId: ctx.chat.id, model, steps: usage.steps, tools: used, cell, costUsd: costUsd(model, cell), ms: Date.now() - startedAt });
    }
  }
}
