import { describe, expect, it } from "vitest";
import { MAX_GROUPS_PER_TASK, groupsOf, groupsOfAll } from "@/lib/prompts/groups";
import { planImages, planTasks, type PlanSource } from "./plan";
import { splitIntoImages } from "./split";

type M = PlanSource & { id: string };
const E = (id: string, variantCount = 1): M => ({ id, technique: "khac-laser", printTech: "Khắc laser", variantCount });
const C = (id: string, variantCount = 1): M => ({ id, technique: "cat-laser", printTech: "Cắt laser", variantCount });

const ids = (cells: { material: M; variant?: string }[]) => cells.map((c) => `${c.material.id}${c.variant ?? ""}`);
const GRID = { cols: 2, rows: 4 }; // 8 ô

/** Mọi ảnh phải giữ hai điều kiện: không quá MAX_GROUPS_PER_TASK nhóm ở từng lần gửi AI, và biến thể không bị tách rời. */
function check(images: ReturnType<typeof planImages<M>>) {
  for (const img of images) {
    let from = 0;
    for (const n of img.tiles) {
      const task = img.cells.slice(from, from + n);
      expect(groupsOfAll(task.map((c) => c.material)).length).toBeLessThanOrEqual(MAX_GROUPS_PER_TASK);
      from += n;
      // biến thể của một chất liệu nằm trọn trong một lần gửi, liền nhau, đúng a, b, c...
      const byMaterial = new Map<string, string[]>();
      for (const c of task) byMaterial.set(c.material.id, [...(byMaterial.get(c.material.id) ?? []), c.variant ?? ""]);
      for (const letters of byMaterial.values()) {
        if (letters[0] === "") expect(letters).toEqual([""]);
        else expect(letters).toEqual(["a", "b", "c", "d"].slice(0, letters.length));
      }
    }
    expect(from).toBe(img.cells.length);
  }
}

describe("groupsOf", () => {
  it("chất liệu thường chỉ một nhóm kỹ thuật, có biến thể thêm nhóm VARIANT", () => {
    expect(groupsOf(E("x"))).toEqual(["ENGRAVE"]);
    expect(groupsOf(C("x"))).toEqual(["CUT"]);
    expect(groupsOf(C("x", 4))).toEqual(["CUT", "VARIANT"]);
    expect(groupsOf(E("x", 2))).toEqual(["ENGRAVE", "VARIANT"]);
  });
});

describe("planImages (ảnh thường)", () => {
  it("không có biến thể: đúng bằng cắt đều từng đoạn như splitIntoImages, hai kiểu hàng trộn lẫn vẫn một ảnh", () => {
    const mats = Array.from({ length: 19 }, (_, i) => (i % 3 === 0 ? C(`m${i}`) : E(`m${i}`)));
    const planned = planImages(mats, { ...GRID, quality: false });
    const legacy = splitIntoImages(mats, GRID.cols, GRID.rows);
    expect(planned.map((p) => ids(p.cells))).toEqual(legacy.map((part) => part.map((m) => m.id)));
    expect(planned.every((p) => p.tiles.length === 1 && p.tiles[0] === p.cells.length)).toBe(true);
    check(planned);
  });

  it("chất liệu có biến thể chiếm nhiều ô liền nhau, mang chữ a b c d", () => {
    const planned = planImages([C("g", 4)], { ...GRID, quality: false });
    expect(planned).toHaveLength(1);
    expect(ids(planned[0].cells)).toEqual(["ga", "gb", "gc", "gd"]);
    const two = planImages([E("h", 2)], { ...GRID, quality: false });
    expect(ids(two[0].cells)).toEqual(["ha", "hb"]);
  });

  it("một ảnh chỉ có hai nhóm: hàng cắt có biến thể không đi chung ảnh với hàng khắc", () => {
    const planned = planImages([E("e1"), E("e2"), C("c1", 4), C("c2")], { ...GRID, quality: false });
    check(planned);
    // c1 (CUT + VARIANT) cộng hàng khắc sẽ thành 3 nhóm nên c1 ở ảnh riêng; c2 (CUT thường) chung ảnh với hai ô khắc (ENGRAVE + CUT)
    expect(planned.map((p) => ids(p.cells))).toEqual([["e1", "e2", "c2"], ["c1a", "c1b", "c1c", "c1d"]]);
  });

  it("hàng cắt có biến thể đi chung ảnh với hàng cắt thường", () => {
    const planned = planImages([C("c1", 4), C("c2"), C("c3")], { ...GRID, quality: false });
    expect(planned.map((p) => ids(p.cells))).toEqual([["c1a", "c1b", "c1c", "c1d", "c2", "c3"]]);
  });

  it("hai chất liệu 4 biến thể lấp đầy một ảnh 8 ô, chất liệu thứ ba sang ảnh sau", () => {
    const planned = planImages([C("a", 4), C("b", 4), C("c", 4)], { ...GRID, quality: false });
    expect(planned.map((p) => p.cells.length)).toEqual([8, 4]);
    check(planned);
  });

  it("ô lẻ còn trống được lấp bằng chất liệu phía sau nếu vừa nhóm, giữ thứ tự cho phần còn lại", () => {
    // V4 (khắc), rồi V4 (cắt): 3 nhóm nếu chung ảnh -> tách; các ô đơn khắc đi theo ảnh của V4 khắc
    const mats = [E("v1", 4), C("v2", 4), E("s1"), E("s2"), E("s3"), E("s4"), E("s5")];
    const planned = planImages(mats, { ...GRID, quality: false });
    check(planned);
    expect(ids(planned[0].cells)).toEqual(["v1a", "v1b", "v1c", "v1d", "s1", "s2", "s3", "s4"]);
    // v2 (CUT + VARIANT) không chung được với s5 (ENGRAVE): ba nhóm
    expect(ids(planned[1].cells)).toEqual(["v2a", "v2b", "v2c", "v2d"]);
    expect(ids(planned[2].cells)).toEqual(["s5"]);
  });

  it("sức chứa nhỏ hơn số biến thể thì bớt biến thể cho vừa, một ô duy nhất thì không đánh chữ", () => {
    const small = planImages([C("g", 4)], { cols: 1, rows: 2, quality: false });
    expect(ids(small[0].cells)).toEqual(["ga", "gb"]);
    const one = planImages([C("g", 4)], { cols: 1, rows: 1, quality: false });
    expect(ids(one[0].cells)).toEqual(["g"]);
  });

  it("danh sách rỗng không có ảnh nào", () => {
    expect(planImages([], { ...GRID, quality: false })).toEqual([]);
  });

  it("mọi tổ hợp ngẫu nhiên đều giữ giới hạn nhóm, biến thể liền nhau và không mất chất liệu nào", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let round = 0; round < 200; round++) {
      const n = 1 + Math.floor(rnd() * 25);
      const mats = Array.from({ length: n }, (_, i) => (rnd() < 0.5 ? E : C)(`m${i}`, 1 + Math.floor(rnd() * 4)));
      for (const quality of [false, true]) {
        const planned = planImages(mats, { cols: 2, rows: 4, quality });
        check(planned);
        const seen = new Set(planned.flatMap((p) => p.cells.map((c) => c.material.id)));
        expect(seen.size).toBe(n);
        expect(planned.every((p) => p.cells.length <= 8)).toBe(true);
      }
    }
  });
});

describe("planImages (chất lượng cao, mảnh 2 x 2)", () => {
  const Q = { ...GRID, quality: true };

  it("không biến thể: 8 chất liệu là một ảnh hai mảnh 4 + 4, như trước", () => {
    const planned = planImages(Array.from({ length: 8 }, (_, i) => E(`m${i}`)), Q);
    expect(planned).toHaveLength(1);
    expect(planned[0].tiles).toEqual([4, 4]);
  });

  it("biến thể không bị cắt đôi giữa hai mảnh: chất liệu 3 biến thể + ô đơn tự xếp lại cho vừa 4 ô", () => {
    const planned = planImages([E("s1"), C("v", 3), E("s2"), E("s3")], Q);
    check(planned);
    // v (CUT + VARIANT, 3 ô) không đi cùng mảnh với ô khắc vì sẽ thành 3 nhóm
    const tileOf = (img: (typeof planned)[number], id: string) => {
      let from = 0;
      for (const [k, n] of img.tiles.entries()) {
        if (img.cells.slice(from, from + n).some((c) => c.material.id === id)) return k;
        from += n;
      }
      return -1;
    };
    for (const img of planned) {
      const spans = img.cells.flatMap((c, i) => (c.material.id === "v" ? [i] : []));
      if (spans.length > 0) expect(spans).toEqual(Array.from({ length: spans.length }, (_, k) => spans[0] + k));
      expect(tileOf(img, "v")).toBeGreaterThanOrEqual(img.cells.some((c) => c.material.id === "v") ? 0 : -1);
    }
  });

  it("mảnh có số ô lẻ luôn là mảnh cuối của ảnh: không để lại ô trống giữa các hàng", () => {
    const mats = [C("v1", 3), E("s1"), E("s2"), E("s3"), E("s4"), C("v2", 3), C("v3", 4)];
    const planned = planImages(mats, Q);
    check(planned);
    for (const img of planned) {
      for (const n of img.tiles.slice(0, -1)) expect(n % 2).toBe(0);
    }
  });

  it("số tác vụ AI bằng số mảnh", () => {
    const planned = planImages([C("a", 4), C("b", 4), C("c", 4)], Q);
    expect(planTasks(planned)).toBe(3);
  });
});
