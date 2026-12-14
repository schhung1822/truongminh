import "server-only";
import { db } from "@/lib/db";
import { missingSeedStyles, SEED_BOARD, SEED_PREFIX, SEED_STYLES, seedKey } from "@/lib/design/stylize-seed";
import { once } from "./throttle";

/**
 * Bổ sung gu cách điệu dựng sẵn vào bảng stylize_styles (docs/DECISIONS.md D178). Chỉ thêm gu CHƯA có dòng: gu đã có, đã tắt hay
 * đã bị bỏ đều không bị đụng tới (bỏ rồi thì không tự thêm lại). Hai người bấm cùng lúc dùng chung một lượt chạy.
 */
export type SeedResult = { added: number; total: number };

export function addSeedStyles(): Promise<SeedResult> {
  return once("stylize-seed", async () => {
    const have = await db.stylizeStyle.findMany({ where: { imageUrl: { startsWith: SEED_PREFIX } }, select: { imageUrl: true } });
    const toAdd = missingSeedStyles(have.map((r) => r.imageUrl));
    if (toAdd.length > 0) {
      await db.stylizeStyle.createMany({
        data: toAdd.map((s) => ({
          pinId: null,
          imageUrl: seedKey(s.id),
          boardName: SEED_BOARD,
          usable: true,
          name: s.name,
          description: s.description,
          recipe: s.recipe,
          forCut: s.forCut,
          fine: s.fine,
          isActive: true,
        })),
      });
    }
    return { added: toAdd.length, total: SEED_STYLES.length };
  });
}

/** Số gu dựng sẵn chưa được thêm vào bảng (để trang quản trị biết có nên hiện nút). */
export async function countMissingSeedStyles(): Promise<number> {
  const have = await db.stylizeStyle.findMany({ where: { imageUrl: { startsWith: SEED_PREFIX } }, select: { imageUrl: true } });
  return missingSeedStyles(have.map((r) => r.imageUrl)).length;
}
