/**
 * Nội dung lệnh /help của bot Zalo (file thuần, có test). /help không kèm gì là phần tổng quan: cách ra lệnh, vài câu thử ngay,
 * danh sách mục; "/help anh", "/help gia"... là hướng dẫn chi tiết một việc kèm câu mẫu chép dùng được.
 *
 * Chỉ nói những việc người hỏi làm được với ĐÚNG bot này: theo vai trò của bot (bot-roles.ts), quyền dùng bot của người hỏi
 * (access.ts) và các công tắc trong Kết nối > Zalo > Cài đặt chung. Câu mẫu phải khớp với lệnh thật của trợ lý (agent/tools.ts); con số giới hạn
 * lấy từ hằng số của trợ lý để đổi một chỗ là /help đổi theo.
 */
import type { ZaloBotAccess } from "@/generated/prisma/enums";
import { MAX_STYLES } from "@/lib/design/stylize";
import { PENDING_MAX_AGE_MS } from "./agent/plan";
import { MAX_DESIGN_MATERIALS } from "./agent/parse";
import { MAX_QUOTE_MATERIALS, MAX_QUOTE_QUANTITIES } from "./agent/quote-text";
import { MAX_PLAN_DAYS } from "./agent/care-text";
import { THREAD_IDLE_RESET_MS } from "./agent/protocol";
import { BOT_ACCESS_LABELS } from "./access";
import { BOT_ROLE_LABEL, roleHas, type BotRole, type Capability } from "./bot-roles";
import { COMMAND_INFO, TOGGLEABLE_COMMANDS } from "./commands";
import { fold } from "./text";

export type HelpCtx = {
  /** công tắc "Trợ lý nhận lệnh" (nhắn việc bằng lời thường) */
  agent: boolean;
  /** công tắc "Kịch bản chăm sóc nhóm" */
  care: boolean;
  /** vai trò của bot đang được hỏi */
  role: BotRole;
  botName: string | null;
  /** quyền dùng bot của người hỏi; ghép nối kiểu cũ chưa gắn tài khoản web thì null (trợ lý chưa nhận lệnh của họ) */
  access: ZaloBotAccess | null;
  /** lệnh gõ nhanh đang bật (rỗng khi công tắc Lệnh gõ nhanh tắt) */
  commands: readonly string[];
  /** tên để tag bot trong nhóm (tên trên Zalo của bot, D150); trống thì viết "@Bot" */
  tagName: string;
};

export const HELP_TOPICS = ["tat", "anh", "mau", "gia", "tracuu", "chamsoc", "nhom", "lenh"] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

const TOPIC_TITLE: Record<HelpTopic, string> = {
  tat: "gõ tắt và tin mẫu để chép",
  anh: "tạo catalog, ảnh thiết kế",
  mau: "logo theo ảnh mẫu, gắn logo lên sản phẩm",
  gia: "tính giá, lưu báo giá",
  tracuu: "tìm khách, lịch sử, chất liệu, hỏi kỹ thuật",
  chamsoc: "kịch bản chăm sóc nhóm",
  nhom: "dùng bot trong nhóm khách",
  lenh: "lệnh gõ nhanh",
};

/** Nhóm việc của bot mà mỗi mục cần. */
const TOPIC_CAP: Partial<Record<HelpTopic, Capability>> = { tat: "IMAGES", anh: "IMAGES", mau: "IMAGES", gia: "QUOTE", tracuu: "LOOKUP", chamsoc: "CARE" };

/** Cách gõ tên mục (đã bỏ dấu, bỏ khoảng trắng): "/help tạo ảnh", "/help bao gia", "/help kịch bản"... */
const TOPIC_ALIASES: Record<string, HelpTopic> = {
  tat: "tat",
  gotat: "tat",
  lenhtat: "tat",
  rutgon: "tat",
  lenhrutgon: "tat",
  maulenh: "tat",
  tinmau: "tat",
  anh: "anh",
  taoanh: "anh",
  catalog: "anh",
  thietke: "anh",
  mau: "mau",
  theomau: "mau",
  anhmau: "mau",
  logotheomau: "mau",
  thamchieu: "mau",
  sanpham: "mau",
  ganlogo: "mau",
  gia: "gia",
  baogia: "gia",
  tinhgia: "gia",
  tracuu: "tracuu",
  tra: "tracuu",
  tim: "tracuu",
  timkhach: "tracuu",
  khach: "tracuu",
  chatlieu: "tracuu",
  chamsoc: "chamsoc",
  kichban: "chamsoc",
  care: "chamsoc",
  nhom: "nhom",
  group: "nhom",
  lenh: "lenh",
  command: "lenh",
};

/** "tạo ảnh" -> "anh"; không nhận ra thì null. */
export function parseHelpTopic(args: string): HelpTopic | null {
  const key = fold(args).replace(/[^a-z0-9]/g, "");
  return key ? (TOPIC_ALIASES[key] ?? null) : null;
}

const hours = (ms: number) => Math.round(ms / 3_600_000);
const minutes = (ms: number) => Math.round(ms / 60_000);

/** Người hỏi có được dùng trợ lý (nhắn việc bằng lời) không. */
const canAsk = (c: HelpCtx) => c.agent && c.access !== null && c.access !== "NONE";
/** Được tạo ảnh mới, sửa và đăng kịch bản (quyền Đầy đủ). */
const canWrite = (c: HelpCtx) => c.access === "FULL";

/** Mục này có dùng được với bot này, người này không; không thì trả lý do (câu cho người đọc). */
function topicBlocked(t: HelpTopic, c: HelpCtx): string | null {
  if (t === "lenh") return null;
  if (!c.agent) return "Trợ lý nhận lệnh đang tắt nên bot chỉ nhận lệnh gõ nhanh. Nhờ quản trị viên bật ở Kết nối > Zalo > Cài đặt chung nếu cần.";
  if (c.access === null) return "Zalo này chưa gắn với tài khoản trên web nên bot chưa nhận việc của bạn. Nhắn /ghepnoi kèm mã ở trang Tài khoản của tôi trên web.";
  if (c.access === "NONE") return "Tài khoản của bạn đang ở quyền “Không dùng bot”. Nhờ quản trị viên xem ở Kết nối > Zalo > Nhân viên và quyền.";
  const cap = TOPIC_CAP[t];
  const bot = c.botName ? `Bot ${c.botName}` : "Bot này";
  if (t === "nhom" && !(["LOOKUP", "IMAGES", "QUOTE"] as const).some((x) => roleHas(c.role, x)))
    return `${bot} (vai trò ${BOT_ROLE_LABEL[c.role]}) không nhận việc trong nhóm khách.`;
  if (cap && !roleHas(c.role, cap)) return `${bot} (vai trò ${BOT_ROLE_LABEL[c.role]}) không nhận việc ${TOPIC_TITLE[t]}. Nhắn cho bot khác của xưởng nếu cần.`;
  if (t === "chamsoc" && !c.care) return "Kịch bản chăm sóc nhóm đang tắt. Nhờ quản trị viên bật ở Kết nối > Zalo > Cài đặt chung > Chăm sóc nhóm nếu cần.";
  if ((t === "tat" || t === "anh" || t === "mau") && !canWrite(c)) return `Quyền dùng bot của bạn là “${BOT_ACCESS_LABELS[c.access]}”: không tạo được ảnh mới. Bạn vẫn gửi lại được ảnh cũ (gõ /help tracuu).`;
  return null;
}

export function availableTopics(c: HelpCtx): HelpTopic[] {
  return HELP_TOPICS.filter((t) => !topicBlocked(t, c));
}

/** Nội dung trả lời /help. `args` = phần gõ sau /help (tên mục), có thể trống. */
export function helpText(c: HelpCtx, args = ""): string {
  const raw = args.trim();
  if (!raw) return overview(c);
  const topic = parseHelpTopic(raw);
  if (!topic) return [`Không có mục “${raw.slice(0, 40)}”.`, "", topicMenu(c)].join("\n");
  const blocked = topicBlocked(topic, c);
  if (blocked) return blocked;
  return TOPIC_TEXT[topic](c);
}

function tag(c: HelpCtx): string {
  return `@${c.tagName.trim() || "Bot"}`;
}

function topicMenu(c: HelpCtx): string {
  return ["Xem kỹ từng việc, gõ:", ...availableTopics(c).map((t) => `/help ${t} - ${TOPIC_TITLE[t]}`)].join("\n");
}

function overview(c: HelpCtx): string {
  const head = `📖 HƯỚNG DẪN DÙNG BOT${c.botName ? ` ${c.botName.toUpperCase()}` : ""}`;
  if (!canAsk(c)) {
    const why = topicBlocked("tracuu", c);
    return [head, why ?? "", "", commandList(c)].filter((l, i) => i !== 1 || l).join("\n");
  }
  if (!(["LOOKUP", "IMAGES", "QUOTE", "CARE"] as const).some((x) => roleHas(c.role, x))) {
    return [head, `Bot này (vai trò ${BOT_ROLE_LABEL[c.role]}) chỉ dùng để gửi tin, không nhận việc.`, "", commandList(c)].join("\n");
  }

  const tries: string[] = [];
  if (roleHas(c.role, "LOOKUP")) tries.push("• khách Cà phê Gió từng làm gì?");
  if (roleHas(c.role, "IMAGES") && canWrite(c)) tries.push("• làm catalog cho Cà phê Gió");
  if (roleHas(c.role, "QUOTE")) tries.push("• tính giá số 3, logo rộng 5 cm");
  if (roleHas(c.role, "CARE") && c.care) tries.push(canWrite(c) ? "• lên kịch bản nhóm Cà phê Gió 2 ngày" : "• xem kịch bản nhóm Cà phê Gió");
  if (roleHas(c.role, "LOOKUP")) tries.push("• chất liệu ZY-12 dày bao nhiêu?");

  const lines = [
    head,
    "Cứ nhắn việc bằng lời thường như nhắn cho đồng nghiệp, không cần nhớ cú pháp. Thiếu gì bot sẽ hỏi lại.",
    `• Chat riêng với bot: nhắn thẳng.`,
    roleHas(c.role, "LOOKUP") || roleHas(c.role, "IMAGES") || roleHas(c.role, "QUOTE") ? `• Trong nhóm khách: tag bot trước, ví dụ “${tag(c)} làm catalog cho logo này”.` : null,
    "",
    "Thử ngay (thay tên khách của bạn):",
    ...tries,
    "",
    ...(roleHas(c.role, "IMAGES") && canWrite(c) ? ["Gõ tắt: gửi ảnh logo kèm “toàn bộ chất liệu, anh Hùng, adidas”. Chưa biết gõ sao thì nhắn “mẫu lệnh”, bot gửi sẵn tin để chép.", ""] : []),
    topicMenu(c),
  ];
  if (c.access === "LOOKUP") lines.push("", `Quyền của bạn: ${BOT_ACCESS_LABELS.LOOKUP}. Không tạo ảnh mới, không sửa hay đăng kịch bản.`);
  return lines.filter((l) => l !== null).join("\n");
}

function commandList(c: HelpCtx): string {
  const on = TOGGLEABLE_COMMANDS.filter((x) => c.commands.includes(x) && x !== "help");
  return [
    "⌨️ LỆNH GÕ NHANH (nhắn riêng cho bot)",
    "/help - hướng dẫn này; thêm tên mục để xem kỹ, ví dụ /help gia",
    ...on.map((x) => `${COMMAND_INFO[x].usage} - ${COMMAND_INFO[x].desc}`),
    "/ghepnoi 123456 - ghép nối Zalo này với tài khoản web (mã 6 số ở trang Tài khoản của tôi)",
  ].join("\n");
}

const TOPIC_TEXT: Record<HelpTopic, (c: HelpCtx) => string> = {
  tat: (c) =>
    [
      "⚡ GÕ TẮT VÀ TIN MẪU ĐỂ CHÉP",
      "Gửi ảnh logo, ô chú thích ghi: kiểu, khách, thương hiệu (cách nhau bằng dấu phẩy):",
      "   toàn bộ chất liệu, anh Hùng, adidas",
      "   AI chọn, anh Hùng, adidas → AI chỉ chọn vài chất liệu hợp logo",
      "   bộ mặc định, anh Hùng, adidas",
      "Thương hiệu đã có trong hệ thống thì không cần ảnh:",
      "   catalog, adidas",
      "",
      "Làm logo theo ảnh mẫu: nhắn",
      "   theo mẫu",
      "rồi gửi lần lượt ảnh mẫu, ảnh logo, tên khách và thương hiệu.",
      "",
      "Chưa nhớ cách gõ, nhắn một trong các câu này:",
      "   mẫu lệnh",
      "   mẫu lệnh gắn sản phẩm",
      "   mẫu lệnh cách điệu",
      "   mẫu lệnh giá",
      "Bot gửi sẵn một tin: nhấn giữ để chép, thay chỗ trong [ ] rồi gửi.",
      "",
      `Trong nhóm khách: gõ @ rồi chọn bot (${tag(c)}) trước khi dán; gửi kèm ảnh thì gõ ở ô chú thích của ảnh.`,
      "Nhắn riêng cho bot muốn trả kết quả vào nhóm thì thêm vào cuối: , gửi nhóm Gió",
    ].join("\n"),

  anh: (c) =>
    [
      "🖼 TẠO CATALOG VÀ ẢNH THIẾT KẾ",
      "Mỗi ảnh tạo mới tính 1 lượt vào hạn mức ngày của bạn.",
      "",
      "1) Catalog cho logo mới: gửi ảnh logo, rồi nhắn",
      "   làm catalog cho logo này, khách Anh Nam, thương hiệu Gió",
      "   (làm toàn bộ chất liệu của xưởng; muốn AI chỉ chọn vài chất liệu hợp logo thì nói thêm “AI chọn chất liệu”, muốn bộ mặc định thì nói “bộ mặc định”)",
      "2) Catalog cho khách đã có:",
      "   làm catalog cho Cà phê Gió",
      "3) Cách điệu logo từ catalog vừa gửi (các mẫu đánh số liên tục qua mọi ảnh, chỉ cần đọc số):",
      "   số 3 và 14",
      "   Bot nhắc lại số đó là mã gì, tên gì rồi mới làm.",
      "   Bot xem logo và chất liệu, nghĩ 4 kiểu khắc / cắt khác nhau rồi vẽ chung vào một ảnh cho mỗi chất liệu (hình logo và chất liệu giữ nguyên).",
      `   Mẫu mặc định theo ngành thời trang may mặc. Muốn nhiều mẫu hơn, hoặc ngành khác, cứ nói thêm: số 14 làm 12 mẫu (tối đa ${MAX_STYLES}), thương hiệu cà phê`,
      "   Muốn xem logo trên một món đồ: số 3 và 14 làm móc khóa",
      "   Chưa biết làm món gì: số 14, gợi ý vài sản phẩm phù hợp",
      "4) Bằng mã chất liệu (không cần catalog):",
      "   cách điệu logo Cà phê Gió bằng ZY-12 và SU-BAC",
      "   làm bảng tên cho Cà phê Gió bằng ZY-12 và SU-BAC",
      "5) Theo mẫu khách từng ưng:",
      "   tạo ảnh cho Cà phê Gió theo mẫu khách từng ưng",
      "6) Khách ưng mẫu nào (số in trên ảnh bot vừa gửi) thì lưu vào thư mục Yêu thích của khách, không tốn lượt:",
      "   thích mẫu 3 và 5 · bỏ mẫu 3 khỏi yêu thích",
      "7) Logo gốc của thương hiệu (bot dùng luôn, không hỏi chọn bản): gửi ảnh logo, rồi nhắn",
      "   đây là logo gốc của Gió",
      "",
      "Bot nhận việc là làm luôn rồi báo lại, dù ít hay nhiều ảnh. Chỉ khi ảnh dùng đã gửi từ lâu, hoặc bot tự suy ra việc để gửi sang nhóm khác, bot nêu đề xuất trước, bạn nhắn:",
      "   ok → làm · thôi → bỏ · hoặc nói cần đổi gì",
      "",
      "Trong lúc chờ:",
      "   xong chưa? · còn bao nhiêu lượt?",
      "",
      `Lưu ý: mỗi lần tối đa ${MAX_DESIGN_MATERIALS} chất liệu; đề xuất để quá ${minutes(PENDING_MAX_AGE_MS)} phút tự hết hiệu lực.`,
      `Trong nhóm khách thì tag bot trước: ${tag(c)} làm catalog cho logo này`,
    ].join("\n"),

  mau: (c) =>
    [
      "🧵 LOGO THEO ẢNH MẪU, GẮN LÊN SẢN PHẨM",
      "Khách gửi ảnh một mẫu logo họ thích: bot vẽ logo của khách đúng kiểu mẫu, theo cả bố cục và kiểu chữ của mẫu (cần y nguyên logo thì thêm “giữ nguyên logo”). Mỗi ảnh tính 1 lượt.",
      "",
      "1) Nhắn:",
      "   theo mẫu",
      "rồi gửi lần lượt, mỗi thứ một tin: ảnh MẪU, ảnh LOGO, tên khách và thương hiệu (ví dụ: Anh Nam, Gió).",
      "Đủ ba thứ là bot làm. Nhắn thôi để bỏ.",
      "Gửi 2 ảnh cùng lúc thì bot gửi lại ảnh nó lấy làm logo; ngược thì nhắn đổi.",
      "2) Khách đã có logo trong hệ thống: gửi ảnh mẫu, rồi nhắn",
      "   làm logo Cà phê Gió theo mẫu này",
      "3) Dùng chất liệu của xưởng (không nói thì chất liệu theo mẫu):",
      "   làm logo Gió theo mẫu này bằng ZY-12 và SU-BAC",
      "4) Giữ màu logo của khách (mặc định lấy màu theo mẫu):",
      "   làm logo Gió theo mẫu này, giữ màu logo",
      "",
      "Có ảnh logo rồi, gửi ảnh sản phẩm KÈM lời nhắn (hoặc trả lời vào ảnh sản phẩm); bot không tự lấy ảnh cũ trong nhóm:",
      "   gắn logo lên sản phẩm này",
      "   gắn ảnh 2 lên sản phẩm này, ngực trái",
      "Gắn mẫu cách điệu hay ảnh thiết kế bot vừa gửi (theo số in trên ảnh): gửi ảnh sản phẩm, nhắn",
      "   gắn mẫu 3 lên áo này, ngực trái",
      "Gắn thẳng logo gốc (không cần làm theo mẫu): gửi ảnh sản phẩm, nhắn",
      "   gắn logo gốc Gió lên áo này, góc trên bên trái, nhỏ",
      "Chưa có ảnh sản phẩm thì để bot tự vẽ sản phẩm và gắn ngay trong một ảnh (không tốn thêm lượt):",
      "   tự tạo ảnh áo thun trắng cổ tròn rồi gắn logo Gió lên ngực trái",
      "Gắn chính ảnh logo vừa gửi: gửi ảnh logo KÈM lời nhắn",
      "   xem hình logo này gắn trên tay áo khoác gió",
      "Gửi kèm cả ảnh sản phẩm cũng được: bot tự nhận ảnh nào là logo.",
      "Chọn đúng chỗ gắn bằng cách vẽ khung trên ảnh: dùng trang Gắn lên sản phẩm trên web.",
      "",
      "Ít ảnh thì bot làm luôn; nhiều ảnh hoặc ảnh gửi đã lâu thì bot hỏi trước:",
      "   ok → làm · thôi → bỏ · hoặc nói cần đổi gì",
      "",
      `Lưu ý: bot chỉ thấy ảnh gửi trong 24 giờ; logo đã có thì ảnh gửi gần nhất là mẫu. Trong nhóm khách phải tag bot ở từng ảnh: ${tag(c)} làm logo Gió theo mẫu này`,
      "Làm nhiều logo một lượt, chọn mẫu sản phẩm trong kho Pinterest: dùng trang Logo theo mẫu trên web.",
    ].join("\n"),

  gia: (c) =>
    [
      "💰 TÍNH GIÁ VÀ LƯU BÁO GIÁ",
      "Không tốn lượt tạo ảnh. Chỉ cần bề ngang HOẶC chiều cao logo, bot tự tính chiều kia.",
      "",
      "• Theo số trên catalog:",
      "   tính giá số 3, logo rộng 5 cm",
      "• Nhiều chất liệu, nhiều số lượng:",
      "   tính giá số 3 và 14, cao 3 cm, 500 1000 2000 cái",
      "• Mẫu vừa thiết kế:",
      "   tính giá mẫu vừa thiết kế, logo rộng 5 cm",
      "• Theo mã chất liệu:",
      "   tính giá logo Gió bằng ZY-12, rộng 4,5 cm",
      "• Mẫu khó làm thì nói thêm: mẫu phức tạp (hoặc đơn giản; mặc định là vừa)",
      "",
      "Ưng thì nhắn:",
      "   lưu báo giá",
      "→ bot lưu thành báo giá nháp dưới tên bạn, xem ở mục Báo giá sản xuất trên web.",
      "",
      `Lưu ý: mỗi lần tối đa ${MAX_QUOTE_MATERIALS} chất liệu và ${MAX_QUOTE_QUANTITIES} mốc số lượng; không nói số lượng thì bot báo giá tham khảo theo các mốc chuẩn (chưa đặt mốc thì 100, 500, 1.000) rồi hỏi có cần số lượng khác không.`,
      `Trong nhóm khách (${tag(c)} tính giá ...) bot chỉ gửi số lượng, đơn giá, thành tiền. Nhắn riêng thì có thêm tiền vật liệu và phí từng công đoạn.`,
    ].join("\n"),

  tracuu: (c) =>
    [
      "🔎 TRA CỨU",
      "• Tìm khách:",
      "   tìm khách Cà phê Gió",
      "• Khách từng làm gì:",
      "   khách Cà phê Gió từng làm gì?",
      "• Mẫu Pinterest khách đã thích:",
      "   gửi mẫu Pinterest khách Gió đã thích",
      "• Gửi lại ảnh cũ (không tốn lượt):",
      "   gửi lại mẫu thiết kế lần trước của Cà phê Gió",
      "• Thông tin chất liệu (độ dày, màu, khổ, ảnh mẫu):",
      "   chất liệu ZY-12 dày bao nhiêu?",
      "   cho xem chất liệu da bò nâu",
      "• Hỏi kỹ thuật, chính sách xưởng:",
      "   mẫu dày 0.3 mm khắc được không?",
      "• Tiến độ, hạn mức:",
      "   xong chưa? · còn bao nhiêu lượt?",
      "",
      "Lưu ý: bot làm đúng như bạn thao tác trên web, sale chỉ thấy khách mình phụ trách.",
      `Trong nhóm khách (${tag(c)} ...) bot chỉ tra khi bạn gõ đúng tên đầy đủ của khách hoặc thương hiệu, và không nhắc tới khách khác. Muốn tìm gần đúng thì nhắn riêng.`,
    ].join("\n"),

  chamsoc: (c) =>
    [
      "📅 KỊCH BẢN CHĂM SÓC NHÓM",
      "Nhắn RIÊNG cho bot hoặc tag bot trong nhóm nội bộ; đừng nhắn trong nhóm khách (khách sẽ thấy bản nháp).",
      "",
      "• Xem:",
      "   xem kịch bản → danh sách các nhóm",
      "   xem kịch bản nhóm Gió → các bài kèm mã B1, B2...",
      "   xem B2 → đủ chữ và ảnh của một bài",
      ...(canWrite(c)
        ? [
            "• Lên kịch bản:",
            "   lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh, giọng vui vẻ",
            "   lên kịch bản nhóm Gió từ hôm nay",
            "• Sửa bài (theo mã B):",
            "   sửa B2 ngắn gọn hơn, thêm lời mời nhắn xưởng",
            "   đổi B3 sang 8 giờ tối · dời B3 sang thứ 6",
            "• Thêm, bỏ bài:",
            "   thêm bài thông báo nghỉ Tết, đăng 9h sáng 31/12",
            "   bỏ B4",
            "• Duyệt bài (bắt buộc với nhóm bật duyệt, như nhóm Zalo cá nhân):",
            "   duyệt B1 B3 · duyệt hết bài nhóm Gió · bỏ duyệt B1",
            "• Đăng ngay (bot hỏi lại trước khi đăng):",
            "   đăng B1 ngay",
            "",
            `Lưu ý: mỗi lần lên tối đa ${MAX_PLAN_DAYS} ngày. Ảnh cho bài lấy từ kho mẫu Pinterest; muốn dùng ảnh xưởng đã tạo cho khách thì nói thêm “dùng ảnh đã tạo”.`,
          ]
        : ["", `Quyền của bạn (${BOT_ACCESS_LABELS.LOOKUP}) chỉ xem được kịch bản; lên, sửa, đăng bài cần quyền ${BOT_ACCESS_LABELS.FULL}.`]),
      "Xem và sửa trên web: Zalo > Kịch bản chăm sóc.",
    ].join("\n"),

  nhom: (c) =>
    [
      "👥 DÙNG BOT TRONG NHÓM KHÁCH",
      `• Luôn tag bot trước: gõ @ rồi chọn bot, sau đó nói việc. Không tag thì bot không làm gì.`,
      "• Chưa biết gõ sao: tag bot rồi nhắn “mẫu lệnh”, bot gửi sẵn tin để chép.",
      `   ${tag(c)} làm catalog cho logo này, thương hiệu Gió`,
      `   ${tag(c)} tính giá số 3, logo rộng 5 cm`,
      `• Logo mới: gửi ảnh logo vào nhóm, phần chữ kèm ảnh ghi “${tag(c)} làm catalog cho logo này”. Ảnh gửi không tag thì bot không thấy (Zalo chỉ đưa bot tin có tag).`,
      "• Bot gửi ảnh và giá vào đúng nhóm đó, khách trong nhóm đọc được.",
      "• Khách nhắn hay tag bot thì bot không trả lời; tin của khách hiện ở Hộp thư Zalo trên web để bạn trả lời.",
      "• Ngại tag từng ảnh: nhắn RIÊNG cho bot rồi thêm “xong gửi vào nhóm <tên nhóm>”, bot giao kết quả vào nhóm đó và báo lại bạn. Ví dụ: làm catalog cho logo này, khách Anh Nam, thương hiệu Gió, xong gửi vào nhóm Gió",
      "• Kịch bản chăm sóc, giá vốn chi tiết, tìm khách gần đúng: nhắn riêng cho bot. Nhóm nội bộ của xưởng (quản lý hoặc chủ bot đánh dấu ở trang của bot trên web) thì bot trả lời đầy đủ như chat riêng.",
      `• Bot nhớ mạch trò chuyện khoảng ${hours(THREAD_IDLE_RESET_MS)} giờ. Thấy bot hiểu lẫn chuyện cũ thì nhắn riêng /reset.`,
    ].join("\n"),

  lenh: (c) => commandList(c),
};
