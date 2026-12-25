import "server-only";
import { db } from "@/lib/db";
import { fold } from "../text";
import { commandJson, confirmIntent } from "./protocol";
import {
  ASK_BOTH,
  ASK_NAMES,
  BOTH_TAKEN,
  CANCELLED,
  hasNames,
  imageHint,
  isSwap,
  NEED_IMAGES,
  NEED_LOGO,
  newFlow,
  parseFlowNames,
  SAMPLE_TAKEN,
  sentTogether,
  startText,
  type RefFlow,
} from "./ref-flow";
import { senderIdOf } from "./sender";
import { runTool, showLogoCheck, type ToolCtx } from "./tools";

/**
 * Chạy việc làm logo theo mẫu từng bước (D164). Trạng thái nằm ở trí nhớ của mạch (thread.state.flow) nên mỗi người một việc
 * riêng trong mỗi cuộc chat. Việc tạo ảnh vẫn đi qua lệnh tao_logo_theo_mau (kiểm quyền, hạn mức như mọi lệnh).
 */

const REF_TOOL = "tao_logo_theo_mau";
/** Ảnh gửi ngay trước câu "theo mẫu" trong khoảng này được tính luôn, khỏi bắt gửi lại. */
const JUST_SENT_MS = 2 * 60_000;
/** Mấy ảnh gửi liền nhau không kèm chữ chỉ được trả lời một lần. */
const HINT_GAP_MS = 60_000;

/** `reply` = lời nói với người ra lệnh (rỗng = im lặng chờ phần còn lại); `error` = lệnh chạy chưa được, để AI nói lại. */
export type FlowStep = { reply: string } | { call: string; error: string };

/** Tin của đúng người này trong cuộc chat (trong nhóm có nhiều người cùng nhắn). */
const fromSender = (ctx: ToolCtx) => ({ contactId: ctx.chat.id, direction: "IN" as const, ...(ctx.isGroup ? { senderId: senderIdOf(ctx.staff) } : {}) });

/** Các ảnh (tối đa 2, cũ trước) người này vừa gửi liền ngay trước câu lệnh mà chưa dùng vào việc nào. */
async function imagesJustSent(ctx: ToolCtx): Promise<string[]> {
  const rows = await db.zaloMessage.findMany({
    where: { ...fromSender(ctx), createdAt: { gte: new Date(Date.now() - JUST_SENT_MS) }, ...(ctx.messageId ? { id: { not: ctx.messageId } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 2,
    select: { id: true, kind: true, text: true, mediaPath: true, createdAt: true },
  });
  const images: typeof rows = [];
  for (const r of rows) {
    if (r.kind !== "IMAGE" || r.text || !r.mediaPath) break;
    images.push(r);
  }
  if (images.length === 0) return [];
  const used = await db.zaloBotTask.findFirst({
    where: { OR: [{ chatId: ctx.chat.chatId }, { notifyChatId: ctx.chat.chatId }], createdAt: { gte: images[images.length - 1].createdAt } },
    select: { id: true },
  });
  return used ? [] : images.reverse().map((r) => r.id);
}

/** Hai ảnh của việc này có tới cùng lúc không. */
async function together(ids: string[]): Promise<boolean> {
  const rows = await db.zaloMessage.findMany({ where: { id: { in: ids } }, select: { createdAt: true } });
  return rows.length === 2 && sentTogether(rows[0].createdAt, rows[1].createdAt);
}

/** Thương hiệu đã có đúng tên này (chỉ một); có nêu khách thì phải đúng khách. Tên đã đánh dấu logo gốc (D211) cũng là thương hiệu đã có. */
async function brandByName(name: string, customer?: string): Promise<{ name: string; customer: string } | null> {
  const squash = (v: string) => fold(v).replace(/\s+/g, "");
  const [rows, originals] = await Promise.all([
    db.brand.findMany({ where: { name }, take: 5, select: { name: true, customer: { select: { name: true } } } }),
    db.logo.findMany({ where: { originalOfBrand: name }, take: 5, select: { originalOfBrand: true, brand: { select: { customer: { select: { name: true } } } } } }),
  ]);
  const all = [...originals.map((l) => ({ name: l.originalOfBrand!, customer: l.brand.customer.name })), ...rows.map((b) => ({ name: b.name, customer: b.customer.name }))];
  const hits = all.filter((b) => squash(b.name) === squash(name) && (!customer || squash(b.customer) === squash(customer)));
  // một khách vừa có thư mục thương hiệu vừa có logo gốc cùng tên vẫn là một thương hiệu
  return new Set(hits.map((h) => squash(h.customer))).size === 1 ? hits[0] : null;
}

/** Bắt đầu: người ra lệnh nhắn "theo mẫu". Trả về lời bot (rỗng nếu đã trả lời bằng ảnh). */
export async function startRefFlow(ctx: ToolCtx, guiNhom?: string): Promise<string> {
  ctx.thread.pending = null; // chuyển sang việc mới: "ok" sau đó không được chạy nhầm việc đang chờ cũ
  const images = await imagesJustSent(ctx);
  const flow = newFlow({ images, guiNhom });
  ctx.thread.state.flow = flow;
  if (images.length === 2) {
    if (!(await together(images))) return BOTH_TAKEN;
    flow.checking = true;
    await showLogoCheck(ctx, images[1], false);
    return "";
  }
  return images.length === 1 ? SAMPLE_TAKEN : startText(ctx.isGroup);
}

/** Gọi lệnh tạo ảnh với những gì đã có. `logo` = làm cho một logo đã có (chỉ có ảnh mẫu). */
async function make(ctx: ToolCtx, flow: RefFlow, logo?: string): Promise<FlowStep> {
  const args = {
    ...(logo ? { logo } : { ...(flow.khach ? { khach: flow.khach } : {}), ...(flow.thuongHieu ? { thuong_hieu: flow.thuongHieu } : {}) }),
    ...(flow.guiNhom ? { gui_nhom: flow.guiNhom } : {}),
  };
  const outcome = await runTool(ctx, REF_TOOL, args);
  if ("final" in outcome) return { reply: outcome.final };
  return { call: commandJson(REF_TOOL, args), error: "error" in outcome ? outcome.error : JSON.stringify(outcome.data) };
}

/** Đã đủ đồ chưa: đủ thì làm, thiếu thì nói đúng phần còn thiếu. */
async function advance(ctx: ToolCtx, flow: RefFlow): Promise<FlowStep> {
  if (flow.images.length === 2) return hasNames(flow) ? make(ctx, flow) : { reply: ASK_NAMES };
  if (!hasNames(flow)) return { reply: SAMPLE_TAKEN };
  if (flow.images.length === 0) return { reply: NEED_IMAGES };
  const brand = await brandByName((flow.thuongHieu ?? flow.khach)!, flow.thuongHieu ? flow.khach : undefined);
  return brand ? make(ctx, flow, brand.name) : { reply: NEED_LOGO };
}

/** Một tin chữ trong lúc việc đang chờ. null = tin này nói chuyện khác, xử lý như thường (việc vẫn chờ). */
export async function refFlowText(ctx: ToolCtx, text: string): Promise<FlowStep | null> {
  const flow = ctx.thread.state.flow;
  if (!flow) return null;
  const answer = confirmIntent(text);
  if (answer === "no") {
    ctx.thread.state.flow = null;
    return { reply: CANCELLED };
  }
  const swap = flow.images.length === 2 && isSwap(text);
  if (swap || (flow.checking && answer === "yes")) {
    if (swap) flow.images.reverse();
    flow.checking = false;
    flow.at = new Date().toISOString();
    if (hasNames(flow)) return make(ctx, flow);
    return { reply: swap ? `Dạ em đổi rồi. ${ASK_NAMES}` : ASK_NAMES };
  }
  const names = parseFlowNames(text);
  if (!names) return null;
  flow.at = new Date().toISOString();
  if (names.guiNhom) flow.guiNhom = names.guiNhom;
  if (names.single) {
    const brand = await brandByName(names.single);
    if (!brand) return { reply: ASK_BOTH };
    flow.thuongHieu = brand.name;
    // hai ảnh = thêm logo mới cho thương hiệu đã có: phải đúng khách của nó, không lập khách trùng tên thương hiệu
    flow.khach = brand.customer;
  } else {
    flow.khach = names.khach;
    flow.thuongHieu = names.thuongHieu;
  }
  flow.checking = false;
  return advance(ctx, flow);
}

/** Nhận thêm một ảnh (tin đang xử lý) vào việc đang chờ. Giữ hai ảnh sau cùng: ảnh trước là mẫu, ảnh sau là logo. */
export function addFlowImage(ctx: ToolCtx): void {
  const flow = ctx.thread.state.flow;
  if (!flow || !ctx.messageId || flow.images.includes(ctx.messageId)) return;
  flow.images = [...flow.images, ctx.messageId].slice(-2);
  flow.checking = false;
  flow.at = new Date().toISOString();
}

/**
 * Một ảnh gửi không kèm chữ. Đang có việc chờ ảnh thì nhận vào (im lặng nếu còn chờ tiếp); không thì gợi ý một dòng.
 * Trả về câu lệnh cần chạy tiếp khi ảnh này làm cho đủ đồ, để lượt đó xử lý như một tin chữ (kể cả khi lệnh báo lỗi).
 */
export async function loneImage(ctx: ToolCtx): Promise<string | null> {
  const flow = ctx.thread.state.flow;
  if (!flow) {
    const hint = imageHint(ctx.isGroup);
    const said = await db.zaloMessage.findFirst({ where: { contactId: ctx.chat.id, direction: "OUT", text: hint, createdAt: { gte: new Date(Date.now() - HINT_GAP_MS) } }, select: { id: true } });
    if (!said) await ctx.say(hint);
    return null;
  }
  addFlowImage(ctx);
  if (flow.images.length === 2 && (await together(flow.images))) {
    flow.checking = true;
    await showLogoCheck(ctx, flow.images[1], hasNames(flow));
    return null;
  }
  if (!hasNames(flow)) return null;
  const enough = flow.images.length === 2 || !!(await brandByName((flow.thuongHieu ?? flow.khach)!, flow.thuongHieu ? flow.khach : undefined));
  if (!enough) return null;
  return [flow.khach ? `khách ${flow.khach}` : null, flow.thuongHieu ? `thương hiệu ${flow.thuongHieu}` : null].filter(Boolean).join(", ");
}
