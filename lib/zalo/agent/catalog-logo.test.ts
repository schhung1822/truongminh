import { describe, expect, it } from "vitest";
import { pointsAtSentLogo, saysSavedLogo, sentImageWins, type SentImageFacts } from "./catalog-logo";

const justSent: SentImageFacts = { attached: false, fresh: true, adjacent: true };
const sentThenTalked: SentImageFacts = { attached: false, fresh: true, adjacent: false };
const old: SentImageFacts = { attached: false, fresh: false, adjacent: false };
const attached: SentImageFacts = { attached: true, fresh: true, adjacent: false };

describe("lệnh làm catalog nêu logo đã có trong khi vừa có ảnh mới", () => {
  it("vừa gửi ảnh rồi nhắn kèm tên thương hiệu đã có: làm theo ảnh vừa gửi", () => {
    // đúng câu trong nhóm khách: AI điền tên thương hiệu vào ô logo
    expect(sentImageWins("lên cho tôi các mẫu decal của mã này, thương hiệu đinh mùi, rộng 3cm", "Đinh Mùi", justSent)).toBe(true);
    expect(sentImageWins("làm catalog thương hiệu Gió rộng 3cm", "Gió", justSent)).toBe(true);
    expect(sentImageWins("lam catalog cho ma nay thuong hieu gio", "L1", justSent)).toBe(true);
  });

  it("sau khi gửi ảnh đã nhắn việc khác: chỉ theo ảnh khi họ chỉ vào nó", () => {
    expect(sentImageWins("làm catalog logo Gió", "Gió", sentThenTalked)).toBe(false);
    expect(sentImageWins("làm catalog cho ảnh trên, thương hiệu Gió", "Gió", sentThenTalked)).toBe(true);
    expect(sentImageWins("lên mẫu decal cho mẫu này thương hiệu Gió", "Gió", sentThenTalked)).toBe(true);
    expect(sentImageWins("làm catalog cái vừa gửi cho Gió", "Gió", sentThenTalked)).toBe(true);
  });

  it("đòi logo đã lưu thì giữ logo đã lưu, kể cả khi vừa gửi ảnh", () => {
    expect(sentImageWins("làm lại catalog Gió rộng 3cm", "Gió", justSent)).toBe(false);
    expect(sentImageWins("làm catalog logo cũ của Gió", "Gió", justSent)).toBe(false);
    expect(sentImageWins("làm catalog logo gốc của Gió", "Gió", attached)).toBe(false);
    expect(sentImageWins("làm catalog Gió như lần trước, rộng 4cm", "Gió", justSent)).toBe(false);
    // gõ đúng mã logo
    expect(sentImageWins("làm catalog L2 rộng 3cm", "L2", justSent)).toBe(false);
    expect(sentImageWins("làm catalog l2", "L2", attached)).toBe(false);
    // AI tự đổi tên thương hiệu thành mã: không phải họ gõ
    expect(sentImageWins("làm catalog thương hiệu Gió", "L2", justSent)).toBe(true);
  });

  it("gọi tấm ảnh là logo thì theo ảnh, kể cả khi có chữ làm lại", () => {
    expect(sentImageWins("làm lại catalog Gió với logo mới này", "Gió", sentThenTalked)).toBe(true);
    expect(sentImageWins("lấy ảnh này làm logo của Gió rồi làm catalog", "Gió", old)).toBe(true);
  });

  it("ảnh gửi kèm lệnh hoặc được reply: theo ảnh; ảnh gửi đã lâu: theo logo đã lưu", () => {
    expect(sentImageWins("làm catalog thương hiệu Gió", "Gió", attached)).toBe(true);
    expect(sentImageWins("làm catalog thương hiệu Gió", "Gió", old)).toBe(false);
    expect(sentImageWins("làm catalog cho mã này thương hiệu Gió", "Gió", old)).toBe(false);
  });
});

describe("lời chỉ vào thứ vừa gửi, lời đòi logo đã lưu", () => {
  it("nhận ra cách nói thường gặp", () => {
    for (const s of ["các mẫu decal của mã này", "làm cho logo trên", "ảnh vừa gửi", "cái mới gửi ấy", "hình ở trên", "mẫu này"]) expect(pointsAtSentLogo(s), s).toBe(true);
    for (const s of ["làm catalog logo Gió", "logo Gió màu này đẹp", "mau nay", "thương hiệu Đinh Mùi rộng 3cm"]) expect(pointsAtSentLogo(s), s).toBe(false);
    for (const s of ["làm lại catalog", "logo cũ", "logo đã lưu", "logo có sẵn", "bản gốc", "như cũ", "logo trong hệ thống"]) expect(saysSavedLogo(s), s).toBe(true);
    for (const s of ["làm catalog logo Gió", "logo góc trái", "làm cho tôi", "mẫu decal của mã này"]) expect(saysSavedLogo(s), s).toBe(false);
  });
});
