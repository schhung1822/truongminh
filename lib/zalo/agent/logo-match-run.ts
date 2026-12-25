import "server-only";
import sharp from "sharp";
import { getChatProvider, type ChatPart } from "@/lib/ai/chat";
import { renderText } from "@/lib/imaging/text";
import { shared } from "@/lib/jobs/throttle";
import { cropForExtract } from "@/lib/logos/extract";
import type { Region } from "@/lib/logos/region";
import { getProvider } from "@/lib/providers";
import { getStorage } from "@/lib/storage";
import { MATCH_COLS, MATCH_LOGOS_MAX, MATCH_PER_SHEET, MATCH_SAMPLES_MAX, matchPrompt, parseMatches, sampleLetter, type MatchLevel } from "./logo-match";

/**
 * Nhờ AI nhìn mẫu trong ảnh vừa gửi cạnh BẢNG các logo đã lưu của khách rồi chỉ ra logo nào cùng thiết kế (D210). Tốn một lượt chat
 * có ảnh, KHÔNG tạo ảnh nào nên không tốn lượt tạo ảnh. Lỗi gì cũng trả null: nơi gọi nói thật là chưa so được, không đoán.
 */

const ASK_TIMEOUT_MS = 90_000;
/** AI trả lời không đọc được thì hỏi lại thêm một lần. */
const ATTEMPTS = 2;
const SAMPLE_SIDE = 1024;
/** Một ô của bảng: khung vuông cạnh CELL, logo nằm gọn bên trong, dải trên cùng ghi số ô. */
const CELL = 340;
const CELL_PAD = 18;
const LABEL_H = 46;

/**
 * Màu nền của ô để nét logo nổi lên: logo có nền trong suốt mà nét trắng thì đặt lên nền trắng là mất hẳn. Đo phần nét gần trắng và
 * gần đen (tính theo độ đục); có cả hai thì dùng xám vừa.
 */
export async function cellBackground(logo: Buffer): Promise<string> {
  const { data, info } = await sharp(logo).ensureAlpha().resize({ width: 96, height: 96, fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  let ink = 0;
  let light = 0;
  let dark = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const a = data[i + 3] / 255;
    if (a < 0.2) continue;
    const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    ink += a;
    if (l > 200) light += a;
    else if (l < 70) dark += a;
  }
  if (ink === 0 || light / ink < 0.1) return "#ffffff";
  return dark / ink < 0.1 ? "#3c3c3c" : "#8a8a8a";
}

async function cell(logo: Buffer, n: number): Promise<Buffer> {
  const background = await cellBackground(logo);
  const side = CELL - 2 * CELL_PAD;
  const [fit, label] = await Promise.all([
    sharp(logo).resize({ width: side, height: side - LABEL_H + CELL_PAD, fit: "inside" }).png().toBuffer({ resolveWithObject: true }),
    renderText({ text: String(n), size: 34, weight: "bold", color: "#ffffff" }),
  ]);
  const tagW = label.width + 24;
  const tag = await sharp({ create: { width: tagW, height: LABEL_H, channels: 3, background: "#c62828" } }).png().toBuffer();
  return sharp({ create: { width: CELL, height: CELL, channels: 3, background } })
    .composite([
      { input: fit.data, left: Math.round((CELL - fit.info.width) / 2), top: LABEL_H + Math.max(0, Math.round((CELL - LABEL_H - CELL_PAD - fit.info.height) / 2)) },
      { input: tag, left: 0, top: 0 },
      { input: label.input, left: 12, top: Math.max(0, Math.round((LABEL_H - label.height) / 2)) },
    ])
    .png()
    .toBuffer();
}

/** Một bảng 3 cột các logo, ô đánh số từ `from`. */
export async function logoSheet(logos: readonly Buffer[], from: number): Promise<Buffer> {
  const gap = 6;
  const cells = await Promise.all(logos.map((b, i) => cell(b, from + i)));
  const cols = Math.min(MATCH_COLS, cells.length);
  const rows = Math.ceil(cells.length / MATCH_COLS);
  return sharp({ create: { width: cols * CELL + (cols + 1) * gap, height: rows * CELL + (rows + 1) * gap, channels: 3, background: "#c62828" } })
    .composite(cells.map((input, i) => ({ input, left: gap + (i % MATCH_COLS) * (CELL + gap), top: gap + Math.floor(i / MATCH_COLS) * (CELL + gap) })))
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Ảnh nằm ở kho riêng tư: đưa bản thu nhỏ lên kho tạm của nhà cung cấp AI, như các chỗ nhờ AI nhìn ảnh khác. */
async function upload(buffer: Buffer, fileName: string): Promise<string> {
  return (await shared().uploadLimit(() => getProvider().uploadReference({ buffer, fileName, contentType: "image/jpeg" }))).url;
}

export type MatchResult = {
  /** theo đúng thứ tự `samples`: các logo khớp, cùng thiết kế đứng trước */
  matches: { logoId: string; level: MatchLevel }[][];
  /** số logo đã đưa lên bảng (logo mất file thì không tính) */
  searched: number;
};

/** `logos` xếp mới nhất trước; `samples` = từng mẫu cần tìm: ảnh trong kho và vùng chứa mẫu (null = cả ảnh). */
export async function matchLogos(input: { samples: { mediaPath: string; region: Region | null }[]; logos: { id: string; path: string }[]; model: string }): Promise<MatchResult | null> {
  try {
    const storage = getStorage();
    const samples = input.samples.slice(0, MATCH_SAMPLES_MAX);
    const files = await Promise.all(
      input.logos.slice(0, MATCH_LOGOS_MAX).map(async (l) => {
        try {
          return { id: l.id, file: await storage.get(l.path) };
        } catch (e) {
          console.error(`Zalo agent: so logo, không đọc được file của logo ${l.id}:`, e instanceof Error ? e.message : e);
          return null;
        }
      }),
    );
    const logos = files.filter((f) => f !== null);
    if (samples.length === 0 || logos.length === 0) return null;

    const sheets: Buffer[] = [];
    for (let i = 0; i < logos.length; i += MATCH_PER_SHEET) sheets.push(await logoSheet(logos.slice(i, i + MATCH_PER_SHEET).map((l) => l.file), i + 1));
    const crops = await Promise.all(
      samples.map(async (s) => {
        const { png } = await cropForExtract(await storage.get(s.mediaPath), s.region);
        return sharp(png).resize({ width: SAMPLE_SIDE, height: SAMPLE_SIDE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      }),
    );
    const [sheetUrls, sampleUrls] = await Promise.all([
      Promise.all(sheets.map((b, i) => upload(b, `bang-logo-${i + 1}.jpg`))),
      Promise.all(crops.map((b, i) => upload(b, `mau-can-tim-${i + 1}.jpg`))),
    ]);

    const { system, user } = matchPrompt({ samples: samples.length, logos: logos.length });
    // nhãn đứng ngay trước từng ảnh, để số ô và chữ cái trong câu trả lời chắc chắn chỉ đúng ảnh
    const parts: ChatPart[] = [
      ...sheetUrls.flatMap((url, i): ChatPart[] => [
        { type: "text", text: `BẢNG logo đã lưu, ô ${i * MATCH_PER_SHEET + 1} đến ${Math.min(logos.length, (i + 1) * MATCH_PER_SHEET)}:` },
        { type: "image_url", image_url: { url } },
      ]),
      ...sampleUrls.flatMap((url, i): ChatPart[] => [
        { type: "text", text: `MẪU ${sampleLetter(i)} cần tìm:` },
        { type: "image_url", image_url: { url } },
      ]),
      { type: "text", text: user },
    ];
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const r = await getChatProvider().complete({
        model: input.model,
        messages: [
          { role: "system", content: [{ type: "text", text: system }] },
          { role: "user", content: parts },
        ],
        signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      });
      const found = parseMatches(r.text, samples.length, logos.length);
      if (found) {
        console.info(`Zalo agent (model ${input.model}): so ${samples.length} mẫu với ${logos.length} logo | ${r.text.replace(/\s+/g, " ").slice(0, 500)} | token ${r.promptTokens} + ${r.completionTokens}`);
        return { matches: found.map((cells) => cells.map((c) => ({ logoId: logos[c.n - 1].id, level: c.level }))), searched: logos.length };
      }
      console.error(`Zalo agent (model ${input.model}, lần ${attempt}/${ATTEMPTS}): không đọc được câu trả lời khi so logo:`, r.text.slice(0, 500));
    }
    return null;
  } catch (e) {
    console.error("Zalo agent: không so được ảnh với logo đã lưu:", e instanceof Error ? e.message : e);
    return null;
  }
}
