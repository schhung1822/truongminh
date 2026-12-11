/**
 * Lệnh rút gọn và tin mẫu chép được của trợ lý Zalo (docs/DECISIONS.md D161). File thuần (không đụng CSDL/mạng), có test.
 *
 * - Lệnh rút gọn: "toàn bộ chất liệu, anh Hùng, adidas" (kèm ảnh logo) thay cho cả câu. Máy chủ tự đọc, không hỏi AI, rồi
 *   chạy đúng lệnh tạo ảnh sẵn có nên kiểm quyền, hạn mức, hỏi xác nhận vẫn như cũ. Chỉ nhận khi đoạn ĐẦU đúng y một từ
 *   khóa; hơi giống câu nói thường thì trả null để AI đọc.
 * - Tin mẫu: người ra lệnh không biết gõ sao (hoặc gõ thiếu) thì bot gửi một tin CHỈ chứa câu lệnh, để họ nhấn giữ chép
 *   nguyên rồi thay các chỗ trong [ ]. Tin mẫu không kèm chữ "@tên bot": chữ dán vào chưa chắc thành tag thật, mà trong nhóm
 *   không có tag thì bot không nhận được tin, nên lời dặn bảo họ tự gõ @ chọn bot.
 */
import { fold } from "../text";

/* ---------- Lệnh rút gọn ---------- */

export type QuickKind = "tat_ca" | "ai_chon" | "bo_mac_dinh" | "theo_mau";
export type QuickCommand = { kind: QuickKind; khach?: string; thuongHieu?: string; guiNhom?: string };

const KIND_PATTERNS: [QuickKind, RegExp][] = [
  ["tat_ca", /^(toan bo|tat ca|full|all|het)( cac)?( chat lieu| mau)?$/],
  ["bo_mac_dinh", /^(bo )?mac dinh$/],
  ["ai_chon", /^(catalog|catalogue|ai chon( chat lieu)?)$/],
  ["theo_mau", /^(theo (anh |mau )?(mau|tham chieu)|(anh |mau )?tham chieu)( nay)?$/],
];

/** Đoạn này có phải từ khóa không. Bỏ qua chữ đệm quen miệng: "làm catalog cho logo này" = "catalog". */
function kindOf(part: string): QuickKind | null {
  const t = fold(part)
    .replace(/[.!:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(lam|tao) /, "")
    .replace(/ (cho )?logo( nay| tren)?$/, "")
    .replace(/^logo( nay)? (?=theo )/, "")
    .replace(/^catalog (?=toan|tat|full|all|het|bo mac|mac dinh|ai chon)/, "");
  return KIND_PATTERNS.find(([, re]) => re.test(t))?.[0] ?? null;
}

const LABELS: { field: "khach" | "thuongHieu"; re: RegExp }[] = [
  // "Khách sạn ..." là tên khách, không phải nhãn "khách"
  { field: "khach", re: /^(?:tên khách hàng|tên khách|khách hàng|khách(?!\s+sạn(?:\s|$))|ten khach|khach hang|khach(?!\s+san(?:\s|$))|kh(?=\s*:))(?:\s*:\s*|\s+)/i },
  { field: "thuongHieu", re: /^(?:tên thương hiệu|thương hiệu|ten thuong hieu|thuong hieu|nhãn hàng|brand|th(?=\s*:))(?:\s*:\s*|\s+)/i },
];

/** "gửi nhóm Gió", "xong gửi vào nhóm Gió" */
const GROUP_PART = /^(?:(?:xong|rồi)\s+)*(?:gửi|gui)\s+(?:(?:vào|vao|sang|cho)\s+)?(?:nhóm|nhom)\s+(.+)$/i;

/** Một tên đứng một mình mở đầu bằng cách xưng hô thì là tên khách; không thì coi là thương hiệu. */
const PERSON = /^(anh|chị|chi|cô|chú|bác|ông|bà|a\.|c\.|a|c|shop|công ty|cty|cửa hàng|quán|nhà hàng|khách sạn|xưởng)\s+\S/i;

/** Đoạn mở đầu bằng các chữ này là lời dặn thêm, không phải tên: để AI đọc cả câu. */
const NOT_NAME_START = /^(bằng|giữ|đổi|thêm|bỏ|làm|tạo|xong|với|màu|số|mẫu|logo|gửi|ghi chú|vị trí)(\s|$)/i;
const NOT_NAME_PHRASE = /\b(bao nhieu|duoc khong|dc khong|duoc ko|dc ko|cam on|giup em|giup anh|giup chi|giup minh|tinh gia|bao gia|moc khoa|san pham|theo mau|chat lieu|phuong an|giu mau|bang [a-z]{1,4}-?\d)/;

function isName(v: string): boolean {
  if (!v || v.length > 60 || /^\d+$/.test(v) || v.split(/\s+/).length > 7) return false;
  return !NOT_NAME_START.test(v) && !NOT_NAME_PHRASE.test(fold(v));
}

/** "[anh Hùng]" (điền vào mà quên xóa ngoặc) -> "anh Hùng" */
const unbracket = (v: string) => v.trim().replace(/[.!]+$/, "").replace(/^\[\s*(.*?)\s*\]$/, "$1").trim();

/**
 * "toàn bộ chất liệu, anh Hùng, adidas" -> { kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" }. Thứ tự: kiểu, khách,
 * thương hiệu; ghi rõ "khách ...", "thương hiệu ..." thì thứ tự nào cũng được. Không đúng dạng thì null.
 */
export function parseQuick(text: string): QuickCommand | null {
  const t = text.normalize("NFC").trim();
  if (!t || t.length > 200 || t.includes("?")) return null;
  const parts = t.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 5) return null;
  const kind = kindOf(parts[0]);
  if (!kind) return null;
  const cmd: QuickCommand = { kind };
  const plain: string[] = [];
  for (const part of parts.slice(1)) {
    const group = GROUP_PART.exec(part);
    if (group) {
      cmd.guiNhom = unbracket(group[1]);
      continue;
    }
    const other = kindOf(part); // "..., bộ mặc định" nói sau thì đổi kiểu catalog
    if (other) {
      if (kind === "theo_mau" || other === "theo_mau") return null;
      cmd.kind = other;
      continue;
    }
    const label = LABELS.find((l) => l.re.test(part));
    const value = unbracket(label ? part.replace(label.re, "") : part);
    if (!isName(value)) return null;
    if (!label) plain.push(value);
    else if (cmd[label.field]) return null;
    else cmd[label.field] = value;
  }
  if (plain.length === 1 && !cmd.khach && !cmd.thuongHieu) {
    cmd[PERSON.test(plain[0]) ? "khach" : "thuongHieu"] = plain[0];
    return cmd;
  }
  for (const v of plain) {
    if (!cmd.khach) cmd.khach = v;
    else if (!cmd.thuongHieu) cmd.thuongHieu = v;
    else return null;
  }
  return cmd;
}

export type QuickChat = {
  /** ảnh mới nhất của cuộc chat vừa gửi (còn mới), kể cả ảnh tải hỏng */
  freshImage: boolean;
  /** cuộc chat có ảnh nào trong 24 giờ qua không */
  anyImage: boolean;
  /** số ảnh dùng được gần đây (tối đa cần biết là 2) */
  recentImages: number;
  /** đang có việc chờ xác nhận */
  pending: boolean;
};

/**
 * Đổi lệnh rút gọn thành lệnh thật của trợ lý. null = chưa đủ chắc là một lệnh, để AI đọc.
 * - Catalog: vừa gửi ảnh (hoặc nêu đủ khách lẫn thương hiệu mà trong chat có ảnh) thì ảnh đó là logo MỚI; không thì tên nêu
 *   ra là thương hiệu đã có.
 * - Theo mẫu: logo mới cần HAI ảnh (mẫu trước, logo sau, D163); còn lại ảnh gần nhất là mẫu, logo là logo đã có.
 */
export function quickCall(cmd: QuickCommand, chat: QuickChat): { tool: "tao_catalog" | "tao_logo_theo_mau"; args: Record<string, unknown> } | null {
  const named = { ...(cmd.khach ? { khach: cmd.khach } : {}), ...(cmd.thuongHieu ? { thuong_hieu: cmd.thuongHieu } : {}) };
  const names = Object.keys(named).length;
  const one = cmd.thuongHieu ?? cmd.khach;
  const send = cmd.guiNhom ? { gui_nhom: cmd.guiNhom } : {};
  // Chỉ có mỗi từ khóa ("tất cả chất liệu"): coi là lệnh khi họ vừa gửi ảnh và không có việc đang chờ; không thì đó có thể là
  // câu trả lời cho điều bot vừa hỏi
  if (names === 0 && (!chat.freshImage || chat.pending)) return null;
  if (cmd.kind === "theo_mau") {
    const logo = names === 2 && chat.recentImages >= 2 ? named : one ? { logo: one } : {};
    return { tool: "tao_logo_theo_mau", args: { ...logo, ...send } };
  }
  const newLogo = chat.freshImage || (names === 2 && chat.anyImage);
  return { tool: "tao_catalog", args: { kieu: cmd.kind, ...(newLogo || !one ? named : { logo: one }), ...send } };
}

/* ---------- Tin mẫu chép được ---------- */

/** Các chỗ trống trong tin mẫu. Thêm chỗ trống mới vào tin mẫu thì khai ở đây (có test đối chiếu). */
const SLOTS = ["tên khách", "tên thương hiệu", "chỗ gắn", "số mẫu", "số lượng", "bề ngang"];

/** Chỗ trống người ra lệnh quên thay khi chép tin mẫu. */
export function unfilledSlots(text: string): string[] {
  const t = fold(text.normalize("NFC"));
  return SLOTS.filter((s) => new RegExp(`\\[\\s*${fold(s)}\\s*\\]`).test(t)).map((s) => `[${s}]`);
}

export function unfilledText(slots: string[]): string {
  return `Anh/chị chưa thay ${slots.join(", ")} bằng thông tin thật nên em chưa làm. Sửa lại tin đó rồi gửi giúp em ạ.`;
}

export type TemplateTopic = "catalog" | "ref" | "product" | "stylize" | "price";

/** Lệnh mà mỗi tin mẫu dẫn tới: bot hay người ra lệnh không được dùng lệnh đó thì không đưa tin mẫu. */
export const TEMPLATE_TOOL: Record<TemplateTopic, string> = {
  catalog: "tao_catalog",
  ref: "tao_logo_theo_mau",
  product: "gan_logo_len_san_pham",
  stylize: "tao_thiet_ke_tu_catalog",
  price: "tinh_gia",
};

const MAKE = "(tao anh|tao catalog|lam catalog|lam anh|anh mau|theo mau|tham chieu|ghep anh|ghep logo|gan logo|cach dieu|bao gia|tinh gia)";
const HOW_ASKS = [
  /^\/(mau|maulenh)$/,
  /\b(mau lenh|lenh mau|cu phap|tin mau|mau tin nhan|cau lenh|cau mau|mau cau)\b/,
  /\b(go|nhan|ra lenh|viet|soan)( (nhu|lam|kieu))? (the nao|sao|nao|ntn|gi)\b/,
  /\b(khong|ko|k|chua|chang) (biet|bt) (go|nhan|ra lenh|viet|soan)\b/,
  /\bcach (go|nhan|ra lenh|viet lenh)\b/,
  new RegExp(`\\b(huong dan|cach|lam sao|lam the nao)\\b.*\\b${MAKE}\\b`),
  new RegExp(`\\b${MAKE}\\b.*\\b(the nao|lam sao|ntn|kieu gi)\\b`),
];

/** Tin này hỏi CÁCH ra lệnh (chứ không phải ra lệnh)? Trả về việc họ hỏi; không nói việc nào thì là tạo ảnh cho logo. */
export function templateAsk(text: string): TemplateTopic | null {
  const t = fold(text.normalize("NFC")).replace(/[?!.,:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 120) return null;
  if (/\b(roi|den dau|xong chua)\b/.test(t)) return null; // "tạo ảnh thế nào rồi" là hỏi tiến độ
  if (!HOW_ASKS.some((re) => re.test(t))) return null;
  if (/\b(tham chieu|theo (anh )?mau|anh mau)\b/.test(t)) return "ref";
  if (/\b(gan|ghep)\b/.test(t)) return "product";
  if (/\bcach dieu\b/.test(t)) return "stylize";
  if (/\b(bao gia|tinh gia|gia)\b/.test(t)) return "price";
  return "catalog";
}

/** `intro` là lời dặn, `body` là tin để chép: gửi thành HAI tin để nhấn giữ là chép được đúng câu lệnh. */
export type Template = { intro: string; body: string };

type Where = {
  isGroup: boolean;
  /** bot đã có đủ ảnh cần dùng: chỉ cần gửi chữ */
  hasImage?: boolean;
  /** câu mở đầu, ví dụ điều bot đang thiếu */
  lead?: string;
};

const join = (...lines: (string | null | undefined)[]) => lines.filter(Boolean).join("\n");
/** Bước dán tin đã chép: gửi chữ không, hoặc dán vào chú thích của ảnh đang gửi. */
const paste = (w: Where) => (w.isGroup ? "gõ @ chọn em rồi dán vào" : "dán vào ô nhắn");
const pasteCaption = (w: Where) => (w.isGroup ? "ở ô chú thích của ảnh gõ @ chọn em, rồi dán tin bên dưới vào" : "dán tin bên dưới vào ô chú thích của ảnh");

const NAMES = "khách [tên khách], thương hiệu [tên thương hiệu]";

/** Tin mẫu tạo ảnh cho một logo. `head` = kiểu catalog, mặc định mọi chất liệu. */
export function catalogTemplate(w: Where, head = "toàn bộ chất liệu"): Template {
  return {
    intro: join(
      w.lead,
      w.hasImage
        ? `📋 Chép tin bên dưới, ${paste(w)}, thay 2 chỗ trong [ ] và gửi. Em dùng ảnh logo vừa gửi.`
        : `📋 Gửi KÈM ẢNH LOGO: ${pasteCaption(w)}, thay 2 chỗ trong [ ] và gửi.`,
      head === "toàn bộ chất liệu" ? 'Muốn đỡ tốn lượt, đổi "toàn bộ chất liệu" thành "catalog": AI chỉ chọn vài chất liệu hợp logo.' : null,
    ),
    body: `${head}, ${NAMES}`,
  };
}

export function templateFor(topic: TemplateTopic, w: Where): Template {
  switch (topic) {
    case "catalog": {
      const t = catalogTemplate(w);
      return { ...t, intro: join(t.intro, 'Mẫu khác, nhắn: "mẫu lệnh theo mẫu", "mẫu lệnh gắn sản phẩm", "mẫu lệnh cách điệu", "mẫu lệnh giá".') };
    }
    case "ref":
      return {
        intro: join(
          w.lead,
          w.hasImage
            ? `📋 Chép tin bên dưới, ${paste(w)}, thay 2 chỗ trong [ ] và gửi.`
            : join(
                "📋 LÀM LOGO THEO ẢNH MẪU",
                `1) Gửi ảnh MẪU trước${w.isGroup ? " (ô chú thích: gõ @ chọn em)" : ""}.`,
                `2) Gửi ảnh LOGO sau: ${pasteCaption(w)}, thay 2 chỗ trong [ ].`,
                'Logo đã có trong hệ thống thì chỉ cần ảnh mẫu: dán tin vào chú thích ảnh mẫu, bỏ đoạn "khách [tên khách],".',
              ),
        ),
        body: `theo mẫu, ${NAMES}`,
      };
    case "product":
      return {
        intro: join(w.lead, "📋 GẮN LOGO LÊN SẢN PHẨM (sau khi đã có ảnh logo làm theo mẫu)", `Gửi ảnh sản phẩm: ${pasteCaption(w)}, thay chỗ gắn (ví dụ: ngực trái).`),
        body: "gắn logo lên sản phẩm này, vị trí [chỗ gắn]",
      };
    case "stylize":
      return {
        intro: join(w.lead, "📋 CÁCH ĐIỆU LOGO (sau khi em đã gửi catalog)", `Chép tin bên dưới, ${paste(w)}, thay số in trên ảnh (ví dụ: 3 và 14) và số kiểu muốn xem (2 đến 12), rồi gửi.`),
        body: "cách điệu số [số mẫu], mỗi chất liệu [số lượng] kiểu",
      };
    case "price":
      return {
        intro: join(w.lead, "📋 TÍNH GIÁ", `Chép tin bên dưới, ${paste(w)}, thay số in trên catalog (hoặc mã chất liệu), bề ngang logo và số cái, rồi gửi.`),
        body: "tính giá số [số mẫu], logo rộng [bề ngang] cm, [số lượng] cái",
      };
  }
}

/** Chỉ thấy một ảnh (coi là ảnh mẫu) mà chưa biết logo nào. */
export function refSampleTemplate(w: Where): Template {
  return {
    intro: join(
      "Em mới thấy một ảnh nên coi đó là ảnh mẫu, còn thiếu logo cần làm.",
      `• Logo đã có trong hệ thống: chép tin bên dưới, ${paste(w)}, thay tên thương hiệu và gửi.`,
      `• Logo mới: gửi tiếp ảnh logo, kèm chữ "theo mẫu" và tên khách, thương hiệu (nhắn "mẫu lệnh theo mẫu" để xem tin mẫu).`,
    ),
    body: "theo mẫu, thương hiệu [tên thương hiệu]",
  };
}

/** Họ gửi ảnh mà không dặn gì. */
export function imageOnlyTemplate(w: Where): Template {
  return {
    intro: join(
      `Em đã nhận ảnh. Ảnh này là LOGO thì chép tin bên dưới, ${paste(w)}, thay 2 chỗ trong [ ] và gửi.`,
      '• Ảnh này là MẪU để làm theo: gửi tiếp ảnh logo, kèm chữ "theo mẫu" và tên khách, thương hiệu.',
      '• Ảnh này là sản phẩm cần gắn logo lên: nhắn "gắn logo lên sản phẩm này".',
    ),
    body: `toàn bộ chất liệu, ${NAMES}`,
  };
}
