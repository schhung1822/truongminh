"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { VISIBLE_BOARD } from "@/lib/pinterest/board-use";
import { fetchPinJpeg } from "@/lib/pinterest/pin-image";
import { fileUrl, getStorage } from "@/lib/storage";
import { draftReply, sendHumanReply, sendImageToContact, sendSessionToContact, type SessionSendMode } from "@/lib/zalo/bot";
import { MAX_UPLOAD_BYTES } from "@/lib/zalo/inbox-view";
import { prepareOutgoingImage } from "@/lib/zalo/outgoing-image";
import { getZaloSettings } from "@/lib/zalo/settings";

type Result = { error?: string; ok?: string };

async function requireInbox() {
  const user = await requireUser();
  const s = await getZaloSettings();
  if (!s.enabled || !s.inbox) throw new Error("Hộp thư Zalo đang tắt.");
  return { user, settings: s };
}

function fail(e: unknown): Result {
  return { error: e instanceof Error ? e.message : "Có lỗi không xác định." };
}

export async function sendReplyAction(contactId: string, text: string): Promise<Result> {
  try {
    const { user } = await requireInbox();
    const r = await sendHumanReply(user, contactId, text);
    return r.ok ? { ok: "Đã gửi." } : { error: r.error };
  } catch (e) {
    return fail(e);
  }
}

export async function draftReplyAction(contactId: string): Promise<Result & { text?: string }> {
  try {
    await requireInbox();
    const r = await draftReply(contactId);
    return r.ok ? { text: r.text } : { error: r.error };
  } catch (e) {
    return fail(e);
  }
}

/** Đánh dấu đã xử lý xong (bỏ cờ "chờ nhân viên"). */
export async function markHandledAction(contactId: string): Promise<Result> {
  try {
    await requireInbox();
    await db.zaloContact.update({ where: { id: contactId }, data: { needsHuman: false, unreadCount: 0 } });
    return { ok: "Đã đánh dấu xử lý xong." };
  } catch (e) {
    return fail(e);
  }
}

/** Chặn hoặc bỏ chặn: người bị chặn vẫn nhắn được nhưng bot không trả lời và tin không vào Hộp thư. */
export async function setBlockedAction(contactId: string, blocked: boolean): Promise<Result> {
  try {
    await requireInbox();
    await db.zaloContact.updateMany({
      where: { id: contactId, role: blocked ? "CUSTOMER" : "BLOCKED" },
      data: { role: blocked ? "BLOCKED" : "CUSTOMER", ...(blocked ? { botPaused: true } : {}) },
    });
    return { ok: blocked ? "Đã chặn." : "Đã bỏ chặn." };
  } catch (e) {
    return fail(e);
  }
}

export type SessionChoice = { id: string; title: string; subtitle: string; images: number; thumbId: string | null };

/** Danh sách phiên để chọn gửi cho khách (mới nhất trước, lọc theo tên thương hiệu/khách). */
export async function listSessionsForSendAction(query: string): Promise<{ sessions: SessionChoice[]; error?: string }> {
  try {
    await requireInbox();
    const q = z.string().trim().max(100).parse(query);
    const rows = await db.consultSession.findMany({
      where: q
        ? { OR: [{ logo: { brand: { name: { contains: q } } } }, { logo: { brand: { customer: { name: { contains: q } } } } }] }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        logo: { include: { brand: { include: { customer: true } } } },
        images: { where: { status: "SUCCESS", retries: { none: {} }, finalPath: { not: null } }, orderBy: { createdAt: "asc" }, take: 1, select: { id: true } },
        _count: { select: { images: { where: { status: "SUCCESS", retries: { none: {} } } } } },
      },
    });
    const fmt = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
    return {
      sessions: rows
        .filter((r) => r._count.images > 0)
        .map((r) => ({
          id: r.id,
          title: r.logo.brand.name,
          subtitle: `${r.logo.brand.customer.name} · ${r.type === "DESIGN" ? "Thiết kế" : "Catalog"} · ${fmt.format(r.createdAt)}`,
          images: r._count.images,
          thumbId: r.images[0]?.id ?? null,
        })),
    };
  } catch (e) {
    return { sessions: [], ...fail(e) };
  }
}

export async function sendSessionAction(contactId: string, sessionId: string, mode: SessionSendMode): Promise<Result> {
  try {
    const { user } = await requireInbox();
    if (!["images", "pdf", "zip"].includes(mode)) return { error: "Cách gửi không hợp lệ." };
    const r = await sendSessionToContact(user, contactId, sessionId, mode);
    if (!r.ok) return { error: r.error };
    return { ok: mode === "images" ? `Đã gửi ${r.sent} ảnh.` : "Đã gửi file." };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Gửi ảnh chất liệu, mẫu Pinterest, ảnh từ máy ---------- */

const PICK_PAGE = 48;
const pickQuery = z.object({ q: z.string().trim().max(100), page: z.number().int().min(1).max(200) });

export type MaterialChoice = { id: string; code: string; name: string; url: string };

/** Chất liệu đang bật và có ảnh, để chọn gửi cho khách. */
export async function listMaterialsForSendAction(query: string, pageNumber: number): Promise<{ materials: MaterialChoice[]; more: boolean; error?: string }> {
  try {
    await requireInbox();
    const { q, page } = pickQuery.parse({ q: query, page: pageNumber });
    const rows = await db.material.findMany({
      where: {
        isActive: true,
        referencePath: { not: null },
        ...(q ? { OR: [{ code: { contains: q } }, { name: { contains: q } }, { groupName: { contains: q } }] } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      skip: (page - 1) * PICK_PAGE,
      take: PICK_PAGE + 1,
      select: { id: true, code: true, name: true, referencePath: true },
    });
    return {
      materials: rows.slice(0, PICK_PAGE).map((m) => ({ id: m.id, code: m.code, name: m.name, url: fileUrl(m.referencePath)! })),
      more: rows.length > PICK_PAGE,
    };
  } catch (e) {
    return { materials: [], more: false, ...fail(e) };
  }
}

export type PinChoice = { id: string; title: string; src: string };

/** Mẫu Pinterest của các board không ẩn (mới nhất trước); `boardId` trống là mọi board. */
export async function listPinsForSendAction(
  boardId: string,
  query: string,
  pageNumber: number,
): Promise<{ boards: { id: string; name: string }[]; pins: PinChoice[]; more: boolean; error?: string }> {
  try {
    await requireInbox();
    const { q, page } = pickQuery.parse({ q: query, page: pageNumber });
    const board = z.string().max(191).parse(boardId);
    const [boards, rows] = await Promise.all([
      db.pinterestBoard.findMany({ where: VISIBLE_BOARD, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.pinterestPin.findMany({
        where: {
          board: VISIBLE_BOARD,
          ...(board ? { boardId: board } : {}),
          ...(q ? { OR: [{ title: { contains: q } }, { description: { contains: q } }, { altText: { contains: q } }] } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * PICK_PAGE,
        take: PICK_PAGE + 1,
        select: { id: true, title: true, sourceImageUrl: true, board: { select: { name: true } } },
      }),
    ]);
    return {
      boards,
      pins: rows.slice(0, PICK_PAGE).map((p) => ({ id: p.id, title: p.title || p.board.name, src: p.sourceImageUrl })),
      more: rows.length > PICK_PAGE,
    };
  } catch (e) {
    return { boards: [], pins: [], more: false, ...fail(e) };
  }
}

/**
 * Gửi một ảnh đính kèm vào hội thoại. Mỗi lần một ảnh: khung chat gửi lần lượt nên biết ảnh nào đã đi, ảnh nào chưa, và
 * không lần nào vượt giới hạn dữ liệu gửi lên. Form: source = material | pin | upload, kèm id hoặc file.
 */
export async function sendImageAction(contactId: string, form: FormData): Promise<Result> {
  try {
    const { user } = await requireInbox();
    const source = String(form.get("source") ?? "");
    const id = String(form.get("id") ?? "");
    let input: Buffer;
    let caption: string | undefined;
    if (source === "material") {
      const m = await db.material.findFirst({ where: { id, isActive: true }, select: { code: true, name: true, referencePath: true } });
      if (!m?.referencePath) return { error: "Chất liệu này đã tắt hoặc chưa có ảnh." };
      input = await getStorage().get(m.referencePath);
      // khách chọn theo mã nên ảnh chất liệu luôn kèm mã
      caption = m.name === m.code ? m.code : `${m.code} · ${m.name}`;
    } else if (source === "pin") {
      const pin = await db.pinterestPin.findFirst({ where: { id, board: VISIBLE_BOARD }, select: { sourceImageUrl: true } });
      if (!pin) return { error: "Mẫu này không còn trong thư viện." };
      input = await fetchPinJpeg(pin.sourceImageUrl);
    } else if (source === "upload") {
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) return { error: "Chưa chọn ảnh." };
      if (file.size > MAX_UPLOAD_BYTES) return { error: "Ảnh quá lớn (tối đa 15MB)." };
      input = Buffer.from(await file.arrayBuffer());
    } else {
      return { error: "Nguồn ảnh không hợp lệ." };
    }
    const r = await sendImageToContact(user, contactId, { ...(await prepareOutgoingImage(input)), caption });
    return r.ok ? { ok: "Đã gửi." } : { error: r.error };
  } catch (e) {
    return fail(e);
  }
}
