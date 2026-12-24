import { AsyncLocalStorage } from "node:async_hooks";
import sharp from "sharp";
import type { API, AttachmentSource, MessageContent, SendMessageQuote, TMessage } from "zca-js";
import { ThreadType } from "zca-js";
import type { ChatClient, SendOptions, SentMessage } from "../chat-client";
import { MAX_CAPTION_CHARS, MAX_FILE_BYTES, ZaloError } from "../client";
import { parsePersonalChatId, personalMessageId } from "./classify";

/**
 * Gửi tin cho trợ lý Zalo qua một tài khoản Zalo CÁ NHÂN (D165): cùng bốn việc trợ lý vẫn làm với bot (ChatClient), nhưng đi
 * bằng kết nối zca-js của tài khoản. Phần thuần, nhận kết nối và đồng hồ từ ngoài để kiểm thử được; nối với kết nối thật ở client.ts.
 *
 * Khác bot ở ba điểm:
 * - tài khoản cá nhân không có hạn mức tin nhắn tháng, nhưng Zalo để ý tài khoản gửi dồn dập, nên mọi tin ra khỏi MỘT tài khoản
 *   (kể cả tin của các nhóm khác nhau) cách nhau tối thiểu vài giây, có độ lệch ngẫu nhiên;
 * - trong nhóm đông, tin trả lời đầu tiên của một lệnh TRÍCH DẪN đúng tin của người ra lệnh (withReplyTo), để cả nhóm biết
 *   trợ lý đang trả lời ai, câu nào;
 * - tin báo việc xong có thể gắn @tên người giao việc (SendOptions.mention).
 * Trích dẫn hay tag mà Zalo từ chối thì gửi lại thành tin thường: tin tới nơi quan trọng hơn kiểu trình bày.
 */

/** Hai lệnh của kết nối mà trợ lý cần. */
export type PersonalApi = Pick<API, "sendMessage" | "sendTypingEvent">;

export type PersonalClientDeps = {
  /** kết nối đang chạy của tài khoản; null = chưa kết nối */
  getApi: (accountId: string) => PersonalApi | null;
  /** cuộc chat là nhóm hay chat riêng; null = không có hội thoại này */
  chatTypeOf: (chatId: string) => Promise<"GROUP" | "PRIVATE" | null>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
};

/** Hai tin liên tiếp của một tài khoản cách nhau ít nhất ngần này (cộng thêm 0-JITTER ngẫu nhiên). */
export const MIN_GAP_MS = 1200;
export const GAP_JITTER_MS = 900;
const SAFE_PHOTO_BYTES = 9 * 1024 * 1024;
/**
 * Số ảnh tối đa trong MỘT album. Mức thật do máy chủ Zalo quy định (thư viện đọc từ cài đặt của tài khoản, nếu vượt thì từ chối cả lượt);
 * chọn mức nhỏ cho chắc, album dài hơn thì nơi gọi chia thành nhiều album (chunkAlbums).
 */
export const ALBUM_MAX = 10;

/** Chia một dãy ảnh thành các album ≤ ALBUM_MAX ảnh, chia đều để không bỏ lại một album chỉ có 1 ảnh (1 ảnh lẻ thì gửi như ảnh thường). */
export function chunkAlbums<T>(items: T[], max = ALBUM_MAX): T[][] {
  if (items.length === 0) return [];
  const parts = Math.ceil(items.length / max);
  const base = Math.floor(items.length / parts);
  const extra = items.length % parts;
  const out: T[][] = [];
  let at = 0;
  for (let i = 0; i < parts; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(items.slice(at, at + size));
    at += size;
  }
  return out;
}

/** Mốc được phép gửi tin kế tiếp của từng tài khoản, giữ chung cho mọi bộ gửi để các cuộc chat không chen nhau. */
const g = globalThis as unknown as { __zaloPersonalNextSend?: Map<string, number>; __zaloPersonalReply?: AsyncLocalStorage<{ quote: SendMessageQuote; used: boolean }> };
const nextSend = () => (g.__zaloPersonalNextSend ??= new Map());
// trên globalThis để không bị tạo hai bản khi Next nạp lại module lúc phát triển
const replyStore = () => (g.__zaloPersonalReply ??= new AsyncLocalStorage());

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Tin của người ra lệnh, đổi sang dạng thư viện cần để trích dẫn. */
export function quoteFromMessage(data: TMessage): SendMessageQuote {
  return { content: data.content, msgType: data.msgType, propertyExt: data.propertyExt, uidFrom: data.uidFrom, msgId: data.msgId, cliMsgId: data.cliMsgId, ts: data.ts, ttl: data.ttl };
}

/**
 * Chạy `fn` với "tin cần trả lời": tin trợ lý gửi ĐẦU TIÊN trong lúc `fn` chạy (và cả trong các việc nền `fn` khởi động, nếu `fn`
 * chưa gửi gì) sẽ trích dẫn tin này. Các tin sau không trích dẫn nữa, kẻo cả chuỗi tin nào cũng kéo theo một khung trích dẫn.
 */
export function withReplyTo<T>(quote: SendMessageQuote, fn: () => Promise<T>): Promise<T> {
  return replyStore().run({ quote, used: false }, fn);
}

function takeQuote(): SendMessageQuote | undefined {
  const store = replyStore().getStore();
  if (!store || store.used) return undefined;
  store.used = true;
  return store.quote;
}

/** Tin chữ có gắn tên người nhận: "@Tên nội dung", kèm vị trí đoạn tag để Zalo hiện đúng người. */
export function withMention(text: string, mention: { uid: string; name: string }): { msg: string; mentions: NonNullable<MessageContent["mentions"]> } {
  const name = mention.name.replace(/\s+/g, " ").trim().slice(0, 60) || "bạn";
  const tag = `@${name}`;
  return { msg: `${tag} ${text}`.slice(0, MAX_CAPTION_CHARS), mentions: [{ pos: 0, uid: mention.uid, len: tag.length }] };
}

export class PersonalChatClient implements ChatClient {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(
    private readonly accountId: string,
    private readonly deps: PersonalClientDeps,
  ) {
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
  }

  /** Chờ tới lượt gửi của tài khoản. Giữ chỗ ngay (không có chỗ trống giữa chừng) nên nhiều tin gọi cùng lúc vẫn nối đuôi nhau. */
  private async pace(): Promise<void> {
    const slots = nextSend();
    const now = this.now();
    const at = Math.max(now, slots.get(this.accountId) ?? 0);
    slots.set(this.accountId, at + MIN_GAP_MS + Math.floor(this.random() * GAP_JITTER_MS));
    if (at > now) await this.sleep(at - now);
  }

  /** Cuộc chat đích: phải là của đúng tài khoản này (không để lệnh nhầm gửi tin qua tài khoản khác). */
  private async target(chatId: string): Promise<{ api: PersonalApi; threadId: string; type: ThreadType; group: boolean }> {
    const parsed = parsePersonalChatId(chatId);
    if (!parsed || parsed.accountId !== this.accountId) throw new ZaloError("Cuộc chat này không thuộc tài khoản Zalo cá nhân đang dùng.", 410, false);
    const kind = await this.deps.chatTypeOf(chatId);
    if (!kind) throw new ZaloError("Không tìm thấy hội thoại Zalo này.", 410, false);
    const api = this.deps.getApi(this.accountId);
    // 401 nằm trong nhóm lỗi "dừng hẳn" của các vòng gửi (không thử lại, không gửi tiếp các ảnh sau)
    if (!api) throw new ZaloError("Tài khoản Zalo cá nhân này chưa kết nối. Vào Hệ thống > Kết nối > Zalo để kết nối lại.", 401, false);
    return { api, threadId: parsed.threadId, type: kind === "GROUP" ? ThreadType.Group : ThreadType.User, group: kind === "GROUP" };
  }

  /** Gửi một tin. `fancy` (có trích dẫn / tag) được thử trước; Zalo từ chối thì gửi `plain`. */
  private async send(chatId: string, plain: MessageContent | string, fancy?: MessageContent): Promise<SentMessage | undefined> {
    const { api, threadId, type } = await this.target(chatId);
    await this.pace();
    let res: Awaited<ReturnType<PersonalApi["sendMessage"]>>;
    try {
      res = await api.sendMessage(fancy ?? plain, threadId, type);
    } catch (e) {
      if (!fancy) throw new ZaloError(`Zalo cá nhân không gửi được: ${errText(e)}`, 0, false);
      try {
        res = await api.sendMessage(plain, threadId, type);
      } catch (e2) {
        throw new ZaloError(`Zalo cá nhân không gửi được: ${errText(e2)}`, 0, false);
      }
    }
    const id = res.attachment?.[0]?.msgId ?? res.message?.msgId;
    // album: mỗi ảnh là một tin riêng; trả đủ mã để nơi gọi ghi nhãn từng ảnh (D208)
    const all = (res.attachment ?? []).flatMap((a) => (a?.msgId != null ? [personalMessageId(this.accountId, String(a.msgId))] : []));
    return id != null ? { message_id: personalMessageId(this.accountId, String(id)), ...(all.length > 0 ? { message_ids: all } : {}) } : {};
  }

  async sendMessage(chatId: string, text: string, opts?: SendOptions) {
    const plainText = text.slice(0, MAX_CAPTION_CHARS);
    const quote = takeQuote();
    const mention = opts?.mention ? withMention(plainText, opts.mention) : null;
    // tin chữ thuần thì giữ dạng chuỗi như trước; có trích dẫn hoặc tag thì dùng dạng đầy đủ
    if (!quote && !mention) return this.send(chatId, plainText);
    return this.send(chatId, plainText, { msg: mention?.msg ?? plainText, ...(mention ? { mentions: mention.mentions } : {}), ...(quote ? { quote } : {}) });
  }

  async sendPhoto(input: { chatId: string; image: Buffer; fileName: string; caption?: string }) {
    const plain: MessageContent = {
      msg: (input.caption ?? "").slice(0, MAX_CAPTION_CHARS),
      attachments: await photoSource(input.image, input.fileName),
    };
    const quote = takeQuote();
    return this.send(input.chatId, plain, quote ? { ...plain, quote } : undefined);
  }

  /**
   * Nhiều ảnh trong MỘT tin: Zalo hiện thành album (lưới ảnh) thay vì từng ảnh rời. Một ảnh thì gửi như ảnh thường; quá ALBUM_MAX
   * ảnh thì từ chối (nơi gọi chia bằng chunkAlbums). Không dùng trích dẫn vì sẽ phải gửi lại kiểu thường khi Zalo từ chối, mà album
   * đã đi được một phần thì gửi lại sẽ trùng ảnh. Lỗi ở bước tải ảnh lên (ảnh hỏng, quá lớn, quá số lượng Zalo cho) xảy ra TRƯỚC khi
   * có ảnh nào được gửi; thư viện gửi các ảnh của album cùng lúc nên lỗi mạng đúng lúc đó có thể để lại vài ảnh đã tới nơi.
   */
  async sendPhotos(input: { chatId: string; images: { image: Buffer; fileName: string }[] }) {
    if (input.images.length === 0) return undefined;
    if (input.images.length === 1) return this.sendPhoto({ chatId: input.chatId, image: input.images[0].image, fileName: input.images[0].fileName });
    if (input.images.length > ALBUM_MAX) throw new ZaloError(`Một album chỉ gửi được tối đa ${ALBUM_MAX} ảnh.`, 0, false);
    const attachments = await Promise.all(input.images.map((x) => photoSource(x.image, x.fileName)));
    // msg để trống: Zalo gắn chữ vào TỪNG ảnh của album
    return this.send(input.chatId, { msg: "", attachments });
  }

  async sendFile(input: { chatId: string; data: Buffer; fileName: string; caption?: string }) {
    if (input.data.length > MAX_FILE_BYTES) throw new ZaloError("File quá lớn (trên 50MB) để gửi qua Zalo.", 433, false);
    const plain: MessageContent = {
      msg: (input.caption ?? "").slice(0, MAX_CAPTION_CHARS),
      attachments: { data: input.data, filename: toFileName(input.fileName), metadata: { totalSize: input.data.length } },
    };
    const quote = takeQuote();
    return this.send(input.chatId, plain, quote ? { ...plain, quote } : undefined);
  }

  /** "Đang soạn tin" chỉ có ở chat riêng; lỗi thì bỏ qua. Không đi qua bộ giãn cách vì không phải tin thật. */
  async sendTyping(chatId: string): Promise<void> {
    try {
      const { api, threadId, type } = await this.target(chatId);
      if (type !== ThreadType.User) return;
      await api.sendTypingEvent(threadId, type);
    } catch {
      /* chỉ là hiệu ứng */
    }
  }
}

/** Một ảnh thành nguồn đính kèm: ảnh quá lớn thì thu nhỏ trước, đọc kích thước để Zalo dựng khung ảnh đúng tỉ lệ. */
async function photoSource(data: Buffer, name: string): Promise<AttachmentSource> {
  let image = data;
  let fileName = name;
  if (image.length > SAFE_PHOTO_BYTES) {
    image = await sharp(image).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    fileName = fileName.replace(/\.[^.]+$/, "") + ".jpg";
  }
  let width: number | undefined;
  let height: number | undefined;
  try {
    const meta = await sharp(image).metadata();
    width = meta.width;
    height = meta.height;
  } catch {
    /* không đọc được kích thước: để Zalo tự xử lý */
  }
  return { data: image, filename: toFileName(fileName), metadata: { totalSize: image.length, width, height } };
}

/** Tên file bắt buộc có đuôi (thư viện đòi dạng "ten.duoi"). */
function toFileName(name: string): `${string}.${string}` {
  const clean = name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 200) || "tep";
  return (/\.[^.]+$/.test(clean) ? clean : `${clean}.bin`) as `${string}.${string}`;
}
