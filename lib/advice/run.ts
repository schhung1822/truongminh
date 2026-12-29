import "server-only";
import { getChatProvider, text } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { cellLabels } from "@/lib/imaging/cell-labels";
import { ensureStoredImageUrl } from "@/lib/jobs/extra-refs";
import { ensureLogoUrl } from "@/lib/jobs/references";
import type { LayoutSnapshot } from "@/lib/jobs/snapshot";
import { articleWhere } from "@/lib/knowledge/query";
import { ADVICE_CATEGORY, isVisibleTo, type AiRole } from "@/lib/knowledge/roles";
import { finishKindOf, type FinishKind } from "@/lib/prompts/finish";
import { getSettings } from "@/lib/settings";
import { buildAdvicePrompt, fitNotes, parseAdvice, pickShown, type AdviceMaterial, type AdviceNote, type AdviceWhat } from "./result-advice";

/**
 * Lời nhắc kỹ thuật kèm ảnh kết quả (docs/DECISIONS.md D229), phần chạm CSDL và AI. Một lượt chat có ảnh cho mỗi lần giao kết quả, chỉ
 * khi kho kiến thức có bài lưu ý dùng được ở cuộc chat đó. Không bao giờ ném lỗi: việc giao ảnh không được hỏng vì lời nhắc.
 */

const ASK_TIMEOUT_MS = 60_000;
/** Số ảnh kết quả cho AI xem. Catalog vẽ cùng một logo ở mọi trang nên hai trang là đủ; ảnh cách điệu mỗi ô một kiểu nên cho xem nhiều hơn. */
const MAX_SHOWN: Record<AdviceWhat, number> = { catalog: 2, stylize: 5, design: 3, refLogo: 3, onProduct: 3 };

/**
 * Vai đọc kho kiến thức của lời nhắc: cuộc chat có thể có khách đọc thì chỉ dùng bài CÔNG KHAI mà vai "soạn nháp trả lời khách" được
 * đọc; chat riêng với nhân viên và nhóm nội bộ thì dùng cả bài NỘI BỘ của vai "trợ lý cho sale". Cùng quy tắc với lệnh hỏi kiến thức.
 */
const roleFor = (guarded: boolean): AiRole => (guarded ? "DRAFT_REPLY" : "SALE_ASSISTANT");

/** Các bài lưu ý kỹ thuật đang dùng mà cuộc chat này được nghe, bài ưu tiên cao đứng trước. */
export async function loadAdviceNotes(guarded: boolean, now = new Date()): Promise<AdviceNote[]> {
  const role = roleFor(guarded);
  const rows = await db.knowledgeArticle.findMany({
    where: { ...articleWhere(role, now), category: ADVICE_CATEGORY },
    orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
    select: { title: true, body: true, visibility: true, roles: { select: { role: true } } },
  });
  // lớp kiểm tra thứ hai như getKnowledgeForAI: câu truy vấn có sai thì bài không hợp mức hay vai vẫn bị loại
  return fitNotes(rows.filter((a) => isVisibleTo(role, { visibility: a.visibility, roles: a.roles.map((r) => r.role) })));
}

export type ResultImage = { finalPath: string | null; layoutSnapshot: unknown };

/**
 * Chất liệu có trong các ảnh kết quả, theo thứ tự xuất hiện, mỗi chất liệu một dòng. Ảnh catalog có số mẫu in trên ô (biến thể a, b, c
 * dùng chung một số); ảnh khác không đánh số chất liệu. Trả thêm kiểu hàng của từng ảnh để chọn ảnh cho AI xem.
 */
export async function materialsOf(images: readonly ResultImage[], numbered: boolean): Promise<{ materials: AdviceMaterial[]; pages: { kinds: FinishKind[] }[] }> {
  const cellsOf = (img: ResultImage) => {
    const snap = img.layoutSnapshot as LayoutSnapshot | null;
    const cells = Array.isArray(snap?.cells) ? snap.cells : [];
    const labels = cellLabels(cells, snap?.firstNumber);
    return cells.map((c, i) => ({ materialId: c.materialId, label: numbered && snap?.firstNumber ? String(labels[i].number) : "" }));
  };
  const perImage = images.map(cellsOf);
  const ids = [...new Set(perImage.flat().map((c) => c.materialId).filter(Boolean))];
  if (ids.length === 0) return { materials: [], pages: images.map(() => ({ kinds: [] })) };
  const rows = await db.material.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, technique: true, printTech: true, frontColorName: true, backColorName: true } });
  const byId = new Map(rows.map((m) => [m.id, m]));

  const materials: AdviceMaterial[] = [];
  const seen = new Set<string>();
  for (const c of perImage.flat()) {
    const m = byId.get(c.materialId);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    materials.push({ label: c.label, code: m.code, name: m.name, kind: finishKindOf(m), front: m.frontColorName, back: m.backColorName });
  }
  const pages = perImage.map((cells) => ({ kinds: cells.map((c) => byId.get(c.materialId)).filter((m) => !!m).map((m) => finishKindOf(m)) }));
  return { materials, pages };
}

export type ResultAdvice = { text: string; promptTokens: number; completionTokens: number };

/**
 * Hỏi AI xem có điều gì cần nhắc người chọn mẫu không. null = không nhắc (kho chưa có bài lưu ý, ảnh không có chất liệu, AI thấy không
 * dính lưu ý nào, hoặc lượt hỏi lỗi).
 */
export async function adviseOnResult(input: {
  what: AdviceWhat;
  /** logo của phiên, để AI xem bản gốc; không còn thì chỉ xem ảnh kết quả */
  logo: { id: string; normalizedPath: string; kieUrl: string | null; kieExpiresAt: Date | null } | null;
  /** các ảnh đã giao, đúng thứ tự gửi */
  images: readonly ResultImage[];
  /** true = cuộc chat có thể có khách đọc: chỉ dùng bài công khai */
  guarded: boolean;
  model: string;
  sizeText?: string | null;
  said?: readonly { text: string; sameLogo: boolean }[];
}): Promise<ResultAdvice | null> {
  try {
    const usable = input.images.filter((i) => !!i.finalPath);
    if (usable.length === 0) return null;
    const notes = await loadAdviceNotes(input.guarded);
    if (notes.length === 0) return null;
    const { materials, pages } = await materialsOf(usable, input.what === "catalog");
    if (materials.length === 0) return null;

    const shown = pickShown(pages, input.what, MAX_SHOWN[input.what]).map((i) => usable[i]);
    const [settings, logoUrl, resultUrls] = await Promise.all([
      getSettings(),
      input.logo ? ensureLogoUrl(input.logo).catch(() => null) : null,
      Promise.all(shown.map((img) => ensureStoredImageUrl(img.finalPath!, "Ảnh kết quả").catch(() => null))),
    ]);
    const urls = resultUrls.filter((u): u is string => !!u);
    if (urls.length === 0) return null; // không có ảnh nào để nhìn thì không xét được kiểu khắc, kiểu cắt

    const { system, user } = buildAdvicePrompt({
      workshopName: settings.workshopName,
      what: input.what,
      imageCount: usable.length,
      shownCount: urls.length,
      hasLogo: !!logoUrl,
      materials,
      notes,
      sizeText: input.sizeText,
      said: input.said,
    });
    const ask = () =>
      getChatProvider().complete({
        model: input.model,
        priority: "background",
        messages: [
          { role: "system", content: [text(system)] },
          { role: "user", content: [text(user), ...[logoUrl, ...urls].filter((u): u is string => !!u).map((url) => ({ type: "image_url" as const, image_url: { url } }))] },
        ],
        signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      });
    const first = await ask();
    const advice = parseAdvice(first.text);
    if (!advice) return null;
    // Thử với model thật (2026-12-29): ca dính thật thì lượt nào cũng nhắc, còn ảnh chỉ có viền khắc mảnh thì chừng 1 trên 5 lượt nhắc
    // thừa. Nhắc sai trước mặt khách làm họ ngại cả một nhóm chất liệu, nên lời nhắc chỉ được gửi khi lượt hỏi thứ hai, độc lập, cũng
    // muốn nhắc. Lượt thứ hai chỉ chạy khi lượt đầu muốn nhắc, nên phần lớn các lần giao ảnh vẫn chỉ tốn một lượt hỏi.
    const second = await ask();
    if (!parseAdvice(second.text)) return null;
    return { text: advice, promptTokens: first.promptTokens + second.promptTokens, completionTokens: first.completionTokens + second.completionTokens };
  } catch (e) {
    console.error("Lời nhắc kỹ thuật kèm ảnh kết quả: không hỏi được AI:", e instanceof Error ? e.message : e);
    return null;
  }
}
