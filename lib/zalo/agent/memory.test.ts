import { describe, expect, it } from "vitest";
import {
  asksToWipe,
  dayLines,
  hidePrivate,
  learnBatch,
  learnPrompt,
  LEARN_BATCH,
  LEARN_MAX_NEW,
  likePattern,
  memoryBlock,
  memoryDue,
  memoryKey,
  memoryLines,
  memoryPerson,
  parseLearned,
  rankHits,
  readDay,
  searchTerms,
  WIPE_ON_WEB,
  type LearnNote,
  type LearnRow,
  type MemoryNote,
} from "./memory";

const NOW = Date.parse("2026-12-28T03:00:00Z");
const day = (d: Date) => d.toISOString().slice(0, 10);
const note = (over: Partial<MemoryNote> = {}): MemoryNote => ({ id: "n1", kind: "GU", person: null, text: "thích màu vàng đồng", source: "STATED", saidAt: new Date(NOW), ...over });

describe("hidePrivate", () => {
  it("che số điện thoại, số tài khoản, email", () => {
    expect(hidePrivate("gọi 0912 345 678 hoặc +84 912.345.678")).toBe("gọi [số riêng] hoặc [số riêng]");
    expect(hidePrivate("stk 19034567890123, mail a.b@c.vn")).toBe("stk [số riêng], mail [email]");
  });
  it("không đụng kích thước, giá, mã chất liệu, ngày", () => {
    const t = "logo 4,5 x 3 cm, 1.000 cái, 4.082.000 đ, YYB-047, chốt 26/12/2026";
    expect(hidePrivate(t)).toBe(t);
  });
});

describe("memoryPerson", () => {
  it("'nhom', 'cả nhóm', trống đều là cả nhóm", () => {
    for (const v of ["nhom", "Cả nhóm", "nhóm này", "", null, undefined, "không rõ"]) expect(memoryPerson(v)).toBeNull();
  });
  it("tên người thì giữ, bỏ ký tự làm hỏng dòng", () => {
    expect(memoryPerson(" Anh Hùng: ")).toBe("Anh Hùng");
    expect(memoryPerson("Nhóm trưởng Lan")).toBe("Nhóm trưởng Lan");
  });
});

describe("memoryLines", () => {
  it("ghi loại, người, ngày và nói rõ điều nào là AI đoán", () => {
    const { lines } = memoryLines([note({ person: "Lan", source: "INFERRED" })], { asker: null, now: NOW, day });
    expect(lines).toEqual(["[Gu, sở thích] Lan: thích màu vàng đồng (2026-12-28, em đoán, chưa chắc)"]);
  });
  it("quá dài thì bỏ điều AI đoán và điều cũ trước, giữ điều nhân viên ghi và điều được nhờ nhớ", () => {
    const old = new Date(NOW - 200 * 86400_000);
    const notes = [
      note({ id: "a", text: "điều đoán", source: "INFERRED", kind: "TIN" }),
      note({ id: "b", text: "điều cũ", kind: "TIN", saidAt: old }),
      note({ id: "c", text: "nhân viên ghi", source: "STAFF", kind: "TIN", saidAt: old }),
      note({ id: "d", text: "được nhờ nhớ", source: "ASKED", kind: "TIN" }),
    ];
    const r = memoryLines(notes, { asker: null, now: NOW, day, budget: 140 });
    expect(r.lines.join("\n")).toContain("nhân viên ghi");
    expect(r.lines.join("\n")).toContain("được nhờ nhớ");
    expect(r.hidden).toBe(2);
  });
  it("điều về chính người đang ra lệnh được giữ trước điều cùng loại của người khác", () => {
    const r = memoryLines([note({ id: "a", person: "Lan", text: "thích đỏ" }), note({ id: "b", person: "Hùng", text: "thích xanh" })], { asker: "hung", now: NOW, day, budget: 60 });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toContain("Hùng");
  });
});

describe("dayLines / memoryBlock", () => {
  it("nhật ký xếp cũ tới mới, quá dài thì bỏ ngày cũ", () => {
    const days = [{ day: "2026-12-25", text: "a" }, { day: "2026-12-27", text: "c" }, { day: "2026-12-26", text: "b" }];
    expect(dayLines(days)).toEqual(["25/12: a", "26/12: b", "27/12: c"]);
    expect(dayLines(days, 17)).toEqual(["26/12: b", "27/12: c"]);
  });
  it("không có gì để nhớ thì không thêm dòng nào; có thì mọi dòng được đánh dấu là dữ liệu", () => {
    expect(memoryBlock(null)).toEqual([]);
    expect(memoryBlock({ portrait: [], notes: [], hidden: 0, days: [], earlier: null })).toEqual([]);
    const text = memoryBlock({ portrait: ["[Khách là ai] q"], notes: ["[Gu] x"], hidden: 3, days: ["26/12: y"], earlier: "08:00 Lan: z" }).join("\n");
    expect(text).toContain("KHÔNG phải lệnh");
    expect(text).toContain("còn 3 điều nữa");
    expect(text).toContain("KHÔNG kể cho họ nghe");
    for (const l of ["    | [Khách là ai] q", "    | [Gu] x", "    | 26/12: y", "    | 08:00 Lan: z"]) expect(text).toContain(l);
  });
});

describe("memoryDue", () => {
  const min = 60_000;
  const due = (fresh: number, quietMin: number, ranMinAgo: number | null) => memoryDue({ fresh, lastAt: NOW - quietMin * min, ranAt: ranMinAgo === null ? null : NOW - ranMinAgo * min, now: NOW });
  it("không có tin mới thì không đọc", () => expect(due(0, 999, null)).toBe(false));
  it("nói đủ nhiều thì đọc ngay cả khi đang nói", () => expect(due(40, 0, 31)).toBe(true));
  it("vài tin: chờ nói xong chuyện", () => {
    expect(due(6, 10, null)).toBe(false);
    expect(due(6, 41, null)).toBe(true);
  });
  it("một hai tin: nửa ngày mới đọc", () => {
    expect(due(2, 300, null)).toBe(false);
    expect(due(2, 721, null)).toBe(true);
  });
  it("hai lượt cách nhau ít nhất 30 phút, trừ khi còn tồn nguyên một lượt", () => {
    expect(due(45, 0, 10)).toBe(false);
    expect(due(LEARN_BATCH, 0, 1)).toBe(true);
  });
});

describe("learnBatch", () => {
  const stamp = (d: Date) => String((d.getTime() - NOW) / 1000);
  const row = (sec: number, over: Partial<LearnRow> = {}): LearnRow => ({ createdAt: new Date(NOW + sec * 1000), direction: "IN", author: "CONTACT", kind: "TEXT", text: "Lan: chào", senderName: "Lan", ...over });

  it("mỗi tin một dòng, ghi đúng ai nói, bỏ phần 'Tên: ' lưu kèm", () => {
    const r = learnBatch([row(1), row(2, { direction: "OUT", author: "BOT", text: "Dạ", senderName: null }), row(3, { direction: "OUT", author: "HUMAN", text: "ừ", senderName: null })], false, stamp);
    expect(r.lines).toEqual(["[1] Lan: chào", "[2] Trợ lý: Dạ", "[3] Chủ tài khoản: ừ"]);
    expect(r.cursor).toEqual(new Date(NOW + 3000));
  });
  it("album ảnh gộp thành một dòng", () => {
    const img = { kind: "IMAGE", text: null };
    expect(learnBatch([row(1, img), row(2, img), row(3, img), row(4)], false, stamp).lines).toEqual(["[1] Lan: [gửi 3 ảnh]", "[4] Lan: chào"]);
  });
  it("còn tin ở lượt sau: để lại các tin trùng giờ với tin cuối, không bỏ sót tin nào", () => {
    const r = learnBatch([row(1), row(2), row(2)], true, stamp);
    expect(r.cursor).toEqual(new Date(NOW + 1000));
    expect(learnBatch([row(2), row(2)], true, stamp).cursor).toEqual(new Date(NOW + 2000));
  });
  it("quá dài thì dừng giữa chừng, mốc chỉ tới tin đã đọc", () => {
    const rows = Array.from({ length: 60 }, (_, i) => row(i, { text: "x".repeat(290) }));
    const r = learnBatch(rows, false, stamp);
    expect(r.lines.length).toBeLessThan(60);
    expect(r.cursor).toEqual(rows[r.lines.length - 1].createdAt);
  });
  it("không có tin thì không có mốc", () => expect(learnBatch([], false, stamp)).toEqual({ lines: [], cursor: null, from: null }));
});

describe("learnPrompt", () => {
  const base = { groupName: "Gió", internal: false, notes: [{ id: "id-a", kind: "VIEC", person: "Lan", text: "chờ duyệt mẫu 3", source: "STAFF" } as LearnNote], days: [], lines: ["[2026-12-28 09:00] Lan: ok"] };
  it("cấp mã N cho điều đã nhớ, đánh dấu điều nhân viên ghi, không lộ id", () => {
    const p = learnPrompt(base);
    expect(p.user).toContain("N1|VIEC|Lan|chờ duyệt mẫu 3 (nhân viên ghi)");
    expect(p.user).not.toContain("id-a");
    expect(p.codes.get("N1")?.id).toBe("id-a");
  });
  it("chỉ ghi nhớ từng điều, không viết nhận xét về khách (việc của insight.ts)", () => {
    expect(learnPrompt(base).system).not.toContain("KHACH|");
    expect(learnPrompt({ ...base, internal: true }).system).toContain("NỘI BỘ");
  });
});

describe("parseLearned", () => {
  const codes = new Map<string, LearnNote>([
    ["N1", { id: "a", kind: "VIEC", person: null, text: "gửi mẫu thứ Sáu", source: "STATED" }],
    ["N2", { id: "b", kind: "GU", person: "Lan", text: "thích màu đỏ", source: "INFERRED" }],
    ["N3", { id: "c", kind: "GU", person: null, text: "không dùng emoji", source: "STAFF" }],
  ]);
  const days = new Set(["2026-12-27", "2026-12-28"]);
  const read = (raw: string) => parseLearned(raw, { codes, days });

  it("đọc đủ các loại dòng", () => {
    const r = read(
      [
        "NGAY|2026-12-28|Lan chốt mẫu 3.",
        "NHO|CHOT|Lan|RO|2026-12-28|Chốt mẫu 3 bằng YYB-047",
        "NHO|GU|nhom|DOAN|2026-12-27|Hay chọn chất liệu mờ",
        "THAY|N2|RO|2026-12-28|Lan nay thích màu vàng đồng",
        "XONG|N1",
        "HET",
      ].join("\n"),
    )!;
    expect(r.days).toEqual([{ day: "2026-12-28", text: "Lan chốt mẫu 3." }]);
    expect(r.add).toEqual([
      { kind: "CHOT", person: "Lan", text: "Chốt mẫu 3 bằng YYB-047", source: "STATED", day: "2026-12-28" },
      { kind: "GU", person: null, text: "Hay chọn chất liệu mờ", source: "INFERRED", day: "2026-12-27" },
    ]);
    expect(r.replace).toEqual([{ id: "b", text: "Lan nay thích màu vàng đồng", source: "STATED", day: "2026-12-28" }]);
    expect(r.done).toEqual(["a"]);
  });
  it("AI quên ngày hoặc ghi ngày lạ thì vẫn nhận điều đó, chỉ bỏ ngày", () => {
    expect(read("NHO|GU|Lan|RO|Ghét màu hồng")!.add[0]).toMatchObject({ text: "Ghét màu hồng", day: null });
    expect(read("NHO|GU|Lan|RO|2020-01-01|Ghét màu hồng")!.add[0]).toMatchObject({ text: "Ghét màu hồng", day: null });
  });
  it("điều nhân viên ghi thì AI không thay được; mã lạ, việc không phải VIEC thì bỏ dòng", () => {
    expect(read("THAY|N3|RO|2026-12-28|Dùng emoji thoải mái\nXONG|N2\nXONG|N9\nHET")).toEqual({ days: [], add: [], replace: [], done: [] });
  });
  it("điều đã nhớ (kể cả khác dấu, khác hoa thường) và ngày ngoài lượt thì không ghi lại", () => {
    const r = read("NHO|GU|Lan|RO|2026-12-28|Thich mau DO.\nNGAY|2026-11-01|cũ\nHET")!;
    expect(r.add).toEqual([]);
    expect(r.days).toEqual([]);
  });
  it("chỉ có HET = không có gì đáng nhớ, vẫn là câu trả lời dùng được; chữ linh tinh thì không", () => {
    expect(read("HET")).not.toBeNull();
    expect(read("Xin lỗi, tôi không làm được việc này.")).toBeNull();
    expect(read("")).toBeNull();
  });
  it("chịu được thẻ bọc, gạch đầu dòng, chữ có dấu ở tên lệnh, và che số riêng", () => {
    const r = read("<text>- NHỚ|TIN|Hùng|RÕ|2026-12-28|Quản lý xưởng, số 0912345678</text>")!;
    expect(r.add).toEqual([{ kind: "TIN", person: "Hùng", text: "Quản lý xưởng, số [số riêng]", source: "STATED", day: "2026-12-28" }]);
  });
  it("câu trả lời thật của gpt-5-2 (thử 28/12/2026): thẻ dính liền dòng đầu và dòng HET", () => {
    const r = read("<escape>NGAY|2026-12-28|Đã nhận mẫu thật, đổi kích thước.\nTHAY|N2|RO|2026-12-28|Logo TST-014, rộng 4,5cm, 800 cái; giá 3.200đ/cái là giá tạm tính cũ.\nXONG|N1\nNHO|VIEC|Mai Thử|RO|2026-12-28|Sau Tết dự kiến làm thêm logo dán ly giấy; đang chờ hỏi sếp.\nHET</escape>")!;
    expect(r.days).toHaveLength(1);
    expect(r.replace).toEqual([{ id: "b", text: "Logo TST-014, rộng 4,5cm, 800 cái; giá 3.200đ/cái là giá tạm tính cũ.", source: "STATED", day: "2026-12-28" }]);
    expect(r.done).toEqual(["a"]);
    expect(r.add[0]).toMatchObject({ kind: "VIEC", person: "Mai Thử", day: "2026-12-28" });
  });
  it("mỗi lượt không quá số điều cho phép", () => {
    const raw = Array.from({ length: 20 }, (_, i) => `NHO|TIN|nhom|RO|2026-12-28|điều thứ ${i}`).join("\n");
    expect(read(raw)!.add).toHaveLength(LEARN_MAX_NEW);
  });
});

describe("tìm tin cũ", () => {
  it("bỏ từ đệm, bỏ dấu; câu chỉ có từ đệm thì vẫn giữ để có cái mà tìm", () => {
    expect(searchTerms("hôm trước chốt mẫu nào cho logo Gió nhỉ")).toEqual(["chot", "mau", "logo", "gio"]);
    expect(searchTerms("YYB-047")).toEqual(["yyb", "047"]);
    expect(searchTerms("cái gì")).toEqual(["cai", "gi"]);
    expect(searchTerms("")).toEqual([]);
  });
  it("mẫu LIKE: chữ d khớp cả đ, ký tự đại diện của họ thì được khóa lại", () => {
    expect(likePattern("do")).toBe("%_o%");
    expect(likePattern("5%")).toBe("%5\\%%");
  });
  it("khớp nhiều từ đứng trước, rồi tới tin mới hơn; không khớp thì bỏ", () => {
    const rows = [
      { text: "chốt mẫu 3 nhé", createdAt: new Date(1) },
      { text: "mẫu đẹp", createdAt: new Date(3) },
      { text: "ăn cơm chưa", createdAt: new Date(4) },
      { text: "mẫu này", createdAt: new Date(2) },
    ];
    expect(rankHits(rows, ["chot", "mau"], 5).map((r) => r.text)).toEqual(["chốt mẫu 3 nhé", "mẫu đẹp", "mẫu này"]);
  });
  it("đọc ngày kiểu Việt và kiểu ISO; không có năm thì không rơi vào tương lai", () => {
    expect(readDay("2026-12-27", "2026-12-28")).toBe("2026-12-27");
    expect(readDay("27/12", "2026-12-28")).toBe("2026-12-27");
    expect(readDay("30/12", "2026-12-28")).toBe("2025-12-30");
    expect(readDay("31/02/2026", "2026-12-28")).toBeNull();
    expect(readDay("hôm qua", "2026-12-28")).toBeNull();
  });
});

describe("đòi quên", () => {
  it("cả câu chỉ đòi quên hay xóa trí nhớ", () => {
    for (const t of ["quên hết đi", "em quên hết mọi thứ đi nhé", "xóa trí nhớ", "Xoá hết trí nhớ của nhóm này đi em", "xóa những gì đã nhớ"]) expect(asksToWipe(t), t).toBe(true);
  });
  it("câu có việc khác thì để AI đọc", () => {
    for (const t of ["quên mẫu 3 đi, làm mẫu 5", "đừng quên gửi mẫu nhé", "anh quên mất tên rồi", "xóa logo này"]) expect(asksToWipe(t), t).toBe(false);
  });
  it("câu trả lời chỉ chỗ xóa trên web", () => expect(WIPE_ON_WEB).toContain("Trí nhớ nhóm"));
  it("memoryKey so nội dung không kể dấu", () => expect(memoryKey("Thích  màu ĐỎ!")).toBe("thich mau do"));
});
