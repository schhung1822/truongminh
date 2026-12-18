import { describe, expect, it } from "vitest";
import { designKey, favoriteCountText, materialFavKey, stylizeKey } from "./keys";
import { batchSummary, batchWhat, describeItem, favoriteRemovedText, favoriteSavedText, itemOfImage, numberRanges, pickFavorites, type FavImage, type FavoriteItem } from "./pick";

const cell = (n: number, variant?: string) => ({ materialId: `m${n}`, code: `ZY-${n}`, name: `Da ${n}`, variant });

const sheet = (id: string, firstNumber: number | undefined, cells: ReturnType<typeof cell>[], brandName = "Lumi"): FavImage => ({
  id,
  kind: "SHEET",
  brandName,
  logoId: "logo1",
  order: 1,
  snapshot: { title: "Trang mẫu", firstNumber, cells },
});

const stylize = (id: string, first: number, names: string[], brandName = "Lumi"): FavImage => ({
  id,
  kind: "DESIGN",
  brandName,
  logoId: "logo1",
  order: 1,
  snapshot: {
    title: "ZY-12 - Da nâu",
    cells: [cell(12)],
    design: { styleName: "Cách điệu", stylize: { cols: 2, rows: 2, first, ideas: names.map((name) => ({ name, desc: `Ý tưởng ${name}`, prompt: `recipe ${name}` })) } },
  },
});

const design = (id: string, imageNumber: number | undefined, brandName = "Lumi", order = 1): FavImage => ({
  id,
  kind: "DESIGN",
  brandName,
  logoId: `logo-${brandName}`,
  order,
  snapshot: { title: "ZY-12 - Da nâu", imageNumber, cells: [cell(12)], design: { productType: "Ví da", styleName: "Logo theo mẫu" } },
});

describe("khóa món yêu thích", () => {
  it("mỗi loại món một dạng khóa", () => {
    expect(stylizeKey("img1", 2)).toBe("S:img1:2");
    expect(stylizeKey("img1", 0)).toBe("S:img1:0");
    expect(stylizeKey("img1")).toBe("S:img1");
    expect(designKey("img1")).toBe("D:img1");
    expect(materialFavKey("m1")).toBe("M:m1");
  });

  it("đếm theo loại, bỏ loại không có", () => {
    expect(favoriteCountText({ STYLIZE: 3, MATERIAL: 2, DESIGN: 1 })).toBe("3 ảnh cách điệu, 2 chất liệu, 1 thiết kế");
    expect(favoriteCountText({ MATERIAL: 2 })).toBe("2 chất liệu");
    expect(favoriteCountText({})).toBe("");
  });
});

describe("itemOfImage", () => {
  it("một ô của ảnh cách điệu mang tên kiểu, ý tưởng, công thức và số in trên ảnh", () => {
    const item = itemOfImage(stylize("a", 5, ["Viền đôi", "Khắc chìm"]), 1);
    expect(item).toMatchObject({ kind: "STYLIZE", imageId: "a", panel: 1, number: 6, title: "Khắc chìm", detail: "Ý tưởng Khắc chìm", recipe: "recipe Khắc chìm", material: { id: "m12", code: "ZY-12" } });
  });

  it("cả tấm ảnh cách điệu thì không có số, ghi tên các kiểu", () => {
    const item = itemOfImage(stylize("a", 1, ["Viền đôi", "Khắc chìm"]));
    expect(item).toMatchObject({ kind: "STYLIZE", panel: null, number: null, detail: "Các kiểu: Viền đôi, Khắc chìm" });
  });

  it("ô ngoài lưới, ảnh catalog, ô của ảnh thiết kế thường: không có món", () => {
    expect(itemOfImage(stylize("a", 1, ["Viền đôi"]), 3)).toBeNull();
    expect(itemOfImage(stylize("a", 1, ["Viền đôi"]), -1)).toBeNull();
    expect(itemOfImage(sheet("s", 1, [cell(1)]))).toBeNull();
    expect(itemOfImage(design("d", 2), 0)).toBeNull();
  });

  it("ảnh thiết kế lấy số ảnh; ảnh cũ không lưu số thì lấy thứ tự trong phiên", () => {
    expect(itemOfImage(design("d", 4))).toMatchObject({ kind: "DESIGN", number: 4, title: "ZY-12 - Da nâu · Logo theo mẫu", detail: "Ví da" });
    expect(itemOfImage(design("d", undefined, "Lumi", 3))).toMatchObject({ number: 3 });
  });
});

describe("pickFavorites", () => {
  it("ảnh cách điệu: số liên tục qua nhiều ảnh của một phiên", () => {
    const batch = [stylize("a", 1, ["K1", "K2", "K3", "K4"]), stylize("b", 5, ["K5", "K6"])];
    const r = pickFavorites(batch, [3, 6]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items.map((i) => (i.kind === "STYLIZE" ? `${i.imageId}:${i.panel}:${i.title}` : ""))).toEqual(["a:2:K3", "b:1:K6"]);
  });

  it("ảnh catalog: số ứng với chất liệu, biến thể a-d chung một số", () => {
    const batch = [sheet("s1", 1, [cell(1), cell(2, "a"), cell(2, "b"), cell(3)]), sheet("s2", 4, [cell(4), cell(5)])];
    const r = pickFavorites(batch, [2, 3, 5]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.items.map((i) => (i.kind === "MATERIAL" ? `${i.number}:${i.material.code}` : ""))).toEqual(["2:ZY-2", "3:ZY-3", "5:ZY-5"]);
  });

  it("số không có trên ảnh: nói khoảng số đang có, không đoán", () => {
    const r = pickFavorites([stylize("a", 1, ["K1", "K2", "K3", "K4"])], [9]);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("không có mẫu số 9") });
    if (!r.ok) expect(r.error).toContain("mẫu cách điệu số 1 đến 4");
  });

  it("một số lặp lại hai lần chỉ lưu một món", () => {
    const r = pickFavorites([stylize("a", 1, ["K1", "K2"])], [2, 2]);
    expect(r.ok && r.items.length).toBe(1);
  });

  it("không nói số: lấy được khi lượt ảnh chỉ có một món, còn không thì hỏi lại", () => {
    const one = pickFavorites([design("d", 1)], []);
    expect(one.ok && one.items[0].kind).toBe("DESIGN");
    const many = pickFavorites([stylize("a", 1, ["K1", "K2"])], []);
    expect(many).toEqual({ ok: false, error: expect.stringContaining("số mấy") });
  });

  it("lượt mẫu mới: nhiều thương hiệu cùng mang số 1 thì phải nói tên thương hiệu", () => {
    const batch = [design("d1", 1, "Lumi"), design("d2", 1, "Hoa Sen"), design("d3", 1, "Mộc")];
    const r = pickFavorites(batch, [1]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("3 thương hiệu");
    const named = pickFavorites(batch, [1], "hoa sen");
    expect(named.ok && named.items[0].kind === "DESIGN" && named.items[0].imageId).toBe("d2");
    // nói thiếu dấu, nói một phần tên vẫn nhận ra
    const loose = pickFavorites(batch, [1], "moc");
    expect(loose.ok && loose.items[0].kind === "DESIGN" && loose.items[0].imageId).toBe("d3");
    const none = pickFavorites(batch, [1], "Thiên Long");
    expect(none).toEqual({ ok: false, error: expect.stringContaining("Thiên Long") });
  });

  it("ảnh catalog cũ đánh số riêng từng ảnh: số trùng ở hai ảnh thì không đoán", () => {
    const batch = [sheet("s1", undefined, [cell(1), cell(2)]), sheet("s2", undefined, [cell(3), cell(4)])];
    const r = pickFavorites(batch, [1]);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("nhiều ảnh") });
  });

  it("cùng một chất liệu ở hai ảnh với cùng một số chỉ là một món", () => {
    const batch = [sheet("s1", undefined, [cell(1)]), sheet("s2", undefined, [cell(1)])];
    const r = pickFavorites(batch, [1]);
    expect(r.ok && r.items.length).toBe(1);
  });
});

describe("chữ cho người đọc", () => {
  it("numberRanges gộp các số liền nhau", () => {
    expect(numberRanges([1, 2, 3, 4])).toBe("1 đến 4");
    expect(numberRanges([4, 1, 2, 9, 10, 12])).toBe("1 đến 2, 4, 9 đến 10 và 12");
    expect(numberRanges([7])).toBe("7");
    expect(numberRanges([])).toBe("");
  });

  it("batchWhat gọi đúng loại món của lượt ảnh", () => {
    expect(batchWhat([sheet("s", 1, [cell(1)])])).toBe("mẫu chất liệu trên catalog");
    expect(batchWhat([stylize("a", 1, ["K1"])])).toBe("mẫu cách điệu");
    expect(batchWhat([design("d", 1)])).toBe("ảnh thiết kế");
  });

  it("describeItem", () => {
    expect(describeItem(itemOfImage(stylize("a", 5, ["Viền đôi"]), 0)!)).toBe("mẫu 5 (Viền đôi, chất liệu ZY-12)");
    expect(describeItem(itemOfImage(design("d", 2))!)).toBe("ảnh 2 (Ví da, chất liệu ZY-12)");
    expect(describeItem({ kind: "MATERIAL", material: { id: "m1", code: "ZY-1", name: "Da 1" }, number: 1 })).toBe("mẫu 1 (chất liệu ZY-1 Da 1)");
    expect(describeItem({ kind: "MATERIAL", material: { id: "m1", code: "ZY-1", name: "Da 1" }, number: null })).toBe("chất liệu ZY-1 Da 1");
  });

  it("batchSummary nói lượt ảnh có gì để chọn theo số", () => {
    expect(batchSummary([stylize("a", 1, ["K1", "K2", "K3", "K4"]), stylize("b", 5, ["K5", "K6"])])).toBe("mẫu cách điệu số 1 đến 6");
    expect(batchSummary([sheet("s", 9, [cell(1), cell(2)])])).toBe("mẫu chất liệu trên catalog số 9 đến 10");
    expect(batchSummary([])).toBeNull();
  });

  it("câu báo đã lưu: kể món mới lưu, món đã có sẵn và tổng số trong thư mục", () => {
    const a = itemOfImage(stylize("a", 5, ["Viền đôi", "Khắc chìm"]), 0)!;
    const b = itemOfImage(stylize("a", 5, ["Viền đôi", "Khắc chìm"]), 1)!;
    expect(favoriteSavedText({ customerName: "Lumi", added: [a], existed: [b], counts: { STYLIZE: 2, MATERIAL: 1 } })).toBe(
      "Dạ, em đã lưu vào thư mục Yêu thích của Lumi: mẫu 5 (Viền đôi, chất liệu ZY-12). Riêng mẫu 6 (Khắc chìm, chất liệu ZY-12) đã có sẵn trong thư mục từ trước. Thư mục hiện có 2 ảnh cách điệu, 1 chất liệu.",
    );
    expect(favoriteSavedText({ customerName: "Lumi", added: [], existed: [a], counts: { STYLIZE: 1 } })).toBe("Dạ, mẫu 5 (Viền đôi, chất liệu ZY-12) đã có sẵn trong thư mục Yêu thích của Lumi rồi ạ. Thư mục hiện có 1 ảnh cách điệu.");
  });

  it("câu báo đã bỏ: món vốn không có thì nói rõ là không bỏ gì", () => {
    const m: FavoriteItem = { kind: "MATERIAL", material: { id: "m1", code: "ZY-1", name: "Da 1" }, number: 3 };
    expect(favoriteRemovedText({ customerName: "Lumi", removed: [m], missing: [] })).toBe("Dạ, em đã bỏ khỏi thư mục Yêu thích của Lumi: mẫu 3 (chất liệu ZY-1 Da 1).");
    expect(favoriteRemovedText({ customerName: "Lumi", removed: [], missing: [m] })).toBe("Dạ, mẫu 3 (chất liệu ZY-1 Da 1) chưa có trong thư mục Yêu thích của Lumi nên em không bỏ gì ạ.");
  });
});
