import type { SendMessageQuote } from "zca-js";
import { beforeEach, describe, expect, it } from "vitest";
import { linkTaskPhoto, logoPhotoOf, PHOTO_QUOTE_TTL_MS, photoQuoteOf, rememberLogoPhoto, rememberPhotoQuote, resetPhotoQuotes, takeTaskPhotoQuote } from "./photo-quote";

const quote = (msgId: string) => ({ content: { href: `https://f.zalo/${msgId}.jpg`, thumb: "" }, msgType: "chat.photo", propertyExt: undefined, uidFrom: "u1", msgId, cliMsgId: `c${msgId}`, ts: "1", ttl: 0 }) as unknown as SendMessageQuote;
const T0 = Date.UTC(2026, 11, 24, 7, 0);

describe("nhớ tạm tin ảnh để trích dẫn khi giao kết quả (D202)", () => {
  beforeEach(() => resetPhotoQuotes());

  it("nhớ một tin ảnh vừa nhận và trả lại đúng tin đó", () => {
    rememberPhotoQuote("row1", quote("111"), T0);
    expect(photoQuoteOf("row1", T0 + 60_000)?.msgId).toBe("111");
    expect(photoQuoteOf("row-khac", T0)).toBeNull();
  });

  it("ảnh quá 24 giờ thì không trích dẫn nữa", () => {
    rememberPhotoQuote("row1", quote("111"), T0);
    expect(photoQuoteOf("row1", T0 + PHOTO_QUOTE_TTL_MS)).not.toBeNull();
    expect(photoQuoteOf("row1", T0 + PHOTO_QUOTE_TTL_MS + 1)).toBeNull();
  });

  it("mỗi việc trích dẫn đúng ảnh của mình: hai logo từ hai ảnh khác nhau, hai logo chung một ảnh", () => {
    rememberPhotoQuote("anh1", quote("111"), T0);
    rememberPhotoQuote("anh2", quote("222"), T0);
    linkTaskPhoto("viec-a", "anh1");
    linkTaskPhoto("viec-b", "anh2");
    linkTaskPhoto("viec-c", "anh2");
    expect(takeTaskPhotoQuote("viec-b", T0)?.msgId).toBe("222");
    expect(takeTaskPhotoQuote("viec-a", T0)?.msgId).toBe("111");
    expect(takeTaskPhotoQuote("viec-c", T0)?.msgId).toBe("222");
  });

  it("lấy xong thì quên việc đó; việc không gắn ảnh, hoặc ảnh không còn nhớ, thì không có gì để trích dẫn", () => {
    rememberPhotoQuote("anh1", quote("111"), T0);
    linkTaskPhoto("viec-a", "anh1");
    expect(takeTaskPhotoQuote("viec-a", T0)).not.toBeNull();
    expect(takeTaskPhotoQuote("viec-a", T0)).toBeNull();
    expect(takeTaskPhotoQuote("viec-la", T0)).toBeNull();
    linkTaskPhoto("viec-b", "anh-da-mat");
    expect(takeTaskPhotoQuote("viec-b", T0)).toBeNull();
  });

  it("không phình mãi: quá đầy thì bỏ ảnh cũ nhất, ảnh nhận lại được coi là mới", () => {
    for (let i = 0; i < 405; i++) rememberPhotoQuote(`r${i}`, quote(String(i)), T0);
    expect(photoQuoteOf("r0", T0)).toBeNull();
    expect(photoQuoteOf("r4", T0)).toBeNull();
    expect(photoQuoteOf("r5", T0)?.msgId).toBe("5");
    rememberPhotoQuote("r5", quote("5"), T0);
    rememberPhotoQuote("moi", quote("999"), T0);
    expect(photoQuoteOf("r5", T0)).not.toBeNull();
    expect(photoQuoteOf("r6", T0)).toBeNull();
  });

  it("nhớ logo nào lưu từ tấm ảnh nào, theo từng cuộc chat (D208): việc sau cho logo đó trả lời đúng ảnh gốc", () => {
    rememberPhotoQuote("anh1", quote("111"), T0);
    rememberPhotoQuote("anh2", quote("222"), T0);
    rememberLogoPhoto("nhom-a", "logo-khien", "anh1");
    rememberLogoPhoto("nhom-a", "logo-chu-ky", "anh2");
    expect(logoPhotoOf("nhom-a", "logo-khien")).toBe("anh1");
    expect(logoPhotoOf("nhom-a", "logo-chu-ky")).toBe("anh2");
    // cùng logo ở nhóm khác thì không có ảnh gốc nào trong nhóm đó
    expect(logoPhotoOf("nhom-b", "logo-khien")).toBeNull();
    expect(logoPhotoOf("nhom-a", "logo-la")).toBeNull();
    // việc cách điệu làm sau cho logo chữ ký: gắn ảnh gốc của logo đó rồi trích dẫn như việc catalog đầu tiên
    linkTaskPhoto("viec-cach-dieu", logoPhotoOf("nhom-a", "logo-chu-ky")!);
    expect(takeTaskPhotoQuote("viec-cach-dieu", T0)?.msgId).toBe("222");
  });

  it("logo được lưu lại từ ảnh mới thì lấy ảnh mới", () => {
    rememberLogoPhoto("nhom-a", "logo-khien", "anh1");
    rememberLogoPhoto("nhom-a", "logo-khien", "anh9");
    expect(logoPhotoOf("nhom-a", "logo-khien")).toBe("anh9");
  });
});
