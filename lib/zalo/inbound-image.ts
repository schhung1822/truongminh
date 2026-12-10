/**
 * Tải ảnh người ta gửi vào cuộc chat với bot (docs/DECISIONS.md D158).
 *
 * Trước đây chỉ nhận ảnh khi máy chủ Zalo báo đúng loại png/webp/jpeg và nặng dưới 10MB; hỏng thì bỏ qua không nói gì, rồi
 * lệnh "làm catalog cho logo này" lặng lẽ dùng tấm ảnh CŨ trong cuộc chat. Đã xảy ra ngày 10/12/2026 với ảnh gửi dạng HD:
 * gửi logo đỏ, bot làm cả catalog bằng logo của hôm trước. Nên giờ:
 * - nhận ra loại ảnh từ chính các byte đầu file, không tin nhãn máy chủ gửi;
 * - ảnh HD của Zalo có thể là JPEG XL, thư viện xử lý ảnh không đọc được, nhưng Zalo để sẵn bản JPEG ngay cạnh (link
 *   ".../jxl/x.jxl" có bản ".../jpg/x.jpg"): lấy bản đó trước;
 * - ảnh nặng thì thu nhỏ thay vì bỏ;
 * - không lấy được thì trả về LÝ DO, để ghi lại và báo cho người gửi.
 */
import sharp from "sharp";

/** Ảnh nặng hơn ngần này thì bỏ (ảnh HD chụp bằng điện thoại thường 3-15MB). */
export const MAX_INBOUND_BYTES = 30 * 1024 * 1024;
/** Ảnh nặng hơn hoặc cạnh dài hơn ngần này được thu nhỏ, để các bước sau (tạo logo nhận tối đa 15MB) dùng được. */
const KEEP_AS_IS_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 4096;
const TIMEOUT_MS = 30_000;
const ATTEMPTS = 2;

export type ImageKind = "jpg" | "png" | "webp" | "gif" | "jxl" | "heif" | "unknown";

/** Loại ảnh theo các byte đầu file. */
export function sniffImage(b: Uint8Array): ImageKind {
  const at = (i: number) => b[i] ?? -1;
  const ascii = (from: number, s: string) => [...s].every((c, i) => at(from + i) === c.charCodeAt(0));
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "jpg";
  if (at(0) === 0x89 && ascii(1, "PNG")) return "png";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "webp";
  if (ascii(0, "GIF8")) return "gif";
  // JPEG XL: dạng trần bắt đầu bằng FF 0A, dạng đóng hộp bắt đầu bằng hộp "JXL "
  if ((at(0) === 0xff && at(1) === 0x0a) || (at(0) === 0 && at(1) === 0 && at(2) === 0 && at(3) === 0x0c && ascii(4, "JXL "))) return "jxl";
  if (ascii(4, "ftyp")) return "heif"; // HEIC hoặc AVIF
  return "unknown";
}

/** Link bản JPEG Zalo để cạnh bản JPEG XL. Link không phải JPEG XL thì null. */
export function jpegTwinUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/\/jxl\//i.test(u.pathname) && !/\.jxl$/i.test(u.pathname)) return null;
  u.pathname = u.pathname.replace(/\/jxl\//gi, "/jpg/").replace(/\.jxl$/i, ".jpg");
  if (u.searchParams.has("jxlstatus")) u.searchParams.delete("jxlstatus");
  return u.toString();
}

export type InboundImage = { ok: true; data: Buffer; ext: "jpg" | "png" | "webp" } | { ok: false; reason: string };

const megabytes = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace(".", ",")}MB`;

/** Tải một link, thử lại một lần khi lỗi mạng, quá giờ hoặc máy chủ Zalo trục trặc. */
async function download(url: string, fetcher: typeof fetch): Promise<{ data: Buffer; type: string } | { error: string }> {
  let error = "không tải được";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      // nói rõ các loại đọc được, phòng máy chủ ảnh chọn định dạng theo yêu cầu
      const res = await fetcher(url, { headers: { Accept: "image/jpeg,image/png,image/webp,image/gif" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) {
        error = `máy chủ Zalo từ chối cho tải (HTTP ${res.status})`;
        if (res.status < 500) break;
        continue;
      }
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length === 0) {
        error = "file ảnh tải về bị rỗng";
        continue;
      }
      if (data.length > MAX_INBOUND_BYTES) return { error: `ảnh nặng ${megabytes(data.length)}, quá giới hạn ${megabytes(MAX_INBOUND_BYTES)}` };
      return { data, type: res.headers.get("content-type") ?? "" };
    } catch (e) {
      error = e instanceof Error && e.name === "TimeoutError" ? `tải quá ${TIMEOUT_MS / 1000} giây chưa xong` : "lỗi mạng khi tải ảnh";
    }
  }
  return { error };
}

/** Đưa file vừa tải về dạng hệ thống dùng được (JPEG, PNG, WebP, cỡ vừa phải). */
async function usable(data: Buffer, type: string): Promise<InboundImage> {
  const kind = sniffImage(data);
  const said = type ? ` (máy chủ Zalo báo loại "${type.slice(0, 60)}")` : "";
  if (kind === "jxl") return { ok: false, reason: `ảnh dạng JPEG XL (ảnh HD của Zalo), hệ thống chưa đọc được${said}` };
  try {
    const meta = await sharp(data).metadata();
    if (!meta.width || !meta.height) throw new Error("không có kích thước");
    if ((kind === "jpg" || kind === "png" || kind === "webp") && data.length <= KEEP_AS_IS_BYTES && Math.max(meta.width, meta.height) <= MAX_EDGE) {
      return { ok: true, data, ext: kind };
    }
    // quá nặng, quá to hoặc dạng khác (GIF, AVIF): thu về cỡ vừa; ảnh có nền trong suốt thì giữ PNG để logo không bị đổ nền
    const small = sharp(data).rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true });
    return meta.hasAlpha ? { ok: true, data: await small.png().toBuffer(), ext: "png" } : { ok: true, data: await small.jpeg({ quality: 92 }).toBuffer(), ext: "jpg" };
  } catch {
    return { ok: false, reason: `không đọc được file ảnh${kind === "unknown" ? "" : ` dạng ${kind.toUpperCase()}`}${said}` };
  }
}

/** Tải ảnh từ link Zalo gửi kèm tin. `fetcher` để kiểm thử thay mạng thật. */
export async function fetchInboundImage(url: string, fetcher: typeof fetch = fetch): Promise<InboundImage> {
  if (!/^https:\/\//i.test(url)) return { ok: false, reason: "link ảnh Zalo gửi không hợp lệ" };
  const twin = jpegTwinUrl(url);
  const reasons: string[] = [];
  for (const candidate of twin ? [twin, url] : [url]) {
    const got = await download(candidate, fetcher);
    const result: InboundImage = "error" in got ? { ok: false, reason: got.error } : await usable(got.data, got.type);
    if (result.ok) return result;
    reasons.push(candidate === url ? result.reason : `bản JPG: ${result.reason}`);
  }
  return { ok: false, reason: reasons.join("; ") };
}
