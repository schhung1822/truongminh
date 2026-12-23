import { parseCommand } from "../commands";
import type { PersonalKind } from "./classify";

/**
 * Cuộc chat nào của tài khoản Zalo cá nhân được LƯU tin (D196). Tài khoản cá nhân nhìn thấy mọi tin của mọi nhóm và mọi cuộc chat
 * riêng của chính chủ; lưu hết thì bảng tin nhắn và kho ảnh phình rất nhanh mà gần như không ai dùng tới. Quy tắc:
 * - NHÓM: chỉ lưu khi nhóm đã được bật trợ lý (Có khách / Nội bộ). Nhóm chưa bật chỉ được ghi MỘT dòng vào danh sách nhóm ở lần
 *   đầu thấy tin (để quản trị viên có chỗ bật); sau đó tin và ảnh của nhóm bị bỏ qua hẳn, không ghi gì thêm.
 * - CHAT RIÊNG: KHÔNG BAO GIỜ lưu, kể cả khi Hộp thư Zalo đang bật (chủ dự án 22/12/2026: chat riêng không có nút bật nên không
 *   thuộc diện "hội thoại đã bật"; tin riêng của chính chủ và tin rác người lạ gửi không được nằm trong hệ thống). Cũng không tạo
 *   hội thoại, trừ người nhắn /ghepnoi (cần một dòng hội thoại để ghép nối nhân viên).
 * Phần thuần, có test; nơi dùng là ingest.ts.
 */

export function isEnabledGroupMode(agentMode: string | null | undefined): agentMode is "CUSTOMER" | "INTERNAL" {
  return agentMode === "CUSTOMER" || agentMode === "INTERNAL";
}

export function keepsMessages(c: { isGroup: boolean; agentMode: string | null | undefined }): boolean {
  return c.isGroup && isEnabledGroupMode(c.agentMode);
}

/** Tin riêng này là lệnh xin ghép nối: người nhắn cần có dòng hội thoại dù tin không được lưu. */
export function isPairRequest(kind: PersonalKind, text: string): boolean {
  return kind === "TEXT" && parseCommand(text)?.name === "pair";
}

/**
 * Tin KHÔNG được lưu có còn đáng đưa cho trợ lý không. Nhóm chưa bật: KHÔNG BAO GIỜ, kể cả khi nhân viên tag tài khoản (chủ dự án
 * 22/12/2026: nhóm chưa bật thì bot không nhận tín hiệu và không trả lời gì cả). Chat riêng: chỉ nhân viên đã ghép nối và lệnh
 * ghép nối. Lọc ở đây để tin của hàng trăm nhóm chưa bật không kéo theo câu hỏi nào tới CSDL.
 */
export function unstoredNeedsAgent(i: { isGroup: boolean; kind: PersonalKind; text: string; staff: boolean }): boolean {
  if (i.isGroup || i.kind !== "TEXT") return false;
  return i.staff || isPairRequest(i.kind, i.text);
}

/** Điều đã biết về một cuộc chat KHÔNG lưu tin. */
export type GateEntry = {
  /** dòng hội thoại của cuộc chat; null = chat riêng chưa có dòng nào (và không cần tạo) */
  contactId: string | null;
  /** chat riêng của nhân viên đã ghép nối */
  staff: boolean;
};

/**
 * Trí nhớ ngắn về các cuộc chat không lưu tin: trong lúc còn nhớ, tin của cuộc chat đó bị bỏ qua mà không hỏi CSDL. Hết hạn thì hỏi
 * lại (phòng khi nhóm được bật từ một tiến trình khác); bật / tắt nhóm trên web thì quên ngay (forget) để có hiệu lực từ tin kế tiếp.
 */
export class KeepGate {
  private readonly map = new Map<string, GateEntry & { until: number }>();

  constructor(
    private readonly ttlMs = 60_000,
    private readonly max = 5000,
  ) {}

  get(chatId: string, now: number): GateEntry | null {
    const hit = this.map.get(chatId);
    if (!hit) return null;
    if (hit.until <= now) {
      this.map.delete(chatId);
      return null;
    }
    return { contactId: hit.contactId, staff: hit.staff };
  }

  set(chatId: string, entry: GateEntry, now: number): void {
    if (this.map.size >= this.max && !this.map.has(chatId)) this.map.clear();
    this.map.set(chatId, { ...entry, until: now + this.ttlMs });
  }

  forget(chatId: string): void {
    this.map.delete(chatId);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

const g = globalThis as unknown as { __zaloPersonalKeepGate?: KeepGate };

/** Một bản dùng chung cho cả tiến trình (trên globalThis để không bị tạo hai bản khi Next nạp lại module lúc phát triển). */
export function keepGate(): KeepGate {
  return (g.__zaloPersonalKeepGate ??= new KeepGate());
}

/**
 * File ảnh trong kho thuộc RIÊNG một tin nhắn: ảnh tải về từ Zalo nằm ở "zalo/<hội thoại>/...". Tin gửi đi có thể trỏ tới ảnh dùng
 * chung (ảnh mẫu đã tạo, chất liệu, tư liệu chăm sóc): những file đó KHÔNG được xóa theo tin.
 */
export function ownMediaKey(contactId: string, mediaPath: string | null | undefined): string | null {
  if (!mediaPath || !contactId) return null;
  return mediaPath.startsWith(`zalo/${contactId}/`) && !mediaPath.includes("..") ? mediaPath : null;
}
