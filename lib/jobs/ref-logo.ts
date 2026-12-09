import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { isRefColorSource, pieceAspect, refLogoImagesPerLogo, validateRefLogoRequest, type RefColorSource } from "@/lib/design/reference";
import { renderRefLogoPrompt, type RefLogoMaterial } from "@/lib/prompts/reference";
import { getSettings, type Settings } from "@/lib/settings";
import { getStorage } from "@/lib/storage";
import { isRefImageKey } from "@/lib/storage/keys";
import type { BuiltImage } from "./built";
import { assertQuota, todayKey } from "./limits";
import type { LayoutSnapshot } from "./snapshot";

/**
 * LÀM LOGO THEO MẪU THAM CHIẾU (docs/DECISIONS.md D146): người dùng tải lên MỘT ảnh mẫu logo thành phẩm khách thích, chọn
 * một hay nhiều logo cần làm (cùng một thương hiệu) và, nếu muốn, vài chất liệu của xưởng. AI vẽ từng logo thành một tấm
 * logo thành phẩm làm đúng kiểu của mẫu, chụp riêng trên nền trơn. Không chọn chất liệu thì chất liệu lấy luôn theo mẫu.
 *
 * Mỗi logo ra MỘT phiên DESIGN không có phiên cha (phiên luôn gắn với đúng một logo: báo giá, gửi Zalo, lịch sử đều dựa vào
 * đó); các phiên cùng lượt ghi mã của nhau ở aiAnalysis.refLogo.batch để trang phiên dẫn qua lại. Ảnh là ảnh loại DESIGN,
 * đi chung hàng đợi gửi AI, hạn mức, tạo lại, tải về, gửi Zalo với ảnh thiết kế; chỗ khác duy nhất là ảnh tham chiếu gửi AI
 * (lib/jobs/process.ts đọc snapshot.design.refLogo) và lời dặn (lib/prompts/reference.ts).
 */

/** Tên "kiểu thiết kế" của ảnh, hiện sau tên chất liệu ở nhãn ảnh và trong chú thích khi gửi Zalo. */
export const REF_STYLE_NAME = "Theo mẫu tham chiếu";
/** Tiêu đề ảnh khi không chọn chất liệu của xưởng. */
export const SAMPLE_MATERIAL_TITLE = "Chất liệu theo mẫu";

type MaterialRow = RefLogoMaterial & { id: string; code: string; name: string; groupName: string; referencePath: string | null };

/** Dựng dữ liệu MỘT ảnh logo theo mẫu: một logo + (có thể) một chất liệu + phương án thứ mấy. Dùng cho tạo mới và tạo lại. */
export function buildRefLogoImage(input: {
  logo: { width: number; height: number };
  material: MaterialRow | null;
  variantIndex: number;
  /** tổng số phương án của mỗi chất liệu: hơn một thì nhãn ảnh ghi "Phương án n" */
  variants: number;
  imageNumber: number;
  samplePath: string;
  colorFrom: RefColorSource;
  note: string;
  settings: Settings;
}): { error: string } | { data: BuiltImage } {
  const { material, settings } = input;
  if (material && !material.referencePath) return { error: `Chất liệu ${material.code} chưa có ảnh tham chiếu nên chưa dùng được.` };

  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: material ? `${material.code} - ${material.name}` : SAMPLE_MATERIAL_TITLE,
    imageNumber: input.imageNumber,
    // không chọn chất liệu thì ảnh không có ô nào: ảnh hoàn thiện không dán nhãn chất liệu
    cells: material ? [{ materialId: material.id, code: material.code, name: material.name, groupName: material.groupName, printTech: material.printTech }] : [],
    design: {
      productType: "",
      styleName: input.variants > 1 ? `${REF_STYLE_NAME} · phương án ${input.variantIndex + 1}` : REF_STYLE_NAME,
      note: input.note,
      refLogo: { samplePath: input.samplePath, colorFrom: input.colorFrom },
    },
  };

  return {
    data: {
      kind: "DESIGN",
      materialId: material?.id ?? null,
      variantIndex: input.variantIndex,
      layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      promptUsed: renderRefLogoPrompt({ material, colorFrom: input.colorFrom, note: input.note }),
      model: settings.imageModel,
      resolution: settings.designResolution,
      aspectRatio: pieceAspect(input.logo.width, input.logo.height),
    },
  };
}

/**
 * Tạo các phiên "logo theo mẫu" cho một lượt: mỗi logo một phiên, mỗi phiên gồm (số chất liệu, ít nhất 1) x (số phương án)
 * ảnh PENDING kèm lượt dùng. Việc gọi AI chạy sau (kickSession từng phiên). Trả về mã các phiên theo đúng thứ tự logo.
 */
export async function createRefLogoSessions(
  user: SessionUser,
  input: { logoIds: string[]; samplePath: string; materialIds: string[]; variants: number; colorFrom: string; note: string },
): Promise<{ error?: string; sessionIds?: string[] }> {
  const logoIds = [...new Set(input.logoIds)];
  const materialIds = [...new Set(input.materialIds)];
  const note = input.note.trim().slice(0, 1000);
  const colorFrom: RefColorSource = isRefColorSource(input.colorFrom) ? input.colorFrom : "sample";

  const invalid = validateRefLogoRequest({ logoCount: logoIds.length, materialCount: materialIds.length, variants: input.variants });
  if (invalid) return { error: invalid };

  const [logoRows, materialRows, settings] = await Promise.all([
    db.logo.findMany({ where: { id: { in: logoIds } }, select: { id: true, brandId: true, width: true, height: true } }),
    materialIds.length > 0 ? db.material.findMany({ where: { id: { in: materialIds }, isActive: true, referencePath: { not: null } } }) : [],
    getSettings(),
  ]);
  // giữ đúng thứ tự người dùng đã chọn
  const logos = logoIds.map((id) => logoRows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  if (logos.length !== logoIds.length) return { error: "Không tìm thấy một logo đã chọn. Hãy tải lại trang rồi chọn lại." };
  const brandId = logos[0].brandId;
  if (logos.some((l) => l.brandId !== brandId)) return { error: "Các logo làm trong một lượt phải thuộc cùng một thương hiệu." };
  const materials = materialIds.map((id) => materialRows.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m);
  if (materials.length !== materialIds.length) return { error: "Có chất liệu đã tắt hoặc chưa có ảnh tham chiếu. Hãy chọn lại chất liệu." };

  // key ảnh mẫu do trình duyệt gửi lại: chỉ nhận ảnh đã tải lên cho đúng thương hiệu này và còn trong kho
  if (!isRefImageKey(input.samplePath, brandId)) return { error: "Vui lòng tải lên ảnh mẫu tham chiếu." };
  if (!(await getStorage().exists(input.samplePath))) return { error: "Ảnh mẫu tham chiếu chưa được lưu. Hãy tải ảnh mẫu lên lại." };

  const perLogo = refLogoImagesPerLogo(materials.length, input.variants);
  const quotaError = await assertQuota(user, logos.length * perLogo);
  if (quotaError) return { error: quotaError };

  const slots: (typeof materials[number] | null)[] = materials.length > 0 ? materials : [null];
  const plans: { logoId: string; built: BuiltImage[] }[] = [];
  for (const logo of logos) {
    const built: BuiltImage[] = [];
    for (const material of slots) {
      for (let v = 0; v < input.variants; v++) {
        const r = buildRefLogoImage({ logo, material, variantIndex: v, variants: input.variants, imageNumber: built.length + 1, samplePath: input.samplePath, colorFrom, note, settings });
        if ("error" in r) return { error: r.error };
        built.push(r.data);
      }
    }
    plans.push({ logoId: logo.id, built });
  }

  const day = todayKey();
  const sessionIds = await db.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const plan of plans) {
      const session = await tx.consultSession.create({
        data: { type: "DESIGN", logoId: plan.logoId, variantsPerMaterial: input.variants, note: note || null, createdById: user.id },
      });
      if (materials.length > 0) {
        await tx.sessionSelectedMaterial.createMany({ data: materials.map((m) => ({ sessionId: session.id, materialId: m.id })) });
      }
      for (const data of plan.built) {
        const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
        await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
      }
      ids.push(session.id);
    }
    // ghi dấu kiểu phiên sau khi đã có mã của mọi phiên cùng lượt
    const mode = { refLogo: { samplePath: input.samplePath, colorFrom, batch: ids } };
    await tx.consultSession.updateMany({ where: { id: { in: ids } }, data: { aiAnalysis: mode as unknown as Prisma.InputJsonValue } });
    return ids;
  });
  return { sessionIds };
}

/** Dựng lại dữ liệu cho "Tạo lại" một ảnh logo theo mẫu: cùng ảnh mẫu, cùng chất liệu (nếu có), lời dặn hiện tại. */
export async function rebuildRefLogoImage(old: {
  sessionId: string;
  materialId: string | null;
  variantIndex: number;
  layoutSnapshot: unknown;
}): Promise<{ error: string } | { data: BuiltImage }> {
  const snap = old.layoutSnapshot as LayoutSnapshot;
  const ref = snap.design?.refLogo;
  if (!ref) return { error: "Ảnh này thiếu thông tin ảnh mẫu để tạo lại." };
  const [session, material, settings] = await Promise.all([
    db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true, variantsPerMaterial: true, logo: { select: { width: true, height: true } } } }),
    old.materialId ? db.material.findUnique({ where: { id: old.materialId } }) : null,
    getSettings(),
  ]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
  if (old.materialId && !material) return { error: "Chất liệu của ảnh này đã bị xóa." };

  const built = buildRefLogoImage({
    logo: session.logo,
    material,
    variantIndex: old.variantIndex,
    variants: session.variantsPerMaterial ?? 1,
    imageNumber: snap.imageNumber ?? 1,
    samplePath: ref.samplePath,
    colorFrom: ref.colorFrom,
    note: session.note ?? "",
    settings,
  });
  if ("error" in built) return built;
  return { data: { ...built.data, layoutSnapshot: keepLabelChoice(built.data.layoutSnapshot, snap) } };
}

/** Giữ kiểu và vị trí nhãn người dùng đã chọn cho ảnh cũ khi tạo lại. */
export function keepLabelChoice(next: unknown, old: LayoutSnapshot): Prisma.InputJsonValue {
  return {
    ...(next as object),
    ...(old.labelPos ? { labelPos: old.labelPos } : {}),
    ...(old.labelStyle ? { labelStyle: old.labelStyle } : {}),
  } as Prisma.InputJsonValue;
}
