import { describe, expect, it } from "vitest";
import { confirmIntent } from "./protocol";
import { saveIntent } from "./quote-text";
import { catalogTemplate, parseQuick, quickCall, templateAsk, templateFor, TEMPLATE_TOOL, unfilledSlots, type QuickChat, type TemplateTopic } from "./quick";
import { TOOL_CAPABILITY } from "../bot-roles";

const TOPICS = Object.keys(TEMPLATE_TOOL) as TemplateTopic[];
/** làm logo theo mẫu không có tin để chép: bot dẫn từng bước (D164) */
const COPY_TOPICS = TOPICS.filter((t) => t !== "ref");

describe("parseQuick: lệnh rút gọn", () => {
  it("câu của chủ xưởng: kiểu, khách, thương hiệu", () => {
    expect(parseQuick("toàn bộ chất liệu, anh hùng, adidas")).toEqual({ kind: "tat_ca", khach: "anh hùng", thuongHieu: "adidas" });
  });

  it("các cách gọi kiểu, có dấu hay không đều nhận", () => {
    for (const head of ["tất cả", "Tất cả chất liệu", "toan bo", "làm toàn bộ chất liệu cho logo này", "catalog toàn bộ chất liệu", "full"]) {
      expect(parseQuick(`${head}, anh Hùng, adidas`)?.kind, head).toBe("tat_ca");
    }
    // "catalog" đứng một mình là toàn bộ chất liệu (D206); AI chọn phải nói rõ
    for (const head of ["catalog", "làm catalog", "làm catalog cho logo này"]) expect(parseQuick(`${head}, anh Hùng, adidas`)?.kind, head).toBe("tat_ca");
    for (const head of ["AI chọn", "ai chon chat lieu", "AI tự chọn chất liệu", "catalog AI chọn", "làm catalog AI chọn chất liệu cho logo này"]) expect(parseQuick(`${head}, anh Hùng, adidas`)?.kind, head).toBe("ai_chon");
    for (const head of ["bộ mặc định", "mac dinh", "catalog bộ mặc định"]) expect(parseQuick(`${head}, adidas`)?.kind, head).toBe("bo_mac_dinh");
    for (const head of ["theo mẫu", "theo mau", "làm theo mẫu này", "làm logo này theo mẫu này", "theo mẫu tham chiếu", "tham chiếu"]) {
      expect(parseQuick(`${head}, anh Hùng, adidas`)?.kind, head).toBe("theo_mau");
    }
  });

  it("ghi rõ nhãn thì thứ tự nào cũng được; câu mẫu cũ trong hướng dẫn vẫn đúng", () => {
    expect(parseQuick("làm catalog cho logo này, khách Anh Nam, thương hiệu Gió")).toEqual({ kind: "tat_ca", khach: "Anh Nam", thuongHieu: "Gió" });
    expect(parseQuick("toàn bộ, thương hiệu adidas, khách anh Hùng")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseQuick("toàn bộ, kh: anh Hùng, th: adidas")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseQuick("catalog, adidas, khách anh Hùng")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
  });

  it("một tên đứng một mình: có xưng hô là khách, không thì là thương hiệu", () => {
    expect(parseQuick("catalog, adidas")).toEqual({ kind: "tat_ca", thuongHieu: "adidas" });
    expect(parseQuick("catalog, chị Lan")).toEqual({ kind: "tat_ca", khach: "chị Lan" });
    expect(parseQuick("catalog, shop Mây")).toEqual({ kind: "tat_ca", khach: "shop Mây" });
  });

  it("nói thêm cỡ logo (D225): không nhầm cỡ thành tên khách hay thương hiệu, dấu phẩy số lẻ không tách đoạn", () => {
    expect(parseQuick("toàn bộ chất liệu, rộng 3cm, anh Hùng, adidas")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas", size: { w: 3 } });
    expect(parseQuick("catalog, adidas, logo ngang 3,5 cm")).toEqual({ kind: "tat_ca", thuongHieu: "adidas", size: { w: 3.5 } });
    expect(parseQuick("catalog, adidas, 30x20mm")?.size).toEqual({ w: 3, h: 2 });
    expect(parseQuick("catalog, adidas, dài 5cm")?.size).toEqual({ long: 5 });
    // không nói cỡ thì không có trường nào thêm
    expect(parseQuick("catalog, adidas")).toEqual({ kind: "tat_ca", thuongHieu: "adidas" });
    // có số đo mà không chắc là cỡ logo: để AI đọc
    expect(parseQuick("catalog, adidas, gắn cách cổ áo 5cm")).toBeNull();
    expect(parseQuick("theo mẫu, rộng 3cm")).toBeNull();
  });

  it("cỡ logo đi vào đúng tham số của lệnh", () => {
    const cmd = parseQuick("toàn bộ chất liệu, rộng 3cm, anh Hùng, adidas")!;
    expect(quickCall(cmd, { newLogo: true } as unknown as QuickChat)).toMatchObject({ args: { kieu: "tat_ca", rong_cm: 3 } });
  });

  it("tên dễ lẫn với nhãn vẫn giữ nguyên", () => {
    expect(parseQuick("catalog, Khách sạn Mường Thanh, TH True Milk")).toEqual({ kind: "tat_ca", khach: "Khách sạn Mường Thanh", thuongHieu: "TH True Milk" });
    expect(parseQuick("catalog, anh Lâm, Gia Huy")).toEqual({ kind: "tat_ca", khach: "anh Lâm", thuongHieu: "Gia Huy" });
  });

  it("xuống dòng, chấm phẩy, quên xóa ngoặc đều đọc được", () => {
    expect(parseQuick("toàn bộ chất liệu\nanh Hùng\nadidas")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseQuick("toàn bộ chất liệu; khách [anh Hùng]; thương hiệu [adidas].")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
  });

  it("kiểu nói sau tên và nơi gửi kết quả", () => {
    expect(parseQuick("catalog, anh Hùng, adidas, bộ mặc định")).toEqual({ kind: "bo_mac_dinh", khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseQuick("toàn bộ, anh Hùng, adidas, xong gửi vào nhóm Gió")).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas", guiNhom: "Gió" });
    expect(parseQuick("toàn bộ, adidas, gửi nhóm Gió")?.guiNhom).toBe("Gió");
  });

  it("câu nói thường, câu hỏi, câu có lời dặn thêm thì để AI đọc", () => {
    for (const t of [
      "làm catalog cho Cà phê Gió",
      "tất cả chất liệu bao nhiêu loại?",
      "toàn bộ, được không",
      "số 3 và 14",
      "làm logo Gió theo mẫu này",
      "theo mẫu, giữ màu logo",
      "theo mẫu, bằng ZY-12",
      "catalog, anh Hùng, adidas, màu đỏ",
      "tất cả, anh Hùng, adidas, Gió",
      "theo mẫu, anh Hùng, toàn bộ",
      "ok",
      "gắn logo lên sản phẩm này, ngực trái",
    ]) {
      expect(parseQuick(t), t).toBeNull();
    }
  });
});

describe("quickCall: đổi lệnh rút gọn thành lệnh thật", () => {
  const chat = (o: Partial<QuickChat> = {}): QuickChat => ({ freshImage: true, anyImage: true, recentImages: 1, pending: false, ...o });
  const call = (text: string, o: Partial<QuickChat> = {}) => quickCall(parseQuick(text)!, chat(o));

  it("vừa gửi ảnh: ảnh là logo mới", () => {
    expect(call("toàn bộ chất liệu, anh hùng, adidas")).toEqual({ tool: "tao_catalog", args: { kieu: "tat_ca", khach: "anh hùng", thuong_hieu: "adidas" } });
    expect(call("catalog, adidas")).toEqual({ tool: "tao_catalog", args: { kieu: "tat_ca", thuong_hieu: "adidas" } });
  });

  it("không có ảnh mới: một tên là thương hiệu đã có", () => {
    expect(call("catalog, adidas", { freshImage: false, anyImage: false })).toEqual({ tool: "tao_catalog", args: { kieu: "tat_ca", logo: "adidas" } });
    expect(call("catalog, adidas", { freshImage: false })?.args).toEqual({ kieu: "tat_ca", logo: "adidas" });
  });

  it("nêu đủ khách lẫn thương hiệu mà chat có ảnh cũ: vẫn là logo mới (lệnh thật sẽ hỏi lại vì ảnh cũ)", () => {
    expect(call("catalog, anh Hùng, adidas", { freshImage: false })?.args).toEqual({ kieu: "tat_ca", khach: "anh Hùng", thuong_hieu: "adidas" });
    expect(call("catalog, anh Hùng, adidas", { freshImage: false, anyImage: false })?.args).toEqual({ kieu: "tat_ca", logo: "adidas" });
  });

  it("theo mẫu: đủ hai ảnh và hai tên là logo mới; một ảnh thì logo đã có", () => {
    expect(call("theo mẫu, anh Hùng, adidas", { recentImages: 2 })).toEqual({ tool: "tao_logo_theo_mau", args: { khach: "anh Hùng", thuong_hieu: "adidas" } });
    expect(call("theo mẫu, anh Hùng, adidas", { recentImages: 1 })?.args).toEqual({ logo: "adidas" });
    expect(call("theo mẫu, adidas", { recentImages: 2 })?.args).toEqual({ logo: "adidas" });
  });

  it("nơi gửi kết quả đi theo tham số chung của lệnh", () => {
    expect(call("toàn bộ, adidas, gửi nhóm Gió")?.args).toMatchObject({ gui_nhom: "Gió" });
  });

  it("chỉ có từ khóa: là lệnh khi vừa gửi ảnh và không có việc đang chờ", () => {
    expect(call("toàn bộ chất liệu")).toEqual({ tool: "tao_catalog", args: { kieu: "tat_ca" } });
    expect(call("AI chọn, adidas")).toEqual({ tool: "tao_catalog", args: { kieu: "ai_chon", thuong_hieu: "adidas" } });
    expect(call("toàn bộ chất liệu", { freshImage: false })).toBeNull();
    expect(call("toàn bộ chất liệu", { pending: true })).toBeNull();
  });

  it("lệnh gọi ra có thật", () => {
    for (const t of ["catalog, adidas", "theo mẫu, adidas"]) expect(TOOL_CAPABILITY[call(t)!.tool]).toBe("IMAGES");
  });
});

describe("templateAsk: hỏi cách ra lệnh", () => {
  it("nhận các cách hỏi và đúng việc", () => {
    const cases: [string, TemplateTopic][] = [
      ["mẫu lệnh", "catalog"],
      ["/mau", "catalog"],
      ["cho anh xin mẫu lệnh tạo ảnh", "catalog"],
      ["tạo ảnh cho logo này thì gõ thế nào?", "catalog"],
      ["không biết nhắn sao cho đúng", "catalog"],
      ["làm sao để tạo catalog", "catalog"],
      ["mẫu lệnh theo mẫu", "ref"],
      ["cách tạo ảnh tham chiếu", "ref"],
      ["ghép ảnh tham chiếu thì làm thế nào", "ref"],
      ["mẫu lệnh gắn sản phẩm", "product"],
      ["gắn logo lên áo thì gõ sao", "product"],
      ["mẫu lệnh cách điệu", "stylize"],
      ["hướng dẫn cách điệu logo", "stylize"],
      ["cách làm ảnh mẫu", "ref"],
      ["mẫu lệnh giá", "price"],
      ["hướng dẫn tính giá", "price"],
    ];
    for (const [text, topic] of cases) expect(templateAsk(text), text).toBe(topic);
  });

  it("lệnh thật và câu hỏi khác thì không phải xin mẫu", () => {
    for (const t of [
      "làm catalog cho logo này, khách Anh Nam, thương hiệu Gió",
      "toàn bộ chất liệu, anh Hùng, adidas",
      "làm logo Gió theo mẫu này",
      "tạo ảnh thế nào rồi",
      "khách Lascote từng làm gì?",
      "mẫu dày 0.3 mm khắc được không?",
      "tính giá số 3, logo rộng 5 cm",
      "xem kịch bản nhóm Gió",
      // "cách điệu", "phong cách", "cách cắt" không phải hỏi cách làm (D219)
      "số 7 cách điệu 4 mẫu theo phong cách ảnh mẫu này",
      "số 8 cách điệu theo ảnh mẫu này",
      "cách điệu logo Gió theo ảnh mẫu này",
      "số 5 làm theo cách cắt của ảnh mẫu này",
    ]) {
      expect(templateAsk(t), t).toBeNull();
    }
  });
});

describe("tin mẫu", () => {
  const all = [
    ...COPY_TOPICS.flatMap((topic) => [templateFor(topic, { isGroup: false }), templateFor(topic, { isGroup: true, hasImage: true })]),
    catalogTemplate({ isGroup: true }, "catalog"),
  ];

  it("tin để chép không kèm lời dặn hay chữ tag, và mọi chỗ trống đều nhận ra được nếu quên thay", () => {
    for (const t of all) {
      expect(t.body).not.toContain("\n");
      expect(t.body).not.toContain("@");
      const slots = t.body.match(/\[[^\]]+\]/g) ?? [];
      expect(slots.length, t.body).toBeGreaterThan(0);
      expect(unfilledSlots(t.body).sort(), t.body).toEqual([...new Set(slots)].sort());
      expect(t.intro.length).toBeLessThan(2000);
    }
  });

  it("thay chỗ trống xong thì tin tạo ảnh chạy được ngay, không cần AI", () => {
    const fill = (s: string) => s.replace("[tên khách]", "anh Hùng").replace("[tên thương hiệu]", "adidas");
    expect(parseQuick(fill(templateFor("catalog", { isGroup: false }).body))).toEqual({ kind: "tat_ca", khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseQuick(fill(catalogTemplate({ isGroup: false }, "bộ mặc định").body))?.kind).toBe("bo_mac_dinh");
  });

  it("tin mẫu không bị hiểu nhầm là đồng ý, lưu báo giá hay xin mẫu", () => {
    for (const t of all) {
      expect(confirmIntent(t.body), t.body).toBeNull();
      expect(saveIntent(t.body), t.body).toBeFalsy();
      expect(templateAsk(t.body), t.body).toBeNull();
    }
  });

  it("trong nhóm thì dặn tự gõ @ chọn bot", () => {
    for (const topic of COPY_TOPICS) expect(templateFor(topic, { isGroup: true }).intro, topic).toContain("gõ @");
    expect(templateFor("catalog", { isGroup: false }).intro).not.toContain("gõ @");
  });

  it("quên thay chỗ trống thì nhận ra; ngoặc vuông khác thì không", () => {
    expect(unfilledSlots("toàn bộ chất liệu, khách [tên khách], thương hiệu adidas")).toEqual(["[tên khách]"]);
    expect(unfilledSlots("toan bo, khach [ten khach], thuong hieu [ten thuong hieu]")).toEqual(["[tên khách]", "[tên thương hiệu]"]);
    expect(unfilledSlots("catalog, [anh Hùng], [adidas]")).toEqual([]);
  });

  it("lệnh của mỗi tin mẫu có thật", () => {
    for (const topic of TOPICS) expect(TOOL_CAPABILITY[TEMPLATE_TOOL[topic]], topic).toBeDefined();
  });
});
