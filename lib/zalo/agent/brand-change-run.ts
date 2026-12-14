import { db } from "@/lib/db";
import { brandKey, planBrandChange, type BrandChange } from "./brand-change";

export type ChangedBrand = { kind: BrandChange["kind"]; brandId: string; brandName: string; customerName: string };

/**
 * Đặt logo vào thương hiệu mang tên `newName` của cùng khách (D174): đổi tên tại chỗ, chuyển sang thương hiệu có sẵn, hoặc tách
 * thương hiệu mới, tùy hoàn cảnh (xem planBrandChange). Không đụng tới ảnh đã tạo: nơi gọi vẽ lại khung ảnh sau đó.
 * Thương hiệu được "chạm" (updatedAt) để việc đang chạy biết tên đã đổi giữa chừng và vẽ lại ảnh trước khi giao.
 */
export async function changeLogoBrand(logoId: string, newName: string, userId: string): Promise<ChangedBrand | { error: string }> {
  const logo = await db.logo.findUnique({
    where: { id: logoId },
    select: { id: true, brand: { select: { id: true, name: true, customerId: true, customer: { select: { name: true } } } } },
  });
  if (!logo) return { error: "Logo này không còn trong hệ thống." };
  const name = newName.trim().replace(/\s+/g, " ");
  if (!brandKey(name)) return { error: "Tên thương hiệu trống." };
  const { brand } = logo;
  const [siblings, logoCount] = await Promise.all([
    db.brand.findMany({ where: { customerId: brand.customerId, id: { not: brand.id } }, select: { id: true, name: true } }),
    db.logo.count({ where: { brandId: brand.id } }),
  ]);
  const plan = planBrandChange({ current: { id: brand.id, name: brand.name }, siblings, logoCount, newName: name });
  const customerName = brand.customer.name;
  const now = new Date();

  switch (plan.kind) {
    case "none":
      return { kind: "none", brandId: brand.id, brandName: brand.name, customerName };
    case "rename":
      await db.brand.update({ where: { id: brand.id }, data: { name, updatedAt: now } });
      return { kind: "rename", brandId: brand.id, brandName: name, customerName };
    case "merge":
      await db.$transaction(async (tx) => {
        await tx.logo.update({ where: { id: logo.id }, data: { brandId: plan.into.id } });
        await tx.brand.update({ where: { id: plan.into.id }, data: { updatedAt: now } });
        if (plan.dropOld) await tx.brand.delete({ where: { id: brand.id } });
      });
      return { kind: "merge", brandId: plan.into.id, brandName: plan.into.name, customerName };
    case "split": {
      const made = await db.$transaction(async (tx) => {
        const created = await tx.brand.create({ data: { customerId: brand.customerId, name, createdById: userId } });
        await tx.logo.update({ where: { id: logo.id }, data: { brandId: created.id } });
        return created;
      });
      return { kind: "split", brandId: made.id, brandName: made.name, customerName };
    }
  }
}
