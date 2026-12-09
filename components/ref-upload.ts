/** Ảnh người dùng đã tải lên để AI xem (D146): key gửi lại lúc tạo phiên, url để hiện ảnh xem trước. */
export type UploadedRef = { key: string; url: string };

/**
 * Tải một ảnh mẫu tham chiếu / ảnh sản phẩm lên máy chủ (POST /api/uploads/reference). Dùng ở trình duyệt.
 * Trả về ảnh đã lưu, hoặc câu báo lỗi tiếng Việt để hiện cho người dùng.
 */
export async function uploadRefImage(logoId: string, file: File): Promise<{ image: UploadedRef } | { error: string }> {
  try {
    const fd = new FormData();
    fd.set("logoId", logoId);
    fd.set("file", file);
    const res = await fetch("/api/uploads/reference", { method: "POST", body: fd });
    const body = (await res.json().catch(() => ({}))) as { error?: string; key?: string; url?: string };
    if (!res.ok || !body.key || !body.url) return { error: body.error ?? "Không tải được ảnh lên. Vui lòng thử lại." };
    return { image: { key: body.key, url: body.url } };
  } catch {
    return { error: "Mất kết nối tới máy chủ. Vui lòng thử lại." };
  }
}

/** Nền ô vuông caro cho ảnh logo có nền trong suốt. */
export const CHECKER_STYLE = {
  backgroundColor: "#fff",
  backgroundImage:
    "linear-gradient(45deg,#eee 25%,transparent 25%),linear-gradient(-45deg,#eee 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#eee 75%),linear-gradient(-45deg,transparent 75%,#eee 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
} as const;
