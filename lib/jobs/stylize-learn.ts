import "server-only";
import { Prisma, type PinterestPin } from "@/generated/prisma/client";
import { ChatError, chatErrorNotice, getChatProvider, text } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { buildLearnStyleMessages, readLearnedStyle } from "@/lib/design/stylize-learn";
import { VISIBLE_BOARD } from "@/lib/pinterest/board-use";
import { getSettings } from "@/lib/settings";
import { getZaloSettings } from "@/lib/zalo/settings";
import { ensurePinterestPinUrl } from "./pinterest-reference";

/**
 * Học gu cách điệu từ một bảng Pinterest (docs/DECISIONS.md D162): AI xem từng ảnh chưa xem, rút công thức thiết kế, ghi vào
 * bảng stylize_styles. Mỗi lần gọi chỉ xem vài ảnh để request xong sớm; trang quản trị gọi lặp lại và hiện tiến độ.
 */

/** Số ảnh xem cùng lúc trong một lần gọi. */
const BATCH = 3;
const TIMEOUT_MS = 50_000;

export type LearnResult = {
  error?: string;
  /** số gu mới */
  learned: number;
  /** ảnh không phải mẫu mác, hoặc trùng ảnh đã xem */
  skipped: number;
  /** ảnh chưa xem được lượt này (tải hỏng, AI trả lời không đọc được); gửi lại ở `avoid` để không thử lại ngay */
  failedIds: string[];
  /** số ảnh còn chưa xem trong bảng, không tính các ảnh trong `avoid` và `failedIds` */
  remaining: number;
};

const unseen = (boardId: string, avoid: string[]): Prisma.PinterestPinWhereInput => ({ boardId, stylizeStyle: { is: null }, id: { notIn: avoid } });

export async function learnStylesFromBoard(boardId: string, avoid: string[] = []): Promise<LearnResult> {
  const none: LearnResult = { learned: 0, skipped: 0, failedIds: [], remaining: 0 };
  const board = await db.pinterestBoard.findFirst({ where: { id: boardId, ...VISIBLE_BOARD }, select: { id: true, name: true } });
  if (!board) return { ...none, error: "Không tìm thấy bảng Pinterest này." };

  const pins = await db.pinterestPin.findMany({ where: unseen(board.id, avoid), orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: BATCH });
  if (pins.length === 0) return none;

  let learned = 0;
  let skipped = 0;

  // ảnh đã xem rồi (pin được đồng bộ lại thành dòng mới, hoặc một ảnh lưu hai lần): không hỏi AI nữa
  const fresh: PinterestPin[] = [];
  const urls = new Set<string>();
  for (const pin of pins) {
    const old = await db.stylizeStyle.findFirst({ where: { imageUrl: pin.sourceImageUrl }, select: { id: true, pinId: true } });
    if (old && !old.pinId) {
      await db.stylizeStyle.update({ where: { id: old.id }, data: { pinId: pin.id } });
      skipped++;
    } else if (old) {
      await save(pin, board.name, { usable: false, reason: "Trùng với một ảnh đã xem." });
      skipped++;
    } else if (!urls.has(pin.sourceImageUrl)) {
      urls.add(pin.sourceImageUrl);
      fresh.push(pin);
    }
  }

  const [settings, zalo] = await Promise.all([getSettings(), getZaloSettings()]);
  const { system, user } = buildLearnStyleMessages(settings.workshopName);
  const outcomes = await Promise.allSettled(
    fresh.map(async (pin) => {
      const url = await ensurePinterestPinUrl(pin);
      const reply = await getChatProvider().complete({
        model: zalo.chatModel,
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), { type: "image_url", image_url: { url } }] },
        ],
        signal: AbortSignal.timeout(TIMEOUT_MS),
        priority: "background", // học gu từ ảnh mẫu không có ai đứng chờ: nhường chỗ cho lệnh của nhân viên (D167)
      });
      const style = readLearnedStyle(reply.text);
      if (!style) throw new Error(`không đọc được câu trả lời: ${reply.text.slice(0, 1000)}`);
      await save(pin, board.name, style);
      return style.usable;
    }),
  );

  const failedIds: string[] = [];
  let aiError: ChatError | null = null;
  outcomes.forEach((o, i) => {
    if (o.status === "fulfilled") {
      if (o.value) learned++;
      else skipped++;
      return;
    }
    failedIds.push(fresh[i].id);
    if (o.reason instanceof ChatError) aiError = o.reason;
    console.error(`Học gu cách điệu (pin ${fresh[i].id}, model ${zalo.chatModel}):`, o.reason);
  });

  const remaining = await db.pinterestPin.count({ where: unseen(board.id, [...avoid, ...failedIds]) });
  // AI hỏng cả lượt (hết token, sai khóa, quá tải) thì dừng và nói rõ, đừng chạy tiếp qua cả bảng
  const stop = aiError && learned + skipped === 0 ? chatErrorNotice(aiError) : undefined;
  return { ...(stop ? { error: stop } : {}), learned, skipped, failedIds, remaining };
}

async function save(pin: PinterestPin, boardName: string, style: NonNullable<ReturnType<typeof readLearnedStyle>>): Promise<void> {
  const base = { pinId: pin.id, imageUrl: pin.sourceImageUrl, boardName: boardName.slice(0, 200) };
  try {
    await db.stylizeStyle.create({
      data: style.usable
        ? { ...base, name: style.name, description: style.description, recipe: style.recipe, forCut: style.forCut, fine: style.fine }
        : { ...base, usable: false, isActive: false, name: "", description: style.reason, recipe: "" },
    });
  } catch (e) {
    // hai người bấm học cùng lúc: pin này đã có dòng rồi
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
}
