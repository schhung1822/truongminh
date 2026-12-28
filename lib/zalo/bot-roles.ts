/**
 * Vai trò của một BOT Zalo (docs/DECISIONS.md D138). File thuần, dùng được ở cả máy chủ lẫn trình duyệt.
 *
 * Bot là người đứng giữa: nhân viên ra lệnh trong Zalo, bot thao tác trên hệ thống rồi trả kết quả về đúng cuộc chat. Như một
 * người dùng, mỗi bot có một vai trò, và vai trò quyết định bot được làm NHÓM VIỆC nào. Quyền thực tế của một lệnh là phần
 * giao của ba lớp, lớp nào cũng do máy chủ kiểm, không phó mặc cho AI:
 *   1. vai trò của bot (file này): bot này có nhận loại việc đó không;
 *   2. quyền dùng bot của người ra lệnh (lib/zalo/access.ts): người này được nhờ bot làm tới đâu;
 *   3. quyền của tài khoản web gắn với người ra lệnh: các hàm nghiệp vụ tự kiểm (khách mình phụ trách, hạn mức ngày...).
 * Vai trò còn quyết định bot được dặn những lệnh nào: bot chỉ lo một việc thì lời dặn ngắn hơn, rẻ hơn và ít chọn nhầm lệnh.
 */

/** Nhóm việc của trợ lý. */
export const CAPABILITIES = ["LOOKUP", "IMAGES", "QUOTE", "CARE"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_LABEL: Record<Capability, string> = {
  LOOKUP: "Tra cứu",
  IMAGES: "Tạo ảnh",
  QUOTE: "Báo giá",
  CARE: "Chăm sóc nhóm",
};

export const CAPABILITY_DESC: Record<Capability, string> = {
  LOOKUP: "tìm khách, xem lịch sử, so ảnh với logo đã lưu của khách, tiến độ, hạn mức, hỏi kỹ thuật, xem thông tin chất liệu, gửi lại ảnh cũ, ghi nhớ và tìm lại chuyện cũ của nhóm",
  IMAGES: "tạo catalog, ảnh thiết kế, logo theo ảnh mẫu, gắn logo lên sản phẩm, lưu logo khách gửi vào thư mục khách, đặt logo gốc của thương hiệu, lưu mẫu khách ưng vào thư mục Yêu thích",
  QUOTE: "tính giá và lưu báo giá",
  CARE: "lên, sửa và đăng kịch bản chăm sóc nhóm",
};

/**
 * Lệnh nào thuộc nhóm việc nào. Lệnh mới của trợ lý PHẢI được khai ở đây (có test đối chiếu với lib/zalo/agent/tools.ts);
 * "xac_nhan" và "huy" không nằm trong bảng vì chúng theo việc đang chờ xác nhận.
 */
export const TOOL_CAPABILITY: Record<string, Capability> = {
  tim_khach: "LOOKUP",
  xem_lich_su: "LOOKUP",
  tim_logo_giong: "LOOKUP",
  gui_lai_anh: "LOOKUP",
  gui_mau_pinterest: "LOOKUP",
  tien_do: "LOOKUP",
  han_muc: "LOOKUP",
  hoi_kien_thuc: "LOOKUP",
  xem_chat_lieu: "LOOKUP",
  ghi_nho: "LOOKUP",
  tim_tin_cu: "LOOKUP",
  tao_theo_lich_su: "IMAGES",
  tao_thiet_ke: "IMAGES",
  tao_catalog: "IMAGES",
  tao_catalog_tu_anh_chup: "IMAGES",
  luu_logo: "IMAGES",
  dat_logo_goc: "IMAGES",
  tao_thiet_ke_tu_catalog: "IMAGES",
  phat_trien_mau: "IMAGES",
  tao_logo_theo_mau: "IMAGES",
  gan_logo_len_san_pham: "IMAGES",
  sua_thuong_hieu: "IMAGES",
  luu_yeu_thich: "IMAGES",
  tinh_gia: "QUOTE",
  luu_bao_gia: "QUOTE",
  xem_kich_ban: "CARE",
  len_kich_ban: "CARE",
  sua_bai: "CARE",
  them_bai: "CARE",
  bo_bai: "CARE",
  dang_bai: "CARE",
  duyet_bai: "CARE",
};

/** Thứ tự hiện trong ô chọn. */
export const BOT_ROLES = ["FULL", "SALES", "CARE", "LOOKUP", "SILENT"] as const;
export type BotRole = (typeof BOT_ROLES)[number];
export const DEFAULT_BOT_ROLE: BotRole = "FULL";

export const BOT_ROLE_LABEL: Record<BotRole, string> = {
  FULL: "Trợ lý đầy đủ",
  SALES: "Trợ lý bán hàng",
  CARE: "Chăm sóc nhóm",
  LOOKUP: "Chỉ tra cứu",
  SILENT: "Chỉ gửi tin",
};

export const BOT_ROLE_CAPS: Record<BotRole, readonly Capability[]> = {
  FULL: CAPABILITIES,
  SALES: ["LOOKUP", "IMAGES", "QUOTE"],
  CARE: ["CARE"],
  LOOKUP: ["LOOKUP"],
  SILENT: [],
};

export const BOT_ROLE_DESC: Record<BotRole, string> = {
  FULL: "Nhận mọi loại việc: tra cứu, tạo ảnh, báo giá, chăm sóc nhóm.",
  SALES: "Dành cho bot ở nhóm khách: tra cứu, tạo catalog và ảnh thiết kế, tính giá. Không đụng tới kịch bản chăm sóc.",
  CARE: "Chỉ lo kịch bản chăm sóc nhóm: lên, sửa, đăng bài. Không tra khách, không tạo ảnh, không báo giá.",
  LOOKUP: "Chỉ trả lời tra cứu: tìm khách, lịch sử, tiến độ, hỏi kỹ thuật. Không tạo gì mới.",
  SILENT: "Không nhận lệnh nào. Bot chỉ dùng để gửi: bài chăm sóc tới giờ, mẫu Pinterest mới, ảnh gửi từ web.",
};

export function isBotRole(v: unknown): v is BotRole {
  return (BOT_ROLES as readonly unknown[]).includes(v);
}

/** Vai trò đọc từ CSDL/cấu hình; giá trị lạ (dòng cũ, gõ tay) thì coi là Đầy đủ để không vô tình khóa bot đang chạy. */
export function botRoleOf(v: unknown): BotRole {
  return isBotRole(v) ? v : DEFAULT_BOT_ROLE;
}

export function roleHas(role: BotRole, cap: Capability): boolean {
  return BOT_ROLE_CAPS[role].includes(cap);
}

/**
 * Bot vai trò này có được chạy lệnh `tool` không. `pendingCap` = nhóm việc của việc đang chờ xác nhận (cho "xac_nhan").
 * "huy" lúc nào cũng được. Lệnh chưa khai trong TOOL_CAPABILITY thì từ chối (thà thiếu còn hơn mở nhầm).
 */
export function roleAllows(role: BotRole, tool: string, pendingCap?: Capability | null): boolean {
  if (tool === "huy") return role !== "SILENT";
  if (tool === "xac_nhan") return pendingCap ? roleHas(role, pendingCap) : BOT_ROLE_CAPS[role].length > 0;
  const cap = TOOL_CAPABILITY[tool];
  return !!cap && roleHas(role, cap);
}

/** "tra cứu, tạo ảnh, báo giá": các nhóm việc của một vai trò, viết cho người đọc. */
export function roleCapsText(role: BotRole): string {
  const caps = BOT_ROLE_CAPS[role];
  return caps.length === 0 ? "không nhận lệnh" : caps.map((c) => CAPABILITY_LABEL[c].toLowerCase()).join(", ");
}

/** Câu bot trả lời khi được nhờ một việc ngoài vai trò của nó (máy chủ viết, không để AI tự giải thích). */
export function roleRefusal(botName: string | null, role: BotRole, tool: string): string {
  const cap = TOOL_CAPABILITY[tool];
  const what = cap ? CAPABILITY_LABEL[cap].toLowerCase() : "việc này";
  const who = botName ? `Bot "${botName}"` : "Bot này";
  if (role === "SILENT") return `${who} chỉ dùng để gửi tin, không nhận lệnh. Anh/chị nhắn bot trợ lý khác của xưởng giúp em.`;
  return `${who} đang ở vai trò "${BOT_ROLE_LABEL[role]}" (${roleCapsText(role)}) nên không làm phần ${what}. Anh/chị dùng bot khác, hoặc nhờ quản trị viên đổi vai trò ở Hệ thống > Kết nối > Zalo.`;
}
