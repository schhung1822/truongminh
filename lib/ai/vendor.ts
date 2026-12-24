/**
 * Nhà cung cấp AI chat và tình trạng tài khoản của từng bên (D207). Thuần (không đụng mạng, CSDL), có test.
 *
 * Hệ thống gọi chat qua hai nơi: Anthropic (model tên "claude-...") và kie.ai (mọi tên khác). Khi model chính và model dự phòng
 * thuộc HAI nơi khác nhau, lỗi của riêng tài khoản bên này (hết tiền, chạm trần chi tiêu, khóa sai) không dính tới bên kia, nên
 * lớp chịu lỗi (resilient.ts) được phép chuyển sang model dự phòng. File này giữ hai thứ dùng chung cho việc đó:
 *  - phân loại lỗi: lỗi nào là của tài khoản, lỗi nào đổi nhà cung cấp thì hết;
 *  - sổ "đang ngưng": bên nào vừa báo hết tiền hay sai khóa thì ghi lại, trong VENDOR_HOLD_MS các lượt sau đi thẳng sang dự
 *    phòng (không gọi thử bên đang hỏng mỗi lệnh), hết hạn thì một lượt gọi thật thử lại. Gọi được là xóa.
 */

export type ChatVendor = "anthropic" | "kie";

export const VENDOR_LABEL: Record<ChatVendor, string> = { anthropic: "Claude (Anthropic)", kie: "kie.ai" };

/** Tên model bắt đầu bằng "claude-" đi thẳng Anthropic, còn lại đi kie.ai (cùng quy tắc với isAnthropicModel). */
export function chatVendor(model: string): ChatVendor {
  return /^claude-/i.test(model.trim()) ? "anthropic" : "kie";
}

/** Lỗi của TÀI KHOẢN ở nhà cung cấp: khóa sai hoặc bị thu hồi (401), hết tiền hoặc chạm trần chi tiêu (402). Model nào của bên đó cũng gặp. */
export function isAccountError(code: number): boolean {
  return code === 401 || code === 402;
}

/**
 * Lỗi mà thử lại vô ích nhưng nhà cung cấp KHÁC thì vẫn chạy được: lỗi tài khoản, thiếu quyền dùng model (403), sai tên model
 * (404). Yêu cầu bị từ chối vì nội dung hay thông số (400, 422) thì không: bên nào cũng từ chối.
 */
export function canSwitchVendor(code: number): boolean {
  return isAccountError(code) || code === 403 || code === 404;
}

/** Một bên đang ngưng: từ lúc nào, vì sao, và tới khi nào thì cho một lượt gọi thật thử lại. */
export type VendorHold = { vendor: ChatVendor; code: number; error: string; since: number; until: number };

/** Sau một lỗi tài khoản, trong chừng này các lượt chat đi thẳng sang model dự phòng. */
export const VENDOR_HOLD_MS = 5 * 60_000;

type Board = Partial<Record<ChatVendor, VendorHold>>;
// gắn vào globalThis: Next đóng gói trang quản trị và phần nghe Zalo thành các nhóm mã riêng, phải cùng thấy một sổ (xem resilient.ts)
const g = globalThis as unknown as { __truongminhVendorHolds?: Board };
const board = (): Board => (g.__truongminhVendorHolds ??= {});

/**
 * Ghi một lỗi tài khoản của nhà cung cấp. Trả true nếu đây là lúc bên đó BẮT ĐẦU ngưng (trước đó đang chạy tốt), để nơi gọi ghi
 * nhật ký đúng một lần. Lỗi không phải của tài khoản thì bỏ qua.
 */
export function noteVendorFailure(vendor: ChatVendor, code: number, error: string, now = Date.now()): boolean {
  if (!isAccountError(code)) return false;
  const b = board();
  const before = b[vendor];
  b[vendor] = { vendor, code, error: error.slice(0, 400), since: before?.since ?? now, until: now + VENDOR_HOLD_MS };
  return !before;
}

/** Bên đó vừa trả lời được: hết ngưng. Trả true nếu trước đó đang ngưng. */
export function noteVendorSuccess(vendor: ChatVendor): boolean {
  const b = board();
  if (!b[vendor]) return false;
  delete b[vendor];
  return true;
}

/** Bên đó đang ngưng và chưa tới lúc thử lại: lượt chat nên đi thẳng sang dự phòng. */
export function vendorHold(vendor: ChatVendor, now = Date.now()): VendorHold | null {
  const h = board()[vendor];
  return h && now < h.until ? h : null;
}

/** Lỗi tài khoản gần nhất của bên đó mà từ đó tới giờ chưa gọi được lần nào (kể cả khi đã tới lúc thử lại). Cho trang quản trị và cảnh báo. */
export function vendorTrouble(vendor: ChatVendor): VendorHold | null {
  return board()[vendor] ?? null;
}

/** Chỉ để kiểm thử: xóa sổ. */
export function resetVendorHolds(): void {
  g.__truongminhVendorHolds = {};
}
