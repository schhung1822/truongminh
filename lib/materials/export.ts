import "server-only";
import { getQuoteConfig } from "@/lib/quoting/store";
import { materialsCsvText } from "./export-cells";
import { loadExistingForImport } from "./import";

/**
 * CSV toàn bộ chất liệu, cùng định dạng với file nhập (sửa bằng Excel rồi nhập lại ở chế độ cập nhật). Dùng đúng bộ đọc của lần
 * nhập nên xuất rồi nhập lại không đổi gì. Cuối file có một cột giá 1 mét cho mỗi khổ cuộn (khổ phổ biến của xưởng và mọi khổ đang dùng).
 */
export async function buildMaterialsCsv(): Promise<string> {
  const [rows, state] = await Promise.all([loadExistingForImport(), getQuoteConfig()]);
  return materialsCsvText(rows, state.config.commonRollWidthsMm);
}
