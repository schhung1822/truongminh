import { apiUser, isResponse, jsonError } from "@/lib/api";
import { db } from "@/lib/db";
import { normalizeRefImage, type NormalizedRefImage } from "@/lib/imaging/ref-image";
import { canEditCustomer } from "@/lib/permissions";
import { fileUrl, getStorage } from "@/lib/storage";
import { refImageKey } from "@/lib/storage/keys";

// Tải lên một ảnh để AI xem khi làm việc cho một logo (D146): ảnh mẫu logo tham chiếu, hoặc ảnh sản phẩm cần gắn logo.
// Form nhiều phần: logoId (để biết thương hiệu và kiểm tra quyền), file. Trả về key (gửi lại lúc tạo phiên) và địa chỉ xem.
export async function POST(request: Request) {
  const user = await apiUser();
  if (isResponse(user)) return user;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, "Dữ liệu gửi lên không hợp lệ.");
  }

  const logoId = String(form.get("logoId") ?? "").slice(0, 191);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return jsonError(400, "Vui lòng chọn file ảnh.");

  const logo = await db.logo.findUnique({ where: { id: logoId }, select: { brandId: true, brand: { select: { customer: true } } } });
  if (!logo) return jsonError(404, "Không tìm thấy logo.");
  if (!canEditCustomer(user, logo.brand.customer)) {
    return jsonError(403, "Khách hàng này do người khác phụ trách, bạn không tải ảnh lên được.");
  }

  let image: NormalizedRefImage;
  try {
    image = await normalizeRefImage(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    return jsonError(400, e instanceof Error ? e.message : "Không xử lý được ảnh.");
  }

  const key = refImageKey(logo.brandId);
  try {
    await getStorage().put(key, image.jpeg, { contentType: "image/jpeg" });
  } catch (e) {
    console.error("upload ảnh tham chiếu lỗi:", e);
    return jsonError(500, "Không lưu được ảnh. Vui lòng thử lại.");
  }
  return Response.json({ key, url: fileUrl(key), width: image.width, height: image.height });
}
