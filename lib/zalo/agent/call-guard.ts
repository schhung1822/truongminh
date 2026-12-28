import { DEFAULT_STYLES, designMode, insideOf, MAX_STYLES } from "@/lib/design/stylize";
import { CREATE_TOOLS } from "../access";
import { approvalRequested, generatedImagesRequested } from "./care-text";
import { PRICE_ONLY_BLOCK, priceOnlyQuestion } from "./quote-text";

/**
 * Ba chốt xét LỜI CỦA NGƯỜI RA LỆNH trước khi chạy một lệnh AI chọn. Dùng chung cho vòng lệnh (loop.ts) và chế độ trò chuyện
 * (converse/run.ts), để đổi cách hỏi AI không làm mất chốt nào. Thuần.
 *  - Tin chỉ hỏi giá mà AI chọn lệnh tạo ảnh (D137): không chạy. Lệnh tạo ảnh tốn lượt và tiền AI, lại có lệnh chạy ngay không hỏi.
 *  - Kịch bản chăm sóc (D139): ảnh xưởng đã tạo là mẫu làm riêng cho từng khách, chỉ đưa vào bài đăng nhóm khi CHÍNH người ra lệnh nói
 *    tới (tin này, hoặc tin ngay trước khi tin này chỉ trả lời câu bot hỏi lại). AI tự bật cờ thì bỏ cờ, kịch bản vẫn lên bình thường.
 *  - Duyệt bài (D180) là cho bài tự đăng vào nhóm khách: chỉ khi họ nói "duyệt", không để AI hiểu "ok" thành duyệt.
 */
export function guardCall(tool: string, args: Record<string, unknown>, said: { command: string; before: string | null }): { block: string } | { args: Record<string, unknown> } {
  if (CREATE_TOOLS.has(tool) && priceOnlyQuestion(said.command)) return { block: PRICE_ONLY_BLOCK };
  if (tool === "len_kich_ban" && args.anh_da_tao != null && !generatedImagesRequested(said.command, said.before)) return { args: { ...args, anh_da_tao: false } };
  if (tool === "duyet_bai" && !approvalRequested(said.command, said.before, /^(true|1|co|có|yes)$/i.test(String(args.bo_duyet ?? "")))) {
    return { block: 'Người ra lệnh chưa nói rõ là duyệt bài nên chưa duyệt. Hỏi lại họ, ví dụ: anh/chị muốn duyệt thì nhắn "duyệt B1 B2".' };
  }
  return { args };
}

/* ---------- Một yêu cầu cách điệu là MỘT lệnh (D217) ---------- */

/**
 * Chế độ trò chuyện cho AI gọi nhiều lệnh trong một lượt. Xin 20 mẫu khi giới hạn là 12 thì AI tự chia thành 12 + 8: hai phiên không
 * biết nhau, nên nhắn trùng, đánh số trùng và ra mẫu na ná nhau. Hai hàm dưới giữ cho một yêu cầu cách điệu luôn là một lệnh.
 */
type StylizeCall = { /** cùng logo, cùng chất liệu, cùng kiểu (đổi bên trong hay tấm quanh logo, D219) */ target: string; /** cùng cả ghi chú: chỉ khác số mẫu */ same: string; count: number; /** không nói số lượng: làm bằng lượt trước (D220), chưa biết là bao nhiêu nên coi như đủ một lần */ open: boolean };

const STYLIZE_TOOLS: ReadonlySet<string> = new Set(["tao_thiet_ke", "tao_thiet_ke_tu_catalog", "phat_trien_mau"]);

function stylizeCall(tool: string, args: Record<string, unknown>): StylizeCall | null {
  if (!STYLIZE_TOOLS.has(tool)) return null;
  const word = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
  const note = word(args.ghi_chu);
  const inside = insideOf(word(args.cach));
  if (designMode({ product: word(args.san_pham), wantsIdeas: args.y_tuong === true || word(args.y_tuong) === "true", note, hasPins: tool !== "phat_trien_mau" && list(args.mau).length > 0, inside }) !== "stylize") return null;
  const picks = list(args.chon).map((c) => {
    const { anh, o } = (c && typeof c === "object" ? c : {}) as { anh?: unknown; o?: unknown };
    return [anh ?? null, list(o).map(Number)];
  });
  const target = JSON.stringify([tool, inside === true, word(args.logo), list(args.logos).map(word), picks, list(args.ma).map(word), list(args.chat_lieu).map(word), ...(tool === "phat_trien_mau" ? [list(args.mau).map(Number), list(args.tranh).map(Number), args.sua === true || word(args.sua) === "true", word(args.phien)] : [])]);
  const asked = Number(args.so_kieu);
  return { target, same: JSON.stringify([target, word(args.san_pham), note, args.anh_mau === true || word(args.anh_mau) === "true"]), ...(asked > 0 ? { count: Math.round(asked), open: false } : tool === "phat_trien_mau" ? { count: MAX_STYLES, open: true } : { count: DEFAULT_STYLES, open: false }) };
}

/**
 * Các lời gọi AI đưa ra cùng một lúc: những lời gọi cách điệu chỉ khác nhau số mẫu được gộp vào lời gọi đầu tiên (12 + 8 thành 20).
 * Trả về đúng số phần tử và thứ tự như đầu vào; `into` = lời gọi này đã gộp vào lời gọi thứ mấy, không chạy nữa.
 */
export function joinStylizeCalls(calls: readonly { name: string; args: Record<string, unknown> }[]): { args: Record<string, unknown>; into?: number }[] {
  const first = new Map<string, number>();
  const out: { args: Record<string, unknown>; into?: number }[] = [];
  for (const [i, c] of calls.entries()) {
    const s = stylizeCall(c.name, c.args);
    const into = s ? first.get(s.same) : undefined;
    out.push(into === undefined ? { args: c.args } : { args: c.args, into });
    if (!s) continue;
    if (into === undefined) first.set(s.same, i);
    else {
      const kept = stylizeCall(calls[into].name, out[into].args)!;
      // "bằng lượt trước" thì không cộng được với con số nào: giữ lời gọi đầu, bỏ lời gọi lặp
      if (!kept.open && !s.open) out[into] = { args: { ...out[into].args, so_kieu: kept.count + s.count } };
    }
  }
  return out;
}

/** Sổ của một lượt: chặn lời gọi cách điệu thêm cho cùng logo và chất liệu khi tổng số mẫu vượt giới hạn một lần. */
export function stylizeLedger(): { check: (tool: string, args: Record<string, unknown>) => string | null; add: (tool: string, args: Record<string, unknown>) => void } {
  const done = new Map<string, number>();
  return {
    check(tool, args) {
      const s = stylizeCall(tool, args);
      const before = s ? (done.get(s.target) ?? 0) : 0;
      if (!s || before === 0 || before + s.count <= MAX_STYLES) return null;
      return `Chưa chạy: một lần tối đa ${MAX_STYLES} mẫu cách điệu cho mỗi chất liệu, mà lượt này đã gọi cho đúng logo và chất liệu này rồi (kết quả ở trên). Đừng gọi thêm. Họ muốn nhiều hơn thì mời họ nhắn tiếp khi đã nhận ảnh.`;
    },
    add(tool, args) {
      const s = stylizeCall(tool, args);
      if (s) done.set(s.target, (done.get(s.target) ?? 0) + s.count);
    },
  };
}
