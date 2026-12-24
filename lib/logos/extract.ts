import "server-only";
import sharp from "sharp";
import { db } from "@/lib/db";
import { nearestAspect } from "@/lib/image-options";
import { todayKey } from "@/lib/jobs/limits";
import { reserveSubmitSlot, shared } from "@/lib/jobs/throttle";
import { renderExtractLogoPrompt, type ExtractLogoInput } from "@/lib/prompts/extract-logo";
import { getProvider } from "@/lib/providers";
import { ProviderFatalError, ProviderRateLimitError } from "@/lib/providers/types";
import { getSettings } from "@/lib/settings";
import { cropBox, type Region } from "./region";

/**
 * TÁCH MỘT LOGO KHỎI ẢNH CHỤP (docs/DECISIONS.md D202): cắt quanh vùng có logo, nhờ model ảnh vẽ lại riêng cái logo thành tệp hình
 * phẳng trên nền trắng (lib/prompts/extract-logo.ts), trả về ảnh đó để nơi gọi lưu làm logo. Mỗi lần tách là MỘT tác vụ AI, tính một
 * lượt dùng của người chịu trách nhiệm (dòng usage_logs không gắn ảnh nào, vì kết quả là một logo chứ không phải ảnh của một phiên).
 *
 * Chạy ngoài hàng đợi ảnh của các phiên (lib/jobs/process.ts): việc này xảy ra TRƯỚC khi có logo, mà phiên nào cũng phải gắn với
 * một logo. Vẫn đi qua cùng cổng giữ nhịp gửi kie.ai để không vượt giới hạn tốc độ chung. Máy chủ khởi động lại giữa chừng thì lượt
 * tách này mất (không có gì trong CSDL để nhặt lại); nơi gọi báo người ra lệnh khi tách hỏng, còn trường hợp khởi động lại thì họ
 * phải ra lệnh lại.
 */

const POLL_MS = 4_000;
/** Một lần vẽ thường mất 30 đến 60 giây; quá ngần này thì coi là hỏng. */
const TASK_TIMEOUT_MS = 4 * 60_000;
/** Số lần gửi tác vụ cho một logo (lần đầu + thử lại khi nhà cung cấp báo lỗi hoặc ảnh ra trống). */
const ATTEMPTS = 2;
/** Chờ tới lượt gửi tối đa ngần này (hệ thống đang đông, hoặc kie.ai báo 429). */
const GATE_MAX_MS = 3 * 60_000;
/** Cạnh dài tối thiểu của ảnh đưa cho model: vùng cắt nhỏ hơn thì phóng lên, model nhìn rõ nét chữ hơn. */
const MIN_INPUT_EDGE = 768;
const MAX_INPUT_EDGE = 2048;
/** Ảnh kết quả có ít hơn ngần này điểm ảnh khác nền trắng thì coi như model trả về tờ giấy trắng. */
const MIN_INK_SHARE = 0.003;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ExtractLogoError extends Error {
  constructor(
    message: string,
    /** true = lỗi do ảnh chụp (mờ, không thấy logo): người ra lệnh chụp lại là được; false = lỗi hệ thống hay nhà cung cấp */
    public readonly photoFault: boolean,
  ) {
    super(message);
  }
}

/** Cắt ảnh chụp quanh vùng có logo (xoay theo EXIF trước, như ảnh đã đưa cho bước phân tích nhìn) và đưa về cỡ model đọc tốt. */
export async function cropForExtract(photo: Buffer, region: Region | null | undefined): Promise<{ png: Buffer; width: number; height: number }> {
  // điểm ảnh thô, không nén lại: ảnh JPEG không bị nén mất nét thêm một lần trước khi cắt và phóng to
  const upright = await sharp(photo).rotate().raw().toBuffer({ resolveWithObject: true });
  const raw = { raw: { width: upright.info.width, height: upright.info.height, channels: upright.info.channels } };
  const box = cropBox(upright.info.width, upright.info.height, region);
  const cut = box ? sharp(upright.data, raw).extract(box) : sharp(upright.data, raw);
  const side = Math.max(box?.width ?? upright.info.width, box?.height ?? upright.info.height);
  const target = Math.min(MAX_INPUT_EDGE, Math.max(MIN_INPUT_EDGE, side));
  const { data, info } = await cut.resize({ width: target, height: target, fit: "inside", withoutEnlargement: false }).flatten({ background: "#ffffff" }).png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

/** Phần điểm ảnh KHÔNG phải nền trắng của ảnh kết quả (đo trên bản thu nhỏ). */
export async function inkShare(image: Buffer): Promise<number> {
  const { data, info } = await sharp(image).flatten({ background: "#ffffff" }).resize({ width: 256, height: 256, fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let ink = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) ink++;
  }
  return ink / (info.width * info.height);
}

/** Chờ tới lượt gửi theo cổng giữ nhịp chung (chỉ khi dùng kie.ai). */
async function waitForSlot(): Promise<void> {
  if (getProvider().name !== "kie") return;
  const until = Date.now() + GATE_MAX_MS;
  for (;;) {
    const wait = reserveSubmitSlot(shared().throttle);
    if (wait <= 0) return;
    if (Date.now() + wait > until) throw new ExtractLogoError("Hệ thống tạo ảnh đang quá đông.", false);
    await sleep(wait + 200);
  }
}

/**
 * Vẽ lại một logo từ ảnh chụp. Trả về ảnh PNG của riêng logo đó trên nền trắng. Ném ExtractLogoError khi không tách được.
 * `region` = vùng có logo theo phần trăm của ảnh (lib/logos/region.ts); bỏ trống = cả ảnh.
 */
export async function extractLogoFromPhoto(input: ExtractLogoInput & { photo: Buffer; region?: Region | null; userId: string }): Promise<{ png: Buffer; credits: number | null }> {
  let cut: Awaited<ReturnType<typeof cropForExtract>>;
  try {
    cut = await cropForExtract(input.photo, input.region);
  } catch {
    throw new ExtractLogoError("Ảnh chụp không đọc được.", true);
  }
  const provider = getProvider();
  const settings = await getSettings();
  const prompt = renderExtractLogoPrompt(input);
  const aspectRatio = nearestAspect(cut.width, cut.height);
  // ảnh đã cắt chỉ dùng cho lượt này: tải lên kho tạm của nhà cung cấp, không lưu vào kho của hệ thống
  const { url } = await shared().uploadLimit(() => provider.uploadReference({ buffer: cut.png, fileName: "photo-logo.png", contentType: "image/png" }));

  let lastError = "không rõ lý do";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let taskId: string;
    try {
      await waitForSlot();
      ({ taskId } = await provider.createTask({ model: settings.imageModel, prompt, inputUrls: [url], aspectRatio, resolution: "1K" }));
    } catch (e) {
      if (e instanceof ExtractLogoError || e instanceof ProviderFatalError) throw e instanceof ExtractLogoError ? e : new ExtractLogoError(e.message, false);
      lastError = e instanceof Error ? e.message : String(e);
      // bị báo gửi quá nhanh: nghỉ một nhịp rồi thử lại, vẫn tính là một lần thử để không chờ vô hạn
      if (e instanceof ProviderRateLimitError) await sleep(15_000);
      continue;
    }
    // đã gửi được tác vụ là đã tốn tiền của nhà cung cấp: ghi một lượt dùng (mỗi lần gửi một dòng)
    await db.usageLog.create({ data: { userId: input.userId, kind: "DESIGN", day: todayKey() } }).catch(() => {});

    const deadline = Date.now() + TASK_TIMEOUT_MS;
    for (;;) {
      await sleep(provider.name === "mock" ? 500 : POLL_MS);
      let info;
      try {
        info = await provider.getTask(taskId);
      } catch {
        if (Date.now() > deadline) break;
        continue; // lỗi mạng thoáng qua: hỏi lại
      }
      if (info.status === "PROCESSING") {
        if (Date.now() > deadline) {
          lastError = "nhà cung cấp tạo ảnh quá lâu";
          break;
        }
        continue;
      }
      if (info.status === "FAILED") {
        lastError = info.error ?? "nhà cung cấp báo lỗi";
        break;
      }
      const { buffer } = await provider.downloadResult(info.resultUrl ?? "");
      const png = await sharp(buffer).flatten({ background: "#ffffff" }).png().toBuffer();
      if ((await inkShare(png)) < MIN_INK_SHARE) {
        lastError = "ảnh vẽ lại ra trống";
        break;
      }
      return { png, credits: info.credits ?? null };
    }
  }
  throw new ExtractLogoError(`Không vẽ lại được logo từ ảnh chụp (${lastError.slice(0, 200)}).`, /trống/.test(lastError));
}
