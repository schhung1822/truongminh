import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  images: new Map<string, { id: string; materialId: string; status: string; promptUsed: string; layoutSnapshot: unknown }>(),
  past: [] as { layoutSnapshot: unknown }[],
  learned: [] as unknown[],
  complete: vi.fn(),
  /** lượt hỏi riêng "logo này vẽ gì" (D222), tách khỏi `complete` để đếm lượt nghĩ ý tưởng */
  see: vi.fn(async (): Promise<{ text: string }> => ({ text: "LÀ: dãy núi\nBỘ PHẬN: ba đỉnh nhọn" })),
  liked: vi.fn(async () => [] as { name: string; desc: string }[]),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/chat", () => ({ getChatProvider: () => ({ complete: (input: { messages: { content: { text?: string }[] }[] }) => (input.messages[0].content[0].text!.includes("[[LOGO_VE_GI]]") ? m.see() : m.complete(input)) }), text: (t: string) => ({ type: "text", text: t }) }));
vi.mock("@/lib/db", () => ({
  db: {
    generatedImage: {
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => void Object.assign(m.images.get(where.id)!, data)),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => m.images.get(where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { kind?: string } }) => (where.kind ? m.past : [...m.images.values()])),
    },
    material: { findUnique: vi.fn(async () => ({ id: "m1", code: "YYB-033", name: "Decal 2 màu", groupName: "Decal", printTech: "Khắc laser" })) },
    brand: { findUnique: vi.fn(async () => ({ name: "Gió", customerId: "c1" })) },
    stylizeStyle: { findMany: vi.fn(async () => m.learned) },
  },
}));
vi.mock("@/lib/favorites/store", () => ({ loadLikedStyles: m.liked }));
vi.mock("@/lib/materials/options", () => ({ loadOptions: async () => [] }));
vi.mock("@/lib/materials/option-types", () => ({ optionLabel: () => "" }));
vi.mock("@/lib/settings", () => ({ getSettings: async () => ({ workshopName: "Xưởng A" }) }));
vi.mock("@/lib/zalo/settings", () => ({ getZaloSettings: async () => ({ chatModel: "gpt-thu" }) }));
vi.mock("@/lib/logos/shape", () => ({ ensureLogoShape: vi.fn() }));
vi.mock("./limits", () => ({ assertQuota: vi.fn(), todayKey: () => "" }));
vi.mock("./references", () => ({ ensureLogoUrl: async () => "https://anh/logo.png", ensureMaterialUrl: async () => "https://anh/chat-lieu.png" }));
vi.mock("./extra-refs", () => ({ InputImageError: class extends Error {}, ensureStoredImageUrl: async (p: string) => `https://anh/${p}` }));
vi.mock("./stylize-samples", () => ({ storeSamples: vi.fn() }));

import { IDEAS_PER_ASK } from "@/lib/design/stylize";
import type { LayoutSnapshot } from "./snapshot";
import { ensureStylizeAnalysis, STYLIZE_PENDING_PROMPT } from "./stylize";

type Ask = { messages: { content: { type: string; text?: string; image_url?: { url: string } }[] }[] };
type Stylize = NonNullable<NonNullable<LayoutSnapshot["design"]>["stylize"]>;

const userText = (call: number) => (m.complete.mock.calls[call][0] as Ask).messages[1].content[0].text!;
const urls = (call: number) => (m.complete.mock.calls[call][0] as Ask).messages[1].content.flatMap((p) => (p.image_url ? [p.image_url.url] : []));
const stylizeOf = (id: string) => (m.images.get(id)!.layoutSnapshot as LayoutSnapshot).design!.stylize!;

/** AI giả: trả đúng số ý được xin, tên không bao giờ trùng nhau. */
let told = 0;
const LOI = ["DOI_TRONG", "VIEN_THEO", "DIEM_NHAN", "THEM_NGOAI"];
const answer = (n: number) => ({ text: JSON.stringify({ summary: "Logo núi.", styles: Array.from({ length: n }, () => ({ loi: LOI[told % LOI.length], huong: `dáng riêng số ${++told}`, name: `Ý tưởng ${told}`, desc: "Lấy từ sừng núi.", prompt: `Outer shape number ${told}.` })) }) });
const asked = (input: Ask) => Number(/(?:nghĩ ra|viết lại) đúng (\d+) (?:ý tưởng|cách xẻ|lời tả)/.exec(input.messages[1].content[0].text!)![1]);

function lot(sizes: number[], extra: Partial<Stylize> = {}) {
  return sizes.map((count, index) => {
    const row = {
      id: `i${index}`,
      sessionId: "s1",
      materialId: "m1",
      status: "PENDING",
      promptUsed: STYLIZE_PENDING_PROMPT,
      layoutSnapshot: { cols: 1, rows: 1, title: "", cells: [], design: { productType: "", styleName: "Cách điệu", note: "", stylize: { count, cols: 2, rows: 2, ...(sizes.length > 1 ? { batch: { seed: "lo-1", sizes, index } } : {}), ...extra } } },
    };
    m.images.set(row.id, row);
    return { ...row, session: { note: null, logo: { id: "l1", brandId: "b1", isBadge: false } } } as unknown as Parameters<typeof ensureStylizeAnalysis>[0];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.images.clear();
  m.past = [];
  m.learned = [];
  told = 0;
  m.complete.mockImplementation(async (input: Ask) => answer(asked(input)));
});

describe("ensureStylizeAnalysis: AI tự nghĩ ý tưởng cho cả lượt (D218)", () => {
  it("20 mẫu trong 5 ảnh gửi song song: chỉ nghĩ một lần, chia hai lượt hỏi, không ảnh nào trùng ý ảnh nào", async () => {
    const results = await Promise.all(lot([4, 4, 4, 4, 4]).map((img) => ensureStylizeAnalysis(img)));
    expect(m.complete).toHaveBeenCalledTimes(2);
    const names = results.flatMap((r) => r!.layoutSnapshot.design!.stylize!.ideas!.map((i) => i.name));
    expect(names).toEqual(Array.from({ length: 20 }, (_, i) => `Ý tưởng ${i + 1}`));
    for (const [i, r] of results.entries()) {
      expect(stylizeOf(`i${i}`)).toMatchObject({ count: 4, source: "ai", free: true, summary: "Logo núi." });
      expect(r!.promptUsed).toContain(`Outer shape number ${i * 4 + 1}.`);
      // mỗi ý giữ lối của nó, nhờ đó AI vẽ biết ô nào không có tấm nền (D222)
      expect(stylizeOf(`i${i}`).ideas!.map((x) => x.approach)).toEqual(LOI);
      expect(r!.promptUsed).toContain("NO plate; the logo traced unchanged");
    }
    // chỉ xem logo một lần cho cả lượt, và lượt hỏi nào cũng được cho biết logo vẽ gì
    expect(m.see).toHaveBeenCalledTimes(1);
    for (const k of [0, 1]) expect(userText(k)).toContain("dãy núi (ba đỉnh nhọn)");
    // lượt hỏi sau biết các ý của lượt trước
    expect(userText(0)).not.toContain("ĐÃ LÀM CHO LOGO NÀY RỒI");
    expect(userText(1)).toContain("- Ý tưởng 1: dáng riêng số 1");
    expect(userText(1)).toContain(`- Ý tưởng ${IDEAS_PER_ASK}:`);
  });

  it("ý đã làm cho logo này ở lần trước được nhắc để tránh; ảnh đã có ý thì không hỏi lại", async () => {
    m.past = [{ layoutSnapshot: { design: { stylize: { ideas: [{ name: "Khiên núi", desc: "", prompt: "", direction: "khiên đáy nhọn" }] } } } }, { layoutSnapshot: null }];
    const [img] = lot([4]);
    const r = await ensureStylizeAnalysis(img);
    expect(userText(0)).toContain("- Khiên núi: khiên đáy nhọn");
    expect(await ensureStylizeAnalysis({ ...img, layoutSnapshot: r!.layoutSnapshot })).toBeNull();
    expect(m.complete).toHaveBeenCalledTimes(1);
  });

  it("phát triển từ mẫu khách chọn: AI được xem logo, chất liệu rồi tới ảnh từng mẫu", async () => {
    const from = [{ path: "mau-1.jpg", number: 1, name: "Khiên núi", desc: "", prompt: "A shield." }, { path: "mau-8.jpg", number: 8, name: "Cờ hiệu", desc: "", prompt: "A banner." }];
    await ensureStylizeAnalysis(lot([4], { from })[0]);
    expect(urls(0)).toEqual(["https://anh/logo.png", "https://anh/chat-lieu.png", "https://anh/mau-1.jpg", "https://anh/mau-8.jpg"]);
    expect(userText(0)).toContain('- Mẫu số 8: "Cờ hiệu"');
    expect(stylizeOf("i0").from).toEqual(from);
  });

  it("AI trả lời hỏng một lượt thì hỏi lại; hỏng hẳn thì dùng kiểu dự phòng và ghi rõ là mặc định", async () => {
    m.complete.mockResolvedValueOnce({ text: "xin lỗi" });
    await ensureStylizeAnalysis(lot([4])[0]);
    expect(m.complete).toHaveBeenCalledTimes(2);
    expect(stylizeOf("i0").source).toBe("ai");

    m.images.clear();
    m.complete.mockReset().mockRejectedValue(new Error("hết giờ"));
    await Promise.all(lot([4, 4]).map((img) => ensureStylizeAnalysis(img)));
    expect(m.complete).toHaveBeenCalledTimes(3);
    const all = [...stylizeOf("i0").ideas!, ...stylizeOf("i1").ideas!];
    expect(stylizeOf("i1")).toMatchObject({ source: "default", count: 4 });
    expect(stylizeOf("i1").free).toBeUndefined();
    expect(new Set(all.map((i) => i.name)).size).toBe(8);
    // dự phòng của kiểu tự do cũng không rơi về khuôn (D222)
    expect(all.every((i) => i.approach === "DOI_TRONG")).toBe(true);
  });

  it("AI quên ghi lối thì lấy lối đã giao; xem logo lỗi thì vẫn nghĩ được (D222)", async () => {
    m.see.mockRejectedValueOnce(new Error("hết giờ"));
    m.complete.mockImplementationOnce(async (input: Ask) => ({ text: answer(asked(input)).text.replace(/"loi":"[A-Z_]+",/g, "") }));
    await ensureStylizeAnalysis(lot([4])[0]);
    expect(stylizeOf("i0").ideas!.map((i) => i.approach)).toEqual(LOI);
    expect(userText(0)).not.toContain("dãy núi");
  });

  it("khách xin đặt trên tấm nền: nghĩ dáng tấm, vẽ đúng dáng được tả, không nhắc ý của các lối khác (D222)", async () => {
    m.past = [{ layoutSnapshot: { design: { stylize: { ideas: [{ name: "Đuôi lửa", desc: "", prompt: "", approach: "MOC_RA" }, { name: "Khiên núi", desc: "", prompt: "" }] } } } }];
    const r = await ensureStylizeAnalysis(lot([4], { plate: true })[0]);
    expect(userText(0)).toContain("Khiên núi");
    expect(userText(0)).not.toContain("Đuôi lửa");
    expect(r!.promptUsed).toContain("never swap it for a simpler stock shape");
    expect(r!.promptUsed).not.toContain("NO plate; the logo traced unchanged");
  });

  it("AI nghĩ thiếu: ảnh đầu đủ ý của AI, phần thiếu bù bằng biến tấu của mẫu khách chọn", async () => {
    m.complete.mockReset().mockResolvedValueOnce(answer(5)).mockRejectedValue(new Error("hết giờ"));
    const from = [{ path: "mau-1.jpg", number: 1, name: "Khiên núi", desc: "Đáy nhọn", prompt: "A shield." }];
    await Promise.all(lot([4, 4], { from }).map((img) => ensureStylizeAnalysis(img)));
    expect(stylizeOf("i0").ideas!.map((i) => i.name)).toEqual(["Ý tưởng 1", "Ý tưởng 2", "Ý tưởng 3", "Ý tưởng 4"]);
    const second = stylizeOf("i1");
    expect(second.ideas).toHaveLength(4);
    expect(second.ideas![0].name).toBe("Ý tưởng 5");
    expect(second.ideas!.slice(1).every((i) => i.prompt.startsWith("A shield."))).toBe(true);
    expect(second.source).toBe("ai");
  });

  it("chỉ đổi bên trong logo, theo ảnh mẫu khách gửi (D219): ảnh mẫu đi sau logo và chất liệu, chỉ nhắc ý cũ cùng kiểu", async () => {
    const old = (name: string, inside?: boolean) => ({ layoutSnapshot: { design: { stylize: { ...(inside ? { inside } : {}), ideas: [{ name, desc: "", prompt: "", direction: "nét thẳng dày" }] } } } });
    m.past = [old("Khiên núi"), old("Sọc chéo", true)];
    m.liked.mockResolvedValueOnce([{ name: "Viền may đôi", desc: "" }]);
    const r = await ensureStylizeAnalysis(lot([4], { inside: true, refs: ["mau-a.jpg", "mau-b.jpg"] })[0]);
    expect(urls(0)).toEqual(["https://anh/logo.png", "https://anh/chat-lieu.png", "https://anh/mau-a.jpg", "https://anh/mau-b.jpg"]);
    expect(userText(0)).toContain("đúng 4 cách xẻ bên trong");
    expect(userText(0)).toContain("- Sọc chéo: nét thẳng dày");
    expect(userText(0)).not.toContain("Khiên núi");
    expect(userText(0)).not.toContain("GU CỦA KHÁCH");
    expect(stylizeOf("i0")).toMatchObject({ inside: true, refs: ["mau-a.jpg", "mau-b.jpg"], source: "ai", free: true });
    expect(r!.promptUsed).toContain("Its OUTLINE is fixed");
    // kiểu mặc định gồm cả đổi bên trong nên nhắc hết, trừ mẫu vẽ lại logo của D222: đề tài đó được làm lại với logo giữ nguyên (D223)
    m.images.clear();
    m.past.push({ layoutSnapshot: { design: { stylize: { ideas: [{ name: "Cừu lông xù", desc: "", prompt: "", approach: "DUNG_LAI" }] } } } });
    await ensureStylizeAnalysis(lot([4])[0]);
    expect(userText(1)).toContain("Khiên núi");
    expect(userText(1)).toContain("Sọc chéo");
    expect(userText(1)).not.toContain("Cừu lông xù");
  });

  it("AI hỏng hẳn ở kiểu bên trong: dùng cách xẻ dựng sẵn, không rơi về tấm nền", async () => {
    m.complete.mockReset().mockRejectedValue(new Error("hết giờ"));
    m.learned = [{ id: "g1", name: "Mác da", description: "d", recipe: "A rounded rectangle plate.", fine: false, forCut: true }];
    await ensureStylizeAnalysis(lot([4], { inside: true })[0]);
    expect(stylizeOf("i0")).toMatchObject({ source: "default", inside: true });
    expect(stylizeOf("i0").ideas).toHaveLength(4);
    expect(JSON.stringify(stylizeOf("i0").ideas)).not.toContain("rounded rectangle plate");
    expect(m.images.get("i0")!.promptUsed).toContain("Its OUTLINE is fixed");
  });
});

describe("ensureStylizeAnalysis: sửa mẫu đã gửi, tránh mẫu bị loại (D221)", () => {
  const old = (n: number) => ({ path: `mau-${n}.jpg`, number: n, name: `Mẫu cũ ${n}`, desc: "", prompt: `Old treatment ${n}.` });
  /** Hai ảnh sửa 5 mẫu: mỗi ảnh chỉ giữ các mẫu của riêng nó. */
  const fixLot = () => {
    const rows = lot([3, 2], { fix: true });
    [[5, 6, 7], [8, 9]].forEach((ns, i) => void (stylizeOf(`i${i}`).from = ns.map(old)));
    return rows;
  };

  it("mỗi ảnh hỏi riêng về đúng các mẫu của nó, AI vẽ được dặn nhìn ảnh mẫu cũ", async () => {
    const rows = fixLot();
    await Promise.all(rows.map((img) => ensureStylizeAnalysis(img)));
    expect(m.complete).toHaveBeenCalledTimes(2);
    const byCall = [0, 1].map((k) => urls(k).slice(2).join()).sort();
    expect(byCall).toEqual(["https://anh/mau-5.jpg,https://anh/mau-6.jpg,https://anh/mau-7.jpg", "https://anh/mau-8.jpg,https://anh/mau-9.jpg"]);
    expect(stylizeOf("i0").ideas).toHaveLength(3);
    expect(stylizeOf("i1")).toMatchObject({ count: 2, source: "ai", fix: true });
    expect(m.images.get("i1")!.promptUsed).toContain("revising reference image 4");
    expect(m.see).not.toHaveBeenCalled();
  });

  it("AI trả thiếu lời tả thì hỏi lại cả lượt; hỏng hẳn thì vẽ theo lời tả cũ kèm nguyên văn góp ý", async () => {
    m.complete.mockResolvedValueOnce(answer(2));
    const [img] = fixLot();
    await ensureStylizeAnalysis(img);
    expect(m.complete).toHaveBeenCalledTimes(2);
    expect(stylizeOf("i0").ideas).toHaveLength(3);

    m.images.clear();
    m.complete.mockReset().mockRejectedValue(new Error("hết giờ"));
    const [again] = fixLot();
    await ensureStylizeAnalysis({ ...again, session: { ...again.session, note: "cho đặc lại" } });
    const st = stylizeOf("i0");
    expect(st.source).toBe("default");
    expect(st.ideas!.map((i) => i.name)).toEqual(["Mẫu cũ 5", "Mẫu cũ 6", "Mẫu cũ 7"]);
    expect(st.ideas![0].prompt).toContain("Old treatment 5.");
    expect(st.ideas![0].prompt).toContain("cho đặc lại");
  });

  it("mẫu khách bảo bỏ được nêu ra để tránh", async () => {
    await ensureStylizeAnalysis(lot([4], { avoid: [{ name: "Khiên núi", desc: "Đáy nhọn" }] })[0]);
    expect(userText(0)).toContain("KHÁCH ĐÃ BẢO BỎ các mẫu này");
    expect(userText(0)).toContain("Khiên núi");
  });
});
