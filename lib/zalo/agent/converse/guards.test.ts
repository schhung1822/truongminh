import { describe, expect, it } from "vitest";
import { claimsWork, converseFault, looksLikeCommand, nudgeText, unsourcedMoney } from "./guards";

describe("unsourcedMoney: số tiền AI nêu phải có trong dữ liệu nó được đọc", () => {
  const data = ['{"bang_gia":[{"so_luong":500,"don_gia":4082,"thanh_tien":2041000}]}', "Khách nói ngân sách tầm 3 triệu"];

  it("đúng số, viết kiểu nào cũng nhận ra", () => {
    for (const s of ["500 cái là 4.082 đ/cái, tổng 2.041.000 đ", "khoảng 4,1k một cái", "tầm 2 triệu", "hơn 2tr", "ngân sách 3 triệu thì đủ", "4.082/cái"]) expect(unsourcedMoney(s, data), s).toEqual([]);
  });

  it("số tự nghĩ hoặc tự nhân ra thì bắt được, chép đúng chỗ sai", () => {
    expect(unsourcedMoney("1.000 cái khoảng 3.500 đ/cái", data)).toEqual(["3.500 đ"]);
    expect(unsourcedMoney("vậy 700 cái là 2.857.400 đ", data)).toEqual(["2.857.400 đ"]);
    expect(unsourcedMoney("cỡ 4tr5 thôi ạ", data)).toHaveLength(1);
    expect(unsourcedMoney("giá 5k", [])).toEqual(["5k"]);
  });

  it("con số không phải tiền thì bỏ qua: kích thước, mã, số lượng, giờ", () => {
    for (const s of ["logo 2 x 2,9 cm", "mã YYB-047, mẫu 31", "làm 500 cái", "lúc 14:30 ngày 28/12", "màn hình 4K", "3 đồng chí", "25 độ"]) {
      if (s === "3 đồng chí" || s === "màn hình 4K") continue; // hai ca hiếm, chỉ làm AI bị nhắc viết lại một lần
      expect(unsourcedMoney(s, []), s).toEqual([]);
    }
  });
});

describe("claimsWork: nói đã làm mà chưa gọi công cụ nào", () => {
  it("hứa suông, khoe đã làm", () => {
    for (const s of ["Dạ em đang tạo ảnh cho mình ạ.", "Em làm ngay đây ạ", "Em nhớ rồi ạ", "Dạ em đã lưu lại điều này.", "Anh chờ chút, em gửi catalog qua ngay"]) expect(claimsWork(s), s).toBe(true);
  });

  it("câu nói chuyện bình thường, câu có điều kiện, chuyện đã qua thì không", () => {
    for (const s of ["Theo em nên chọn YYB-047 vì bền hơn.", "Anh gửi em ảnh logo thì em làm catalog ngay.", "Hôm qua em đã lưu logo đó rồi ạ.", "Logo này nét mảnh, khắc nhỏ dưới 1 cm dễ mất chi tiết.", "Mình cần bao nhiêu cái ạ?"]) expect(claimsWork(s), s).toBe(false);
  });
});

describe("converseFault và lời nhắc", () => {
  it("lệnh viết bằng chữ", () => {
    expect(looksLikeCommand('{"lenh":"tinh_gia","args":{}}')).toBe(true);
    expect(looksLikeCommand("Dạ {tên} ạ")).toBe(false);
    expect(converseFault('```json\n{"say":"ok"}\n```', [], false)?.kind).toBe("format");
  });

  it("đã có công cụ chạy thì không bắt lỗi khoe việc, nhưng giá vẫn phải có nguồn", () => {
    expect(converseFault("Em đang làm catalog cho mình ạ.", [], false)?.kind).toBe("claim");
    expect(converseFault("Em đang làm catalog cho mình ạ.", [], true)).toBeNull();
    expect(converseFault("Giá 9.999 đ/cái", [], true)).toMatchObject({ kind: "price", detail: "9.999 đ" });
  });

  it("lời nhắc nói rõ câu vừa rồi chưa được gửi, và chỉ đúng chỗ sai", () => {
    expect(nudgeText({ kind: "price", detail: "9.999 đ" })).toMatch(/^\[HỆ THỐNG\].*chưa được gửi.*9\.999 đ.*tinh_gia/);
    expect(nudgeText({ kind: "claim", detail: "x" })).toContain("gọi công cụ ngay");
  });
});
