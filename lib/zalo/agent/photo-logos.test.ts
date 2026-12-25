import { describe, expect, it } from "vitest";
import { CATALOG_BATCH_MS, catalogBatch, catalogHint, distinctNames, PHOTO_LOGOS_MAX, savedLogosText, saveLogosStarted, saveLogosSummary, saveTarget, skippedLogosText } from "./photo-logos";

describe("distinctNames: mỗi logo một tên thương hiệu riêng", () => {
  it("tên khác nhau thì giữ nguyên, gộp khoảng trắng thừa", () => {
    expect(distinctNames(["Sey Active khiên", "  Sey.Active  ", "Gió   Coffee"])).toEqual(["Sey Active khiên", "Sey.Active", "Gió Coffee"]);
  });

  it("tên trùng (không kể hoa thường và dấu) được thêm số thứ tự", () => {
    expect(distinctNames(["Sey Active", "SEY ACTIVE", "sey active"])).toEqual(["Sey Active", "SEY ACTIVE (2)", "sey active (3)"]);
    expect(distinctNames(["Gió", "Gio"])).toEqual(["Gió", "Gio (2)"]);
  });

  it("tên đã thêm số không đụng phải một tên có sẵn y như vậy", () => {
    const out = distinctNames(["A", "A (2)", "A"]);
    expect(new Set(out).size).toBe(3);
    expect(out.slice(0, 2)).toEqual(["A", "A (2)"]);
  });

  it("tên trống thành Logo, tên quá dài bị cắt", () => {
    expect(distinctNames(["", "   "])).toEqual(["Logo", "Logo (2)"]);
    expect(distinctNames(["x".repeat(500)])[0]).toHaveLength(140);
  });

  it("giới hạn số logo một lệnh", () => {
    expect(PHOTO_LOGOS_MAX).toBe(8);
  });
});

describe("catalogBatch: các catalog cùng đợt với catalog gần nhất", () => {
  const t0 = Date.UTC(2026, 11, 24, 7, 0);
  const at = (minutesBefore: number, name: string) => ({ name, task: { createdAt: new Date(t0 - minutesBefore * 60_000) } });

  it("chưa có catalog nào thì rỗng; một catalog thì chỉ có nó", () => {
    expect(catalogBatch([])).toEqual([]);
    expect(catalogBatch([at(0, "A")]).map((c) => c.name)).toEqual(["A"]);
  });

  it("bốn logo của cùng một lệnh (lên cách nhau vài phút) là một đợt", () => {
    expect(catalogBatch([at(0, "D"), at(1, "C"), at(3, "B"), at(4, "A")]).map((c) => c.name)).toEqual(["D", "C", "B", "A"]);
  });

  it("catalog của hôm qua không cùng đợt với catalog vừa làm", () => {
    expect(catalogBatch([at(0, "Mới"), at(24 * 60, "Cũ")]).map((c) => c.name)).toEqual(["Mới"]);
  });

  it("mốc là catalog gần nhất: đúng 20 phút còn tính, quá thì không", () => {
    expect(CATALOG_BATCH_MS).toBe(20 * 60_000);
    expect(catalogBatch([at(0, "A"), at(20, "B"), at(21, "C")]).map((c) => c.name)).toEqual(["A", "B"]);
  });
});

describe("lưu logo vào thư mục khách, không tạo catalog (D209): các câu trợ lý nói", () => {
  const folder = saveTarget("Hải Đăng", true);
  const five = ["Gió Sport 71", "Gió Sport 75", "Gió Sport 77", "Gió Sport 80", "Gió Sport 76"];

  it("nơi lưu: nhóm có thư mục khách thì nói thư mục, còn lại nói tên khách", () => {
    expect(folder).toBe('vào thư mục khách "Hải Đăng"');
    expect(saveTarget("Anh Minh", false)).toBe('cho khách "Anh Minh"');
  });

  it("câu tả việc: nói rõ lưu logo nào, vào đâu, bao nhiêu logo phải vẽ lại, và KHÔNG tạo catalog", () => {
    expect(saveLogosSummary(["Gió"], 0, folder)).toBe('Em sẽ lưu logo "Gió" vào thư mục khách "Hải Đăng". Em không tạo catalog.');
    expect(saveLogosSummary(["Gió"], 1, folder)).toBe('Em sẽ vẽ lại sạch logo "Gió" từ ảnh chụp (bỏ nền và các vật thừa) rồi lưu vào thư mục khách "Hải Đăng". Em không tạo catalog.');
    expect(saveLogosSummary(["A", "B"], 2, folder)).toBe('Em sẽ vẽ lại sạch 2 logo từ ảnh chụp (bỏ nền và các vật thừa) rồi lưu vào thư mục khách "Hải Đăng", mỗi logo một thương hiệu riêng: "A", "B". Em không tạo catalog.');
    expect(saveLogosSummary(["A", "B"], 0, folder)).toBe('Em sẽ lưu 2 logo vào thư mục khách "Hải Đăng", mỗi logo một thương hiệu riêng: "A", "B". Em không tạo catalog.');
    expect(saveLogosSummary(["A", "B", "C"], 1, folder)).toBe(
      'Em sẽ lưu 3 logo vào thư mục khách "Hải Đăng", mỗi logo một thương hiệu riêng: "A", "B", "C"; trong đó 1 logo nằm trong ảnh chụp được vẽ lại sạch (bỏ nền và các vật thừa). Em không tạo catalog.',
    );
  });

  it("lời nhận việc khi phải vẽ lại: nói đang làm gì, mất bao lâu, xong sẽ gửi ảnh để kiểm", () => {
    expect(saveLogosStarted(["Gió"], 1, folder)).toBe(
      'Dạ em nhận rồi ạ. Em đang vẽ lại sạch logo "Gió" từ ảnh chụp (bỏ nền và các vật thừa) rồi lưu vào thư mục khách "Hải Đăng". Khoảng một hai phút, xong em báo lại kèm ảnh logo vừa vẽ lại để anh/chị kiểm.',
    );
    const many = saveLogosStarted(five, 5, folder);
    expect(many).toMatch(/^Dạ em nhận rồi ạ\. Em đang vẽ lại sạch 5 logo từ ảnh chụp/);
    for (const name of five) expect(many).toContain(`"${name}"`);
    expect(many).toMatch(/Khoảng vài phút, xong em báo lại kèm ảnh từng logo để anh\/chị kiểm\.$/);
    expect(saveLogosStarted(["A", "B", "C"], 2, folder)).toMatch(/kèm ảnh các logo vừa vẽ lại để anh\/chị kiểm\.$/);
    // lời nhận việc không hứa catalog hay album nào
    expect(many).not.toMatch(/catalog|album/);
  });

  it("logo đã lưu từ đúng tấm ảnh đó, hoặc đang lưu dở, thì nói rõ là không lưu lại", () => {
    expect(skippedLogosText([], [], folder)).toBe("");
    expect(skippedLogosText(["A"], [], folder)).toBe('Logo "A" em đã lưu vào thư mục khách "Hải Đăng" rồi ạ.');
    expect(skippedLogosText(["A", "B"], ["C"], folder)).toBe('2 logo này em đã lưu vào thư mục khách "Hải Đăng" rồi ạ: "A", "B". Logo "C" em đang lưu dở, xong em báo ngay ạ.');
    expect(skippedLogosText([], ["C", "D"], folder)).toBe('2 logo này em đang lưu dở, xong em báo ngay ạ: "C", "D".');
  });

  it("gợi ý bước kế: một logo thì nêu tên logo, nhiều logo thì nói chung (câu nào cũng không trúng lệnh gõ tắt làm catalog)", () => {
    expect(catalogHint(["Gió"])).toBe('Khi cần xem logo này trên các chất liệu, anh/chị nhắn "làm catalog logo Gió".');
    expect(catalogHint(five)).toBe('Khi cần xem các logo này trên các chất liệu, anh/chị nhắn "làm catalog cho các logo vừa lưu".');
  });

  it("báo kết quả lưu ngay trong lượt: một tệp logo sạch, lưu nguyên", () => {
    expect(savedLogosText({ saved: [{ name: "Gió", redrawn: false }], failed: [], into: folder, background: false })).toBe(
      'Dạ, em đã lưu logo "Gió" vào thư mục khách "Hải Đăng", lưu nguyên ảnh anh/chị gửi.\nKhi cần xem logo này trên các chất liệu, anh/chị nhắn "làm catalog logo Gió".',
    );
  });

  it("báo kết quả sau khi chạy nền: danh sách đánh số đúng thứ tự, ảnh gửi kèm theo đúng thứ tự đó", () => {
    const text = savedLogosText({ saved: five.map((name) => ({ name, redrawn: true })), failed: [], into: folder, background: true });
    expect(text.split("\n")).toEqual([
      'Xong rồi ạ. Em đã lưu 5 logo vào thư mục khách "Hải Đăng", mỗi logo một thương hiệu riêng:',
      "1. Gió Sport 71",
      "2. Gió Sport 75",
      "3. Gió Sport 77",
      "4. Gió Sport 80",
      "5. Gió Sport 76",
      "Em gửi kèm ảnh 5 logo em vừa vẽ lại, theo đúng thứ tự trên, để anh/chị kiểm.",
      'Khi cần xem các logo này trên các chất liệu, anh/chị nhắn "làm catalog cho các logo vừa lưu".',
    ]);
  });

  it("vừa có logo lưu nguyên vừa có logo vẽ lại: ghi rõ logo nào được vẽ lại, và chỉ ảnh của logo đó được gửi kèm", () => {
    const text = savedLogosText({ saved: [{ name: "A", redrawn: false }, { name: "B", redrawn: true }], failed: [], into: folder, background: true });
    expect(text).toContain("1. A\n2. B (vẽ lại từ ảnh chụp)");
    expect(text).toContain('Em gửi kèm ảnh logo em vừa vẽ lại ("B") để anh/chị kiểm.');
  });

  it("logo nào hỏng thì nêu riêng kèm lý do, các logo khác vẫn được báo là đã lưu", () => {
    const text = savedLogosText({
      saved: [{ name: "A", redrawn: true }],
      failed: [{ name: "B", why: "em chưa tách được logo này khỏi ảnh chụp" }],
      into: folder,
      background: true,
    });
    expect(text.split("\n")).toEqual([
      'Xong rồi ạ. Em đã lưu logo "A" vào thư mục khách "Hải Đăng".',
      "Em gửi kèm ảnh logo em vừa vẽ lại để anh/chị kiểm.",
      "Riêng logo này em chưa lưu được:",
      '• "B": em chưa tách được logo này khỏi ảnh chụp.',
      'Khi cần xem logo này trên các chất liệu, anh/chị nhắn "làm catalog logo A".',
    ]);
  });

  it("không lưu được logo nào: nói thẳng, không gợi ý làm catalog", () => {
    expect(savedLogosText({ saved: [], failed: [{ name: "A", why: "ảnh không còn" }], into: folder, background: true })).toBe('Dạ rất tiếc, logo "A" em chưa lưu được ạ: ảnh không còn.');
    const two = savedLogosText({ saved: [], failed: [{ name: "A", why: "x" }, { name: "B", why: "y" }], into: folder, background: true });
    expect(two).toBe('Dạ rất tiếc, em chưa lưu được logo nào ạ:\n• "A": x.\n• "B": y.');
    expect(two).not.toContain("catalog");
  });
});
