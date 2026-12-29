import { describe, expect, it } from "vitest";
import { ADVICE_CATEGORY, CATEGORIES, categoryInfo } from "@/lib/knowledge/roles";
import { formatMaterials } from "@/lib/knowledge/format";
import { ADVICE_MARKER, ADVICE_MAX_CHARS, ADVICE_PREFIX, buildAdvicePrompt, fitNotes, materialLine, MAX_NOTES, NO_ADVICE, parseAdvice, pickShown, type AdviceMaterial } from "./result-advice";

const gold: AdviceMaterial = { label: "3", code: "SU-01", name: "Su vàng", kind: "ENGRAVE", front: "vàng kim gương", back: "đen mờ" };
const check: AdviceMaterial = { label: "9", code: "CR-02", name: "Caro đen trắng", kind: "CUT", front: "đen trắng (caro)", back: "đen trắng (caro)" };
const note = { title: "Decal chân đen: khắc mảng lớn dễ ám muội", body: "Khắc mảng lớn trên decal chân đen thì sinh muội đen.\nPhương án 1: ép lên đề can nền đen, dày hơn và đắt hơn." };

describe("lời dặn cho AI", () => {
  const base = { workshopName: "Xưởng Thử", what: "catalog" as const, imageCount: 6, shownCount: 2, hasLogo: true, materials: [gold, check], notes: [note] };

  it("có dấu nhận biết, các bài lưu ý nguyên văn và từng chất liệu với kiểu hàng, màu mặt, màu chân", () => {
    const { system, user } = buildAdvicePrompt(base);
    expect(system).toContain(ADVICE_MARKER);
    expect(system).toContain(`"${ADVICE_PREFIX}"`);
    expect(system).toContain(NO_ADVICE);
    expect(user).toContain(`### ${note.title}\n${note.body}`);
    expect(user).toContain("- số 3 · SU-01 · Su vàng · hàng khắc · mặt vàng kim gương · chân đen mờ");
    expect(user).toContain("- số 9 · CR-02 · Caro đen trắng · hàng cắt, không khắc · mặt");
    expect(system).toContain("Hàng khắc có hai lớp");
  });

  // Thử với model thật (2026-12-29): thiếu hai câu này thì ảnh catalog chỉ có viền khắc mảnh vẫn bị nhắc "khắc mảng lớn" chừng 1 trên 4 lượt,
  // vì AI đo bằng hình logo (mảng to, chữ đậm) chứ không đo phần bị khắc.
  it("dặn đo bằng phần bị khắc trong ảnh kết quả, và viền quanh hình là cách làm thường ngày", () => {
    const { system } = buildAdvicePrompt(base);
    expect(system).toContain("đo bằng PHẦN BỊ KHẮC thấy được trong ảnh kết quả của từng mẫu, không đo bằng hình logo");
    expect(system).toContain("đường viền lộ màu lớp chân chạy quanh hình và chữ là cách làm thường ngày của hàng khắc, tự nó không tính là khắc nhiều");
    expect(system).toContain("Mẫu có mặt và chân cùng màu thì không nhìn ra chỗ khắc");
  });

  it("điều đã nhắc rồi thì không giải thích lại: cùng logo chỉ một câu khi có mẫu mới, logo khác một câu", () => {
    const { system } = buildAdvicePrompt(base);
    expect(system).toContain("điều đã nhắc rồi thì không giải thích lại, không kể lại phương án");
    expect(system).toContain(`còn không thì trả ${NO_ADVICE}`);
  });

  it("nói rõ ảnh nào là logo, ảnh nào là kết quả, và chỉ xem một phần khi ảnh nhiều", () => {
    const { user } = buildAdvicePrompt(base);
    expect(user).toContain("Ảnh 1 là logo gốc. Ảnh 2 đến Ảnh 3 là ảnh kết quả (2 trên 6 ảnh đã giao");
    const noLogo = buildAdvicePrompt({ ...base, hasLogo: false, imageCount: 1, shownCount: 1 }).user;
    expect(noLogo).toContain("ẢNH ĐÍNH KÈM: Ảnh 1 là ảnh kết quả.");
    expect(noLogo).not.toContain("logo gốc");
  });

  it("kèm cỡ logo khi người ra lệnh đã nói, và điều đã nhắc gần đây kèm việc có phải cùng logo không", () => {
    const { user } = buildAdvicePrompt({ ...base, sizeText: "3 x 2,3 cm", said: [{ text: "Em lưu ý thêm: các mẫu chân đen dễ ám muội.", sameLogo: false }] });
    expect(user).toContain("Logo thật khoảng 3 x 2,3 cm.");
    expect(user).toContain("- (logo khác) Em lưu ý thêm: các mẫu chân đen dễ ám muội.");
    expect(buildAdvicePrompt(base).user).toContain("chưa nhắc gì");
  });

  it("không đưa tên thương hiệu hay tên khách vào lời dặn", () => {
    const { system, user } = buildAdvicePrompt(base);
    expect(`${system}\n${user}`).not.toMatch(/thương hiệu|khách hàng/i);
  });

  it("chất liệu không có số mẫu hay thiếu màu thì dòng vẫn gọn", () => {
    expect(materialLine({ label: "", code: "X1", name: "Da  nâu", kind: "ENGRAVE", front: null, back: null })).toBe("- X1 · Da nâu · hàng khắc");
  });
});

describe("chọn bài lưu ý", () => {
  it("giữ thứ tự, bỏ bài trống, cả bài hoặc không, không quá số bài tối đa", () => {
    const many = Array.from({ length: MAX_NOTES + 4 }, (_, i) => ({ title: `Bài ${i}`, body: "nội dung" }));
    expect(fitNotes(many).map((n) => n.title)).toEqual(many.slice(0, MAX_NOTES).map((n) => n.title));
    expect(fitNotes([{ title: " ", body: "x" }, { title: "A", body: " " }, { title: "B", body: "có" }])).toEqual([{ title: "B", body: "có" }]);
    const huge = { title: "To", body: "x".repeat(7_000) };
    expect(fitNotes([huge, { title: "Nhỏ", body: "vừa" }])).toEqual([{ title: "Nhỏ", body: "vừa" }]);
  });
});

describe("đọc câu trả lời của AI", () => {
  it("KHONG dưới mọi dạng là không nhắc", () => {
    for (const raw of ["KHONG", "khong", "Không.", "<escape>KHONG</escape>", "<text preserveWhitespace>KHONG</text>", "**KHONG**", '"KHONG"', "KHONG - không có lưu ý nào khớp.", "", "   "]) expect(parseAdvice(raw)).toBeNull();
  });

  it("lời nhắc được dọn thành một đoạn, mở đầu đúng cụm quy ước", () => {
    expect(parseAdvice("<escape>Em lưu ý thêm: các mẫu chân đen như số 3, 7 dễ ám muội nếu ép lên áo sáng màu.</escape>")).toBe("Em lưu ý thêm: các mẫu chân đen như số 3, 7 dễ ám muội nếu ép lên áo sáng màu.");
    expect(parseAdvice("**Lưu ý:** logo này có mảng khắc lớn.\n- Nên ép lên đề can nền đen.")).toBe("Em lưu ý thêm: logo này có mảng khắc lớn. Nên ép lên đề can nền đen.");
    expect(parseAdvice("Dạ, em xin lưu ý thêm: Mẫu số 5 có mảng khắc lớn trên decal chân đen.")).toBe("Em lưu ý thêm: Mẫu số 5 có mảng khắc lớn trên decal chân đen.");
    expect(parseAdvice("Các mẫu chân đen có mảng khắc lớn, dễ ám muội.")).toBe("Em lưu ý thêm: Các mẫu chân đen có mảng khắc lớn, dễ ám muội.");
  });

  it("câu trả lời quá ngắn để là một lời nhắc thì bỏ", () => {
    expect(parseAdvice("Em lưu ý thêm:")).toBeNull();
    expect(parseAdvice("Lưu ý: ổn.")).toBeNull();
  });

  it("lời nhắc quá dài thì cắt ở cuối câu gần nhất", () => {
    const long = `Em lưu ý thêm: ${"Các mẫu chân đen có mảng khắc lớn nên dễ ám muội khi ép lên áo sáng màu. ".repeat(12)}`;
    const out = parseAdvice(long)!;
    expect(out.length).toBeLessThanOrEqual(ADVICE_MAX_CHARS);
    expect(out.endsWith("sáng màu.")).toBe(true);
    const noStop = parseAdvice(`Em lưu ý thêm: ${"mẫu chân đen ".repeat(80)}`)!;
    expect(noStop.length).toBeLessThanOrEqual(ADVICE_MAX_CHARS + 1);
    expect(noStop.endsWith("…")).toBe(true);
  });
});

describe("chọn ảnh kết quả cho AI xem", () => {
  const E = { kinds: ["ENGRAVE" as const] };
  const C = { kinds: ["CUT" as const] };

  it("ít ảnh thì xem hết", () => {
    expect(pickShown([C, E], "catalog", 2)).toEqual([0, 1]);
  });

  it("catalog nhiều trang: trang đầu có hàng khắc và trang đầu có hàng cắt", () => {
    expect(pickShown([C, C, E, E, E], "catalog", 2)).toEqual([0, 2]);
    expect(pickShown([E, E, E, C], "catalog", 2)).toEqual([0, 3]);
    expect(pickShown([E, E, E], "catalog", 2)).toEqual([0, 1]);
  });

  it("ảnh cách điệu: lấy lần lượt từ đầu", () => {
    expect(pickShown([E, E, E, E, E, E], "stylize", 4)).toEqual([0, 1, 2, 3]);
  });
});

describe("kho kiến thức", () => {
  it("có danh mục lưu ý kỹ thuật, bài mới mặc định công khai cho trợ lý sale và AI soạn nháp", () => {
    const c = CATEGORIES.find((x) => x.key === ADVICE_CATEGORY)!;
    expect(c.visibility).toBe("PUBLIC");
    expect(c.roles).toEqual(["SALE_ASSISTANT", "DRAFT_REPLY"]);
    expect(categoryInfo(ADVICE_CATEGORY).key).toBe(ADVICE_CATEGORY);
    // "Khác" vẫn là danh mục cuối: categoryInfo rơi về đó khi gặp khóa lạ
    expect(CATEGORIES[CATEGORIES.length - 1].key).toBe("khac");
  });

  it("danh sách chất liệu cho AI trò chuyện ghi màu lớp chân, để AI biết chất liệu nào là chân đen", () => {
    const mats = [
      { code: "SU-01", name: "Su vàng", groupName: "Giả gương", printTech: "Khắc laser", descHuman: null, thicknessMm: 0.8, backColorName: "đen mờ" },
      { code: "CR-02", name: "Caro", groupName: "Vải", printTech: "Cắt laser", descHuman: null, thicknessMm: null, backColorName: null },
    ];
    const out = formatMaterials("SALE_ASSISTANT", mats);
    expect(out).toMatch(/- SU-01 \| Su vàng \| nhóm Giả gương \| Khắc laser \| dày [^|]+ \| chân đen mờ/);
    expect(out).toContain("- CR-02 | Caro | nhóm Vải | Cắt laser");
    expect(out).not.toContain("CR-02 | Caro | nhóm Vải | Cắt laser | chân");
    expect(formatMaterials("CARE_PLANNER", mats)).not.toContain("chân");
  });
});
