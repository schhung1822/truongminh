"use server";

import os from "node:os";
import { requireAdmin } from "@/lib/auth/dal";
import { sendAlertText } from "@/lib/zalo/alerts/deliver";
import { testAlertText } from "@/lib/zalo/alerts/rules";
import { getZaloSettings } from "@/lib/zalo/settings";

type Result = { error?: string; ok?: string };

/**
 * Gửi một tin thử tới những người đang được chọn nhận cảnh báo (đã LƯU, không phải ô đang chọn dở trên màn hình), để biết tin tới
 * được tay họ qua đúng đường mà cảnh báo thật sẽ đi. Gửi được tay quản trị nào bấm nút, không cần bật công tắc cảnh báo.
 */
export async function sendTestAlertAction(): Promise<Result> {
  await requireAdmin();
  const settings = await getZaloSettings();
  if (!settings.enabled) return { error: "Zalo đang tắt (công tắc tổng ở mục Bật / tắt chức năng), nên chưa gửi được." };
  if (settings.alertUserIds.length === 0) return { error: "Chưa chọn người nhận nào. Chọn người nhận rồi bấm Lưu trước khi gửi thử." };
  const { delivered, reports } = await sendAlertText(testAlertText(os.hostname()), settings.alertUserIds);
  const okNames = reports.filter((r) => r.ok).map((r) => `${r.name} (${r.via})`);
  const bad = reports.filter((r) => !r.ok).map((r) => `${r.name}: ${r.note}`);
  if (!delivered) return { error: `Không gửi được cho ai. ${bad.join("; ") || "Không có người nhận hợp lệ (tài khoản đã bị khóa?)."}` };
  return { ok: `Đã gửi tin thử tới ${okNames.join(", ")}.${bad.length ? ` Chưa gửi được: ${bad.join("; ")}.` : ""}` };
}
