/**
 * Hai ảnh gửi cho MỘT lệnh "làm logo theo mẫu" (docs/DECISIONS.md D203): một ảnh là logo cần làm, ảnh kia là mẫu để làm theo.
 * Ca thật: người trong nhóm gửi một album hai ảnh (ảnh chụp nhãn mẫu và bản vẽ logo) rồi nhắn "làm tương tự logo hình 1 với hình 2".
 * Trợ lý lại lấy logo nó làm hôm trước trong nhóm đem làm theo, coi một trong hai ảnh là mẫu và bỏ hẳn ảnh kia, nên kết quả không
 * liên quan gì tới yêu cầu. File thuần (không đụng CSDL/mạng), có test; nơi dùng là lệnh tao_logo_theo_mau ở tools.ts.
 */
import { fold } from "../text";
import type { ImageKind } from "./mcp/manifest";

export type PairImage = {
  /** vừa gửi (trong 10 phút), gửi kèm lệnh, hoặc là ảnh người ra lệnh trả lời vào */
  fresh: boolean;
  /** trợ lý đã dùng ảnh này cho một việc trước đó (ảnh mẫu của lượt trước, ảnh đã làm catalog) */
  used: boolean;
  /** loại ảnh theo điều bước phân tích (D200) đã NHÌN; bỏ trống = chưa ai nhìn ảnh này */
  kind?: ImageKind;
};

/**
 * Vai hai ảnh theo điều bước phân tích đã nhìn. true = ảnh mới nhất là MẪU, ảnh trước nó là logo; false = ảnh mới nhất là LOGO;
 * undefined = chưa kết luận được (thiếu một ảnh chưa ai nhìn, hoặc hai ảnh cùng loại).
 */
export function swapFromKinds(newest: ImageKind | undefined, older: ImageKind | undefined): boolean | undefined {
  if (newest === "MAU_THAM_CHIEU" && older === "LOGO") return true;
  if (newest === "LOGO" && older === "MAU_THAM_CHIEU") return false;
  return undefined;
}

/** Loại ảnh không thể là logo hay mẫu của lệnh này. */
const OUTSIDE: readonly ImageKind[] = ["SAN_PHAM", "ANH_TRO_LY_GUI", "KHAC"];

/**
 * Hai ảnh gần nhất có phải MỘT CẶP (logo mới + mẫu) của chính lệnh này không. Là một cặp thì trợ lý không được lấy logo đã có
 * (logo đang làm dở trong nhóm, logo AI tự điền) thế vào chỗ ảnh logo vừa gửi.
 * `rolesGiven` = đã biết ảnh nào là logo, ảnh nào là mẫu (người ra lệnh nói, hoặc bước phân tích nhìn ra).
 */
export function isCommandPair(newest: PairImage, older: PairImage, rolesGiven: boolean): boolean {
  // AI đã nhìn và thấy một ảnh là thứ khác hẳn (sản phẩm, ảnh trợ lý gửi, ảnh chụp màn hình): không phải cặp logo và mẫu
  if ([newest.kind, older.kind].some((k) => k && OUTSIDE.includes(k))) return false;
  if (newest.kind && older.kind) return swapFromKinds(newest.kind, older.kind) !== undefined;
  if (rolesGiven) return true;
  // ảnh trợ lý đã dùng rồi là chuyện của việc trước: "làm theo mẫu này nữa" nói về logo đang làm, không phải một logo mới
  if (newest.used || older.used) return false;
  return newest.fresh && older.fresh;
}

const words = (s: string) => ` ${fold(s.normalize("NFC")).replace(/[^a-z0-9]+/g, " ").trim()} `;

/**
 * Người ra lệnh có tự nói tới một trong các tên này không (tên thương hiệu, mã L), so theo từ, không phân biệt dấu và hoa thường.
 * Không biết họ nói gì (`said` bỏ trống) thì coi như có, để không gạt đi điều mình không kiểm được.
 */
export function namedInWords(said: string | null | undefined, names: readonly (string | null | undefined)[]): boolean {
  if (said == null) return true;
  const hay = words(said);
  return names.some((n) => {
    const needle = n ? words(n) : " ";
    return needle.trim().length > 0 && hay.includes(needle);
  });
}
