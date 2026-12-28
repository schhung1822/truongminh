import type { ZaloBotAccess } from "@/generated/prisma/enums";

/**
 * Quyền dùng bot Zalo của một tài khoản web (docs/DECISIONS.md D133). File thuần, dùng được ở cả máy chủ lẫn trình duyệt.
 * Bot luôn chạy dưới quyền của tài khoản web gắn với người ra lệnh (vai trò, khách mình phụ trách, hạn mức ngày); mức ở đây
 * chỉ quyết định người đó được nhờ bot làm tới đâu.
 */

/** Thứ tự hiện trong ô chọn: mức hay dùng nhất đứng trước. */
export const BOT_ACCESS_LEVELS = ["FULL", "LOOKUP", "NONE"] as const satisfies readonly ZaloBotAccess[];

export const BOT_ACCESS_LABELS: Record<ZaloBotAccess, string> = {
  FULL: "Đầy đủ",
  LOOKUP: "Chỉ tra cứu",
  NONE: "Không dùng bot",
};

export const BOT_ACCESS_DESC: Record<ZaloBotAccess, string> = {
  FULL: "Tra cứu, tính giá, tạo catalog, ảnh thiết kế, logo theo ảnh mẫu và ảnh gắn logo lên sản phẩm (ảnh tính vào hạn mức ngày của người đó), lưu logo khách gửi vào thư mục khách và đặt logo gốc của thương hiệu, lên và đăng kịch bản chăm sóc nhóm.",
  LOOKUP: "Tìm khách, xem lịch sử, so ảnh với logo đã lưu của khách, tính giá và lưu báo giá, hỏi kỹ thuật, gửi lại ảnh cũ, lưu mẫu khách ưng vào thư mục Yêu thích, xem kịch bản chăm sóc. Không tạo ảnh mới, không lưu logo mới hay đặt logo gốc, không sửa hay đăng kịch bản.",
  NONE: "Bot không nhận lệnh của người này, mã ghép nối không dùng được.",
};

export function isBotAccess(v: unknown): v is ZaloBotAccess {
  return (BOT_ACCESS_LEVELS as readonly unknown[]).includes(v);
}

/**
 * Các lệnh của trợ lý tạo ra ảnh MỚI (tốn lượt tạo ảnh, tốn tiền AI): chỉ quyền Đầy đủ mới chạy được. "xac_nhan" chạy việc
 * đang chờ xác nhận, mà việc chờ xác nhận nào cũng là tạo ảnh. "luu_logo" (D209) thêm logo mới vào thư mục khách và vẽ lại logo
 * nằm trong ảnh chụp (mỗi logo một lượt), còn "dat_logo_goc" (D211) đổi logo nào được dùng cho cả thương hiệu (và lưu ảnh gửi
 * kèm thành logo), nên hai lệnh ấy cũng thuộc danh sách này. Có test đối chiếu danh sách này với lib/zalo/agent/tools.ts.
 */
export const CREATE_TOOLS: ReadonlySet<string> = new Set(["tao_theo_lich_su", "tao_thiet_ke", "tao_catalog", "tao_catalog_tu_anh_chup", "luu_logo", "dat_logo_goc", "tao_thiet_ke_tu_catalog", "phat_trien_mau", "tao_logo_theo_mau", "gan_logo_len_san_pham", "sua_thuong_hieu", "xac_nhan"]);

/**
 * Các lệnh thay đổi kịch bản chăm sóc nhóm (D138): viết bài bằng AI, sửa, thêm, bỏ, đăng vào nhóm khách. Cũng chỉ quyền Đầy đủ
 * mới chạy được; quyền Chỉ tra cứu vẫn XEM được kịch bản (xem_kich_ban).
 */
export const CARE_WRITE_TOOLS: ReadonlySet<string> = new Set(["len_kich_ban", "sua_bai", "them_bai", "bo_bai", "dang_bai", "duyet_bai"]);

/** Tài khoản này có được ra lệnh cho bot không: còn hoạt động và quyền khác "Không dùng bot". */
export function canUseBot(user: { isActive: boolean; zaloBotAccess: ZaloBotAccess } | null | undefined): boolean {
  return !!user && user.isActive && user.zaloBotAccess !== "NONE";
}

/** Với quyền này, trợ lý có được chạy lệnh `tool` không. */
export function toolAllowed(access: ZaloBotAccess, tool: string): boolean {
  if (access === "NONE") return false;
  return access === "FULL" || (!CREATE_TOOLS.has(tool) && !CARE_WRITE_TOOLS.has(tool));
}
