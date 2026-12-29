import "server-only";
import sharp from "sharp";
import { SAMPLE_SHEET_CM, sizeFrom, type LogoSize, type SizeSkipped, type SizeWish } from "@/lib/design/logo-size";
import { db } from "@/lib/db";
import { aspectSize, type Resolution } from "@/lib/image-options";
import type { LogoMasks } from "@/lib/imaging/logo-masks";
import { FLAT_SHEET_VERSION, readSheet, type Rgb } from "@/lib/imaging/sample-sheet";
import { sheetFit } from "@/lib/imaging/sheet-cut";
import { composeGuide } from "@/lib/imaging/sized-guide";
import { composeSizedSheet, loadLogoMasks, type SizedCell } from "@/lib/imaging/sized-sheet";
import { finishKindOf } from "@/lib/prompts/finish";
import { sizedCatalogPrompt, type SizedPromptCell } from "@/lib/prompts/sized";
import { getStorage } from "@/lib/storage";
import { flatSheetKey } from "@/lib/storage/keys";
import { StorageNotFoundError } from "@/lib/storage/types";
import { mapLimit } from "./async";
import { MissingReferenceFileError, missingReferenceMessage, NoReferenceError } from "./references";
import type { LayoutSnapshot } from "./snapshot";
import { once } from "./throttle";

/**
 * Ảnh catalog ĐÚNG CỠ THẬT (docs/DECISIONS.md D225, D227): người ra lệnh nói logo rộng bao nhiêu cm thì máy chủ ghép từ chính ảnh chụp
 * tấm decal mẫu một bản mà mỗi ô là đúng mẩu decal cỡ đó.
 *
 * Từ D227 bản ghép chỉ là ẢNH DẪN BỐ CỤC: nó được gửi cho AI cùng logo và ảnh chất liệu, AI vẽ lại thành ảnh chụp thật (sizedGuide).
 * Trước đó (D225, D226) bản ghép được gửi thẳng cho khách, không gọi AI, không tốn lượt; chủ dự án chê mờ và phẳng. Các dòng ảnh cũ
 * kiểu đó mang model SIZED_MODEL và vẫn hoàn thiện lại được bằng composeSizedImage.
 */

/** Bản ghép gửi thẳng (ảnh cũ trước D227) luôn 2K: ảnh chụp tấm mẫu không đủ nét cho cỡ lớn hơn. */
export const SIZED_RESOLUTION: Resolution = "2K";

/** Ghi tạm ở cột promptUsed lúc tạo dòng ảnh: lời dặn thật cần các màu đo trên mẩu cắt nên chỉ dựng được lúc gửi (sizedGuide). */
export const SIZED_PROMPT_PENDING = "Lời dặn của ảnh đúng cỡ được dựng lúc gửi cho AI (cần đo màu trên mẩu cắt đúng cỡ của từng tấm decal).";

const LOST_LOGO = "Không tách được hình logo khỏi nền nên không ghép đúng cỡ được. Hãy tạo lượt mới không kèm cỡ logo.";

/** Hình của vài logo vừa tách: một lượt catalog có cả chục ảnh cùng logo, tách mất khoảng 1 giây nên chỉ làm một lần. */
const RECENT_LOGOS = 2;
const recent = new Map<string, Promise<LogoMasks | null>>();

/** Tệp logo không bao giờ bị ghi đè (đổi logo là đổi khóa) nên giữ theo khóa là đủ. */
function masksOf(logo: { normalizedPath: string }, isBadge: boolean): Promise<LogoMasks | null> {
  const key = `${logo.normalizedPath}|${isBadge}`;
  const known = recent.get(key);
  if (known) return known;
  const p = getStorage()
    .get(logo.normalizedPath)
    .then((file) => loadLogoMasks(file, isBadge));
  recent.set(key, p);
  p.catch(() => recent.delete(key));
  for (const old of recent.keys()) if (recent.size > RECENT_LOGOS) recent.delete(old);
  return p;
}

/** Nói cỡ như vậy thì logo này làm được đúng cỡ không, và cỡ đủ hai cạnh là bao nhiêu. */
export async function planLogoSize(logo: { normalizedPath: string }, isBadge: boolean, wish: SizeWish): Promise<{ size: LogoSize } | { skipped: SizeSkipped }> {
  const masks = await masksOf(logo, isBadge);
  if (!masks) return { skipped: { why: "photo" } };
  const size = sizeFrom(wish, masks.width / masks.height);
  return sheetFit(size, SAMPLE_SHEET_CM) ? { size } : { skipped: { why: "too_big", size } };
}

async function decode(file: Buffer): Promise<Rgb> {
  const { data, info } = await sharp(file).rotate().removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * Tấm mẫu mặt trước đã nắn phẳng: tìm mép tấm trong ảnh chụp mất khoảng 0,3 giây nên làm một lần rồi lưu cạnh ảnh gốc. Tấm không dò được
 * mép (vài tấm gương, tấm trắng) thì không lưu, vì cách dựng còn tùy chất liệu đang được phân loại là trơn hay có họa tiết.
 */
async function frontSheet(photoKey: string, plain: boolean): Promise<Rgb> {
  const storage = getStorage();
  const key = flatSheetKey(photoKey, FLAT_SHEET_VERSION);
  return once(`flat:${key}:${plain}`, async () => {
    try {
      return await decode(await storage.get(key));
    } catch (e) {
      if (!(e instanceof StorageNotFoundError)) throw e;
    }
    const { sheet, exact } = readSheet(await decode(await storage.get(photoKey)), "front", plain);
    if (!exact) return sheet;
    const { data, width, height } = sheet;
    const file = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 3 } }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
    // không lưu được thì vẫn có ảnh, lần sau nắn lại
    await storage.put(key, file, { contentType: "image/jpeg" }).catch((e) => console.error(`Lưu tấm mẫu đã nắn ${key} lỗi:`, e));
    return sheet;
  });
}

type SheetPair = { front: Rgb; back: Rgb | null };
type SizedImage = { layoutSnapshot: unknown; aspectRatio: string; session: { logo: { normalizedPath: string; isBadge: boolean } } };

/** Mọi thứ cần để ghép một dòng generated_images có ghi cỡ logo. Chất liệu mất ảnh thì ném lỗi nêu đủ mã, như ảnh do AI vẽ. */
async function loadSized(img: SizedImage) {
  const snap = img.layoutSnapshot as LayoutSnapshot;
  const { logo } = img.session;
  const masks = await masksOf(logo, logo.isBadge);
  if (!masks || !snap.logoSize) throw new NoReferenceError("logo", LOST_LOGO);

  const ids = [...new Set(snap.cells.map((c) => c.materialId))];
  const rows = await db.material.findMany({ where: { id: { in: ids } } });
  const codeOf = new Map(snap.cells.map((c) => [c.materialId, c.code]));
  const sheets = new Map<string, SheetPair>();
  const lost: string[] = [];
  await mapLimit(ids, 4, async (id) => {
    const m = rows.find((r) => r.id === id);
    const code = m?.code ?? codeOf.get(id) ?? "";
    if (!m?.layer1Path) throw new NoReferenceError(code);
    try {
      const front = await frontSheet(m.layer1Path, m.surfacePattern === "tron");
      const back = finishKindOf(m) === "ENGRAVE" && m.layer2Path ? readSheet(await decode(await getStorage().get(m.layer2Path)), "back").sheet : null;
      sheets.set(id, { front, back });
    } catch (e) {
      if (!(e instanceof StorageNotFoundError)) throw e;
      lost.push(code);
    }
  });
  if (lost.length > 0) throw lost.length === 1 ? new MissingReferenceFileError(lost[0]) : new NoReferenceError(lost[0], missingReferenceMessage(lost));

  const materials = snap.cells.map((c) => rows.find((r) => r.id === c.materialId)!);
  const cells = snap.cells.map((c, i): SizedCell => {
    const m = materials[i];
    return { kind: finishKindOf(m), style: m.surfacePattern === "chuyen-mau" ? "transition" : "typical", ...sheets.get(c.materialId)!, variant: c.variant };
  });
  // tỉ lệ luôn lấy theo hình logo hiện tại, để logo không bao giờ bị kéo méo
  const size = sizeFrom({ w: snap.logoSize.w }, masks.width / masks.height);
  return { masks, size, cells, materials, cols: snap.cols, rows: snap.rows, round: snap.cutRound ?? 0 };
}

/** Bản ghép gửi thẳng cho khách của một ảnh cũ (model SIZED_MODEL, trước D227): dùng khi ảnh đó đang ghép dở. */
export async function composeSizedImage(img: SizedImage): Promise<Buffer> {
  const { masks, size, cells, cols, rows, round } = await loadSized(img);
  return composeSizedSheet({ masks, size, cells, cols, rows, round, ...aspectSize(img.aspectRatio, SIZED_RESOLUTION) });
}

/**
 * Ảnh dẫn bố cục và lời dặn của một ảnh đúng cỡ do AI vẽ (D227): ảnh dẫn là ảnh tham chiếu số 2, ngay sau logo. Mỗi lần gửi dựng lại
 * từ đầu (vài giây), không lưu vào kho: cùng dữ liệu thì ra cùng một ảnh.
 */
export async function sizedGuide(img: SizedImage): Promise<{ guide: Buffer; prompt: string }> {
  const { masks, size, cells, materials, cols, rows, round } = await loadSized(img);
  const guide = await composeGuide({ masks, size, aspectRatio: img.aspectRatio, cols, rows, cells, round });
  const promptCells = cells.map((c, i): SizedPromptCell => {
    const m = materials[i];
    return {
      kind: c.kind,
      plain: m.surfacePattern === "tron",
      zones: guide.zones[i],
      variant: c.variant,
      frontColorName: m.frontColorName,
      frontColorFamily: m.frontColorFamily,
      backColorName: m.backColorName,
      backColorFamily: m.backColorFamily,
      surfaceFinish: m.surfaceFinish,
    };
  });
  return { guide: guide.image, prompt: sizedCatalogPrompt(promptCells, { cols, rows }, size, { turned: guide.cuts[0]?.turned }) };
}
