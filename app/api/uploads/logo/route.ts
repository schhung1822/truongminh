import { apiUser, isResponse, jsonError } from "@/lib/api";
import { db } from "@/lib/db";
import { createLogoFromBuffer, LogoError } from "@/lib/logos/create";
import { ORIGINAL_NAME_MAX, setOriginalLogo } from "@/lib/logos/original";
import { originalKey } from "@/lib/logos/original-name";
import { canEditCustomer } from "@/lib/permissions";
import { fileUrl } from "@/lib/storage";

// Upload logo cho một thương hiệu. Form nhiều phần: brandId, note (không bắt buộc), isBadge ("true" nếu logo dạng huy hiệu/bảng), file.
// Tải thẳng vào thư mục "Logo gốc" của khách (D211): gửi customerId + originalOfBrand thay cho brandId. Thư mục thương hiệu trùng tên
// được dùng lại, chưa có thì tạo; logo tải lên thành logo gốc của thương hiệu đó (thay logo gốc cũ cùng tên nếu có).
export async function POST(request: Request) {
  const user = await apiUser();
  if (isResponse(user)) return user;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, "Dữ liệu gửi lên không hợp lệ.");
  }

  let brandId = String(form.get("brandId") ?? "");
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return jsonError(400, "Vui lòng chọn file logo.");

  const customerId = String(form.get("customerId") ?? "");
  const originalName = String(form.get("originalOfBrand") ?? "").trim().replace(/\s+/g, " ").slice(0, ORIGINAL_NAME_MAX);
  const asOriginal = !brandId && !!customerId;
  if (asOriginal && !originalKey(originalName)) return jsonError(400, "Vui lòng nhập tên thương hiệu của logo gốc.");

  const customer = asOriginal
    ? await db.customer.findUnique({ where: { id: customerId } })
    : (await db.brand.findUnique({ where: { id: brandId }, include: { customer: true } }))?.customer;
  if (!customer) return jsonError(404, asOriginal ? "Không tìm thấy khách hàng." : "Không tìm thấy thương hiệu.");
  if (!canEditCustomer(user, customer)) {
    return jsonError(403, "Khách hàng này do người khác phụ trách, bạn không thêm logo được.");
  }

  // thư mục thương hiệu vừa tạo cho logo này: file hỏng thì xóa đi, khỏi để lại thư mục rỗng
  let createdBrandId: string | null = null;
  if (asOriginal) {
    const key = originalKey(originalName);
    const brands = await db.brand.findMany({ where: { customerId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
    brandId = brands.find((b) => originalKey(b.name) === key)?.id ?? "";
    if (!brandId) {
      createdBrandId = (await db.brand.create({ data: { customerId, name: originalName, createdById: user.id } })).id;
      brandId = createdBrandId;
    }
  }

  let created;
  try {
    created = await createLogoFromBuffer({
      userId: user.id,
      brandId,
      file: Buffer.from(await file.arrayBuffer()),
      note,
      isBadge: form.get("isBadge") === "true",
    });
  } catch (e) {
    if (createdBrandId) await db.brand.delete({ where: { id: createdBrandId } }).catch(() => {});
    if (e instanceof LogoError) return jsonError(e.userFault ? 400 : 500, e.message);
    throw e;
  }
  const { logo, normalized } = created;
  const marked = asOriginal ? await setOriginalLogo(logo.id, originalName) : null;

  return Response.json({
    logo: {
      id: logo.id,
      url: fileUrl(logo.normalizedPath),
      width: normalized.width,
      height: normalized.height,
      note: logo.note,
      isBadge: logo.isBadge,
      originalOfBrand: marked?.ok ? marked.name : null,
    },
    replaced: marked?.ok ? marked.replaced : null,
    warning: normalized.tooSmall
      ? "Logo nhỏ hơn 500px nên ảnh mô phỏng có thể bị mờ. Nên xin khách file lớn hơn nếu có."
      : null,
  });
}
