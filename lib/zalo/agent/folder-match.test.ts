import { describe, expect, it } from "vitest";
import { matchFolderLogos } from "./folder-match";

const logo = (id: string, brand: string) => ({ id, brand: { name: brand } });
const logos = [logo("1", "Gió Biển"), logo("2", "Gió Biển"), logo("3", "Mưa Núi"), logo("4", "Nắng")];

describe("matchFolderLogos", () => {
  it("đúng tên thương hiệu (không phân biệt hoa thường, dấu) thì lấy các logo của thương hiệu đó", () => {
    expect(matchFolderLogos(logos, "gio bien", "Cà phê Gió").map((l) => l.id)).toEqual(["1", "2"]);
    expect(matchFolderLogos(logos, "MƯA NÚI", "Cà phê Gió").map((l) => l.id)).toEqual(["3"]);
  });
  it("gần đúng: tên người nói có chứa tên thương hiệu hoặc ngược lại", () => {
    expect(matchFolderLogos(logos, "logo Nắng mới", "Cà phê Gió").map((l) => l.id)).toEqual(["4"]);
    expect(matchFolderLogos(logos, "Mưa", "Cà phê Gió").map((l) => l.id)).toEqual(["3"]);
  });
  it("đúng tên thư mục thì là mọi logo của khách", () => {
    expect(matchFolderLogos(logos, "cà phê gió", "Cà phê Gió")).toHaveLength(4);
  });
  it("tên không thuộc thư mục thì không có gì: không bao giờ tra khách khác", () => {
    expect(matchFolderLogos(logos, "Adidas", "Cà phê Gió")).toEqual([]);
    expect(matchFolderLogos(logos, "", "Cà phê Gió")).toEqual([]);
    expect(matchFolderLogos([], "Gió", "Cà phê Gió")).toEqual([]);
  });
  it("chữ quá ngắn không khớp bừa", () => {
    expect(matchFolderLogos(logos, "a", "Cà phê Gió")).toEqual([]);
  });
});
