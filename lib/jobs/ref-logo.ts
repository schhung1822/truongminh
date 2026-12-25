import "server-only";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { MAX_DESIGN_IMAGES, MAX_VARIANTS, MIN_VARIANTS } from "@/lib/design/assign";
import { EXTRA_TEXT_MAX, MIX_NOTE_MAX, MIX_PIECES_MAX, mixAssignments, PIECES_PICK_MAX } from "@/lib/design/pieces";
import { groupAspect, isRefColorSource, pieceAspect, refLogoImagesPerLogo, validateRefLogoRequest, type RefColorSource } from "@/lib/design/reference";
import { listOriginalLogos } from "@/lib/logos/original";
import { originalFor, type NamedLogo } from "@/lib/logos/original-name";
import { REF_GROUP_MAX_LOGOS, renderRefLogoGroupPrompt, renderRefLogoMixPrompt, renderRefLogoPrompt, type RefLogoMaterial } from "@/lib/prompts/reference";
import { getSettings, type Settings } from "@/lib/settings";
import { getStorage } from "@/lib/storage";
import { isRefImageKey } from "@/lib/storage/keys";
import type { BuiltImage } from "./built";
import { assertQuota, todayKey } from "./limits";
import { getRefLogoGroupIds, getRefLogoOwnIds, type LayoutSnapshot } from "./snapshot";

/**
 * LÀM LOGO THEO MẪU THAM CHIẾU (docs/DECISIONS.md D146): người dùng tải lên MỘT ảnh mẫu logo thành phẩm khách thích, chọn
 * một hay nhiều logo cần làm (cùng một thương hiệu) và, nếu muốn, vài chất liệu của xưởng. AI vẽ từng logo thành một tấm
 * logo thành phẩm làm đúng kiểu của mẫu, chụp riêng trên nền trơn. Không chọn chất liệu thì chất liệu lấy luôn theo mẫu.
 *
 * Mỗi logo ra MỘT phiên DESIGN không có phiên cha (phiên luôn gắn với đúng một logo: báo giá, gửi Zalo, lịch sử đều dựa vào
 * đó); các phiên cùng lượt ghi mã của nhau ở aiAnalysis.refLogo.batch để trang phiên dẫn qua lại. Ảnh là ảnh loại DESIGN,
 * đi chung hàng đợi gửi AI, hạn mức, tạo lại, tải về, gửi Zalo với ảnh thiết kế; chỗ khác duy nhất là ảnh tham chiếu gửi AI
 * (lib/jobs/process.ts đọc snapshot.design.refLogo) và lời dặn (lib/prompts/reference.ts).
 *
 * ẢNH GỘP (D192): "mẫu mới" gửi nhóm Zalo (lib/pinterest/group-feed.ts) vẽ 2 đến 3 logo của một khách chung MỘT ảnh, mỗi logo một
 * tấm, model tự xếp bố cục: một tác vụ AI thay cho ba. Đó là MỘT phiên gắn với logo đầu tiên, một ảnh, danh sách logo ghi ở
 * snapshot.design.refLogo.logoIds (createRefLogoGroupSession). Các logo có thể khác thương hiệu, miễn cùng một khách.
 */

/** Tên "kiểu thiết kế" của ảnh, hiện sau tên chất liệu ở nhãn ảnh và trong chú thích khi gửi Zalo. */
export const REF_STYLE_NAME = "Theo mẫu tham chiếu";
/** Tiêu đề ảnh khi không chọn chất liệu của xưởng. */
export const SAMPLE_MATERIAL_TITLE = "Chất liệu theo mẫu";

type MaterialRow = RefLogoMaterial & { id: string; code: string; name: string; groupName: string; referencePath: string | null };

type PrintedLogo = { id: string; originalOfBrand?: string | null; brand: { name: string; customerId: string } };

/**
 * Tên để AI viết lên tấm ở kiểu biến tấu: logo gốc, hoặc biến thể cùng họ với một logo gốc (D211), thì đúng tên thương hiệu của logo
 * gốc ("Gió Coffee", không phải tên thư mục "Gió Coffee chữ ký"); còn lại là tên thư mục của nó.
 */
async function printedBrands(customerId: string): Promise<(logo: PrintedLogo) => string> {
  const originals = await listOriginalLogos(customerId);
  return (logo) => originalFor<NamedLogo>({ id: logo.id, brandName: logo.brand.name, originalOfBrand: logo.originalOfBrand ?? null }, originals)?.originalOfBrand ?? logo.brand.name;
}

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
  /** biến tấu logo theo bố cục của mẫu (D204); chỉ có tác dụng khi không chọn chất liệu của xưởng */
  restyle?: boolean;
  /** tên thương hiệu của logo: kiểu biến tấu phải viết lại tên nên đưa sẵn chính tả cho AI (thử thật: không đưa thì viết sai, bịa chữ) */
  brandName?: string;
  /** bộ "mỗi logo một ảnh" (D205): ảnh này vẽ logo nào, ghi vào bản chụp vì có thể không phải logo của phiên */
  logoId?: string;
}): { error: string } | { data: BuiltImage } {
  const { material, settings } = input;
  if (material && !material.referencePath) return { error: `Chất liệu ${material.code} chưa có ảnh tham chiếu nên chưa dùng được.` };
  const restyle = !!input.restyle && !material;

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
      refLogo: { samplePath: input.samplePath, colorFrom: input.colorFrom, ...(restyle ? { restyle: true, sampleFirst: true } : {}), ...(input.logoId ? { logoIds: [input.logoId] } : {}) },
    },
  };

  return {
    data: {
      kind: "DESIGN",
      materialId: material?.id ?? null,
      variantIndex: input.variantIndex,
      layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      promptUsed: renderRefLogoPrompt({ material, colorFrom: input.colorFrom, note: input.note, restyle, brandName: input.brandName }),
      model: settings.imageModel,
      resolution: settings.designResolution,
      // biến tấu: dáng tấm theo MẪU chứ không theo logo, nên dùng khung vuông cho tấm dáng nào cũng vừa
      aspectRatio: restyle ? "1:1" : pieceAspect(input.logo.width, input.logo.height),
    },
  };
}

/**
 * Tạo các phiên "logo theo mẫu" cho một lượt: mỗi logo một phiên, mỗi phiên gồm (số chất liệu, ít nhất 1) x (số phương án)
 * ảnh PENDING kèm lượt dùng. Việc gọi AI chạy sau (kickSession từng phiên). Trả về mã các phiên theo đúng thứ tự logo.
 */
export async function createRefLogoSessions(
  user: SessionUser,
  input: { logoIds: string[]; samplePath: string; materialIds: string[]; variants: number; colorFrom: string; note: string; restyle?: boolean },
): Promise<{ error?: string; sessionIds?: string[] }> {
  const logoIds = [...new Set(input.logoIds)];
  const materialIds = [...new Set(input.materialIds)];
  const note = input.note.trim().slice(0, 1000);
  const colorFrom: RefColorSource = isRefColorSource(input.colorFrom) ? input.colorFrom : "sample";

  const invalid = validateRefLogoRequest({ logoCount: logoIds.length, materialCount: materialIds.length, variants: input.variants });
  if (invalid) return { error: invalid };

  const [logoRows, materialRows, settings] = await Promise.all([
    db.logo.findMany({ where: { id: { in: logoIds } }, select: { id: true, brandId: true, width: true, height: true, originalOfBrand: true, brand: { select: { name: true, customerId: true } } } }),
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
  const printed = input.restyle ? await printedBrands(logos[0].brand.customerId) : null;
  const plans: { logoId: string; built: BuiltImage[] }[] = [];
  for (const logo of logos) {
    const built: BuiltImage[] = [];
    for (const material of slots) {
      for (let v = 0; v < input.variants; v++) {
        const r = buildRefLogoImage({ logo, material, variantIndex: v, variants: input.variants, imageNumber: built.length + 1, samplePath: input.samplePath, colorFrom, note, settings, restyle: input.restyle, brandName: printed?.(logo) });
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

/**
 * Tạo MỘT phiên "MỖI LOGO MỘT ẢNH" kiểu biến tấu theo mẫu (D205): 2 đến REF_GROUP_MAX_LOGOS logo của cùng một khách (khác thương hiệu
 * cũng được), mỗi logo một ảnh riêng làm theo thiết kế của mẫu bằng đúng lời dặn một logo của D204. Dùng cho "mẫu mới" gửi nhóm Zalo khi
 * thư mục khách có từ hai logo: thử model thật cho thấy vẽ chung nhiều tấm biến tấu trong MỘT ảnh thì 3/6 lượt còn dính biểu tượng của
 * thương hiệu trong mẫu hoặc bịa biểu tượng, còn mỗi logo một ảnh thì không. Cả bộ nằm trong một phiên gắn với logo đầu tiên nên vào
 * nhóm thành một album; logo của từng ảnh ghi ở snapshot.design.refLogo.logoIds. Mỗi ảnh tính một lượt dùng.
 */
export async function createRefLogoRestyleSetSession(
  user: SessionUser,
  input: { logoIds: string[]; samplePath: string; colorFrom: string },
): Promise<{ error?: string; sessionId?: string }> {
  const logoIds = [...new Set(input.logoIds)];
  const colorFrom: RefColorSource = isRefColorSource(input.colorFrom) ? input.colorFrom : "sample";
  if (logoIds.length < 2) return { error: "Bộ mỗi logo một ảnh cần ít nhất hai logo." };
  if (logoIds.length > REF_GROUP_MAX_LOGOS) return { error: `Một bộ tối đa ${REF_GROUP_MAX_LOGOS} logo.` };

  const [rows, settings] = await Promise.all([
    db.logo.findMany({ where: { id: { in: logoIds } }, select: { id: true, brandId: true, width: true, height: true, originalOfBrand: true, brand: { select: { name: true, customerId: true } } } }),
    getSettings(),
  ]);
  const logos = logoIds.map((id) => rows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  if (logos.length !== logoIds.length) return { error: "Không tìm thấy một logo đã chọn." };
  if (logos.some((l) => l.brand.customerId !== logos[0].brand.customerId)) return { error: "Các logo làm chung một bộ phải thuộc cùng một khách." };
  if (!isRefImageKey(input.samplePath, logos[0].brandId)) return { error: "Vui lòng tải lên ảnh mẫu tham chiếu." };
  if (!(await getStorage().exists(input.samplePath))) return { error: "Ảnh mẫu tham chiếu chưa được lưu. Hãy tải ảnh mẫu lên lại." };

  const quotaError = await assertQuota(user, logos.length);
  if (quotaError) return { error: quotaError };

  const printed = await printedBrands(logos[0].brand.customerId);
  const built: BuiltImage[] = [];
  for (const [i, logo] of logos.entries()) {
    const r = buildRefLogoImage({ logo, material: null, variantIndex: 0, variants: 1, imageNumber: i + 1, samplePath: input.samplePath, colorFrom, note: "", settings, restyle: true, brandName: printed(logo), logoId: logo.id });
    if ("error" in r) return { error: r.error };
    built.push(r.data);
  }
  const day = todayKey();
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({ data: { type: "DESIGN", logoId: logos[0].id, variantsPerMaterial: 1, note: null, createdById: user.id } });
    for (const data of built) {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
    }
    // không ghi `logoIds` ở phiên: đó là dấu của ảnh gộp (nhiều logo chung MỘT ảnh), còn đây mỗi ảnh một logo
    const mode = { refLogo: { samplePath: input.samplePath, colorFrom, batch: [session.id] } };
    await tx.consultSession.update({ where: { id: session.id }, data: { aiAnalysis: mode as unknown as Prisma.InputJsonValue } });
    return session.id;
  });
  return { sessionId };
}

const GROUP_NOTE_MAX = 50;

/** Dựng dữ liệu của MỘT ảnh gộp (D192): `logos` là các logo vẽ chung, đúng thứ tự gửi AI. Dùng cho tạo mới và tạo lại. */
export function buildRefLogoGroupImage(input: {
  logos: { id: string; width: number; height: number }[];
  imageNumber: number;
  samplePath: string;
  colorFrom: RefColorSource;
  note: string;
  settings: Settings;
}): BuiltImage {
  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: SAMPLE_MATERIAL_TITLE,
    imageNumber: input.imageNumber,
    cells: [],
    design: {
      productType: "",
      styleName: REF_STYLE_NAME,
      note: input.note,
      refLogo: { samplePath: input.samplePath, colorFrom: input.colorFrom, logoIds: input.logos.map((l) => l.id) },
    },
  };
  return {
    kind: "DESIGN",
    materialId: null,
    variantIndex: 0,
    layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    promptUsed: renderRefLogoGroupPrompt({ count: input.logos.length, colorFrom: input.colorFrom, note: input.note }),
    model: input.settings.imageModel,
    resolution: input.settings.designResolution,
    aspectRatio: groupAspect(input.logos),
  };
}

/**
 * Tạo MỘT phiên ảnh gộp (D192): 2 đến REF_GROUP_MAX_LOGOS logo của cùng một khách (khác thương hiệu cũng được) vẽ chung một ảnh
 * theo ảnh mẫu, chất liệu theo mẫu. Phiên gắn với logo đầu tiên; ảnh mẫu phải nằm trong kho ảnh mẫu của thương hiệu logo đó.
 * Tính một lượt dùng. Việc gọi AI chạy sau (kickSession).
 */
export async function createRefLogoGroupSession(
  user: SessionUser,
  input: { logoIds: string[]; samplePath: string; colorFrom: string; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const logoIds = [...new Set(input.logoIds)];
  // lời dặn ảnh gộp 3 logo đã dài gần 5.000 ký tự (giới hạn của vài model ảnh): ghi chú chỉ còn chỗ cho một câu ngắn. "Mẫu mới" gửi nhóm không dùng ghi chú.
  const note = input.note.trim().slice(0, GROUP_NOTE_MAX);
  const colorFrom: RefColorSource = isRefColorSource(input.colorFrom) ? input.colorFrom : "sample";
  if (logoIds.length < 2) return { error: "Ảnh gộp cần ít nhất hai logo." };
  if (logoIds.length > REF_GROUP_MAX_LOGOS) return { error: `Một ảnh gộp tối đa ${REF_GROUP_MAX_LOGOS} logo.` };

  const [rows, settings] = await Promise.all([
    db.logo.findMany({ where: { id: { in: logoIds } }, select: { id: true, brandId: true, width: true, height: true, brand: { select: { customerId: true } } } }),
    getSettings(),
  ]);
  const logos = logoIds.map((id) => rows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  if (logos.length !== logoIds.length) return { error: "Không tìm thấy một logo đã chọn." };
  if (logos.some((l) => l.brand.customerId !== logos[0].brand.customerId)) return { error: "Các logo vẽ chung một ảnh phải thuộc cùng một khách." };
  if (!isRefImageKey(input.samplePath, logos[0].brandId)) return { error: "Vui lòng tải lên ảnh mẫu tham chiếu." };
  if (!(await getStorage().exists(input.samplePath))) return { error: "Ảnh mẫu tham chiếu chưa được lưu. Hãy tải ảnh mẫu lên lại." };

  const quotaError = await assertQuota(user, 1);
  if (quotaError) return { error: quotaError };

  const data = buildRefLogoGroupImage({ logos, imageNumber: 1, samplePath: input.samplePath, colorFrom, note, settings });
  const day = todayKey();
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({ data: { type: "DESIGN", logoId: logos[0].id, variantsPerMaterial: 1, note: note || null, createdById: user.id } });
    const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
    await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
    const mode = { refLogo: { samplePath: input.samplePath, colorFrom, batch: [session.id], logoIds } };
    await tx.consultSession.update({ where: { id: session.id }, data: { aiAnalysis: mode as unknown as Prisma.InputJsonValue } });
    return session.id;
  });
  return { sessionId };
}

/** Dựng dữ liệu MỘT ảnh ghép nhiều kiểu (D193): `styles` là key các mẫu đã cắt, mỗi logo đủ mọi mẫu. Dùng cho tạo mới và tạo lại. */
export function buildRefLogoMixImage(input: {
  logos: { id: string; width: number; height: number }[];
  styles: { path: string; width: number; height: number }[];
  variantIndex: number;
  variants: number;
  imageNumber: number;
  samplePath: string;
  colorFrom: RefColorSource;
  extraText: string;
  note: string;
  settings: Settings;
}): BuiltImage {
  const pairs = mixAssignments(input.logos.length, input.styles.length);
  const snapshot: LayoutSnapshot = {
    cols: 1,
    rows: 1,
    title: SAMPLE_MATERIAL_TITLE,
    imageNumber: input.imageNumber,
    cells: [],
    design: {
      productType: "",
      styleName: input.variants > 1 ? `${REF_STYLE_NAME} · phương án ${input.variantIndex + 1}` : REF_STYLE_NAME,
      note: input.note,
      refLogo: {
        samplePath: input.samplePath,
        colorFrom: input.colorFrom,
        logoIds: input.logos.map((l) => l.id),
        styles: input.styles.map((s) => s.path),
        ...(input.extraText ? { extraText: input.extraText } : {}),
      },
    },
  };
  return {
    kind: "DESIGN",
    materialId: null,
    variantIndex: input.variantIndex,
    layoutSnapshot: snapshot as unknown as Prisma.InputJsonValue,
    promptUsed: renderRefLogoMixPrompt({ logoCount: input.logos.length, styleCount: input.styles.length, pairs, colorFrom: input.colorFrom, extraText: input.extraText, note: input.note }),
    model: input.settings.imageModel,
    resolution: input.settings.designResolution,
    // khung theo dáng các TẤM sẽ vẽ, tức theo dáng mẫu (không theo dáng logo)
    aspectRatio: groupAspect(pairs.map((p) => input.styles[p.style])),
  };
}

/** Kích thước các mẫu đã cắt, để chọn khung ảnh. */
async function styleSizes(paths: string[]): Promise<{ path: string; width: number; height: number }[]> {
  return Promise.all(
    paths.map(async (path) => {
      const { width, height } = await sharp(await getStorage().get(path)).metadata();
      return { path, width: width ?? 1, height: height ?? 1 };
    }),
  );
}

/**
 * Tạo MỘT phiên ảnh ghép nhiều kiểu (D193). `images` là các ảnh của bộ: mỗi ảnh vẽ các logo `logoIds` (cùng một khách) theo các
 * mẫu cắt `stylePaths`, mỗi logo đủ mọi mẫu, chất liệu theo mẫu. Cả bộ nằm trong một phiên gắn với logo đầu tiên, nên gửi Zalo
 * đi thành một album. Mỗi ảnh, mỗi phương án tính một lượt dùng. Việc gọi AI chạy sau (kickSession).
 */
export async function createRefLogoMixSession(
  user: SessionUser,
  input: { images: { logoIds: string[]; stylePaths: string[] }[]; samplePath: string; variants: number; colorFrom: string; extraText: string; note: string },
): Promise<{ error?: string; sessionId?: string }> {
  const note = input.note.trim().slice(0, MIX_NOTE_MAX);
  const extraText = input.extraText.replace(/["\s]+/g, " ").trim().slice(0, EXTRA_TEXT_MAX);
  const colorFrom: RefColorSource = isRefColorSource(input.colorFrom) ? input.colorFrom : "sample";
  const logoIds = [...new Set(input.images.flatMap((i) => i.logoIds))];
  const stylePaths = [...new Set(input.images.flatMap((i) => i.stylePaths))];
  if (logoIds.length < 1 || input.images.some((i) => i.logoIds.length < 1)) return { error: "Vui lòng chọn ít nhất một logo cần làm." };
  if (stylePaths.length < 1 || input.images.some((i) => i.stylePaths.length < 1 || i.stylePaths.length > PIECES_PICK_MAX)) return { error: `Hãy chọn từ 1 đến ${PIECES_PICK_MAX} mẫu.` };
  if (input.images.some((i) => i.logoIds.length * i.stylePaths.length > MIX_PIECES_MAX)) {
    return { error: `Một ảnh vẽ tối đa ${MIX_PIECES_MAX} nhãn. Với ${PIECES_PICK_MAX - 1} mẫu chỉ chọn tối đa ${REF_GROUP_MAX_LOGOS} logo.` };
  }
  if (!Number.isInteger(input.variants) || input.variants < MIN_VARIANTS || input.variants > MAX_VARIANTS) {
    return { error: `Số phương án phải từ ${MIN_VARIANTS} đến ${MAX_VARIANTS}.` };
  }
  const total = input.images.length * input.variants;
  if (total > MAX_DESIGN_IMAGES) return { error: `Sẽ tạo ${total} ảnh, vượt giới hạn ${MAX_DESIGN_IMAGES} ảnh mỗi lượt. Hãy chọn ít logo hoặc ít phương án hơn.` };

  const [rows, settings] = await Promise.all([
    db.logo.findMany({ where: { id: { in: logoIds } }, select: { id: true, brandId: true, width: true, height: true, brand: { select: { customerId: true } } } }),
    getSettings(),
  ]);
  const logos = logoIds.map((id) => rows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  if (logos.length !== logoIds.length) return { error: "Không tìm thấy một logo đã chọn." };
  if (logos.some((l) => l.brand.customerId !== logos[0].brand.customerId)) return { error: "Các logo làm chung một lượt phải thuộc cùng một khách." };
  if (![input.samplePath, ...stylePaths].every((k) => isRefImageKey(k, logos[0].brandId))) return { error: "Vui lòng tải lên ảnh mẫu tham chiếu." };

  const quotaError = await assertQuota(user, total);
  if (quotaError) return { error: quotaError };

  const styles = new Map((await styleSizes(stylePaths)).map((s) => [s.path, s]));
  const logoById = new Map(logos.map((l) => [l.id, l]));
  const built = input.images.flatMap((image, i) =>
    Array.from({ length: input.variants }, (_, v) =>
      buildRefLogoMixImage({
        logos: image.logoIds.map((id) => logoById.get(id)!),
        styles: image.stylePaths.map((p) => styles.get(p)!),
        variantIndex: v,
        variants: input.variants,
        imageNumber: i * input.variants + v + 1,
        samplePath: input.samplePath,
        colorFrom,
        extraText,
        note,
        settings,
      }),
    ),
  );
  const day = todayKey();
  const sessionId = await db.$transaction(async (tx) => {
    const session = await tx.consultSession.create({ data: { type: "DESIGN", logoId: logos[0].id, variantsPerMaterial: input.variants, note: note || null, createdById: user.id } });
    for (const data of built) {
      const image = await tx.generatedImage.create({ data: { ...data, sessionId: session.id, createdById: user.id } });
      await tx.usageLog.create({ data: { userId: user.id, imageId: image.id, kind: "DESIGN", day } });
    }
    // `logoIds` của phiên chỉ ghi khi nhiều logo nằm chung một ảnh (trang phiên ghi "Ảnh gộp N logo")
    const together = input.images.length === 1 ? logoIds : [];
    const mode = { refLogo: { samplePath: input.samplePath, colorFrom, batch: [session.id], logoIds: together, styles: input.images[0].stylePaths.length } };
    await tx.consultSession.update({ where: { id: session.id }, data: { aiAnalysis: mode as unknown as Prisma.InputJsonValue } });
    return session.id;
  });
  return { sessionId };
}

/**
 * Tên thương hiệu ghi ở đầu ảnh hoàn thiện. Ảnh gộp (D192) có logo của nhiều thương hiệu thì ghi đủ các tên, nối bằng " + ";
 * còn lại (ảnh thường, hoặc các logo cùng một thương hiệu) trả về `fallback` là tên thương hiệu của logo gắn với phiên.
 */
export async function refLogoBrandLabel(layoutSnapshot: unknown, fallback: string): Promise<string> {
  // ảnh ghép nhiều kiểu (D193) và bộ "mỗi logo một ảnh" (D205) có thể chỉ vẽ MỘT logo không phải logo của phiên: vẫn phải ghi theo logo trên ảnh
  const ids = getRefLogoOwnIds(layoutSnapshot as LayoutSnapshot | null);
  if (!ids?.length) return fallback;
  const rows = await db.logo.findMany({ where: { id: { in: ids } }, select: { id: true, brand: { select: { name: true } } } });
  const names = [...new Set(ids.flatMap((id) => rows.find((r) => r.id === id)?.brand.name ?? []))];
  return names.join(" + ") || fallback;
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

  // ảnh ghép nhiều kiểu (D193): vẽ lại đúng các mẫu đã cắt với các logo còn lại
  if (ref.styles?.length) {
    const ids = ref.logoIds ?? [];
    const [rows, session, settings] = await Promise.all([
      db.logo.findMany({ where: { id: { in: ids } }, select: { id: true, width: true, height: true } }),
      db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true, variantsPerMaterial: true } }),
      getSettings(),
    ]);
    const logos = ids.map((id) => rows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
    if (!session || logos.length === 0) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
    let styles: { path: string; width: number; height: number }[];
    try {
      styles = await styleSizes(ref.styles);
    } catch {
      return { error: "Ảnh mẫu đã cắt không còn trong kho. Hãy làm lượt mới từ ảnh mẫu." };
    }
    const data = buildRefLogoMixImage({
      logos,
      styles,
      variantIndex: old.variantIndex,
      variants: session.variantsPerMaterial ?? 1,
      imageNumber: snap.imageNumber ?? 1,
      samplePath: ref.samplePath,
      colorFrom: ref.colorFrom,
      extraText: ref.extraText ?? "",
      note: session.note ?? "",
      settings,
    });
    return { data: { ...data, layoutSnapshot: keepLabelChoice(data.layoutSnapshot, snap) } };
  }

  // ảnh gộp (D192): vẽ lại đúng các logo đó; logo nào đã bị xóa thì bỏ ra, còn dưới hai logo thì thành ảnh một logo của phiên
  const groupIds = getRefLogoGroupIds(snap);
  if (groupIds) {
    const [rows, session, settings] = await Promise.all([
      db.logo.findMany({ where: { id: { in: groupIds } }, select: { id: true, width: true, height: true } }),
      db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true } }),
      getSettings(),
    ]);
    if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
    const logos = groupIds.map((id) => rows.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
    if (logos.length > 1) {
      const data = buildRefLogoGroupImage({ logos, imageNumber: snap.imageNumber ?? 1, samplePath: ref.samplePath, colorFrom: ref.colorFrom, note: session.note ?? "", settings });
      return { data: { ...data, layoutSnapshot: keepLabelChoice(data.layoutSnapshot, snap) } };
    }
  }
  // bộ "mỗi logo một ảnh" (D205): ảnh ghi đúng một logo của riêng nó, có thể không phải logo của phiên
  const ownId = !groupIds && ref.logoIds?.length === 1 ? ref.logoIds[0] : null;
  const [session, material, settings, own] = await Promise.all([
    db.consultSession.findUnique({ where: { id: old.sessionId }, select: { note: true, variantsPerMaterial: true, logo: { select: { id: true, width: true, height: true, originalOfBrand: true, brand: { select: { name: true, customerId: true } } } } } }),
    old.materialId ? db.material.findUnique({ where: { id: old.materialId } }) : null,
    getSettings(),
    ownId ? db.logo.findUnique({ where: { id: ownId }, select: { id: true, width: true, height: true, originalOfBrand: true, brand: { select: { name: true, customerId: true } } } }) : null,
  ]);
  if (!session) return { error: "Không còn dữ liệu để tạo lại ảnh này." };
  if (old.materialId && !material) return { error: "Chất liệu của ảnh này đã bị xóa." };
  if (ownId && !own) return { error: "Logo của ảnh này đã bị xóa nên không tạo lại được." };
  const logo = own ?? session.logo;
  const printed = ref.restyle ? await printedBrands(logo.brand.customerId) : null;

  const built = buildRefLogoImage({
    logo,
    material,
    variantIndex: old.variantIndex,
    variants: session.variantsPerMaterial ?? 1,
    imageNumber: snap.imageNumber ?? 1,
    samplePath: ref.samplePath,
    colorFrom: ref.colorFrom,
    note: session.note ?? "",
    settings,
    restyle: ref.restyle,
    brandName: printed?.(logo),
    ...(ownId ? { logoId: ownId } : {}),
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
