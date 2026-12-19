import { describe, expect, it } from "vitest";
import { buildPieceMessages, cleanBoxes, cropRect, mixAssignments, parsePiecesResponse, pickPieces, pickStylesPerLogo, type Piece } from "./pieces";

describe("parsePiecesResponse", () => {
  it("đọc JSON chuẩn, đổi thang 1000 về 0..1", () => {
    const r = parsePiecesResponse('{"pieces":[{"box":[80,40,460,150],"group":1,"name":"nhãn đen"},{"box":[540,40,920,150],"group":2,"name":"nhãn đỏ"}]}');
    expect(r).toEqual([
      { box: [0.08, 0.04, 0.46, 0.15], group: 1, name: "nhãn đen" },
      { box: [0.54, 0.04, 0.92, 0.15], group: 2, name: "nhãn đỏ" },
    ]);
  });

  it("vớt được câu trả lời bọc thẻ, viết kiểu đối tượng JavaScript", () => {
    const r = parsePiecesResponse("<escape>{pieces:[{box:[0,0,500,500],group:3,name:'tem tròn'}]}</escape>");
    expect(r).toEqual([{ box: [0, 0, 0.5, 0.5], group: 3, name: "tem tròn" }]);
  });

  it("thiếu group thì mỗi mẫu một nhóm riêng; khung trùng, khung lộn ngược, khung quá bé thì bỏ", () => {
    const r = parsePiecesResponse('{"pieces":[{"box":[0,0,400,200]},{"box":[5,0,405,200]},{"box":[900,900,100,100]},{"box":[0,0,10,10]},{"box":[0,500,400,700]}]}');
    expect(r?.map((p) => p.box[1])).toEqual([0, 0.5]);
    expect(new Set(r?.map((p) => p.group)).size).toBe(2);
  });

  it("không đọc được câu trả lời thì null; đọc được mà không có mẫu nào thì mảng rỗng", () => {
    expect(parsePiecesResponse("Ảnh này có nhiều nhãn.")).toBeNull();
    expect(parsePiecesResponse('{"pieces":[]}')).toEqual([]);
  });

  it("lời hỏi nói rõ một thiết kế thì trả một mục", () => {
    expect(buildPieceMessages().user).toContain("Chỉ có MỘT thiết kế thì trả đúng một mục");
  });
});

describe("pickPieces", () => {
  const image = { width: 1000, height: 1000 };
  const piece = (w: number, h: number, group: number, top: number): Piece => ({ box: [0, top, w, top + h], group, name: "" });
  // 0, 1: nhãn dài (nhóm 1); 2: nhãn gần vuông (nhóm 2); 3: nhãn vừa (nhóm 3)
  const pieces = [piece(0.6, 0.1, 1, 0), piece(0.6, 0.1, 1, 0.1), piece(0.2, 0.2, 2, 0.3), piece(0.4, 0.2, 3, 0.6)];

  it("logo vuông được mẫu gần vuông trước; ba mẫu khác nhóm", () => {
    expect(pickPieces(pieces, image, [{ width: 500, height: 500 }])).toEqual([2, 3, 0]);
  });

  it("mẫu thứ i hợp dáng logo thứ i", () => {
    expect(pickPieces(pieces, image, [{ width: 600, height: 100 }, { width: 500, height: 500 }])).toEqual([0, 2, 3]);
  });

  it("hết nhóm mới thì lấy lại nhóm cũ, không lấy trùng mẫu; ít mẫu thì chỉ ra bấy nhiêu", () => {
    expect(pickPieces(pieces.slice(0, 2), image, [])).toEqual([0, 1]);
  });
});

describe("pickStylesPerLogo (bảng từ 3 mẫu)", () => {
  const image = { width: 1000, height: 1000 };
  const piece = (group: number, top: number): Piece => ({ box: [0, top, 0.4, top + 0.1], group, name: "" });
  const square = { width: 500, height: 500 };

  it("bảng đủ mẫu: ba logo ra 9 mẫu khác nhau, mỗi logo 3 bố cục khác nhau", () => {
    const pieces = Array.from({ length: 9 }, (_, i) => piece((i % 3) + 1, i / 10));
    const chosen = pickStylesPerLogo(pieces, image, [square, square, square]);
    expect(chosen.map((c) => c.length)).toEqual([3, 3, 3]);
    expect(new Set(chosen.flat()).size).toBe(9);
    for (const c of chosen) expect(new Set(c.map((i) => pieces[i].group)).size).toBe(3);
  });

  it("bảng đúng 3 mẫu: logo nào cũng được cả 3, kể cả khi cùng một bố cục", () => {
    const pieces = [piece(1, 0), piece(1, 0.2), piece(1, 0.4)];
    for (const c of pickStylesPerLogo(pieces, image, [square, square])) expect([...c].sort()).toEqual([0, 1, 2]);
  });
});

describe("mixAssignments", () => {
  it("mỗi logo đủ mọi mẫu, xếp theo logo", () => {
    expect(mixAssignments(1, 3)).toEqual([{ logo: 0, style: 0 }, { logo: 0, style: 1 }, { logo: 0, style: 2 }]);
    expect(mixAssignments(2, 2)).toEqual([{ logo: 0, style: 0 }, { logo: 0, style: 1 }, { logo: 1, style: 0 }, { logo: 1, style: 1 }]);
    expect(mixAssignments(3, 2)).toHaveLength(6);
  });
});

describe("cropRect và cleanBoxes", () => {
  it("nới thêm một viền nhỏ và không vượt mép ảnh", () => {
    expect(cropRect([0.1, 0.2, 0.5, 0.4], { width: 1000, height: 500 }, 0.05)).toEqual({ left: 80, top: 95, width: 440, height: 110 });
    expect(cropRect([0, 0, 1, 1], { width: 960, height: 1280 })).toEqual({ left: 0, top: 0, width: 960, height: 1280 });
  });

  it("khung trình duyệt gửi lên: bỏ khung hỏng, tối đa 3", () => {
    expect(cleanBoxes([[0, 0, 0.5, 0.5], "x", [1, 1, 0, 0], [0, 0, 1, 1], [0, 0, 1, 1]])).toEqual([[0, 0, 0.5, 0.5]]);
    expect(cleanBoxes(undefined)).toEqual([]);
  });
});
