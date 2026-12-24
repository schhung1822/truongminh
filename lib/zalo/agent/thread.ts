import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { pendingAlive, type PendingPlan } from "./plan";
import { THREAD_IDLE_RESET_MS, trimThread, type RefTable, type ThreadMsg } from "./protocol";
import { quoteAlive, readLastQuote, type LastQuote } from "./quote-text";
import { readFlow, type RefFlow } from "./ref-flow";
import { readLastRun, readPeople, type LastRun, type ThreadPerson } from "../personal/commander";

/**
 * Trí nhớ ngắn hạn của trợ lý Zalo (bảng zalo_assistant_threads, D129): mỗi nhân viên trong mỗi cuộc chat một mạch.
 * Nhờ nó bot hỏi lại rồi làm tiếp được, và nhớ việc đang chờ xác nhận.
 *
 * Nhóm của tài khoản Zalo cá nhân (D199) thì CẢ NHÓM dùng chung một mạch (`staffId` = GROUP_THREAD_KEY): ai trong nhóm cũng ra lệnh
 * được, người sau nói tiếp việc của người trước. Lệnh của một nhóm chạy lần lượt (serialAgent) nên mạch chung không bị ghi đè nhau.
 */

// THREAD_IDLE_RESET_MS nằm ở protocol.ts (file thuần) để /help đọc được con số mà không kéo theo CSDL
export { THREAD_IDLE_RESET_MS } from "./protocol";

/**
 * `quote` = bảng giá vừa tính trong mạch này (D137), để lệnh lưu báo giá chạy lại đúng các tham số đó; trống = không có.
 * `flow` = việc làm logo theo mẫu đang nhận từng phần (D164).
 * `people` = những người đã ra lệnh gần đây trong mạch chung của nhóm, `lastRun` = việc tạo ảnh vừa chạy (để không làm trùng), D199.
 * `lostNoted` = giờ gửi (mili giây) của ảnh tải hỏng mà trợ lý ĐÃ báo cho người ra lệnh (D208), để không báo lại ở mỗi lượt sau.
 */
export type ThreadState = RefTable & { messages: ThreadMsg[]; quote?: LastQuote | null; flow?: RefFlow | null; people?: ThreadPerson[]; lastRun?: LastRun | null; lostNoted?: number };
export type Thread = { chatId: string; staffId: string; state: ThreadState; pending: PendingPlan | null };

const emptyState = (): ThreadState => ({ messages: [], refs: {}, seq: {} });

function readState(raw: unknown): ThreadState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyState();
  const o = raw as Partial<ThreadState>;
  const messages = Array.isArray(o.messages)
    ? o.messages
        .filter((m): m is ThreadMsg => !!m && typeof m === "object" && typeof m.c === "string" && (m.r === "u" || m.r === "a" || m.r === "t"))
        .map((m) => (m.r === "u" && typeof m.w === "string" && m.w ? { r: m.r, c: m.c, w: m.w } : { r: m.r, c: m.c }))
    : [];
  const refs = o.refs && typeof o.refs === "object" && !Array.isArray(o.refs) ? o.refs : {};
  const seq = o.seq && typeof o.seq === "object" && !Array.isArray(o.seq) ? o.seq : {};
  const quote = readLastQuote(o.quote);
  const flow = readFlow(o.flow);
  const people = readPeople(o.people);
  const lastRun = readLastRun(o.lastRun);
  const lostNoted = typeof o.lostNoted === "number" && Number.isFinite(o.lostNoted) && o.lostNoted > 0 ? o.lostNoted : null;
  return { messages, refs, seq, ...(quoteAlive(quote) ? { quote } : {}), ...(flow ? { flow } : {}), ...(people.length > 0 ? { people } : {}), ...(lastRun ? { lastRun } : {}), ...(lostNoted ? { lostNoted } : {}) };
}

export async function loadThread(chatId: string, staffId: string, now = Date.now()): Promise<Thread> {
  const row = await db.zaloAssistantThread.findUnique({ where: { chatId_staffId: { chatId, staffId } } });
  if (!row || now - row.updatedAt.getTime() > THREAD_IDLE_RESET_MS) return { chatId, staffId, state: emptyState(), pending: null };
  const pending = row.pending as unknown as PendingPlan | null;
  return { chatId, staffId, state: readState(row.state), pending: pendingAlive(pending, now) ? pending : null };
}

export async function saveThread(thread: Thread): Promise<void> {
  const state: ThreadState = { ...thread.state, messages: trimThread(thread.state.messages) };
  // cột JSON cho phép trống: Prisma bắt ghi rõ Prisma.DbNull chứ không nhận null trần
  const data = { state: state as unknown as Prisma.InputJsonValue, pending: thread.pending ? (thread.pending as unknown as Prisma.InputJsonValue) : Prisma.DbNull };
  await db.zaloAssistantThread.upsert({
    where: { chatId_staffId: { chatId: thread.chatId, staffId: thread.staffId } },
    create: { chatId: thread.chatId, staffId: thread.staffId, ...data },
    update: data,
  });
}

/**
 * Lệnh /reset của nhân viên (chỉ gõ được ở chat riêng với bot): quên mạch trò chuyện với trợ lý trong cuộc chat đó, và mọi
 * mạch của chính người này ở các nhóm (`staffId` = ZaloContact.id của họ), vì trong nhóm không gõ lệnh được.
 */
export async function resetThreads(chatId: string, staffId?: string): Promise<void> {
  await db.zaloAssistantThread.deleteMany({ where: staffId ? { OR: [{ chatId }, { staffId }] } : { chatId } });
}
