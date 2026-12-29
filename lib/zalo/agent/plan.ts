/**
 * Phần thuần của việc "làm theo mẫu khách từng ưng" và quy tắc xác nhận trước khi tốn lượt (docs/DECISIONS.md D129).
 * Không đụng CSDL: nhận dữ liệu lịch sử đã đọc sẵn, xếp hạng chất liệu, lập kế hoạch, viết câu hỏi xác nhận. Có test.
 */
import type { SizeWish } from "@/lib/design/logo-size";
import type { OnProductSource } from "@/lib/design/on-product";
import type { LogoPlacement } from "@/lib/design/placement";
import { fold } from "../text";

/** Một dấu vết cho thấy khách ưng một chất liệu. */
export type MaterialSignal = {
  materialId: string;
  code: string;
  name: string;
  /** chất liệu còn bật và còn ảnh tham chiếu (không thì không tạo ảnh được) */
  usable: boolean;
  /**
   * design = được chọn làm thiết kế sau khi xem catalog; quote_sent = đã gửi báo giá; quote_won = khách đã chốt;
   * favorite = nằm trong thư mục Yêu thích của khách (D190): chính chất liệu đó, hoặc một mẫu cách điệu / thiết kế trên chất liệu đó
   */
  source: "design" | "quote_sent" | "quote_won" | "favorite";
  /** đúng logo đang làm (ưu tiên hơn dấu vết ở logo khác của cùng khách) */
  sameLogo: boolean;
  at: number;
};

export type RankedMaterial = { materialId: string; code: string; name: string; score: number; times: number; won: boolean; /** nằm trong thư mục Yêu thích của khách (D190) */ liked?: boolean; lastAt: number };

const WEIGHT: Record<MaterialSignal["source"], number> = { design: 1, quote_sent: 2, favorite: 3, quote_won: 4 };

/**
 * Xếp hạng chất liệu khách từng ưng: chốt báo giá nặng nhất, rồi thư mục Yêu thích, rồi gửi báo giá, rồi chọn làm thiết kế; dấu vết ở đúng logo
 * đang làm được cộng thêm. Bằng điểm thì cái gần đây hơn đứng trước. Chất liệu không còn dùng được bị loại.
 */
export function rankMaterials(signals: MaterialSignal[]): RankedMaterial[] {
  const by = new Map<string, RankedMaterial>();
  for (const s of signals) {
    if (!s.usable) continue;
    const cur = by.get(s.materialId) ?? { materialId: s.materialId, code: s.code, name: s.name, score: 0, times: 0, won: false, lastAt: 0 };
    cur.score += WEIGHT[s.source] + (s.sameLogo ? 1 : 0);
    cur.times += 1;
    cur.won ||= s.source === "quote_won";
    if (s.source === "favorite") cur.liked = true;
    cur.lastAt = Math.max(cur.lastAt, s.at);
    by.set(s.materialId, cur);
  }
  return [...by.values()].sort((a, b) => b.score - a.score || b.lastAt - a.lastAt || a.code.localeCompare(b.code));
}

/** Số chất liệu tối đa lấy từ lịch sử cho một lần làm lại (mỗi chất liệu x số phương án = số ảnh, mỗi ảnh một lượt). */
export const HISTORY_MAX_MATERIALS = 4;
/** Khách chưa từng chọn chất liệu nào nhưng có mẫu Pinterest đã thích: nhờ AI chọn ngần này chất liệu hợp logo và mẫu. */
export const HISTORY_AI_MATERIALS = 3;
/** Câu hỏi xác nhận chỉ kể số lượt khi việc tốn hơn ngần này ảnh (D163); số lượt KHÔNG còn là lý do để hỏi (D174). */
export const FEW_TASKS = 4;

/**
 * Một logo nằm trong ảnh gửi ở cuộc chat (D202, D209), đã chốt lúc lập việc: ảnh nào, vùng nào của ảnh (phần trăm), tên sẽ lưu, lời
 * tả để vẽ lại và các thứ phải bỏ. `clean` = ảnh đã là tệp logo sạch của riêng logo này, lưu nguyên không vẽ lại. `unseen` = KHÔNG
 * model nào nhìn ảnh này (lệnh luu_logo do model chỉ đọc chữ gọi, D209): lưu nguyên ảnh, và logo có phải dạng nhãn hay không thì để
 * AI xét ở lần tạo ảnh đầu tiên (D191) thay vì coi `badge` là đã chốt.
 */
export type PhotoLogoItem = {
  imageMessageId: string;
  brandName: string;
  describe: string;
  ignore: string;
  region: [number, number, number, number] | null;
  badge: boolean;
  clean: boolean;
  unseen?: boolean;
};

/**
 * Việc tạo ảnh đã chốt đủ tham số, lưu được vào CSDL để chờ xác nhận rồi chạy đúng như vậy (AI không phải nhắc lại tham số,
 * nên không thể "nhớ nhầm" giữa lúc hỏi và lúc làm).
 */
export type SinglePlanExec =
  /**
   * `size` (D225, mọi việc catalog): cỡ thật của logo người ra lệnh nói; bỏ trống = ảnh do AI vẽ như thường. `sizeCost` chỉ còn trong
   * các việc lập trước D227 (khi ảnh đúng cỡ chưa tốn lượt), không còn được đọc.
   */
  | { kind: "catalog_ai"; logoId: string; size?: SizeWish; sizeCost?: number }
  | { kind: "catalog_sheets"; logoId: string; sheetIds: string[]; size?: SizeWish; sizeCost?: number }
  | { kind: "catalog_all"; logoId: string; size?: SizeWish; sizeCost?: number }
  /** logo chưa có trong hệ thống: lấy ảnh vừa gửi trong cuộc chat, tạo khách/thương hiệu/logo lúc chạy */
  | { kind: "catalog_new_logo"; imageMessageId: string; customerName: string; brandName: string; /** thư mục khách của nhóm (D171): có thì dùng đúng khách này, không tìm theo tên */ customerId?: string; mode: "ai" | "sheets" | "all"; sheetIds: string[]; size?: SizeWish; sizeCost?: number }
  /**
   * catalog cho các logo nằm trong ẢNH CHỤP (D202): mỗi mục là một logo bước phân tích đã nhìn thấy. Lúc chạy, từng logo được cắt
   * khỏi ảnh `imageMessageId` (vùng `region`, phần trăm của ảnh), vẽ lại sạch theo lời tả `describe` / `ignore`, lưu thành logo của
   * thương hiệu `brandName`, rồi làm một catalog riêng. Mỗi logo một việc, một album.
   */
  | {
      kind: "catalog_photo_logos";
      items: PhotoLogoItem[];
      customerName: string;
      customerId?: string;
      mode: "ai" | "sheets" | "all";
      sheetIds: string[];
      size?: SizeWish;
      sizeCost?: number;
    }
  /**
   * LƯU các logo nằm trong ảnh gửi ở cuộc chat vào thư mục khách mà KHÔNG tạo ảnh catalog nào (D209: "lưu lại các logo này"). Từng
   * logo được tách như ở catalog_photo_logos (logo trong ảnh chụp thì cắt và vẽ lại sạch, tệp logo sạch thì lưu nguyên), lưu thành
   * logo của thương hiệu `brandName`. Xong thì báo lại danh sách đã lưu, kèm ảnh các logo vừa vẽ lại để người ra lệnh kiểm. Không
   * logo nào phải vẽ lại thì lưu xong ngay trong lượt, không chạy nền.
   */
  /** `originalOf` (D211): lưu xong thì đặt logo đó làm LOGO GỐC của thương hiệu này; null = tự lấy tên theo thư mục; bỏ trống = không đặt. */
  | { kind: "save_logos"; items: PhotoLogoItem[]; customerName: string; customerId?: string; originalOf?: string | null }
  /**
   * `productIdeas` (D153): người ra lệnh xin ý tưởng thay vì nêu sản phẩm. Khóa là id chất liệu, giá trị là các sản phẩm AI
   * đề xuất cho chất liệu đó, mỗi sản phẩm một ảnh (thay cho các phương án của cùng một sản phẩm). Chốt sẵn ở đây để lúc người
   * ra lệnh đồng ý, bot làm đúng các sản phẩm đã nêu trong câu hỏi xác nhận.
   */
  /**
   * `stylize` (D154): CÁCH ĐIỆU thay vì đặt lên sản phẩm; giá trị là số kiểu khắc / cắt trong một ảnh, mỗi chất liệu một ảnh.
   * Khi có trường này thì productType, variants, pinIds và productIdeas không dùng.
   * `samples` (D218): phát triển tiếp từ các mẫu cách điệu đã gửi mà họ chọn theo số, thay vì chỉ từ logo.
   * `inside`, `refMessageIds` (D219): chỉ đổi phần cắt khắc bên trong hình logo; các tin mang ảnh mẫu họ gửi để làm theo phong cách.
   * `plate` (D222): đặt logo trên tấm, nhãn, khung vì họ xin như vậy. Không có cả hai cờ = tự do, mỗi mẫu một lối.
   * `like` (D220): "tiếp tục đi" không chọn mẫu nào, làm thêm ý mới cho lượt có ảnh này (cùng mẫu gốc và ảnh mẫu của lượt đó, nếu có).
   * `fix` (D221): SỬA đúng các mẫu ở `samples` theo `note`, mỗi mẫu một mẫu mới. `avoid` (D221): các mẫu họ bảo bỏ, ý mới tránh kiểu đó.
   */
  | { kind: "design_catalog"; parentSessionId: string; materialIds: string[]; productType: string; variants: number; note: string; productIdeas?: Record<string, string[]>; stylize?: number; inside?: boolean; plate?: boolean; refMessageIds?: string[]; /** các mẫu đã chọn viết sẵn ("Mẫu 14: mã - tên"), để lời nhận việc nhắc lại (D155) */ labels?: string[] }
  | { kind: "design_direct"; logoId: string; materialIds: string[]; pinIds: string[]; productType: string; variants: number; note: string; productIdeas?: Record<string, string[]>; stylize?: number; inside?: boolean; plate?: boolean; refMessageIds?: string[]; labels?: string[]; samples?: { imageId: string; panel: number; number: number }[]; like?: string; fix?: boolean; avoid?: { number: number; name: string; desc: string }[] }
  | { kind: "design_pins"; logoId: string; pinIds: string[]; materialCount: number; productType: string; variants: number; note: string }
  /**
   * làm logo theo ẢNH MẪU tham chiếu gửi trong cuộc chat (D147). `logoId` = logo đã có trong hệ thống; null = logo MỚI, lấy từ
   * ảnh `newLogo.imageMessageId` (tạo khách/thương hiệu/logo lúc chạy). `sampleMessageId` = tin mang ảnh mẫu.
   */
  | {
      kind: "ref_logo";
      logoId: string | null;
      newLogo: { imageMessageId: string; customerName: string; brandName: string; customerId?: string } | null;
      sampleMessageId: string;
      materialIds: string[];
      colorFrom: "sample" | "logo";
      variants: number;
      note: string;
      /** biến tấu logo theo bố cục của mẫu (D204); việc lập từ trước khi có kiểu này thì bỏ trống = giữ nguyên logo */
      restyle?: boolean;
      /** câu nói bot đã lấy ảnh nào làm logo, ảnh nào làm mẫu; nhắc lại trong lời nhận việc vì không còn hỏi trước (D163) */
      picked?: string;
    }
  /**
   * gắn logo lên sản phẩm (D147, mở rộng D194): hình nguồn là các ảnh logo đã tạo của phiên `parentSessionId` (`sourceImageIds`)
   * hoặc logo gốc (`useLogo`, khi đó `logoId` bắt buộc); sản phẩm là ảnh gửi trong cuộc chat (`productMessageId`), mẫu Pinterest,
   * hoặc mô tả để AI tự tạo ảnh sản phẩm (`generate`); `placement` = vùng / cỡ đọc từ lời nói về vị trí.
   */
  | {
      kind: "on_product";
      parentSessionId: string | null;
      logoId: string;
      sourceImageIds: string[];
      useLogo: boolean;
      /** hình chọn theo số mẫu của lượt ảnh bot vừa gửi (mẫu cách điệu = một ô, ảnh thiết kế = cả ảnh), D194 */
      extraSources?: OnProductSource[];
      /** ảnh gửi kèm lệnh là HÌNH CẦN GẮN ("gắn hình này lên áo khoác gió"), lưu vào kho rồi dùng như ảnh bất kỳ (D194) */
      sourceMessageId?: string | null;
      productMessageId: string | null;
      pinIds: string[];
      generate: string | null;
      placement?: LogoPlacement;
      productName: string;
      note: string;
    }
  /** đăng NGAY một bài chăm sóc vào nhóm khách (D138): không tốn lượt tạo ảnh nhưng không rút lại được, nên cũng hỏi xác nhận */
  | { kind: "care_publish"; postId: string; groupName: string };

/**
 * `many` (D208): MỘT lệnh làm cùng một việc cho NHIỀU logo ("làm cả hai đi", "làm catalog cho các logo trên"). Mỗi mục là một việc
 * tạo ảnh đã chốt đủ tham số, chạy lần lượt; mỗi việc giao thành một album riêng kèm tên logo. `labels[i]` = tên logo của mục i,
 * để lời nhận việc nói rõ từng logo. Cả lệnh chỉ kiểm hạn mức một lần và chỉ hỏi xác nhận một lần.
 */
export type PlanExec = SinglePlanExec | { kind: "many"; items: SinglePlanExec[]; labels: string[] };

/** Việc đang chờ thuộc nhóm việc nào của bot (để kiểm vai trò của bot khi người ra lệnh đồng ý). */
export function execCapability(exec: PlanExec): "IMAGES" | "CARE" {
  return exec.kind === "care_publish" ? "CARE" : "IMAGES";
}

/** Câu chốt của lời nhận việc: ảnh xong thì gửi lại cuộc chat này. Việc gửi sang nhóm khác thay câu này bằng tên nhóm (tools.ts). */
export const DONE_TAIL = "Xong em gửi lại ngay đây.";

/**
 * Gộp lời nhận việc của từng logo trong một lệnh làm cho nhiều logo (D208) thành MỘT tin: một dòng mở đầu, mỗi logo một dòng, một
 * câu chốt. `said[i]` là câu việc thứ i trả về: mở đầu bằng "Dạ em nhận rồi" khi đã bắt đầu, còn lại là lý do chưa làm được.
 */
export function joinStarted(said: readonly string[], labels: readonly string[]): string {
  const lines = said.map((s, i) => {
    const started = /^Dạ em nhận rồi/.test(s);
    let body = s
      .replace(/^Dạ em nhận rồi(?: ạ)?[.,]\s*/, "")
      .replace(DONE_TAIL, "")
      .replace(/\s+/g, " ")
      .trim();
    body = body ? body[0].toUpperCase() + body.slice(1) : started ? "Em đang làm." : "Chưa làm được.";
    const label = (labels[i] ?? "").trim();
    // câu đã nêu tên logo thì không nhắc lại
    if (label && !plain(body).includes(plain(label))) body = `${label}: ${started ? body : `chưa làm được. ${body}`}`;
    return { started, body };
  });
  const ok = lines.filter((l) => l.started).length;
  const list = lines.map((l) => `• ${l.body}`).join("\n");
  if (ok === 0) return `Em chưa bắt đầu được việc nào ạ:\n${list}`;
  const head = ok === lines.length ? `Dạ em nhận rồi ạ, em làm cho ${ok} logo:` : `Dạ em nhận ${ok} trong ${lines.length} logo ạ:`;
  return `${head}\n${list}\nMỗi logo em gửi thành một album riêng kèm tên logo. ${DONE_TAIL}`;
}

/** Nhóm Zalo nhận kết quả thay cho cuộc chat đã ra lệnh (D151: nhắn riêng cho bot "làm ... rồi gửi vào nhóm X"). */
export type DeliveryTarget = { chatId: string; name: string };

const plain = (s: string) => fold(s).replace(/\s+/g, " ").trim();

/**
 * Các nhóm khớp với tên người ra lệnh nói ("nhóm Gió", "gio", "Cà phê Gió"): không phân biệt dấu, hoa thường, bỏ chữ "nhóm" ở
 * đầu. Có nhóm trùng ĐÚNG tên thì chỉ lấy các nhóm đó; không thì lấy các nhóm có tên CHỨA cụm đã nói (từ 2 ký tự). Nơi gọi chỉ
 * gửi khi kết quả có đúng một nhóm: không nhóm nào hoặc nhiều nhóm thì hỏi lại, không đoán (ảnh gửi nhầm nhóm khách không rút lại được).
 */
export function matchGroups<T extends { name: string }>(groups: T[], said: string): T[] {
  const want = plain(said).replace(/^nhom( |$)/, "");
  if (!want) return [];
  const exact = groups.filter((g) => plain(g.name) === want || plain(g.name).replace(/^nhom /, "") === want);
  if (exact.length > 0) return exact;
  return want.length >= 2 ? groups.filter((g) => plain(g.name).includes(want)) : [];
}

export type PendingPlan = {
  exec: PlanExec;
  /** nhóm nhận kết quả, chốt từ lúc hỏi xác nhận để khi đồng ý vẫn gửi đúng nhóm đó; trống = về cuộc chat đã ra lệnh */
  target?: DeliveryTarget | null;
  /** câu tả việc sẽ làm, dùng lại khi nhắc người ra lệnh và khi đưa vào bối cảnh cho AI */
  summary: string;
  /** số lượt (tác vụ AI) ước tính */
  tasks: number;
  createdAt: string;
};

/** Việc chờ xác nhận quá lâu thì bỏ: người ra lệnh nhắn "ok" một tiếng sau có thể đang nói chuyện khác. */
export const PENDING_MAX_AGE_MS = 30 * 60_000;

export function pendingAlive(p: PendingPlan | null | undefined, now = Date.now()): p is PendingPlan {
  if (!p) return false;
  const at = Date.parse(p.createdAt);
  return !Number.isNaN(at) && now - at <= PENDING_MAX_AGE_MS;
}

/**
 * Có phải hỏi xác nhận trước khi chạy không (D174). Mặc định là KHÔNG: bot báo lại việc mình nhận rồi làm luôn, dù tạo bao
 * nhiêu ảnh, dù tên thương hiệu do bot tự đọc từ ảnh (người ra lệnh trả lời vào tin báo để sửa tên). Số ảnh đã được chặn bằng hạn
 * mức ngay khi lập kế hoạch. Chỉ còn hỏi khi làm nhầm là hỏng việc chứ không chỉ tốn lượt: ảnh định dùng đã gửi từ lâu
 * (`oldImage`, D158), hoặc bot tự suy ra mà kết quả gửi thẳng sang một nhóm khác (`toGroup`), đã gửi thì không rút lại được.
 */
export function needsConfirm(input: { tasks: number; inferred: boolean; oldImage?: boolean; toGroup?: boolean }): boolean {
  return !!input.oldImage || (!!input.toGroup && input.inferred);
}

export type HistoryPlan =
  | { kind: "materials"; materials: RankedMaterial[]; pinIds: string[] }
  | { kind: "pins"; pinIds: string[] }
  | { kind: "none" };

/**
 * Lập kế hoạch "làm theo mẫu khách từng ưng": có chất liệu từng ưng thì thiết kế đúng các chất liệu đó (kèm mẫu Pinterest
 * đã thích làm phong cách, nếu có); chưa có chất liệu nào nhưng có mẫu Pinterest thì nhờ AI chọn chất liệu theo mẫu;
 * không có gì thì không lập được.
 */
export function planFromHistory(ranked: RankedMaterial[], favoritePinIds: string[], maxPins: number): HistoryPlan {
  const pinIds = [...new Set(favoritePinIds)].slice(0, maxPins);
  if (ranked.length > 0) return { kind: "materials", materials: ranked.slice(0, HISTORY_MAX_MATERIALS), pinIds };
  if (pinIds.length > 0) return { kind: "pins", pinIds };
  return { kind: "none" };
}

/** "3 lần", "đã chốt báo giá": lý do một chất liệu được chọn, viết cho người đọc. */
export function whyMaterial(m: RankedMaterial): string {
  return m.won ? "đã chốt báo giá" : m.liked ? "trong thư mục Yêu thích" : `chọn ${m.times} lần`;
}

/** Câu hỏi xác nhận gửi người ra lệnh. Việc ít ảnh (hỏi vì lý do khác) thì không kể số lượt (D163). */
export function confirmQuestion(p: PendingPlan, quotaLeft: number | null): string {
  const quota = quotaLeft === null ? "" : ` (hôm nay còn ${quotaLeft} lượt)`;
  const cost = p.tasks > FEW_TASKS ? `Tốn khoảng ${p.tasks} lượt tạo ảnh${quota}. ` : "";
  return `${p.summary}\n${cost}Anh/chị nhắn "ok" để em làm, hoặc nói cần đổi gì ạ.`;
}
