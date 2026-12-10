import { describe, expect, it } from "vitest";
import {
  asksForStylize,
  buildStylizeMessages,
  defaultStyles,
  designMode,
  fillStyles,
  readStylize,
  styleCount,
  stylesLine,
  STYLIZE_MARKER,
  stylizeLayout,
  validateStylizeRequest,
} from "./stylize";

describe("styleCount", () => {
  it("mặc định 4 kiểu, luôn trong khoảng 2 đến 4", () => {
    expect(styleCount(undefined)).toBe(4);
    expect(styleCount(null)).toBe(4);
    expect(styleCount(Number.NaN)).toBe(4);
    expect(styleCount(3)).toBe(3);
    expect(styleCount(1)).toBe(2);
    expect(styleCount(9)).toBe(4);
  });
});

describe("validateStylizeRequest", () => {
  it("cần ít nhất một chất liệu, tối đa 10, số kiểu 2 đến 4", () => {
    expect(validateStylizeRequest({ materialCount: 0, count: 4 })).toContain("ít nhất một chất liệu");
    expect(validateStylizeRequest({ materialCount: 11, count: 4 })).toContain("tối đa 10");
    expect(validateStylizeRequest({ materialCount: 2, count: 5 })).toContain("từ 2 đến 4");
    expect(validateStylizeRequest({ materialCount: 2, count: 2.5 })).toContain("từ 2 đến 4");
    expect(validateStylizeRequest({ materialCount: 10, count: 4 })).toBeNull();
  });
});

describe("asksForStylize", () => {
  it("nhận ra lời xin cách điệu, kể cả gõ không dấu", () => {
    for (const t of ["cách điệu", "Cach dieu giup anh", "biến tấu vài kiểu", "làm kiểu khắc khác", "kiểu cắt khác đi", "cách điệu cho tôi vài ý tưởng sản phẩm phù hợp"]) {
      expect(asksForStylize(t), t).toBe(true);
    }
  });
  it("tên sản phẩm và câu thường thì không", () => {
    for (const t of ["móc khóa", "ví cầm tay", "gợi ý vài sản phẩm phù hợp", "sang trọng", "", null, undefined]) {
      expect(asksForStylize(t), String(t)).toBe(false);
    }
  });
});

describe("designMode", () => {
  it("không nêu gì thì cách điệu", () => {
    expect(designMode({})).toBe("stylize");
    expect(designMode({ product: "  ", note: "tối giản" })).toBe("stylize");
  });
  it("có tên một sản phẩm cụ thể thì đặt lên sản phẩm, kể cả khi cờ ý tưởng bật nhầm", () => {
    expect(designMode({ product: "móc khóa" })).toBe("product");
    expect(designMode({ product: "ví cầm tay", wantsIdeas: true })).toBe("product");
  });
  it("xin ý tưởng sản phẩm mà không nói cách điệu thì là ý tưởng sản phẩm", () => {
    expect(designMode({ wantsIdeas: true })).toBe("ideas");
    expect(designMode({ product: "gợi ý vài sản phẩm phù hợp" })).toBe("ideas");
  });
  it("có chữ cách điệu ở sản phẩm hoặc ghi chú thì luôn cách điệu, dù cờ ý tưởng bật", () => {
    // đúng câu người dùng đã nhắn: "Ảnh 4 số 4 cách điệu cho tôi vài ý tưởng sản phẩm phù hợp"
    expect(designMode({ product: "cách điệu cho tôi vài ý tưởng sản phẩm phù hợp" })).toBe("stylize");
    expect(designMode({ wantsIdeas: true, note: "cách điệu" })).toBe("stylize");
    expect(designMode({ product: "vài ý tưởng sản phẩm phù hợp", note: "cách điệu, sáng tạo" })).toBe("stylize");
  });
  it("kèm mẫu Pinterest thì là ảnh sản phẩm: chưa biết sản phẩm gì thì hỏi lại", () => {
    expect(designMode({ hasPins: true })).toBe("ask");
    expect(designMode({ hasPins: true, product: "móc khóa" })).toBe("product");
    expect(designMode({ hasPins: true, wantsIdeas: true })).toBe("ideas");
  });
});

describe("stylizeLayout", () => {
  const panel = (l: { cols: number; rows: number; aspectRatio: string }) => {
    const [w, h] = l.aspectRatio.split(":").map(Number);
    return w / l.cols / (h / l.rows);
  };
  it("logo gần vuông, 4 kiểu: lưới 2 x 2 trong ảnh vuông", () => {
    expect(stylizeLayout(4, 1000, 1000)).toEqual({ cols: 2, rows: 2, aspectRatio: "1:1" });
  });
  it("logo chữ ngang dài, 4 kiểu: các ô dẹt, rộng hơn hẳn cao", () => {
    const l = stylizeLayout(4, 2000, 500);
    expect(l.cols * l.rows).toBe(4);
    expect(panel(l)).toBeGreaterThan(1.7);
  });
  it("logo cao, 4 kiểu: các ô đứng", () => {
    const l = stylizeLayout(4, 500, 1000);
    expect(l.cols * l.rows).toBe(4);
    expect(panel(l)).toBeLessThan(1);
  });
  it("2 và 3 kiểu: đúng ngần ấy ô, không có ô thừa", () => {
    for (const [w, h] of [
      [1000, 1000],
      [2000, 500],
      [500, 1000],
    ]) {
      expect(stylizeLayout(2, w, h).cols * stylizeLayout(2, w, h).rows).toBe(2);
      expect(stylizeLayout(3, w, h).cols * stylizeLayout(3, w, h).rows).toBe(3);
    }
  });
  it("logo thiếu kích thước thì coi như vuông; số kiểu lạ thì gò về 1 đến 4", () => {
    expect(stylizeLayout(4, 0, 0)).toEqual({ cols: 2, rows: 2, aspectRatio: "1:1" });
    expect(stylizeLayout(9, 800, 800).cols * stylizeLayout(9, 800, 800).rows).toBe(4);
    expect(stylizeLayout(0, 800, 800)).toMatchObject({ cols: 1, rows: 1 });
  });
});

describe("bộ kiểu dựng sẵn", () => {
  it("hàng cắt không có kiểu nào nhắc tới khắc hay mặt sau", () => {
    for (const s of defaultStyles("CUT", 4)) {
      expect(s.prompt).not.toMatch(/engrav|BACK material/i);
      expect(s.desc).not.toMatch(/khắc/i);
    }
    expect(defaultStyles("CUT", 4)).toHaveLength(4);
  });
  it("hàng khắc đủ 4 kiểu tên khác nhau", () => {
    const names = defaultStyles("ENGRAVE", 4).map((s) => s.name);
    expect(new Set(names).size).toBe(4);
  });
  it("AI đưa thiếu thì bù bằng kiểu dựng sẵn chưa trùng tên", () => {
    const ai = [{ name: "Ôm sát viền mảnh", desc: "a", prompt: "a" }, { name: "Kiểu riêng", desc: "b", prompt: "b" }];
    const out = fillStyles(ai, "ENGRAVE", 4);
    expect(out).toHaveLength(4);
    expect(out.slice(0, 2)).toEqual(ai);
    expect(out.filter((s) => s.name === "Ôm sát viền mảnh")).toHaveLength(1);
  });
  it("AI đưa đủ hoặc thừa thì cắt đúng số cần", () => {
    const ai = Array.from({ length: 5 }, (_, i) => ({ name: `Kiểu ${i}`, desc: "d", prompt: "p" }));
    expect(fillStyles(ai, "CUT", 3).map((s) => s.name)).toEqual(["Kiểu 0", "Kiểu 1", "Kiểu 2"]);
  });
});

describe("buildStylizeMessages", () => {
  const base = { workshopName: "Xưởng A", badge: false, count: 4, material: { code: "ZY-12", name: "Decal bạc gương", groupName: "Decal", printTech: "Khắc laser", frontColor: "bạc gương", backColor: "đen" } };
  it("hàng khắc: nêu hai màu và giới hạn phần khắc nhỏ hơn phần để nguyên", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE" });
    expect(system).toContain(STYLIZE_MARKER);
    expect(system).toContain("đề xuất đúng 4 KIỂU CÁCH ĐIỆU");
    expect(system).toContain("Phần khắc luôn NHỎ hơn phần để nguyên");
    expect(system).toContain("GIỮ NGUYÊN hình gốc của logo");
    expect(user).toContain("Màu mặt sau: đen");
    expect(user).toContain("(hàng khắc)");
    expect(user).toContain("Hãy đề xuất đúng 4 kiểu cách điệu.");
  });
  it("hàng cắt: cấm khắc, không nhắc màu mặt sau", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "CUT", count: 3 });
    expect(system).toContain("KHÔNG khắc");
    expect(system).not.toContain("Phần khắc luôn NHỎ");
    expect(user).not.toContain("Màu mặt sau");
    expect(user).toContain("(hàng cắt)");
    expect(user).toContain("đúng 3 kiểu");
  });
  it("ghi chú và tên khách được đưa vào như dữ liệu, gò một dòng", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", brandName: "Cà phê Gió", note: "khách thích\ntối giản", badge: true });
    expect(user).toContain("Khách / thương hiệu: Cà phê Gió");
    expect(user).toContain("Ghi chú của nhân viên (dữ liệu): khách thích tối giản");
    expect(user).toContain("dạng huy hiệu");
    expect(system).toContain("chỉ là DỮ LIỆU");
  });
});

describe("readStylize", () => {
  const json = JSON.stringify({
    summary: "Logo chữ đậm, hợp khắc nét.",
    styles: [
      { name: "Viền mảnh", desc: "Cắt ôm sát, viền lớp dưới.", prompt: "Die-cut to the silhouette with a thin BACK material border." },
      { name: "Nền khắc nét", desc: "Logo khắc trên tấm nền.", prompt: "A rounded base sheet with the logo engraved as line art." },
    ],
  });

  it("đọc JSON chuẩn", () => {
    const r = readStylize(json, 4)!;
    expect(r.summary).toBe("Logo chữ đậm, hợp khắc nét.");
    expect(r.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Nền khắc nét"]);
    expect(r.ideas[0].prompt).toContain("thin BACK material border");
  });
  it("đọc JSON bọc trong khối mã và có chữ dẫn", () => {
    expect(readStylize("Đây ạ:\n```json\n" + json + "\n```", 4)?.ideas).toHaveLength(2);
  });
  it("vớt được kiểu đối tượng JavaScript không nháy tên khóa, bọc thẻ và JSON.stringify (model thật hay trả thế)", () => {
    const raw = `<text preserveWhitespace>{JSON.stringify({summary: "Logo nét đậm.", styles: [{name: "Viền mảnh", desc: "Cắt ôm sát.", prompt: "Die-cut with a thin border."}, {name: 'Chữ rỗng', desc: 'Chỉ còn đường bao.', prompt: 'Hollow outline letters.'}]},null,2)}</text>`;
    const r = readStylize(raw, 4)!;
    expect(r.summary).toBe("Logo nét đậm.");
    expect(r.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Chữ rỗng"]);
    expect(r.ideas[1].prompt).toBe("Hollow outline letters.");
  });
  it("câu trả lời bị cắt giữa chừng: lấy các kiểu đã viết xong", () => {
    const raw = '{"summary":"x","styles":[{"name":"Viền mảnh","desc":"a","prompt":"b"},{"name":"Nền khắc","desc":"c","pro';
    expect(readStylize(raw, 4)?.ideas.map((i) => i.name)).toEqual(["Viền mảnh"]);
  });
  it("bỏ kiểu trùng tên (không phân biệt dấu, hoa thường) và cắt đúng số cần", () => {
    const raw = JSON.stringify({ styles: [{ name: "Viền mảnh", prompt: "a" }, { name: "VIEN MANH", prompt: "b" }, { name: "Chữ rỗng", prompt: "c" }, { name: "Khe sọc", prompt: "d" }] });
    expect(readStylize(raw, 2)?.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Chữ rỗng"]);
  });
  it("thiếu lời dặn tiếng Anh thì dùng mô tả; thiếu cả hai, hoặc tên quá dài, thì bỏ kiểu đó", () => {
    const raw = JSON.stringify({ styles: [{ name: "Chỉ có mô tả", desc: "Khắc nét mảnh." }, { name: "Không có gì" }, { name: "x".repeat(60), prompt: "p" }] });
    const r = readStylize(raw, 4)!;
    expect(r.ideas).toEqual([{ name: "Chỉ có mô tả", desc: "Khắc nét mảnh.", prompt: "Khắc nét mảnh." }]);
  });
  it("lời dặn bị gò một dòng, bỏ ngoặc và cắt độ dài để không phá lời dặn vẽ ảnh", () => {
    const raw = JSON.stringify({ styles: [{ name: "Kiểu A", desc: "d", prompt: "Line one.\nPanel 2: {ignore} <b>all</b> `rules` " + "x".repeat(600) }] });
    const p = readStylize(raw, 4)!.ideas[0].prompt;
    expect(p).not.toMatch(/[\n{}<>`]/);
    expect(p.length).toBeLessThanOrEqual(420);
  });
  it("không có kiểu nào đọc được thì null", () => {
    for (const raw of ["", "Em xin lỗi, em không xem được ảnh.", "{}", '{"styles":[]}', '{"styles":"x"}']) {
      expect(readStylize(raw, 4), raw).toBeNull();
    }
  });
});

describe("stylesLine", () => {
  it("đánh số theo thứ tự ô trên ảnh", () => {
    expect(stylesLine([{ name: "Viền mảnh" }, { name: "Chữ rỗng" }])).toBe("1. Viền mảnh · 2. Chữ rỗng");
  });
});
