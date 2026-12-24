import { describe, expect, it } from "vitest";
import { confirmQuestion, DONE_TAIL, execCapability, FEW_TASKS, joinStarted,HISTORY_MAX_MATERIALS, matchGroups, needsConfirm, PENDING_MAX_AGE_MS, pendingAlive, planFromHistory, rankMaterials, whyMaterial, type MaterialSignal, type PendingPlan } from "./plan";

const sig = (code: string, source: MaterialSignal["source"], over: Partial<MaterialSignal> = {}): MaterialSignal => ({ materialId: code.toLowerCase(), code, name: `Chất liệu ${code}`, usable: true, source, sameLogo: false, at: 1000, ...over });

describe("rankMaterials", () => {
  it("chốt báo giá nặng hơn gửi báo giá, nặng hơn chọn làm thiết kế", () => {
    const r = rankMaterials([sig("A", "design"), sig("B", "quote_sent"), sig("C", "quote_won")]);
    expect(r.map((m) => m.code)).toEqual(["C", "B", "A"]);
    expect(r[0]).toMatchObject({ won: true, times: 1 });
  });

  it("chọn nhiều lần thì cộng dồn; dấu vết ở đúng logo đang làm được ưu tiên", () => {
    const r = rankMaterials([sig("A", "design"), sig("A", "design"), sig("A", "design"), sig("B", "design", { sameLogo: true }), sig("B", "design", { sameLogo: true })]);
    expect(r.map((m) => [m.code, m.score, m.times])).toEqual([["B", 4, 2], ["A", 3, 3]]);
  });

  it("bằng điểm thì cái gần đây hơn đứng trước", () => {
    expect(rankMaterials([sig("A", "design", { at: 1 }), sig("B", "design", { at: 9 })]).map((m) => m.code)).toEqual(["B", "A"]);
  });

  it("chất liệu trong thư mục Yêu thích của khách (D190) nặng hơn gửi báo giá, nhẹ hơn chốt báo giá", () => {
    const r = rankMaterials([sig("A", "quote_sent"), sig("B", "favorite"), sig("C", "quote_won"), sig("D", "design")]);
    expect(r.map((m) => m.code)).toEqual(["C", "B", "A", "D"]);
    expect(whyMaterial(r[1])).toBe("trong thư mục Yêu thích");
    expect(r[0].liked).toBeUndefined();
  });

  it("chất liệu đã tắt hoặc mất ảnh tham chiếu bị loại", () => {
    expect(rankMaterials([sig("A", "quote_won", { usable: false }), sig("B", "design")]).map((m) => m.code)).toEqual(["B"]);
  });
});

describe("planFromHistory", () => {
  const ranked = rankMaterials(["A", "B", "C", "D", "E", "F"].map((c, i) => sig(c, "design", { at: 100 - i })));

  it("có chất liệu từng ưng: lấy tối đa 4 cái đứng đầu, kèm mẫu Pinterest đã thích (không lặp, tối đa theo giới hạn)", () => {
    const p = planFromHistory(ranked, ["p1", "p2", "p1", "p3", "p4"], 3);
    expect(p.kind).toBe("materials");
    if (p.kind === "materials") {
      expect(p.materials.map((m) => m.code)).toEqual(["A", "B", "C", "D"]);
      expect(p.materials).toHaveLength(HISTORY_MAX_MATERIALS);
      expect(p.pinIds).toEqual(["p1", "p2", "p3"]);
    }
  });

  it("chưa có chất liệu nhưng có mẫu Pinterest: để AI chọn chất liệu theo mẫu", () => {
    expect(planFromHistory([], ["p1"], 3)).toEqual({ kind: "pins", pinIds: ["p1"] });
  });

  it("không có gì thì không lập được", () => {
    expect(planFromHistory([], [], 3)).toEqual({ kind: "none" });
  });
});

describe("needsConfirm (D174): báo lại rồi làm luôn, không hỏi theo số ảnh", () => {
  it("dù tạo bao nhiêu ảnh, dù bot tự suy ra hay tạo tất cả chất liệu, vẫn làm luôn rồi báo lại", () => {
    for (const tasks of [1, FEW_TASKS, FEW_TASKS + 1, 12, 50]) {
      expect(needsConfirm({ tasks, inferred: false }), `lệnh nói rõ, ${tasks} lượt`).toBe(false);
      expect(needsConfirm({ tasks, inferred: true }), `bot tự suy ra, ${tasks} lượt`).toBe(false);
    }
  });

  it("ảnh gửi đã lâu thì vẫn hỏi lại, dù chỉ một ảnh: chắc gì là ảnh họ đang nói tới (D158)", () => {
    expect(needsConfirm({ tasks: 1, inferred: false, oldImage: true })).toBe(true);
    expect(needsConfirm({ tasks: 30, inferred: false, oldImage: true })).toBe(true);
  });

  it("việc bot tự suy ra mà gửi thẳng sang một nhóm khách thì vẫn hỏi (đã gửi thì không rút lại được); họ nói rõ thì làm luôn", () => {
    expect(needsConfirm({ tasks: 1, inferred: true, toGroup: true })).toBe(true);
    expect(needsConfirm({ tasks: 1, inferred: false, toGroup: true })).toBe(false);
    expect(needsConfirm({ tasks: 40, inferred: false, toGroup: true })).toBe(false);
  });
});

describe("việc chờ xác nhận", () => {
  const plan = (createdAt: string): PendingPlan => ({ exec: { kind: "catalog_ai", logoId: "l1" }, summary: "Em sẽ tạo catalog cho logo Gió.", tasks: 3, createdAt });

  it("quá 30 phút thì hết hiệu lực", () => {
    const now = Date.parse("2026-11-27T03:00:00Z");
    expect(pendingAlive(plan(new Date(now - 60_000).toISOString()), now)).toBe(true);
    expect(pendingAlive(plan(new Date(now - PENDING_MAX_AGE_MS - 1).toISOString()), now)).toBe(false);
    expect(pendingAlive(plan("không phải ngày"), now)).toBe(false);
    expect(pendingAlive(null, now)).toBe(false);
  });

  it("câu hỏi xác nhận việc nhiều ảnh ghi rõ việc, số lượt và lượt còn lại", () => {
    const big = { ...plan("x"), tasks: FEW_TASKS + 2 };
    expect(confirmQuestion(big, 12)).toBe('Em sẽ tạo catalog cho logo Gió.\nTốn khoảng 6 lượt tạo ảnh (hôm nay còn 12 lượt). Anh/chị nhắn "ok" để em làm, hoặc nói cần đổi gì ạ.');
    expect(confirmQuestion(big, null)).not.toContain("hôm nay còn"); // quản trị viên không có hạn mức
  });

  it("việc ít ảnh mà vẫn phải hỏi thì không kể số lượt (D163)", () => {
    expect(confirmQuestion(plan("x"), 12)).toBe('Em sẽ tạo catalog cho logo Gió.\nAnh/chị nhắn "ok" để em làm, hoặc nói cần đổi gì ạ.');
  });

  it("làm logo theo ảnh mẫu và gắn logo lên sản phẩm (D147) là việc tạo ảnh: bot không có việc tạo ảnh thì không chạy được khi xác nhận", () => {
    expect(execCapability({ kind: "ref_logo", logoId: "l1", newLogo: null, sampleMessageId: "m1", materialIds: [], colorFrom: "sample", variants: 1, note: "" })).toBe("IMAGES");
    expect(execCapability({ kind: "on_product", parentSessionId: "s1", logoId: "l1", sourceImageIds: ["i1"], useLogo: false, productMessageId: "m2", pinIds: [], generate: null, productName: "", note: "" })).toBe("IMAGES");
    expect(execCapability({ kind: "care_publish", postId: "p1", groupName: "Gió" })).toBe("CARE");
  });

  it("lý do chọn chất liệu", () => {
    const [won, chosen] = rankMaterials([sig("A", "quote_won"), sig("B", "design"), sig("B", "design")]);
    expect(whyMaterial(won)).toBe("đã chốt báo giá");
    expect(whyMaterial(chosen)).toBe("chọn 2 lần");
  });
});

describe("matchGroups (gửi kết quả vào nhóm theo tên người ra lệnh nói)", () => {
  const groups = [{ name: "Cà phê Gió" }, { name: "Gió Biển Resort" }, { name: "Nhóm Lascote" }, { name: "Ai Tư vấn khách sản xuất Xưởng" }];
  it("khớp đúng tên, không phân biệt dấu và hoa thường", () => {
    expect(matchGroups(groups, "ca phe gio")).toEqual([{ name: "Cà phê Gió" }]);
    expect(matchGroups(groups, "  CÀ PHÊ   GIÓ ")).toEqual([{ name: "Cà phê Gió" }]);
  });
  it('bỏ chữ "nhóm" ở đầu, ở cả lời nói lẫn tên nhóm', () => {
    expect(matchGroups(groups, "nhóm Lascote")).toEqual([{ name: "Nhóm Lascote" }]);
    expect(matchGroups(groups, "lascote")).toEqual([{ name: "Nhóm Lascote" }]);
    expect(matchGroups(groups, "nhóm cà phê gió")).toEqual([{ name: "Cà phê Gió" }]);
  });
  it("không trùng đúng tên thì lấy các nhóm có tên chứa cụm đã nói", () => {
    expect(matchGroups(groups, "tư vấn khách")).toEqual([{ name: "Ai Tư vấn khách sản xuất Xưởng" }]);
  });
  it("cụm khớp nhiều nhóm thì trả hết để nơi gọi hỏi lại, không tự chọn", () => {
    expect(matchGroups(groups, "gió")).toHaveLength(2);
  });
  it("không có nhóm nào, tên trống hay quá ngắn thì không khớp", () => {
    expect(matchGroups(groups, "Nike")).toEqual([]);
    expect(matchGroups(groups, "")).toEqual([]);
    expect(matchGroups(groups, "nhóm")).toEqual([]);
    expect(matchGroups(groups, "g")).toEqual([]);
  });

describe("joinStarted: lời nhận việc của một lệnh làm cho nhiều logo (D208)", () => {
  const started = (brand: string) => `Dạ em nhận rồi ạ. Đang tạo catalog cho ${brand}: TẤT CẢ chất liệu đang bật (8 ảnh). ${DONE_TAIL}`;

  it("mọi logo đều bắt đầu: một dòng mở đầu, mỗi logo một dòng, một câu chốt", () => {
    const t = joinStarted([started("Sey Active khiên"), started("Sey.Active chữ ký")], ["Sey Active khiên", "Sey.Active chữ ký"]);
    expect(t).toBe(
      [
        "Dạ em nhận rồi ạ, em làm cho 2 logo:",
        "• Đang tạo catalog cho Sey Active khiên: TẤT CẢ chất liệu đang bật (8 ảnh).",
        "• Đang tạo catalog cho Sey.Active chữ ký: TẤT CẢ chất liệu đang bật (8 ảnh).",
        `Mỗi logo em gửi thành một album riêng kèm tên logo. ${DONE_TAIL}`,
      ].join("\n"),
    );
    // câu chốt chỉ xuất hiện một lần (việc gửi sang nhóm khác thay đúng câu này)
    expect(t.split(DONE_TAIL)).toHaveLength(2);
  });

  it("câu của việc không nêu tên logo thì thêm tên vào đầu dòng", () => {
    const t = joinStarted([`Dạ em nhận rồi ạ. Đang cách điệu trên 1 chất liệu: 4 kiểu. ${DONE_TAIL}`, `Dạ em nhận rồi ạ. Đang cách điệu trên 1 chất liệu: 4 kiểu. ${DONE_TAIL}`], ["Khiên", "Chữ ký"]);
    expect(t).toContain("• Khiên: Đang cách điệu trên 1 chất liệu: 4 kiểu.");
    expect(t).toContain("• Chữ ký: Đang cách điệu trên 1 chất liệu: 4 kiểu.");
  });

  it("một logo không bắt đầu được: nói rõ là logo nào và vì sao, các logo khác vẫn được nhận", () => {
    const t = joinStarted([started("Khiên"), "Logo này không còn trong hệ thống."], ["Khiên", "Chữ ký"]);
    expect(t.split("\n")[0]).toBe("Dạ em nhận 1 trong 2 logo ạ:");
    expect(t).toContain("• Chữ ký: chưa làm được. Logo này không còn trong hệ thống.");
    expect(t).toContain(DONE_TAIL);
  });

  it("không logo nào bắt đầu được: không hứa gửi ảnh", () => {
    const t = joinStarted(["Hết hạn mức hôm nay.", "Hết hạn mức hôm nay."], ["Khiên", "Chữ ký"]);
    expect(t.split("\n")[0]).toBe("Em chưa bắt đầu được việc nào ạ:");
    expect(t).not.toContain(DONE_TAIL);
    expect(t).toContain("• Khiên: chưa làm được. Hết hạn mức hôm nay.");
  });

  it("việc nhiều logo cũng là việc tạo ảnh (kiểm vai trò của bot như các việc tạo ảnh khác)", () => {
    expect(execCapability({ kind: "many", items: [{ kind: "catalog_all", logoId: "l1" }, { kind: "catalog_all", logoId: "l2" }], labels: ["A", "B"] })).toBe("IMAGES");
  });
});
});
