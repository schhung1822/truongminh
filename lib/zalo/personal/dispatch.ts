import "server-only";
import type { API, Message } from "zca-js";
import { ingestPersonalMessage } from "./ingest";

/**
 * Cửa nhận tin của kết nối Zalo cá nhân: lưu tin vào Hộp thư (ingest.ts), rồi nếu tài khoản có bật trợ lý thì đưa cho trợ lý
 * xử lý nền (agent.ts, D165). Lỗi của trợ lý không bao giờ làm hỏng việc lưu tin.
 */
export async function handlePersonalMessage(accountId: string, api: API, message: Message): Promise<void> {
  const recorded = await ingestPersonalMessage(accountId, api, message);
  // tin đã có từ trước (Zalo gửi lại) hoặc tin chính tài khoản gửi: không phải việc của trợ lý
  if (!recorded || message.isSelf) return;
  // Nạp trợ lý khi cần: kết nối nghe tin khởi động nhẹ, và các module trợ lý (nặng) cũng không import ngược vòng quanh manager.ts
  void import("./agent")
    .then((m) => m.routePersonalAgent(accountId, message, recorded))
    .catch((e) => console.error(`Zalo cá nhân ${accountId}: lỗi trợ lý:`, e instanceof Error ? e.message : e));
}
