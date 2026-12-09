import "server-only";
import { chatErrorNotice, getChatProvider } from "@/lib/ai/chat";
import { db } from "@/lib/db";
import { buildIdeasPrompt, fillIdeas, readIdeas } from "@/lib/design/ideas";
import { getKnowledgeForAI } from "@/lib/knowledge";
import { getZaloSettings } from "@/lib/zalo/settings";

/**
 * Nhờ AI đề xuất sản phẩm hợp với từng chất liệu (docs/DECISIONS.md D153). Dùng khi người ra lệnh xin "vài ý tưởng sản phẩm"
 * mà không nêu sản phẩm cụ thể: mỗi chất liệu một lượt hỏi AI (chất liệu khác nhau thì món hợp cũng khác nhau), kết quả là
 * danh sách tên sản phẩm để mỗi món làm một ảnh thiết kế.
 *
 * Dùng kiến thức CÔNG KHAI của xưởng (vai CARE_PLANNER): tên sản phẩm sẽ hiện trong tin bot gửi vào nhóm có khách.
 */

export type IdeasResult = { ok: true; ideas: Record<string, string[]>; materials: { id: string; code: string; name: string; products: string[] }[] } | { ok: false; error: string };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function suggestProducts(input: { materialIds: string[]; count: number; request?: string | null; brandName?: string | null }): Promise<IdeasResult> {
  const ids = [...new Set(input.materialIds)];
  const rows = await db.material.findMany({
    where: { id: { in: ids } },
    select: { id: true, code: true, name: true, groupName: true, printTech: true, descHuman: true, thicknessMm: true, surfacePattern: true, surfaceFinish: true },
  });
  const byId = new Map(rows.map((m) => [m.id, m]));
  const materials = ids.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
  if (materials.length !== ids.length) return { ok: false, error: "Có chất liệu không còn trong hệ thống." };

  const [settings, knowledge] = await Promise.all([getZaloSettings(), getKnowledgeForAI({ role: "CARE_PLANNER", question: `sản phẩm làm từ ${materials.map((m) => m.groupName).join(", ")}` })]);
  const chat = getChatProvider();
  const ideas: Record<string, string[]> = {};
  const out: { id: string; code: string; name: string; products: string[] }[] = [];

  for (const m of materials) {
    const { system, user } = buildIdeasPrompt({
      workshopName: knowledge.workshopName,
      material: { code: m.code, name: m.name, groupName: m.groupName, printTech: m.printTech, description: m.descHuman, thicknessMm: m.thicknessMm, pattern: m.surfacePattern, finish: m.surfaceFinish },
      count: input.count,
      request: input.request,
      brandName: input.brandName,
      knowledge: knowledge.text,
    });
    const ask = async () =>
      readIdeas(
        (
          await chat.complete({
            model: settings.chatModel,
            messages: [
              { role: "system", content: [{ type: "text", text: system }] },
              { role: "user", content: [{ type: "text", text: user }] },
            ],
            signal: AbortSignal.timeout(45_000),
          })
        ).text,
        input.count,
      );
    let products: string[] | null;
    try {
      products = (await ask()) ?? (await ask()); // không đọc được thì hỏi lại một lần (D121)
    } catch (e) {
      console.error("Ý tưởng sản phẩm: không gọi được AI:", errText(e));
      return { ok: false, error: chatErrorNotice(e) };
    }
    if (!products) return { ok: false, error: `AI chưa đề xuất được sản phẩm cho chất liệu ${m.code}.` };
    // AI đưa ít món hơn số cần: lặp vòng cho đủ số ảnh (cùng món nhưng khác kiểu thiết kế)
    ideas[m.id] = fillIdeas(products, input.count);
    out.push({ id: m.id, code: m.code, name: m.name, products });
  }
  return { ok: true, ideas, materials: out };
}
