import { describe, expect, it } from "vitest";
import { matchFolderLogos } from "@/lib/zalo/agent/folder-match";
import {
  matchByName,
  namesVariant,
  originalChoice,
  originalFor,
  originalSpokenOf,
  pointsAtSentImage,
  preferOriginal,
  relevantWords,
  saysOriginal,
  saysSentImageIsLogo,
  soleOriginal,
  suggestOriginalName,
  variantPhrase,
  type NamedLogo,
} from "./original-name";

const logo = (id: string, brandName: string, originalOfBrand: string | null = null): NamedLogo => ({ id, brandName, originalOfBrand });

// một thương hiệu nằm ở ba thư mục (mỗi logo lưu từ ảnh là một thư mục), cạnh hai thương hiệu khác
const shield = logo("shield", "Gió Coffee khiên");
const sign = logo("sign", "Gió Coffee chữ ký", "Gió Coffee");
const plate = logo("plate", "Gió Coffee nhãn chữ nhật");
const sport = logo("sport", "Gió Sport");
const mai = logo("mai", "Tiệm Mai");
const ALL = [shield, sign, plate, sport, mai];

const match = (logos: readonly NamedLogo[], raw: string) =>
  matchFolderLogos(
    logos.map((l) => ({ ...l, brand: { name: l.brandName } })),
    raw,
    "Khách Gió",
  ).map((m) => logos.find((l) => l.id === m.id)!);
const byName = (raw: string, logos: readonly NamedLogo[] = ALL) => matchByName(logos, raw, match).map((l) => l.id);

describe("suggestOriginalName", () => {
  it("lấy phần đầu chung với các thư mục anh em, giữ dấu và hoa thường", () => {
    expect(suggestOriginalName("Gió Coffee chữ ký", ["Gió Coffee khiên", "Tiệm Mai"])).toBe("Gió Coffee");
    expect(suggestOriginalName("Gió tròn", ["Gió"])).toBe("Gió");
  });
  it("chỉ chung một từ thì chưa chắc cùng thương hiệu: giữ nguyên tên", () => {
    expect(suggestOriginalName("Gió Coffee", ["Gió Sport"])).toBe("Gió Coffee");
    expect(suggestOriginalName("Tiệm Mai", [])).toBe("Tiệm Mai");
    expect(suggestOriginalName("  Tiệm   Mai ", ["Gió Sport"])).toBe("Tiệm Mai");
  });
});

describe("originalFor", () => {
  it("các biến thể cùng thương hiệu đều trỏ về logo gốc; thương hiệu khác thì không", () => {
    expect(originalFor(shield, ALL)?.id).toBe("sign");
    expect(originalFor(plate, ALL)?.id).toBe("sign");
    expect(originalFor(sign, ALL)?.id).toBe("sign");
    expect(originalFor(sport, ALL)).toBeNull();
    expect(originalFor(mai, ALL)).toBeNull();
  });
  it("tên thương hiệu gốc còn để nguyên tên một biến thể vẫn nhận ra các biến thể khác", () => {
    const raw = logo("sign", "Gió Coffee chữ ký", "Gió Coffee chữ ký");
    expect(originalFor(shield, [shield, raw, sport])?.id).toBe("sign");
    expect(originalFor(sport, [shield, raw, sport])).toBeNull();
  });
});

describe("nêu đích danh biến thể", () => {
  it("phần riêng sau tên thương hiệu", () => {
    expect(variantPhrase("Gió Coffee chữ ký", "Gió Coffee")).toBe("chu ky");
    expect(variantPhrase("Gió Coffee", "Gió Coffee")).toBe("");
  });
  it("nói phần riêng hoặc tên đầy đủ là nêu đích danh; nói tên thương hiệu thì không", () => {
    expect(namesVariant("làm theo kiểu khiên nhé", shield, sign)).toBe(true);
    expect(namesVariant("lấy Gió Coffee khiên", shield, sign)).toBe(true);
    expect(namesVariant("chuyển sang ý tưởng gió coffee", shield, sign)).toBe(false);
    expect(namesVariant("làm logo theo mẫu", logo("x", "Gió Coffee logo"), sign)).toBe(false);
  });
});

describe("preferOriginal", () => {
  it("lời chỉ nêu thương hiệu hoặc không nêu gì: đổi sang logo gốc", () => {
    expect(preferOriginal(shield, ALL, "làm logo Gió Coffee theo mẫu này").id).toBe("sign");
    expect(preferOriginal(plate, ALL, "làm theo mẫu này").id).toBe("sign");
  });
  it("chỉ đích danh biến thể thì giữ biến thể đó", () => {
    expect(preferOriginal(shield, ALL, "làm theo kiểu khiên").id).toBe("shield");
    expect(preferOriginal(plate, ALL, "bản nhãn chữ nhật ấy").id).toBe("plate");
  });
  it("logo đang nói tới trong cuộc chat được giữ khi họ không nhắc tên thương hiệu", () => {
    expect(preferOriginal(shield, ALL, "làm theo mẫu này nữa", true).id).toBe("shield");
    expect(preferOriginal(shield, ALL, "làm logo Gió Coffee nữa", true).id).toBe("sign");
  });
  it("thương hiệu chưa có logo gốc thì không đổi gì", () => {
    expect(preferOriginal(sport, ALL, "làm logo gió sport").id).toBe("sport");
    expect(preferOriginal(sport, ALL, "cái gốc").id).toBe("sport");
  });
  it("chỉ đích danh biến thể khác thì theo lời họ, kể cả khi trợ lý đã chọn logo gốc", () => {
    expect(preferOriginal(sign, ALL, "làm theo kiểu khiên").id).toBe("shield");
    expect(preferOriginal(plate, ALL, "lấy bản chữ ký").id).toBe("sign");
    expect(preferOriginal(sign, ALL, "làm theo mẫu khiên này").id).toBe("sign");
  });
  it("nói một phần tên riêng đủ để giữ biến thể đã chọn", () => {
    expect(preferOriginal(plate, ALL, "bản chữ nhật nhé").id).toBe("plate");
  });
  it("đòi logo gốc thì ra logo gốc, kể cả khi đang chỉ vào biến thể", () => {
    expect(preferOriginal(shield, ALL, "lấy cái gốc", true).id).toBe("sign");
  });
});

describe("saysOriginal", () => {
  it.each(["gắn logo gốc", "lấy bản gốc nhé", "dùng logo goc", "cái gốc ấy"])("%s", (s) => {
    expect(saysOriginal(s)).toBe(true);
  });
  it.each(["gắn logo góc trái", "logo goc tren ben phai", "làm theo mẫu này"])("không: %s", (s) => {
    expect(saysOriginal(s)).toBe(false);
  });
});

describe("matchByName", () => {
  it("tên thương hiệu: ra logo gốc, không phải hỏi lại giữa các biến thể", () => {
    expect(byName("Gió Coffee")).toEqual(["sign"]);
    expect(byName("gio coffee")).toEqual(["sign"]);
  });
  it("tên biến thể hoặc phần riêng của nó: đúng biến thể", () => {
    expect(byName("Gió Coffee khiên")).toEqual(["shield"]);
    expect(byName("khiên")).toEqual(["shield"]);
    expect(byName("Gió Coffee nhãn chữ nhật")).toEqual(["plate"]);
  });
  it("chữ đệm 'logo gốc của' không làm lạc tên", () => {
    expect(byName("logo gốc Gió Coffee")).toEqual(["sign"]);
    expect(byName("logo gốc của thương hiệu Gió Coffee")).toEqual(["sign"]);
  });
  it("khớp hai thương hiệu khác nhau thì vẫn phải hỏi", () => {
    expect(byName("Gió").length).toBeGreaterThan(1);
  });
  it("chưa đánh dấu logo gốc nào thì như cũ", () => {
    const plain = [logo("a", "Gió Coffee khiên"), logo("b", "Gió Coffee chữ ký")];
    expect(byName("Gió Coffee", plain)).toEqual(["a", "b"]);
    expect(byName("không có", plain)).toEqual([]);
  });
  it("thư mục mang đúng tên thương hiệu nhưng logo gốc ở thư mục khác: theo logo gốc", () => {
    const base = logo("base", "Gió Coffee");
    const round = logo("round", "Gió Coffee tròn", "Gió Coffee");
    expect(byName("Gió Coffee", [base, round])).toEqual(["round"]);
  });
});

describe("originalSpokenOf", () => {
  it("lời nhắc đúng một thương hiệu có logo gốc", () => {
    expect(originalSpokenOf("chuyển ảnh sang ý tưởng gió coffee", ALL)?.id).toBe("sign");
    expect(originalSpokenOf("làm mẫu gió coffee kiểu khiên", ALL)?.id).toBe("shield");
    expect(originalSpokenOf("làm theo mẫu này", ALL)).toBeNull();
    expect(originalSpokenOf("làm cho gió sport", ALL)).toBeNull();
  });
});

describe("biến thể và lời nhắc tới tấm mẫu", () => {
  const round = logo("round", "Gió Coffee tròn");
  it("'mẫu tròn' là đang tả tấm mẫu, 'kiểu tròn' mới là gọi biến thể", () => {
    expect(namesVariant("làm theo mẫu tròn này", round, sign)).toBe(false);
    expect(namesVariant("làm theo kiểu tròn", round, sign)).toBe(true);
    expect(namesVariant("lấy bản tròn làm theo mẫu tròn này", round, sign)).toBe(true);
  });
});

describe("originalChoice", () => {
  it("tên thương hiệu đã có logo gốc: logo gốc, trừ khi lời chỉ đích danh biến thể", () => {
    expect(originalChoice("Gió Coffee", "chuyển ảnh sang ý tưởng gió coffee", ALL)?.id).toBe("sign");
    expect(originalChoice("gio coffee", "làm theo kiểu khiên", ALL)?.id).toBe("shield");
    expect(originalChoice("Gió Coffee khiên", "làm theo mẫu", ALL)?.id).toBe("shield");
  });
  it("thương hiệu chưa có logo gốc hoặc tên lạ: null", () => {
    expect(originalChoice("Gió Sport", "làm theo mẫu", ALL)).toBeNull();
    expect(originalChoice("Tiệm Hoa", "làm theo mẫu", ALL)).toBeNull();
    expect(originalChoice("", "làm theo mẫu", ALL)).toBeNull();
  });
});

describe("relevantWords", () => {
  it("lời sau không nhắc gì thì nhìn lời trước", () => {
    expect(relevantWords(["đây nhé", "làm logo khiên theo mẫu"], ALL, shield)).toBe("làm logo khiên theo mẫu");
    expect(relevantWords(["làm logo Gió Coffee", "làm logo khiên"], ALL, shield)).toBe("làm logo Gió Coffee");
    expect(relevantWords(["làm theo mẫu này"], ALL, sport)).toBe("làm theo mẫu này");
  });
});

describe("soleOriginal", () => {
  it("cả thư mục là một thương hiệu có logo gốc", () => {
    expect(soleOriginal([shield, sign, plate])?.id).toBe("sign");
  });
  it("còn thương hiệu khác hoặc chưa đánh dấu: null", () => {
    expect(soleOriginal(ALL)).toBeNull();
    expect(soleOriginal([shield, plate])).toBeNull();
    expect(soleOriginal([])).toBeNull();
  });
});

describe("saysSentImageIsLogo", () => {
  it.each(["làm logo này theo mẫu", "lấy ảnh này làm logo", "ảnh 2 là logo", "làm mẫu này cho logo trên", "làm tương tự logo hình 1 với hình 2", "đây là logo mới, làm theo mẫu"])("%s", (s) => {
    expect(saysSentImageIsLogo(s)).toBe(true);
  });
  it.each(["làm logo Gió theo mẫu này", "chuyển ảnh sang ý tưởng gió coffee", "làm theo kiểu chữ ký", "làm logo anh Minh theo mẫu", "mẫu này làm logo Gió"])("không: %s", (s) => {
    expect(saysSentImageIsLogo(s)).toBe(false);
  });
});

describe("pointsAtSentImage (đặt logo gốc: có đang chỉ vào ảnh vừa gửi không)", () => {
  it.each([
    "đây là logo gốc của Gió Coffee",
    "Đây mới là logo gốc nhé",
    "đây chính là bản gốc của Gió",
    "đặt logo này làm logo gốc",
    "lấy cái vừa gửi làm logo gốc cho Gió",
    "cái đó là logo gốc",
    "logo gốc của Gió Coffee đây nhé",
    "logo gốc đây",
  ])("%s", (s) => {
    expect(pointsAtSentImage(s)).toBe(true);
  });
  it.each(["logo gốc của Gió Coffee là bản chữ ký", "đặt logo đỏ làm logo gốc", "bỏ logo gốc của Gió", "logo gốc của Gió nhé", "đặt bản khiên làm logo gốc"])("không: %s", (s) => {
    expect(pointsAtSentImage(s)).toBe(false);
  });
});
