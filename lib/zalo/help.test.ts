import { describe, expect, it } from "vitest";
import { parseQuick, templateAsk } from "./agent/quick";
import { availableTopics, helpText, parseHelpTopic, type HelpCtx } from "./help";
import { TOGGLEABLE_COMMANDS } from "./commands";

const ctx = (o: Partial<HelpCtx> = {}): HelpCtx => ({
  agent: true,
  care: true,
  role: "FULL",
  botName: "Trường Minh",
  access: "FULL",
  commands: [...TOGGLEABLE_COMMANDS],
  tagName: "TM Bot",
  ...o,
});

describe("parseHelpTopic", () => {
  it("nhận tên mục có dấu, không dấu, có khoảng trắng", () => {
    expect(parseHelpTopic("anh")).toBe("anh");
    expect(parseHelpTopic("Tạo ảnh")).toBe("anh");
    expect(parseHelpTopic("báo giá")).toBe("gia");
    expect(parseHelpTopic("kịch bản")).toBe("chamsoc");
    expect(parseHelpTopic("tra cứu")).toBe("tracuu");
    expect(parseHelpTopic("xyz")).toBeNull();
    expect(parseHelpTopic("")).toBeNull();
  });
});

describe("/help tổng quan", () => {
  it("đủ quyền: có cách ra lệnh, câu thử ngay, danh sách mục, tên tag bot", () => {
    const t = helpText(ctx());
    expect(t).toContain("HƯỚNG DẪN DÙNG BOT TRƯỜNG MINH");
    expect(t).toContain("@TM Bot");
    expect(t).toContain("làm catalog cho Cà phê Gió");
    expect(t).toContain("lên kịch bản nhóm");
    for (const topic of ["anh", "gia", "tracuu", "chamsoc", "nhom", "lenh"]) expect(t).toContain(`/help ${topic}`);
  });

  it("quyền Chỉ tra cứu: không gợi ý tạo ảnh, kịch bản chỉ xem, có ghi chú quyền", () => {
    const t = helpText(ctx({ access: "LOOKUP" }));
    expect(t).not.toContain("làm catalog cho Cà phê Gió");
    expect(t).not.toContain("/help anh");
    expect(t).toContain("xem kịch bản nhóm");
    expect(t).toContain("Quyền của bạn: Chỉ tra cứu");
  });

  it("bot Chăm sóc nhóm: chỉ có mục kịch bản và lệnh, không nói chuyện tag trong nhóm", () => {
    expect(availableTopics(ctx({ role: "CARE" }))).toEqual(["chamsoc", "lenh"]);
    expect(helpText(ctx({ role: "CARE" }))).not.toContain("Trong nhóm khách");
  });

  it("bot Chỉ gửi tin hoặc trợ lý tắt: chỉ còn lệnh gõ nhanh", () => {
    expect(helpText(ctx({ role: "SILENT" }))).toContain("chỉ dùng để gửi tin");
    const off = helpText(ctx({ agent: false }));
    expect(off).toContain("Trợ lý nhận lệnh đang tắt");
    expect(off).toContain("/status");
    expect(availableTopics(ctx({ agent: false }))).toEqual(["lenh"]);
  });

  it("ghép nối kiểu cũ chưa gắn tài khoản web: chỉ dẫn cách gắn", () => {
    expect(helpText(ctx({ access: null }))).toContain("/ghepnoi");
    expect(availableTopics(ctx({ access: null }))).toEqual(["lenh"]);
  });

  it("kịch bản chăm sóc đang tắt thì không có mục chamsoc", () => {
    expect(availableTopics(ctx({ care: false }))).not.toContain("chamsoc");
  });
});

describe("/help <mục>", () => {
  it("mục chi tiết có câu mẫu và con số giới hạn thật", () => {
    const anh = helpText(ctx(), "anh");
    expect(anh).toContain("số 3 và 14 làm móc khóa");
    expect(anh).toMatch(/tối đa \d+ chất liệu/);
    expect(helpText(ctx(), "giá")).toContain("lưu báo giá");
    expect(helpText(ctx(), "nhom")).toContain("@TM Bot tính giá");
    expect(helpText(ctx(), "chamsoc")).toContain("đăng B1 ngay");
  });

  it("mục logo theo ảnh mẫu (D147): có câu mẫu cho logo đã có, logo mới, gắn lên sản phẩm; gõ tên mục kiểu nào cũng nhận", () => {
    const mau = helpText(ctx(), "mau");
    expect(mau).toContain("làm logo Cà phê Gió theo mẫu này");
    // làm từng bước (D164): nhắn "theo mẫu" rồi gửi ảnh mẫu, ảnh logo, tên
    expect(mau).toContain("rồi gửi lần lượt");
    expect(mau).toContain("ảnh MẪU, ảnh LOGO, tên khách và thương hiệu");
    expect(mau).toContain("gắn logo lên sản phẩm này");
    expect(mau).toContain("@TM Bot làm logo Gió theo mẫu này");
    expect(mau.length).toBeLessThan(2000);
    for (const typed of ["theo mẫu", "ảnh mẫu", "gắn logo", "sản phẩm", "logo theo mẫu"]) expect(parseHelpTopic(typed), typed).toBe("mau");
    expect(helpText(ctx())).toContain("/help mau");
    // quyền Chỉ tra cứu và bot không có việc tạo ảnh thì không có mục này
    expect(helpText(ctx({ access: "LOOKUP" }), "mau")).toContain("không tạo được ảnh mới");
    expect(availableTopics(ctx({ access: "LOOKUP" }))).not.toContain("mau");
    expect(availableTopics(ctx({ role: "CARE" }))).not.toContain("mau");
  });

  it("chưa đặt tên tag thì câu mẫu dùng @Bot", () => {
    expect(helpText(ctx({ tagName: "" }), "nhom")).toContain("@Bot làm catalog");
  });

  it("mục không dùng được thì nói lý do, không đưa câu mẫu", () => {
    expect(helpText(ctx({ access: "LOOKUP" }), "anh")).toContain("không tạo được ảnh mới");
    expect(helpText(ctx({ role: "SALES" }), "chamsoc")).toContain("Trợ lý bán hàng");
    const careRead = helpText(ctx({ access: "LOOKUP" }), "chamsoc");
    expect(careRead).toContain("chỉ xem được kịch bản");
    expect(careRead).not.toContain("đăng B1 ngay");
  });

  it("mục lạ thì kèm danh sách mục", () => {
    const t = helpText(ctx(), "abc");
    expect(t).toContain("Không có mục “abc”");
    expect(t).toContain("/help gia");
  });

  it("mục lệnh chỉ liệt kê lệnh đang bật", () => {
    const t = helpText(ctx({ commands: ["reset"] }), "lenh");
    expect(t).toContain("/reset");
    expect(t).not.toContain("/status");
    expect(t).toContain("/ghepnoi");
  });

  it("mỗi tin không quá dài để Zalo gửi trọn (dưới 2000 ký tự)", () => {
    for (const topic of ["", "tat", "anh", "mau", "gia", "tracuu", "chamsoc", "nhom", "lenh"]) expect(helpText(ctx(), topic).length, topic).toBeLessThan(2000);
  });

  it("mục gõ tắt (D161): câu mẫu trong đó đều là lệnh bot đọc được", () => {
    const tat = helpText(ctx(), "tat");
    const lines = tat.split("\n").filter((l) => l.startsWith("   ")).map((l) => l.trim().split(" → ")[0]);
    expect(lines.length).toBeGreaterThan(8);
    for (const line of lines) expect(parseQuick(line) !== null || templateAsk(line) !== null, line).toBe(true);
    for (const typed of ["gõ tắt", "lệnh tắt", "mẫu lệnh", "tin mẫu"]) expect(parseHelpTopic(typed), typed).toBe("tat");
    expect(helpText(ctx())).toContain("mẫu lệnh");
    expect(helpText(ctx({ access: "LOOKUP" }))).not.toContain("mẫu lệnh");
    expect(availableTopics(ctx({ role: "CARE" }))).not.toContain("tat");
  });
});
