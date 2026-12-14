import { describe, expect, it } from "vitest";
import { FOLDER_NAME_MAX, folderNameOf, isPlaceholderGroupName, sameFolderName } from "./folder-name";

describe("folderNameOf", () => {
  it("tên nhóm thật thành tên thư mục, gọn khoảng trắng", () => {
    expect(folderNameOf("Cà phê Gió Biển")).toBe("Cà phê Gió Biển");
    expect(folderNameOf("  Cà   phê  Gió \n Biển ")).toBe("Cà phê Gió Biển");
  });
  it("tên tạm hoặc rỗng thì chưa lập thư mục", () => {
    expect(folderNameOf("Nhóm 123456")).toBeNull();
    expect(folderNameOf("Nhóm mới (abc)")).toBeNull();
    expect(folderNameOf("")).toBeNull();
    expect(folderNameOf(null)).toBeNull();
    expect(folderNameOf("   ")).toBeNull();
  });
  it("tên nhóm có chữ Nhóm nhưng là tên thật thì giữ", () => {
    expect(folderNameOf("Nhóm Gió Biển")).toBe("Nhóm Gió Biển");
    expect(folderNameOf("Nhóm 12")).toBe("Nhóm 12");
  });
  it("cắt tên quá dài", () => {
    expect(folderNameOf("a".repeat(400))!.length).toBe(FOLDER_NAME_MAX);
  });
});

describe("isPlaceholderGroupName", () => {
  it("nhận ra tên tạm của hệ thống", () => {
    expect(isPlaceholderGroupName("Nhóm 654321")).toBe(true);
    expect(isPlaceholderGroupName("nhóm 654321")).toBe(true);
    expect(isPlaceholderGroupName("Nhóm mới")).toBe(true);
    expect(isPlaceholderGroupName("Xưởng Hải")).toBe(false);
  });
});

describe("sameFolderName", () => {
  it("không phân biệt hoa thường, dấu, khoảng trắng", () => {
    expect(sameFolderName("Cà phê GIÓ", "ca phe gio")).toBe(true);
    expect(sameFolderName("Cà  phê Gió", "Cà phê Gió ")).toBe(true);
  });
  it("tên khác nhau thì khác", () => {
    expect(sameFolderName("Cà phê Gió", "Cà phê Mưa")).toBe(false);
    expect(sameFolderName("Đào", "Dao")).toBe(true);
  });
});
