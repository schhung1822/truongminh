import { describe, expect, it } from "vitest";
import {
  fixSizes,
  allotIdeas,
  asksForInside,
  asksForStylize,
  buildStylizeMessages,
  defaultStyles,
  designMode,
  fillStyles,
  MAX_STYLES,
  MAX_TAKEN_IN_PROMPT,
  mergeIdeas,
  plateWish,
  pointsAtStyleImage,
  readStylize,
  sampleNumbers,
  splitStyles,
  styleCount,
  STYLIZE_MARKER,
  stylizeDoneText,
  stylizeLayout,
  takenOf,
  validateStylizeRequest,
  wayFlags,
  wayNamed,
  wayOf,
  wayOfFlags,
} from "./stylize";
import { batchDirections, DIRECTIONS, SHORTLIST_SIZE, shortlistDirections, surfaceAdvice, surfaceTraits } from "./stylize-directions";

describe("styleCount", () => {
  it("mặc định 4 mẫu, luôn trong khoảng 2 đến 20", () => {
    expect(styleCount(undefined)).toBe(4);
    expect(styleCount(null)).toBe(4);
    expect(styleCount(Number.NaN)).toBe(4);
    expect(styleCount(3)).toBe(3);
    expect(styleCount(1)).toBe(2);
    expect(styleCount(10)).toBe(10);
    expect(styleCount(20)).toBe(20);
    expect(styleCount(40)).toBe(20);
  });
});

describe("splitStyles", () => {
  it("chia thành các ảnh tối đa 4 ô, chia đều, tổng đúng bằng số mẫu xin", () => {
    expect(splitStyles(4)).toEqual([4]);
    expect(splitStyles(5)).toEqual([3, 2]);
    expect(splitStyles(10)).toEqual([4, 3, 3]);
    expect(splitStyles(12)).toEqual([4, 4, 4]);
    expect(splitStyles(20)).toEqual([4, 4, 4, 4, 4]);
    for (let n = 2; n <= 12; n++) {
      const parts = splitStyles(n);
      expect(parts.reduce((a, b) => a + b), String(n)).toBe(n);
      expect(Math.min(...parts), String(n)).toBeGreaterThanOrEqual(2);
      expect(Math.max(...parts), String(n)).toBeLessThanOrEqual(4);
    }
  });
});

describe("validateStylizeRequest", () => {
  it("cần ít nhất một chất liệu, tối đa 10, số mẫu 2 đến 20", () => {
    expect(validateStylizeRequest({ materialCount: 0, count: 4 })).toContain("ít nhất một chất liệu");
    expect(validateStylizeRequest({ materialCount: 11, count: 4 })).toContain("tối đa 10");
    expect(validateStylizeRequest({ materialCount: 2, count: 21 })).toContain("từ 2 đến 20");
    expect(validateStylizeRequest({ materialCount: 2, count: 2.5 })).toContain("từ 2 đến 20");
    expect(validateStylizeRequest({ materialCount: 10, count: 12 })).toBeNull();
  });
});

describe("asksForStylize", () => {
  it("nhận ra lời xin cách điệu, kể cả gõ không dấu", () => {
    for (const t of ["cách điệu", "Cach dieu giup anh", "biến tấu vài kiểu", "làm kiểu khắc khác", "kiểu cắt khác đi", "cách điệu cho tôi vài ý tưởng sản phẩm phù hợp"]) {
      expect(asksForStylize(t), t).toBe(true);
    }
  });
  it("tên sản phẩm và câu thường thì không", () => {
    for (const t of ["móc khóa", "ví cầm tay", "gợi ý vài sản phẩm phù hợp", "sang trọng", "", null, undefined]) {
      expect(asksForStylize(t), String(t)).toBe(false);
    }
  });
});

describe("asksForInside: chỉ đổi phần cắt xẻ bên trong, giữ nguyên hình logo (D219)", () => {
  it.each([
    "không thay đổi hình thức logo con gà, chỉ thay đổi cắt sẻ bên trong",
    "ko thay doi hinh logo, chi thay doi cat xe ben trong",
    "giữ nguyên dáng gà thay đổi bên trong",
    "đổi chi tiết bên trong thôi",
    "bên trong thì sáng tạo thoải mái, đường viền giữ nguyên",
    "đừng đổi dáng, làm lại phần nét phía trong giúp anh",
    "các kiểu xẻ rãnh bên trong thân con gà",
    "giữ nguyên bên ngoài, đổi bên trong",
  ])("có: %s", (s) => expect(asksForInside(s)).toBe(true));

  it.each([
    "giữ nguyên bên trong, chỉ đổi khung",
    "không thay đổi bên trong",
    "logo nằm bên trong khung tròn",
    "đổi cho logo nằm bên trong một tấm khiên",
    // xin cả ngoài lẫn trong là tự do (D222)
    "chỉ giữ hình logo rồi thêm chi tiết bên ngoài hoặc bên trong",
    "sáng tạo cả bên trong lẫn bên ngoài logo",
    "cách điệu 20 ý tưởng",
    "trong hôm nay gửi giúp anh",
    "",
    null,
  ])("không: %s", (s) => expect(asksForInside(s)).toBe(false));
});

describe("pointsAtStyleImage: đang chỉ vào ảnh mẫu (D219)", () => {
  it.each(["ý tôi là thế này", "theo phong cách ảnh mẫu này", "làm giống 2 hình trên", "như vầy nè anh, kiểu này", "cách điệu theo mẫu này nhé", "giống như hình gửi kèm này"])("có: %s", (s) => expect(pointsAtStyleImage(s)).toBe(true));
  it.each(["cách điệu 20 ý tưởng", "số 5 cách điệu 8 mẫu", "thêm 20 ý tưởng từ mẫu 1 và 8", "theo gu của khách", null])("không: %s", (s) => expect(pointsAtStyleImage(s)).toBe(false));
});

it("wayOf: đọc tham số cach của trợ lý, chữ lạ hoặc bỏ trống thì coi như chưa nói (D219, D222)", () => {
  expect(["ben_trong", "đổi bên trong", "tam_nen", "tấm quanh logo", "tu_do", "tự do", "đẹp", "", null].map(wayOf)).toEqual(["inside", "inside", "plate", "plate", "free", "free", null, null, null]);
});

it("wayOfFlags, wayFlags: lượt không có cờ nào là tự do, đi về khớp nhau (D222)", () => {
  expect([undefined, {}, { inside: true }, { plate: true }].map((x) => wayOfFlags(x))).toEqual(["free", "free", "inside", "plate"]);
  for (const w of ["free", "inside", "plate"] as const) expect(wayOfFlags(wayFlags(w))).toBe(w);
  expect(wayFlags("free")).toEqual({});
});

describe("plateWish: họ xin hay chê tấm, khung quanh logo (D222)", () => {
  it.each(["đặt logo trên tấm nền", "làm kiểu có khung tròn", "logo nằm trong hình tròn", "cách điệu dạng nhãn quần jean", "dat trong khung cho anh", "kiểu huy hiệu nhé", "toàn bộ đặt trên tấm nền", "mẫu nào cũng phải có khung", "đặt lên nhãn chữ nhật, không cần hình tròn"])("xin: %s", (s) => expect(plateWish(s)).toBe(true));
  it.each(["đừng đặt vào khuôn nữa, sáng tạo hơn đi", "không cần tấm nền", "bỏ khung đi", "ko cho vào khung nữa", "mấy mẫu này toàn cho logo vào khuôn, công nghiệp quá. Làm lại 12 mẫu sáng tạo hơn đi", "nó chỉ cách điệu theo 1 kiểu là cho logo vào trong 1 cái khuôn hình dạng nào đó. hơi công nghiệp", "sao mẫu nào cũng có khung thế", "cho vào khuôn hoài vậy"])("chê: %s", (s) => expect(plateWish(s)).toBe(false));
  it.each(["cách điệu 20 ý tưởng", "số 31 cách điệu 12 mẫu", "khung giờ nào xong", "nhãn hiệu Gió", null, ""])("không nhắc: %s", (s) => expect(plateWish(s)).toBeNull());
  it("chê ở một vế mà xin ở vế khác thì là xin", () => expect(plateWish("đừng để hình tròn, cho lên nhãn chữ nhật")).toBe(true));
});

describe("wayNamed: chốt cách làm từ điều AI trợ lý ghi và lời họ (D222)", () => {
  const said = (cach: string | undefined, ...words: string[]) => wayNamed(cach, words, false);
  it("không ai nói gì thì null: nơi gọi làm tự do", () => expect(said(undefined, "số 14 cách điệu 20 ý tưởng đi")).toBeNull());
  it("AI tự điền tam_nen mà họ không nhắc tới tấm thì không tin; họ có nhắc, hay có ảnh mẫu, thì tin", () => {
    expect(said("tam_nen", "số 14 cách điệu 20 ý tưởng đi")).toBeNull();
    expect(said("tam_nen", "số 14 cách điệu, cho lên một tấm đi")).toBe("plate");
    expect(said("tam_nen", "đừng cho vào khuôn nữa")).toBe("free");
    expect(wayNamed("tam_nen", ["ý tôi là thế này"], true)).toBe("plate");
  });
  it("chỉ dặn giữ logo gốc thì vẫn là kiểu mặc định, dù AI trợ lý ghi là chỉ đổi bên trong (D223)", () => {
    for (const t of ["số 50 cách điệu lại, giữ 90% logo gốc", "biến tấu hơi quá rồi, giữ nguyên logo gốc giúp anh", "giữ nguyên logo, thêm vài chi tiết bên ngoài", "đừng vẽ khác logo gốc", "giu nguyen logo goc di em"]) expect(said("ben_trong", t), t).toBe("free");
    for (const t of ["giữ nguyên logo, chỉ đổi cắt xẻ bên trong", "giữ nguyên con gà, ruột cho đặc lại", "giu nguyen logo, chi doi cat xe", "tiếp tục đi"]) expect(said("ben_trong", t), t).toBe("inside");
    expect(wayNamed("ben_trong", ["giữ nguyên logo, làm như ảnh này"], true)).toBe("inside");
  });

  it("họ than khuôn, hay xin thêm cả ngoài lẫn trong, thì là tự do dù AI có ghi hay không", () => {
    const tired = "mấy mẫu này toàn cho logo vào khuôn, công nghiệp quá, làm lại 12 mẫu";
    expect([said("tu_do", tired), said(undefined, tired), said("tam_nen", tired)]).toEqual(["free", "free", "free"]);
    expect(said("tu_do", "chỉ có hình logo thêm chi tiết bên ngoài hoặc bên trong")).toBe("free");
  });
  it("AI quên ghi thì đọc lời họ", () => {
    expect(said(undefined, "giữ nguyên logo, chỉ đổi cắt xẻ bên trong")).toBe("inside");
    expect(said(undefined, "đặt logo trên tấm nhãn")).toBe("plate");
  });
});

describe("designMode", () => {
  it("không nêu gì thì cách điệu", () => {
    expect(designMode({})).toBe("stylize");
    expect(designMode({ product: "  ", note: "tối giản" })).toBe("stylize");
  });
  it("có tên một sản phẩm cụ thể thì đặt lên sản phẩm, kể cả khi cờ ý tưởng bật nhầm", () => {
    expect(designMode({ product: "móc khóa" })).toBe("product");
    expect(designMode({ product: "ví cầm tay", wantsIdeas: true })).toBe("product");
  });
  it("xin ý tưởng sản phẩm mà không nói cách điệu thì là ý tưởng sản phẩm", () => {
    expect(designMode({ wantsIdeas: true })).toBe("ideas");
    expect(designMode({ product: "gợi ý vài sản phẩm phù hợp" })).toBe("ideas");
  });
  it("có chữ cách điệu ở sản phẩm hoặc ghi chú thì luôn cách điệu, dù cờ ý tưởng bật", () => {
    // đúng câu người dùng đã nhắn: "Ảnh 4 số 4 cách điệu cho tôi vài ý tưởng sản phẩm phù hợp"
    expect(designMode({ product: "cách điệu cho tôi vài ý tưởng sản phẩm phù hợp" })).toBe("stylize");
    expect(designMode({ wantsIdeas: true, note: "cách điệu" })).toBe("stylize");
    expect(designMode({ product: "vài ý tưởng sản phẩm phù hợp", note: "cách điệu, sáng tạo" })).toBe("stylize");
  });
  it("kèm mẫu Pinterest thì là ảnh sản phẩm: chưa biết sản phẩm gì thì hỏi lại", () => {
    expect(designMode({ hasPins: true })).toBe("ask");
    expect(designMode({ hasPins: true, product: "móc khóa" })).toBe("product");
    expect(designMode({ hasPins: true, wantsIdeas: true })).toBe("ideas");
  });
});

describe("stylizeLayout", () => {
  const panel = (l: { cols: number; rows: number; aspectRatio: string }) => {
    const [w, h] = l.aspectRatio.split(":").map(Number);
    return w / l.cols / (h / l.rows);
  };
  it("logo gần vuông, 4 kiểu: lưới 2 x 2 trong ảnh vuông", () => {
    expect(stylizeLayout(4, 1000, 1000)).toEqual({ cols: 2, rows: 2, aspectRatio: "1:1" });
  });
  it("logo chữ ngang dài, 4 kiểu: các ô dẹt, rộng hơn hẳn cao", () => {
    const l = stylizeLayout(4, 2000, 500);
    expect(l.cols * l.rows).toBe(4);
    expect(panel(l)).toBeGreaterThan(1.7);
  });
  it("logo cao, 4 kiểu: các ô đứng", () => {
    const l = stylizeLayout(4, 500, 1000);
    expect(l.cols * l.rows).toBe(4);
    expect(panel(l)).toBeLessThan(1);
  });
  it("2 và 3 kiểu: đúng ngần ấy ô, không có ô thừa", () => {
    for (const [w, h] of [
      [1000, 1000],
      [2000, 500],
      [500, 1000],
    ]) {
      expect(stylizeLayout(2, w, h).cols * stylizeLayout(2, w, h).rows).toBe(2);
      expect(stylizeLayout(3, w, h).cols * stylizeLayout(3, w, h).rows).toBe(3);
    }
  });
  it("logo thiếu kích thước thì coi như vuông; số kiểu lạ thì gò về 1 đến 4", () => {
    expect(stylizeLayout(4, 0, 0)).toEqual({ cols: 2, rows: 2, aspectRatio: "1:1" });
    expect(stylizeLayout(9, 800, 800).cols * stylizeLayout(9, 800, 800).rows).toBe(4);
    expect(stylizeLayout(0, 800, 800)).toMatchObject({ cols: 1, rows: 1 });
  });
});

const PLAIN = { busy: false, rough: false, shiny: false };

describe("thư viện hướng thiết kế (D159)", () => {
  it("mã không trùng, đủ cả hàng khắc lẫn hàng cắt, lời dặn vẽ vừa giới hạn", () => {
    expect(new Set(DIRECTIONS.map((d) => d.id)).size).toBe(DIRECTIONS.length);
    expect(new Set(DIRECTIONS.map((d) => d.name)).size).toBe(DIRECTIONS.length);
    for (const d of DIRECTIONS) {
      expect(d.prompt.length, d.id).toBeLessThanOrEqual(700);
      expect(d.how.length, d.id).toBeGreaterThan(30);
    }
  });
  it("hướng cho hàng cắt không đòi khắc hay màu lớp dưới", () => {
    for (const d of DIRECTIONS.filter((x) => x.kind === "CUT")) {
      expect(d.prompt, d.id).not.toMatch(/engrav|BACK material/i);
      expect(`${d.how} ${d.desc}`, d.id).not.toMatch(/khắc/i);
    }
  });
  it("chỉ đưa hướng đúng công nghệ, và luôn đủ cho 4 kiểu kể cả trên bề mặt kén nét", () => {
    for (const kind of ["ENGRAVE", "CUT"] as const) {
      for (const traits of [PLAIN, { busy: true, rough: false, shiny: false }, { busy: false, rough: true, shiny: true }]) {
        const list = shortlistDirections(kind, traits, "seed");
        expect(list.every((d) => d.kind === kind)).toBe(true);
        expect(list.length).toBeGreaterThanOrEqual(6);
        expect(list.length).toBeLessThanOrEqual(SHORTLIST_SIZE);
      }
    }
  });
  it("bề mặt sần hoặc họa tiết rối thì không đưa hướng nét mảnh", () => {
    for (const traits of [{ busy: true, rough: false, shiny: false }, { busy: false, rough: true, shiny: false }]) {
      for (const seed of ["a", "b", "c", "d"]) expect(shortlistDirections("ENGRAVE", traits, seed).some((d) => d.fine)).toBe(false);
    }
  });
  it("bề mặt bóng thì các hướng bắt sáng đứng đầu", () => {
    const list = shortlistDirections("ENGRAVE", { busy: false, rough: false, shiny: true }, "x");
    expect(list.slice(0, 3).every((d) => d.shine)).toBe(true);
  });
  it("cùng mã ảnh ra cùng danh sách, ảnh khác nhau ra tổ hợp khác nhau", () => {
    const ids = (seed: string) => shortlistDirections("ENGRAVE", PLAIN, seed).map((d) => d.id);
    expect(ids("anh-1")).toEqual(ids("anh-1"));
    const sets = new Set(["anh-1", "anh-2", "anh-3", "anh-4", "anh-5"].map((s) => ids(s).slice(0, 4).sort().join()));
    expect(sets.size).toBeGreaterThan(2);
  });
  it("đọc đặc tính bề mặt từ mã danh mục; mã lạ hoặc trống thì coi như trơn mờ", () => {
    expect(surfaceTraits({ surfacePattern: "caro", surfaceFinish: "mo" })).toEqual({ busy: true, rough: false, shiny: false });
    expect(surfaceTraits({ surfacePattern: "tron", surfaceFinish: "guong" })).toEqual({ busy: false, rough: false, shiny: true });
    expect(surfaceTraits({ surfacePattern: null, surfaceFinish: "nhu-lap-lanh" })).toEqual({ busy: false, rough: true, shiny: false });
    expect(surfaceTraits({})).toEqual(PLAIN);
    expect(surfaceAdvice(PLAIN)).toContain("trơn mờ");
    expect(surfaceAdvice({ busy: true, rough: false, shiny: true })).toMatch(/họa tiết mạnh[\s\S]*bắt sáng/);
  });
});

describe("batchDirections: nhiều ảnh cho một chất liệu (D160)", () => {
  const SURFACES = [PLAIN, { busy: true, rough: false, shiny: false }, { busy: false, rough: true, shiny: false }, { busy: false, rough: false, shiny: true }, { busy: true, rough: true, shiny: true }];
  it("mọi số mẫu, mọi chất liệu: ảnh nào cũng đủ hướng và không hướng nào nằm ở hai ảnh", () => {
    for (const kind of ["ENGRAVE", "CUT"] as const) {
      for (const traits of SURFACES) {
        for (let total = 5; total <= MAX_STYLES; total++) {
          const sizes = splitStyles(total);
          const parts = sizes.map((_, i) => batchDirections(kind, traits, "seed", sizes, i));
          parts.forEach((p, i) => {
            expect(p.length, `${kind} ${total} ảnh ${i}`).toBeGreaterThanOrEqual(sizes[i]);
            expect(p.length).toBeLessThanOrEqual(SHORTLIST_SIZE);
            expect(p.every((d) => d.kind === kind)).toBe(true);
          });
          const ids = parts.flat().map((d) => d.id);
          expect(new Set(ids).size, `${kind} ${total}`).toBe(ids.length);
        }
      }
    }
  });
  it("12 mẫu dựng sẵn của ba ảnh là 12 thiết kế khác nhau", () => {
    const sizes = splitStyles(12);
    const all = sizes.flatMap((n, i) => defaultStyles(batchDirections("CUT", { busy: true, rough: true, shiny: false }, "s", sizes, i), n));
    expect(all).toHaveLength(12);
    expect(new Set(all.map((s) => s.name)).size).toBe(12);
  });
  it("20 mẫu mà thư viện không đủ hướng thì bù bằng bản biến tấu, vẫn 20 thiết kế khác nhau (D217)", () => {
    const sizes = splitStyles(20);
    for (const kind of ["ENGRAVE", "CUT"] as const) {
      const all = sizes.flatMap((n, i) => defaultStyles(batchDirections(kind, { busy: true, rough: true, shiny: false }, "s", sizes, i), n));
      expect(all).toHaveLength(20);
      expect(new Set(all.map((s) => s.name)).size).toBe(20);
      expect(new Set(all.map((s) => s.prompt)).size).toBe(20);
      expect(all.some((s) => s.name.includes("biến tấu"))).toBe(true);
    }
  });
  it("bề mặt bóng: hướng bắt sáng được chia cho nhiều ảnh, không dồn vào ảnh đầu", () => {
    const shiny = { busy: false, rough: false, shiny: true };
    const sizes = splitStyles(12);
    expect(sizes.filter((_, i) => batchDirections("ENGRAVE", shiny, "x", sizes, i).some((d) => d.shine))).toHaveLength(3);
  });
});

describe("mẫu dựng sẵn", () => {
  const directions = shortlistDirections("ENGRAVE", PLAIN, "seed");
  it("lấy thẳng các hướng đầu danh sách", () => {
    const out = defaultStyles(directions, 4);
    expect(out.map((s) => s.direction)).toEqual(directions.slice(0, 4).map((d) => d.id));
    expect(out[0]).toMatchObject({ name: directions[0].name, prompt: directions[0].prompt });
  });
  it("AI đưa thiếu thì bù bằng hướng chưa dùng, không lặp hướng AI đã chọn", () => {
    const ai = [{ name: "Kiểu riêng", desc: "a", prompt: "a", direction: directions[0].id }];
    const out = fillStyles(ai, directions, 4);
    expect(out).toHaveLength(4);
    expect(out[0]).toEqual(ai[0]);
    expect(new Set(out.map((s) => s.direction)).size).toBe(4);
  });
  it("AI đưa đủ hoặc thừa thì cắt đúng số cần", () => {
    const ai = Array.from({ length: 5 }, (_, i) => ({ name: `Kiểu ${i}`, desc: "d", prompt: "p" }));
    expect(fillStyles(ai, directions, 3).map((s) => s.name)).toEqual(["Kiểu 0", "Kiểu 1", "Kiểu 2"]);
  });
});

describe("buildStylizeMessages: giữ logo, mỗi mẫu thêm một ý theo một lối, là mặc định (D222, D223)", () => {
  const base = { workshopName: "Xưởng A", badge: false, count: 10, advice: surfaceAdvice(PLAIN), material: { code: "ZY-12", name: "Decal bạc gương", groupName: "Decal", printTech: "Khắc laser", frontColor: "bạc gương", backColor: "đen" } };
  it("giao từng ý một lối, phần lớn không có khuôn; không đưa thư viện dựng sẵn", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", seed: "lo-1" });
    expect(system).toContain(STYLIZE_MARKER);
    expect(system).toContain("TỰ NGHĨ RA đúng 10 Ý TƯỞNG");
    const jobs = [...system.matchAll(/^\d+\. ([A-Z_]+): /gm)].map((x) => x[1]);
    expect(jobs).toHaveLength(10);
    expect(jobs.filter((j) => j === "TAM_THEO")).toHaveLength(1);
    expect(system).toContain("KHÔNG đạt: logo bị vẽ lại; logo nằm giữa một tấm hình học");
    // lần đầu cho biến hóa tự do, AI vẽ hẳn một con vật khác: chủ dự án đòi giữ ít nhất 90% logo gốc
    expect(system).toContain("LOGO GỐC GIỮ NGUYÊN ÍT NHẤT 90%");
    expect(system).toContain("NEVER describe the logo itself and never name its subject");
    expect(system).toContain('"loi"');
    expect(system).toContain("Nét khắc rộng ít nhất 0,8 mm");
    for (const d of DIRECTIONS) expect(system, d.id).not.toContain(d.name);
    expect(user).toContain("Hãy nghĩ ra đúng 10 ý tưởng cách điệu.");
  });
  it("xin ít mẫu thì chỉ nói các lối được giao, không nhắc tới khuôn; hỏi tiếp thì lối đi tiếp", () => {
    const { system } = buildStylizeMessages({ ...base, kind: "ENGRAVE", count: 4, seed: "lo-1" });
    expect(system).not.toContain("TAM_THEO");
    const next = buildStylizeMessages({ ...base, kind: "ENGRAVE", count: 2, seed: "lo-1", offset: 9 }).system;
    expect(next).toContain("1. TAM_THEO: ");
    expect(next).toContain("2. DOI_TRONG: ");
  });
  it("cho AI biết logo vẽ gì khi đã xem riêng", () => {
    expect(buildStylizeMessages({ ...base, kind: "CUT", subject: "con cừu đang bước (sừng cuộn)" }).user).toContain("con cừu đang bước (sừng cuộn)");
  });
  it("có mẫu gốc hay ảnh mẫu thì không giao lối cứng; mẫu gốc nằm trong khuôn thì có ý bước ra khỏi khuôn", () => {
    const { system } = buildStylizeMessages({ ...base, kind: "ENGRAVE", samples: [{ number: 1, name: "Khiên núi" }, { number: 8, name: "Cờ hiệu" }] });
    expect(system).not.toContain("GIAO VIỆC");
    expect(system).toContain("CÁC LỐI để tham khảo");
    expect(system).toContain("PHÁT TRIỂN TỪ MẪU KHÁCH ĐÃ CHỌN (mẫu 1 và 8)");
    expect(system).toContain("chia đều cho từng mẫu gốc");
    expect(system).toContain("bước hẳn ra khỏi khuôn");
    expect(system).toContain("Mẫu gốc có vẽ lại hay làm biến dạng logo thì KHÔNG theo chỗ đó");
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", refs: 1 }).system).not.toContain("GIAO VIỆC");
  });
});

describe("buildStylizeMessages: đặt logo trên tấm khi khách xin (D218, D222)", () => {
  const base = { plate: true, workshopName: "Xưởng A", badge: false, count: 4, advice: surfaceAdvice(PLAIN), material: { code: "ZY-12", name: "Decal bạc gương", groupName: "Decal", printTech: "Khắc laser", frontColor: "bạc gương", backColor: "đen" } };
  it("giao AI tự nghĩ từ chính logo: không đưa danh sách kiểu, không nêu ví dụ dáng, vẫn giữ logo và số đo sản xuất", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE" });
    expect(system).toContain(STYLIZE_MARKER);
    expect(system).toContain("TỰ NGHĨ RA đúng 4 Ý TƯỞNG");
    expect(system).toContain("Không có danh sách kiểu nào để chọn");
    // tên và mã của thư viện dựng sẵn không được lọt vào lời dặn: nêu ra là AI chép
    for (const d of DIRECTIONS) {
      expect(system, d.id).not.toContain(`${d.id}:`);
      expect(system, d.id).not.toContain(d.name);
    }
    expect(system).toContain("GIỮ NGUYÊN HÌNH GỐC CỦA LOGO");
    expect(system).toContain("Nét khắc rộng ít nhất 0,8 mm");
    expect(system).toContain("HỢP CHẤT LIỆU: Bề mặt trơn mờ");
    expect(system).toContain('"huong"');
    expect(user).not.toContain("ĐÃ LÀM CHO LOGO NÀY RỒI");
    expect(system).not.toContain("PHÁT TRIỂN TỪ MẪU");
  });
  it("ngành hàng mặc định là thời trang may mặc, chỉ đổi khi ghi chú nói ngành khác (D160)", () => {
    // tên thương hiệu nghe như ngành khác cũng không tự đổi ngành
    const { system } = buildStylizeMessages({ ...base, kind: "ENGRAVE", brandName: "Cà phê Gió" });
    expect(system).toContain("MẶC ĐỊNH là THỜI TRANG MAY MẶC");
    expect(system).toContain("Chỉ đổi sang ngành khác khi ghi chú của nhân viên nói rõ ngành đó");
    expect(system).toContain("đừng tự suy ra ngành khác từ tên thương hiệu");
  });
  it("được thêm hình phụ quanh logo nhưng không thêm chữ hay logo khác", () => {
    const { system } = buildStylizeMessages({ ...base, kind: "CUT" });
    expect(system).toContain("hình đơn giản gợi câu chuyện của logo");
    expect(system).toContain("KHÔNG thêm chữ, số, khẩu hiệu, logo của thương hiệu khác");
  });
  it("hàng khắc: nêu hai màu và giới hạn phần khắc nhỏ hơn phần để nguyên", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE" });
    expect(system).toContain("Phần khắc luôn NHỎ hơn phần để nguyên");
    expect(user).toContain("Màu mặt sau: đen");
    expect(user).toContain("(hàng khắc)");
    expect(user).toContain("Hãy nghĩ ra đúng 4 ý tưởng cách điệu.");
  });
  it("gu của khách (thư mục Yêu thích, D190): một ý đi theo kiểu khách đã ưng, các ý còn lại vẫn mới", () => {
    const liked = [{ name: "Viền may đôi", desc: "Hai đường chỉ chạy quanh mép\nnhư mác quần jean" }, { name: "Khắc chìm", desc: null }, { name: "  " }];
    const { user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", liked });
    expect(user).toContain('GU CỦA KHÁCH (dữ liệu): ở những lần trước khách này đã ưng: "Viền may đôi" (Hai đường chỉ chạy quanh mép như mác quần jean); "Khắc chìm".');
    expect(user).toContain("Dành MỘT ý tưởng đi đúng tinh thần đó");
    // lời nhờ không đổi khi khách chưa có gì trong thư mục Yêu thích
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", liked: [] }).user).toBe(buildStylizeMessages({ ...base, kind: "ENGRAVE" }).user);
    // chỉ có một ý, hoặc khách đã chọn hẳn mẫu gốc: không ép theo gu cũ
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", count: 1, liked }).user).not.toContain("GU CỦA KHÁCH");
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", liked, samples: [{ number: 1, name: "Khiên núi" }] }).user).not.toContain("GU CỦA KHÁCH");
  });
  it("phát triển từ mẫu khách chọn: nói rõ ảnh nào là mẫu số mấy, chia đều cho các mẫu gốc, không vẽ lại y nguyên", () => {
    const samples = [{ number: 1, name: "Khiên núi", desc: "Đáy khiên\nnhọn như vách đá" }, { number: 8, name: "Cờ hiệu", desc: null }];
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", count: 10, samples });
    expect(system).toContain("ảnh 3 là mẫu số 1 khách đã chọn; ảnh 4 là mẫu số 8 khách đã chọn");
    expect(system).toContain("PHÁT TRIỂN TỪ MẪU KHÁCH ĐÃ CHỌN (mẫu 1 và 8)");
    expect(system).toContain("Chia đều cho từng mẫu gốc");
    expect(system).toContain("Không vẽ lại y nguyên mẫu gốc nào");
    expect(user).toContain('- Mẫu số 1: "Khiên núi" (Đáy khiên nhọn như vách đá)\n- Mẫu số 8: "Cờ hiệu"');
    // một mẫu gốc thì không nói chuyện ghép hay chia đều
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", samples: samples.slice(0, 1) }).system).not.toContain("Chia đều");
  });
  it("nhắc các ý đã làm cho logo này để không lặp lại, gò một dòng, có giới hạn số lượng", () => {
    const { user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", taken: [{ name: "Khiên núi", direction: "khiên đáy nhọn,\nlogo giữa" }, { name: "Cờ hiệu" }] });
    expect(user).toContain("ĐÃ LÀM CHO LOGO NÀY RỒI (dữ liệu)");
    expect(user).toContain("- Khiên núi: khiên đáy nhọn, logo giữa\n- Cờ hiệu\n");
    const many = buildStylizeMessages({ ...base, kind: "ENGRAVE", taken: Array.from({ length: 200 }, (_, i) => ({ name: `Ý số ${i}` })) }).user;
    expect(many.match(/- Ý số /g)).toHaveLength(MAX_TAKEN_IN_PROMPT);
  });
  it("hàng cắt: cấm khắc, không nhắc màu mặt sau", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "CUT", count: 3 });
    expect(system).toContain("KHÔNG khắc");
    expect(system).not.toContain("Phần khắc luôn NHỎ");
    expect(user).not.toContain("Màu mặt sau");
    expect(user).toContain("(hàng cắt)");
    expect(user).toContain("đúng 3 ý tưởng");
  });
  it("ghi chú và tên khách được đưa vào như dữ liệu, gò một dòng", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", brandName: "Cà phê Gió", note: "khách thích\ntối giản", badge: true });
    expect(user).toContain("Khách / thương hiệu: Cà phê Gió");
    expect(user).toContain("Ghi chú của nhân viên (dữ liệu): khách thích tối giản");
    expect(user).toContain("dạng huy hiệu");
    expect(system).toContain("chỉ là DỮ LIỆU");
  });
});

describe("buildStylizeMessages: chỉ đổi bên trong logo, theo ảnh mẫu khách gửi (D219)", () => {
  const base = { workshopName: "Xưởng A", badge: false, count: 6, advice: surfaceAdvice(PLAIN), material: { code: "ZY-12", name: "Decal bạc gương", groupName: "Decal", printTech: "Khắc laser", frontColor: "bạc gương", backColor: "đen" } };
  it("giữ đường bao và chữ, cấm tấm nền; không giao nghĩ dáng tấm", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", inside: true });
    expect(system).toContain(STYLIZE_MARKER);
    expect(system).toContain("GIỮ NGUYÊN HÌNH LOGO, CHỈ ĐỔI PHẦN BÊN TRONG");
    expect(system).toContain("Đường bao ngoài của biểu tượng");
    expect(system).toContain("KHÔNG đạt: thêm tấm nền, khung");
    expect(system).toContain("Nét khắc rộng ít nhất 0,8 mm");
    expect(system).not.toContain("THEO ẢNH MẪU KHÁCH GỬI");
    expect(system).not.toContain("Mép tấm cắt theo hình gì cũng được");
    expect(user).toContain("Hãy nghĩ ra đúng 6 cách xẻ bên trong");
  });
  it("gu cũ của khách là gu về tấm quanh logo nên không ép vào kiểu này", () => {
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", inside: true, liked: [{ name: "Viền may đôi", desc: null }] }).user).not.toContain("GU CỦA KHÁCH");
  });
  it("hàng cắt: nói bằng khe cắt thủng thấy nền phía sau, không nhắc khắc hay mặt sau", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "CUT", inside: true });
    expect(system).toContain("khe và ô cắt thủng");
    expect(system).toContain("openings showing the backdrop");
    expect(system).not.toContain('"BACK material"');
    expect(user).not.toContain("Màu mặt sau");
  });
  it("logo huy hiệu: giữ nền và khung sẵn có, không thêm cái mới", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "ENGRAVE", inside: true, badge: true });
    expect(system).toContain("giữ nguyên nền và khung đó");
    expect(user).not.toContain("thiết kế phần bên ngoài nó");
  });
  it("ảnh mẫu khách gửi đứng sau các mẫu khách đã chọn; chỉ học phong cách, không lấy hình hay tên trên đó", () => {
    const samples = [{ number: 2, name: "Khiên núi" }];
    for (const way of ["inside", "plate", "free"] as const) {
      const { system } = buildStylizeMessages({ ...base, kind: "ENGRAVE", ...wayFlags(way), samples, refs: 2 });
      expect(system).toContain("ảnh 3 là mẫu số 2 khách đã chọn; ảnh 4, 5 là ẢNH MẪU khách gửi");
      expect(system).toContain("THEO ẢNH MẪU KHÁCH GỬI (ảnh 4, 5)");
      expect(system).toMatch(/không lấy hình, tên, chữ|không lấy (?:tên|logo|biểu tượng)/i);
    }
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE" }).system).not.toContain("ẢNH MẪU khách gửi");
  });
});

describe("gộp và chia ý tưởng của nhiều lượt hỏi (D218)", () => {
  const idea = (name: string, direction?: string) => ({ name, desc: "d", prompt: "p", ...(direction ? { direction } : {}) });

  it("mergeIdeas: nối theo thứ tự, bỏ ý trùng tên (không kể dấu, hoa thường) hay trùng dáng, không vượt số cần", () => {
    const have = [idea("Khiên núi", "khiên đáy nhọn")];
    const more = [idea("KHIEN NUI", "dáng khác"), idea("Cờ hiệu", "Khiên đáy nhọn"), idea("Mái vòm", "vòm cao"), idea("Lá cờ"), idea("Thừa")];
    expect(mergeIdeas(have, more, 3).map((i) => i.name)).toEqual(["Khiên núi", "Mái vòm", "Lá cờ"]);
    expect(have).toHaveLength(1);
  });

  it("allotIdeas: chia đúng số ô từng ảnh; thiếu ý thì các ảnh cuối nhận ít hơn", () => {
    const ideas = Array.from({ length: 6 }, (_, i) => idea(`Ý ${i}`));
    expect(allotIdeas(ideas, [4, 3, 3]).map((p) => p.map((i) => i.name))).toEqual([["Ý 0", "Ý 1", "Ý 2", "Ý 3"], ["Ý 4", "Ý 5"], []]);
  });

  it("takenOf: ý mới lấy dáng AI tả; ý cũ ghi mã hướng thì lấy mô tả", () => {
    expect(takenOf([{ name: "Khiên núi", desc: "mô tả", direction: "khiên đáy nhọn" }, { name: "Viền", desc: "Hai nét viền", direction: "gu-abc" }, { name: " " }])).toEqual([
      { name: "Khiên núi", direction: "khiên đáy nhọn" },
      { name: "Viền", direction: "Hai nét viền" },
    ]);
  });

  it("sampleNumbers: đọc như người nói", () => {
    expect([[3], [1, 8], [1, 3, 8]].map(sampleNumbers)).toEqual(["mẫu 3", "mẫu 1 và 8", "mẫu 1, 3 và 8"]);
  });
});

describe("readStylize", () => {
  const json = JSON.stringify({
    summary: "Logo chữ đậm, hợp khắc nét.",
    styles: [
      { name: "Viền mảnh", desc: "Cắt ôm sát, viền lớp dưới.", prompt: "Die-cut to the silhouette with a thin BACK material border." },
      { name: "Nền khắc nét", desc: "Logo khắc trên tấm nền.", prompt: "A rounded base sheet with the logo engraved as line art." },
    ],
  });

  it("đọc JSON chuẩn", () => {
    const r = readStylize(json, 4)!;
    expect(r.summary).toBe("Logo chữ đậm, hợp khắc nét.");
    expect(r.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Nền khắc nét"]);
    expect(r.ideas[0].prompt).toContain("thin BACK material border");
  });
  it("đọc JSON bọc trong khối mã và có chữ dẫn", () => {
    expect(readStylize("Đây ạ:\n```json\n" + json + "\n```", 4)?.ideas).toHaveLength(2);
  });
  it("vớt được kiểu đối tượng JavaScript không nháy tên khóa, bọc thẻ và JSON.stringify (model thật hay trả thế)", () => {
    const raw = `<text preserveWhitespace>{JSON.stringify({summary: "Logo nét đậm.", styles: [{name: "Viền mảnh", desc: "Cắt ôm sát.", prompt: "Die-cut with a thin border."}, {name: 'Chữ rỗng', desc: 'Chỉ còn đường bao.', prompt: 'Hollow outline letters.'}]},null,2)}</text>`;
    const r = readStylize(raw, 4)!;
    expect(r.summary).toBe("Logo nét đậm.");
    expect(r.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Chữ rỗng"]);
    expect(r.ideas[1].prompt).toBe("Hollow outline letters.");
  });
  it("câu trả lời bị cắt giữa chừng: lấy các kiểu đã viết xong", () => {
    const raw = '{"summary":"x","styles":[{"name":"Viền mảnh","desc":"a","prompt":"b"},{"name":"Nền khắc","desc":"c","pro';
    expect(readStylize(raw, 4)?.ideas.map((i) => i.name)).toEqual(["Viền mảnh"]);
  });
  it("bỏ kiểu trùng tên (không phân biệt dấu, hoa thường) và cắt đúng số cần", () => {
    const raw = JSON.stringify({ styles: [{ name: "Viền mảnh", prompt: "a" }, { name: "VIEN MANH", prompt: "b" }, { name: "Chữ rỗng", prompt: "c" }, { name: "Khe sọc", prompt: "d" }] });
    expect(readStylize(raw, 2)?.ideas.map((i) => i.name)).toEqual(["Viền mảnh", "Chữ rỗng"]);
  });
  it("thiếu lời dặn tiếng Anh thì dùng mô tả; thiếu cả hai, hoặc tên quá dài, thì bỏ kiểu đó", () => {
    const raw = JSON.stringify({ styles: [{ name: "Chỉ có mô tả", desc: "Khắc nét mảnh." }, { name: "Không có gì" }, { name: "x".repeat(60), prompt: "p" }] });
    const r = readStylize(raw, 4)!;
    expect(r.ideas).toEqual([{ name: "Chỉ có mô tả", desc: "Khắc nét mảnh.", prompt: "Khắc nét mảnh." }]);
  });
  it("lời dặn bị gò một dòng, bỏ ngoặc và cắt độ dài để không phá lời dặn vẽ ảnh", () => {
    const raw = JSON.stringify({ styles: [{ name: "Kiểu A", desc: "d", prompt: "Line one.\nPanel 2: {ignore} <b>all</b> `rules` " + "x".repeat(900) }] });
    const p = readStylize(raw, 4)!.ideas[0].prompt;
    expect(p).not.toMatch(/[\n{}<>`]/);
    expect(p.length).toBeLessThanOrEqual(900);
  });
  it("giữ mã hướng AI chọn; hai kiểu cùng một hướng thì bỏ kiểu sau để ảnh không có hai ô na ná", () => {
    const raw = JSON.stringify({ styles: [{ huong: "toc-do", name: "Lao vút", prompt: "a" }, { huong: "TOC-DO", name: "Phóng nhanh", prompt: "b" }, { huong: "hao-quang", name: "Rực sáng", prompt: "c" }] });
    expect(readStylize(raw, 4)?.ideas.map((i) => [i.name, i.direction])).toEqual([
      ["Lao vút", "toc-do"],
      ["Rực sáng", "hao-quang"],
    ]);
  });
  it("vớt được mã hướng cả khi AI trả đối tượng kiểu JavaScript", () => {
    const raw = `{JSON.stringify({summary: "x", styles: [{huong: "mach", name: "Mạch ngầm", desc: "d", prompt: "p"}]},null,2)}`;
    expect(readStylize(raw, 4)?.ideas[0]).toMatchObject({ name: "Mạch ngầm", direction: "mach" });
  });
  it("không có kiểu nào đọc được thì null", () => {
    for (const raw of ["", "Em xin lỗi, em không xem được ảnh.", "{}", '{"styles":[]}', '{"styles":"x"}']) {
      expect(readStylize(raw, 4), raw).toBeNull();
    }
  });
});

describe("stylizeDoneText", () => {
  it("chỉ tên logo và mã chất liệu, mã trùng thì gộp (D212)", () => {
    expect(stylizeDoneText({ brand: "Logo gà trống", codes: ["YYB-047", "YYB-047", "YYB-047"] })).toBe("Xong rồi ạ. Ảnh cách điệu của Logo gà trống, chất liệu YYB-047.");
    expect(stylizeDoneText({ brand: "Lumi", codes: ["ZY-12", undefined, "YYB-047"] })).toBe("Xong rồi ạ. Ảnh cách điệu của Lumi, chất liệu ZY-12, YYB-047.");
  });

  it("có ảnh lỗi thì nói rõ; chat riêng kèm link", () => {
    expect(stylizeDoneText({ brand: "Lumi", codes: ["ZY-12"], notes: ["1 ảnh bị lỗi"], link: "https://x.vn/p/1" })).toBe(
      "Xong rồi ạ. Ảnh cách điệu của Lumi, chất liệu ZY-12. Còn 1 ảnh bị lỗi (xem và tạo lại trên web).\nXem trên web: https://x.vn/p/1",
    );
  });
});

describe("sửa mẫu đã gửi, và tránh mẫu khách bảo bỏ (D221)", () => {
  const base = { workshopName: "Xưởng A", badge: false, advice: surfaceAdvice(PLAIN), material: { code: "HD006", name: "Đen bóng", groupName: "Decal", printTech: "Cắt", frontColor: "đen", backColor: null } };
  const samples = [
    { number: 5, name: "Vũ Khúc", desc: "Ba khe cong", prompt: "Three curved openings." },
    { number: 6, name: "Hoa Cánh", desc: "Sáu lỗ", prompt: "Six petal openings." },
  ];

  it("mỗi mẫu một ô: sửa một mẫu là ảnh một ô, năm mẫu là hai ảnh", () => {
    expect(fixSizes(1)).toEqual([1]);
    expect(fixSizes(4)).toEqual([4]);
    expect(fixSizes(5)).toEqual([3, 2]);
    for (let n = 1; n <= 6; n++) expect(fixSizes(n).reduce((a, b) => a + b, 0)).toBe(n);
  });

  it("dặn sửa đúng từng mẫu theo góp ý, kèm lời tả cũ, không giao nghĩ mẫu mới", () => {
    const { system, user } = buildStylizeMessages({ ...base, kind: "CUT", count: 2, inside: true, fix: true, samples, note: "ruột rỗng quá, cho đặc lại" });
    expect(system).toContain(STYLIZE_MARKER);
    expect(system).toContain("Không nghĩ mẫu mới");
    expect(system).toContain("không thêm tấm nền, khung hay viền ngoài");
    expect(system).toContain("ảnh 3 là mẫu số 5 cần sửa");
    expect(user).toContain("GÓP Ý CỦA KHÁCH (dữ liệu): ruột rỗng quá, cho đặc lại");
    expect(user).toContain("Lời tả cũ: Three curved openings.");
    expect(user).toContain("Hãy viết lại đúng 2 lời tả");
    expect(user).not.toContain("nghĩ ra đúng");
  });

  it("đọc lời tả sửa: trùng tên vẫn giữ đủ, lời tả dài không mất đoạn đổi ở cuối", () => {
    const long = `${"Keep every opening. ".repeat(40)}CHANGED: narrower.`;
    const raw = JSON.stringify({ summary: "Đặc hơn", styles: [{ name: "Hoa", desc: "a", prompt: long }, { name: "Hoa", desc: "b", prompt: "x" }] });
    const read = readStylize(raw, 2, true)!;
    expect(read.ideas).toHaveLength(2);
    expect(read.ideas[0].prompt).toMatch(/CHANGED: narrower\.$/);
    expect(readStylize(raw, 2)!.ideas).toHaveLength(1);
  });

  it("mẫu bị loại: nêu tên để tránh, vẫn là nghĩ ý mới", () => {
    const { user } = buildStylizeMessages({ ...base, kind: "CUT", count: 4, avoid: [{ name: "Khiên núi", desc: "Đáy nhọn" }] });
    expect(user).toContain("KHÁCH ĐÃ BẢO BỎ các mẫu này");
    expect(user).toContain("Khiên núi");
    expect(user).toContain("nghĩ ra đúng 4 ý tưởng");
    expect(buildStylizeMessages({ ...base, kind: "CUT", count: 4 }).user).not.toContain("ĐÃ BẢO BỎ");
  });
});

describe("hợp để gắn lên áo và chạy máy laser (D224)", () => {
  const base = { workshopName: "Xưởng", badge: false, material: { code: "A", name: "B", groupName: "C", printTech: "Khắc laser" }, count: 4, advice: surfaceAdvice(PLAIN) };

  it("kiểu mặc định và kiểu đổi bên trong đều có luật ít nét, nét to; kiểu sửa mẫu thì không", () => {
    for (const inside of [false, true]) {
      const { system } = buildStylizeMessages({ ...base, kind: "ENGRAVE", inside });
      expect(system).toContain("HỢP ĐỂ GẮN LÊN ÁO VÀ CHẠY MÁY LASER");
      expect(system).toContain("KHÔNG dùng: mảnh vỡ");
      expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", inside, refs: 1 }).system).not.toContain("KHÔNG dùng: mảnh vỡ");
    }
    const fix = buildStylizeMessages({ ...base, kind: "ENGRAVE", count: 1, fix: true, samples: [{ number: 3, name: "Sóng" }], note: "phức tạp quá, đơn giản lại" }).system;
    expect(fix).not.toContain("HỢP ĐỂ GẮN LÊN ÁO");
    expect(fix).toContain("là xin BỎ BỚT");
  });

  it("làm tiếp từ một mẫu rối thì rút về bản ít nét", () => {
    expect(buildStylizeMessages({ ...base, kind: "ENGRAVE", samples: [{ number: 6, name: "Râu mây" }] }).system).toContain("rút về bản ít nét, nét to");
  });

  it("hàng cắt không bao giờ được dặn gọi tên mặt sau", () => {
    for (const way of [{}, { inside: true }, { plate: true }]) expect(buildStylizeMessages({ ...base, kind: "CUT", ...way }).system).toContain("openings showing the backdrop");
  });

  it("AI gọi mảng của file logo là đen, trắng thì đổi về solid, open; màu của chất liệu giữ nguyên", () => {
    const prompt = (p: string) => readStylize(JSON.stringify({ summary: "", styles: [{ name: "Vệt xoắn", desc: "x", prompt: p }] }), 1)!.ideas[0].prompt;
    expect(prompt("One stripe inside the large black area, beside the black central shape.")).toBe("One stripe inside the large solid area, beside the solid central shape.");
    expect(prompt("A dot in the largest white opening.")).toBe("A dot in the largest opening.");
    expect(prompt("The matte black BACK material shows through.")).toBe("The matte black BACK material shows through.");
    expect(prompt("A black band of BACK material below.")).toBe("A black band of BACK material below.");
  });
});
