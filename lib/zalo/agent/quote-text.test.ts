import { describe, expect, it } from "vitest";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "@/lib/quoting/config";
import { computeQuote } from "@/lib/quoting/quote";
import type { MaterialStock } from "@/lib/quoting/types";
import { toSaleView, type SaleQuoteView } from "@/lib/quoting/view";
import {
  cmToMm,
  groupQuoteText,
  LAST_QUOTE_MAX_AGE_MS,
  lastQuoteSummary,
  levelOf,
  numberish,
  priceOnlyQuestion,
  quantityish,
  quoteAlive,
  readLastQuote,
  savedQuoteText,
  saveIntent,
  staffQuoteText,
  type LastQuote,
  type QuoteTextInput,
} from "./quote-text";

// Giá vật liệu trong file này là số giả định của tài liệu thiết kế (ca A1/B1), không phải giá của xưởng.
const config = { ...parseQuoteConfig(null), roundTo: 10 };
const roll: MaterialStock = {
  form: "ROLL",
  stockWidthMm: null,
  stockHeightMm: null,
  stockPrice: null,
  rollWidths: [{ widthMm: 450, pricePerMeter: 100_000 }],
  edgeMarginMm: 5,
  gapMm: 5,
  allowRotate: true,
  wastePct: 0,
  processes: ["CUT"],
  technique: "cat-laser",
};
const measure = (w: number, h: number) => ({ widthMm: w, heightMm: h, perimeterMm: 2 * (w + h), areaMm2: w * h });
const view = (material: MaterialStock, w: number, h: number, quantities: number[]): SaleQuoteView =>
  toSaleView(computeQuote({ material, config, rates: STARTER_MINUTE_RATES, complexityTable: starterComplexityTable(), logo: measure(w, h), complexity: "VUA", quantities }));

const base = (blocks: QuoteTextInput["blocks"], over: Partial<QuoteTextInput> = {}): QuoteTextInput => ({ brand: "Gió", widthMm: 50, heightMm: 50, complexity: "VUA", complexityAssumed: true, blocks, logoWarnings: [], ...over });
const b1 = { materialLabel: "LW102 · Decal thử", view: view(roll, 50, 50, [100, 1000]) };
const missing: SaleQuoteView = { ok: false, reason: "MISSING", message: "Thiếu thông số, chưa tính được giá", missing: [{ code: "rollWidths", label: "Khổ cuộn và giá 1 mét", scope: "material", hint: "Quản trị > Báo giá > Vật liệu" }] };

describe("đọc tham số AI đưa", () => {
  it("chiều rộng: số, chuỗi có dấu phẩy, có chữ cm", () => {
    expect(numberish(5)).toBe(5);
    expect(numberish("4,8")).toBe(4.8);
    expect(numberish("4.8 cm")).toBe(4.8);
    expect(numberish(" 12CM ")).toBe(12);
    expect(numberish("")).toBeUndefined();
    expect(numberish(null)).toBeUndefined();
    expect(numberish("năm")).toBe("năm"); // để schema báo lỗi
    // model thật điền 0 khi chưa biết kích thước: coi như chưa có để nhắc hỏi lại
    expect(numberish(0)).toBeUndefined();
    expect(numberish("0")).toBeUndefined();
    expect(numberish("0 cm")).toBeUndefined();
    expect(cmToMm(4.85)).toBe(48.5);
    expect(cmToMm(7)).toBe(70);
  });

  it("số lượng: dấu chấm ngăn nghìn, chữ cái, chữ k", () => {
    expect(quantityish(1000)).toBe(1000);
    expect(quantityish("1000")).toBe(1000);
    expect(quantityish("1.000")).toBe(1000);
    expect(quantityish("12,500 cái")).toBe(12500);
    expect(quantityish("2k")).toBe(2000);
    expect(quantityish("1,5k")).toBe(1500);
    expect(quantityish("nhiều")).toBe("nhiều");
  });

  it("mức phức tạp: có dấu, không dấu, mã viết hoa; lạ thì null, trống thì undefined", () => {
    expect(levelOf("Rất phức tạp")).toBe("RAT_PHUC_TAP");
    expect(levelOf("rat_phuc_tap")).toBe("RAT_PHUC_TAP");
    expect(levelOf("PHUC_TAP")).toBe("PHUC_TAP");
    expect(levelOf("đơn giản")).toBe("DON_GIAN");
    expect(levelOf("vừa")).toBe("VUA");
    expect(levelOf("trung bình")).toBe("VUA");
    expect(levelOf(undefined)).toBeUndefined();
    expect(levelOf("")).toBeUndefined();
    expect(levelOf("siêu khó")).toBeNull();
    expect(levelOf(3)).toBeNull();
  });
});

describe("ý muốn lưu", () => {
  it("tin ngắn chỉ bảo lưu thì nhận", () => {
    for (const t of ["lưu báo giá", "Lưu báo giá nhé em", "lưu lại giúp anh", "luu bao gia", "lưu", "Lưu bảng giá đi", "lưu báo giá này.", "ok lưu báo giá giúp anh"]) expect(saveIntent(t), t).toBe(true);
  });

  it("có thêm ý khác, hoặc không phải bảo lưu, thì để AI đọc", () => {
    for (const t of ["lưu báo giá, ghi chú khách cần gấp", "lưu lại nhưng đổi thành 2000 cái", "ok", "đừng lưu", "khách hỏi lưu kho bao lâu", "", "lưu logo này"]) expect(saveIntent(t), t).toBe(false);
  });
});

describe("tin chỉ hỏi giá (không được chạy lệnh tạo ảnh)", () => {
  it("hỏi giá thuần thì nhận, kể cả gõ không dấu theo cụm", () => {
    for (const t of ["mẫu số 3 giá bao nhiêu?", "báo giá ảnh 1 số 2 rộng 5cm", "tính giá lw102 cho Gió", "khách hỏi giá da201", "bao gia anh 2 so 3 rong 5cm", "cái này bao nhiêu tiền em", "Giá sao em?"]) expect(priceOnlyQuestion(t), t).toBe(true);
    // nhắc tới việc ĐÃ làm (không phải bảo làm) thì vẫn là chỉ hỏi giá
    for (const t of ["tính giá mẫu vừa thiết kế, logo rộng 5cm", "thiết kế xong rồi báo giá luôn đi em, ngang 4cm", "báo giá theo catalog lúc nãy, ảnh 1 số 3 cao 3cm", "bao gia mau da thiet ke rong 5cm"]) expect(priceOnlyQuestion(t), t).toBe(true);
  });

  it("có lời bảo tạo ảnh, làm catalog, thiết kế thì không coi là chỉ hỏi giá", () => {
    for (const t of ["làm catalog cho logo này rồi báo giá luôn", "thiết kế ảnh 2 số 3 làm móc khóa, báo giá sau", "tạo ảnh cho khách Minh, giá tính sau", "làm lại mẫu cũ rồi báo giá"]) expect(priceOnlyQuestion(t), t).toBe(false);
  });

  it("cách điệu, biến tấu, gắn logo cũng là lời bảo tạo ảnh; nhắc tới ảnh cách điệu đã có thì vẫn là chỉ hỏi giá (D208)", () => {
    for (const t of ["cách điệu mẫu số 1 cho cả hai, rồi báo giá 100 cái luôn", "cach dieu so 50 roi bao gia luon", "biến tấu logo theo mẫu này, giá tính sau", "gắn logo lên áo này rồi báo giá"]) expect(priceOnlyQuestion(t), t).toBe(false);
    for (const t of ["ảnh cách điệu số 3 giá bao nhiêu?", "mẫu cách điệu 2 báo giá 100 cái", "vừa cách điệu xong, báo giá mẫu 4 giúp anh", "cách điệu xong rồi báo giá luôn, ngang 5cm"]) expect(priceOnlyQuestion(t), t).toBe(true);
  });

  it("không nhắc tới giá thì không phải; gia công (không dấu) không bị nhầm thành hỏi giá", () => {
    for (const t of ["làm catalog cho logo này", "ảnh 2 số 3 làm móc khóa", "xưởng nhận gia công không", "xuong nhan gia cong ko", "xong chưa?", ""]) expect(priceOnlyQuestion(t), t).toBe(false);
  });
});

describe("bảng giá vừa tính", () => {
  const q: LastQuote = { at: new Date(1_000_000).toISOString(), brand: "Gió", items: [{ logoId: "l1", materialId: "m1", materialLabel: "LW102 · Decal thử", widthMm: 50, heightMm: 37.5, complexity: "VUA", quantities: null }] };

  it("còn hiệu lực trong 2 giờ; rỗng hoặc quá hạn thì không", () => {
    expect(quoteAlive(q, 1_000_000 + 60_000)).toBe(true);
    expect(quoteAlive(q, 1_000_000 + LAST_QUOTE_MAX_AGE_MS + 1)).toBe(false);
    expect(quoteAlive({ ...q, items: [] }, 1_000_000)).toBe(false);
    expect(quoteAlive(null)).toBe(false);
  });

  it("đọc lại từ JSON đã lưu đúng từng trường; dữ liệu lạ thì bỏ", () => {
    expect(readLastQuote(JSON.parse(JSON.stringify(q)))).toEqual(q);
    expect(readLastQuote({ ...q, items: [{ ...q.items[0], quantities: [100, 500] }] })?.items[0].quantities).toEqual([100, 500]);
    expect(readLastQuote({ ...q, items: [{ ...q.items[0], widthMm: "50" }] })).toBeNull();
    expect(readLastQuote({ ...q, items: [{ ...q.items[0], complexity: "SIEU_KHO" }] })).toBeNull();
    expect(readLastQuote({ ...q, items: Array(4).fill(q.items[0]) })).toBeNull();
    expect(readLastQuote("x")).toBeNull();
    expect(readLastQuote(undefined)).toBeNull();
  });

  it("tóm tắt cho lời dặn: thương hiệu, chiều rộng, mã chất liệu", () => {
    expect(lastQuoteSummary({ ...q, items: [q.items[0], { ...q.items[0], materialLabel: "DA201 · Da nâu" }] })).toBe("Gió, logo rộng 5 cm, chất liệu LW102, DA201");
  });
});

describe("bảng giá cho nhân viên (chat riêng)", () => {
  it("một chất liệu: đủ đơn giá, thành tiền, khổ, tiền vật liệu, phí công đoạn, thời gian máy, câu giữ giá, lời nhắc lưu", () => {
    const text = staffQuoteText(base([b1]), { canSave: true });
    expect(text).toContain("Báo giá logo Gió, 5 x 5 cm (nhóm logo), mức Vừa (em lấy mặc định");
    expect(text).toContain("LW102 · Decal thử: tạm tính");
    // ca B1 của tài liệu: 1000 cái, vật liệu 688.000 đ, cắt 3.166.667 đ, đơn giá 3.860 đ
    expect(text).toContain("• 1.000 cái: 3.860 đ/cái, thành tiền 3.860.000 đ (khổ 45 cm, dài 6,88 m; vật liệu 688.000 đ; cắt 3.166.667 đ)");
    expect(text).toContain("• 100 cái: ");
    expect(text).toContain("Thời gian máy: cắt 1 giây/cái (bảng mức phức tạp).");
    expect(text).toContain("Giá tạm tính: giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%.");
    expect(text).toContain('Nhắn "lưu báo giá"');
  });

  it("chất liệu lấy theo lần thiết kế vừa xong thì nói rõ cho nhân viên biết; bản gửi nhóm không cần câu này", () => {
    expect(staffQuoteText(base([b1], { fromDesign: true }), { canSave: true })).toContain("Em tính theo các chất liệu của lần thiết kế vừa xong.");
    expect(staffQuoteText(base([b1]), { canSave: true })).not.toContain("lần thiết kế vừa xong");
    expect(groupQuoteText(base([b1], { fromDesign: true }))).not.toContain("lần thiết kế");
  });

  it("người ra lệnh đã nêu mức thì không ghi là mặc định; lưu ý về logo có ghi", () => {
    const text = staffQuoteText(base([b1], { complexityAssumed: false, logoWarnings: ["Logo nền đặc: đã tách nền tự động."] }), { canSave: true });
    expect(text).toContain("mức Vừa.");
    expect(text).not.toContain("mặc định");
    expect(text).toContain("Lưu ý về logo: Logo nền đặc: đã tách nền tự động.");
  });

  it("nhiều chất liệu: mỗi chất liệu một khối, chỉ kèm khổ cho gọn; chất liệu thiếu thông số ghi rõ thiếu gì và bổ sung ở đâu", () => {
    const text = staffQuoteText(base([b1, { materialLabel: "LW105 · Chưa nhập giá", view: missing }]), { canSave: true });
    expect(text).toContain("• 1.000 cái: 3.860 đ/cái, thành tiền 3.860.000 đ (khổ 45 cm, dài 6,88 m)");
    expect(text).not.toContain("vật liệu 688.000 đ");
    expect(text).toContain("LW105 · Chưa nhập giá: chưa tính được, thiếu thông số:\n• Khổ cuộn và giá 1 mét (bổ sung tại: Quản trị > Báo giá > Vật liệu)");
  });

  it("hình to chờ đo: không có đơn giá, ghi cần đo; không tính được chất liệu nào thì không nhắc lưu", () => {
    const wait = staffQuoteText(base([{ materialLabel: "LW102 · Decal thử", view: view(roll, 150, 120, [100]) }], { widthMm: 150, heightMm: 120 }), { canSave: true });
    expect(wait).toContain("15 x 12 cm (nhóm hình to)");
    expect(wait).toContain("LW102 · Decal thử: chờ đo");
    expect(wait).toContain("• 100 cái: chưa có đơn giá, chờ đo thời gian máy (");
    expect(wait).toContain("Cần đo thời gian máy");
    expect(wait).not.toMatch(/đ\/cái/);
    expect(wait).not.toContain("Giá tạm tính:");
    const none = staffQuoteText(base([{ materialLabel: "LW105 · Chưa nhập giá", view: missing }]), { canSave: false });
    expect(none).not.toContain("lưu báo giá");
  });
});

describe("bảng giá gửi vào nhóm (có thể có khách đọc)", () => {
  it("chỉ có số lượng, đơn giá, thành tiền và câu giữ giá; không lộ giá vật liệu, phí máy, khổ cuộn, mức phức tạp", () => {
    const text = groupQuoteText(base([b1]));
    expect(text).toContain("Báo giá logo Gió, kích thước 5 x 5 cm:");
    expect(text).toContain("Chất liệu LW102 · Decal thử:");
    expect(text).toContain("1.000 cái: 3.860 đ/cái, thành tiền 3.860.000 đ");
    expect(text).toContain("Giá trên là giá tạm tính. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%.");
    for (const secret of ["688.000", "3.166.667", "vật liệu", "khổ", "giây", "mức", "Vừa", "lưu báo giá"]) expect(text, secret).not.toContain(secret);
  });

  it("chất liệu chưa tính được: chỉ hẹn báo lại, không nêu lý do nội bộ, nhắc nhân viên nhắn riêng", () => {
    const text = groupQuoteText(base([b1, { materialLabel: "LW105 · Chưa nhập giá", view: missing }]));
    expect(text).toContain("Chất liệu LW105 · Chưa nhập giá: em chưa tính được giá với kích thước này, em báo lại sau ạ.");
    expect(text).toContain("nhắn riêng cho em để xem lý do");
    expect(text).not.toContain("Khổ cuộn và giá 1 mét");
    expect(text).not.toContain("Quản trị");
  });

  it("mẫu phải đo mới có giá: nói xưởng cần đo rồi báo lại, không có con số nào", () => {
    const text = groupQuoteText(base([{ materialLabel: "LW102 · Decal thử", view: view(roll, 150, 120, [100]) }], { widthMm: 150, heightMm: 120 }));
    expect(text).toContain("mẫu này xưởng cần đo thời gian máy trước khi báo giá");
    expect(text).not.toMatch(/\d\s?đ/);
    expect(text).not.toContain("tạm tính");
  });
});

describe("giá tham khảo khi người nhắn không nói số lượng (D213)", () => {
  const ref = "Đây là giá tham khảo. Mình muốn tính giá theo số lượng cụ thể khác không ạ?";

  it("bản gửi nhóm và bản nhân viên đều kết bằng câu hỏi số lượng, thay cho câu giá tạm tính", () => {
    for (const text of [groupQuoteText(base([b1], { quantityAssumed: true })), staffQuoteText(base([b1], { quantityAssumed: true }), { canSave: true })]) {
      expect(text.endsWith(ref), text).toBe(true);
      expect(text).not.toContain("tạm tính. Giá chốt");
      expect(text).not.toContain("Giá tạm tính:");
    }
  });

  it("đã nêu số lượng, hoặc chưa ra được con số nào, thì không nói giá tham khảo", () => {
    expect(groupQuoteText(base([b1]))).not.toContain("tham khảo");
    const none = base([{ materialLabel: "LW105 · Chưa nhập giá", view: missing }], { quantityAssumed: true });
    expect(groupQuoteText(none)).not.toContain("tham khảo");
    expect(staffQuoteText(none, { canSave: false })).not.toContain("tham khảo");
  });
});

describe("câu báo sau khi lưu", () => {
  const one = [{ materialLabel: "LW102 · Decal thử", id: "q1", measureRequested: false, url: null }];

  it("chat riêng: nêu chất liệu, chỉ chỗ xem trên web; có link khi web có địa chỉ công khai; cần đo thì nói đã vào hàng chờ", () => {
    expect(savedQuoteText(one, [], false)).toBe('Em đã lưu báo giá nháp:\n• LW102 · Decal thử\nXem trên web ở mục Báo giá sản xuất, chọn logo này, phần "Báo giá đã lưu của logo này".');
    const withUrl = savedQuoteText([{ ...one[0], url: "https://xuong.example/quote/q1", measureRequested: true }], [], false);
    expect(withUrl).toContain("• LW102 · Decal thử (đã đưa vào Hàng chờ đo)\n  https://xuong.example/quote/q1");
    expect(withUrl).toContain("Thợ đo xong thời gian máy là báo giá có giá chốt.");
    expect(withUrl).not.toContain("Xem trên web ở mục");
  });

  it("chat riêng: cái nào không lưu được thì nói rõ lý do", () => {
    const text = savedQuoteText(one, [{ materialLabel: "DA201 · Da nâu", error: "Lan không phụ trách khách này nên chưa lưu báo giá được." }], false);
    expect(text).toContain("Chưa lưu được DA201 · Da nâu: Lan không phụ trách khách này");
  });

  it("trong nhóm: chỉ xác nhận ngắn, không link, không lý do", () => {
    expect(savedQuoteText([{ ...one[0], url: "https://xuong.example/quote/q1" }], [], true)).toBe("Dạ em đã lưu báo giá trên hệ thống ạ.");
    expect(savedQuoteText([], [{ materialLabel: "X", error: "lý do nội bộ" }], true)).not.toContain("lý do nội bộ");
  });
});
