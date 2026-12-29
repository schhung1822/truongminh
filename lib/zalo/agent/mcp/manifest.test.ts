import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CREATE_TOOLS } from "../../access";
import { roleAllows, TOOL_CAPABILITY } from "../../bot-roles";
import { ANALYSIS_KEY, ANALYSIS_SCHEMA, CONTROL_TOOLS, describeTool, IMAGE_KINDS, IMAGE_MANIFEST, isControlTool, manifestFor, OTHER_ABILITIES, toAnalystTools, type JsonProp } from "./manifest";

// tools.ts là file chỉ-máy-chủ (đụng CSDL) nên không import được trong test: đọc mã nguồn để đối chiếu, như bot-roles.test.ts
const source = readFileSync(new URL("../tools.ts", import.meta.url), "utf8");

/** Tên các tham số (khóa cấp một) của `schema: z.object({...})` đứng ngay sau `name: "<tool>"` trong tools.ts. */
function schemaKeys(tool: string): string[] {
  const at = source.indexOf(`  name: "${tool}",`);
  if (at < 0) throw new Error(`tools.ts không có lệnh ${tool}`);
  const marker = "schema: z.object({";
  const open = source.indexOf(marker, at);
  const nextTool = source.indexOf('\n  name: "', at + 1);
  if (open < 0 || (nextTool > 0 && open > nextTool)) throw new Error(`không thấy schema của lệnh ${tool}`);
  const keys: string[] = [];
  let depth = 0;
  let word = "";
  for (let i = open + marker.length; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") {
      // bỏ qua chuỗi (lời mô tả, giá trị enum): dấu ngoặc và dấu hai chấm bên trong không tính
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === "\\") i++;
      word = "";
    } else if (c === "(" || c === "{" || c === "[") {
      depth++;
      word = "";
    } else if (c === ")" || c === "}" || c === "]") {
      if (depth === 0) return keys;
      depth--;
      word = "";
    } else if (depth === 0 && /\w/.test(c)) {
      word += c;
    } else {
      if (depth === 0 && c === ":" && word) keys.push(word);
      word = "";
    }
  }
  throw new Error(`schema của lệnh ${tool} không đóng ngoặc`);
}

const real = IMAGE_MANIFEST.filter((t) => !isControlTool(t.name));
const sorted = (a: readonly string[]) => [...a].sort();

describe("bản khai khớp với lệnh thật ở tools.ts", () => {
  it("bộ đọc mã nguồn đọc đúng tham số của lệnh viết một dòng, viết nhiều dòng và lệnh không tham số", () => {
    expect(schemaKeys("tao_theo_lich_su")).toEqual(["khach", "logo", "san_pham", "so_phuong_an", "ghi_chu"]);
    expect(schemaKeys("tao_catalog")).toEqual(["logo", "logos", "khach", "thuong_hieu", "kieu", "trang_mau", "rong_cm", "cao_cm", "dai_cm"]);
    expect(schemaKeys("tao_thiet_ke_tu_catalog")).toEqual(["chon", "logo", "logos", "ma", "san_pham", "y_tuong", "so_phuong_an", "so_kieu", "cach", "anh_mau", "ghi_chu"]);
    // tham số lồng nhau (từng logo trong logos) không tính là tham số cấp một
    expect(schemaKeys("tao_catalog_tu_anh_chup")).toEqual(["logos", "khach", "kieu", "trang_mau", "rong_cm", "cao_cm", "dai_cm"]);
    expect(schemaKeys("xac_nhan")).toEqual([]);
  });

  it("catalog có nói cỡ logo vẫn tính lượt như catalog thường (D227): AI vẽ theo bản ghép đúng cỡ, không còn gửi thẳng bản ghép", () => {
    const catalog = IMAGE_MANIFEST.find((t) => t.name === "tao_catalog")!;
    expect(catalog._meta.ton_luot).toMatch(/Mỗi ảnh catalog một lượt/);
    expect(catalog._meta.ton_luot).toMatch(/có nói cỡ logo .* thì số lượt vẫn vậy/);
    expect(catalog._meta.ton_luot).not.toMatch(/không tốn lượt/);
    expect(JSON.stringify(catalog.inputSchema.properties.rong_cm)).not.toMatch(/không tốn lượt|ảnh các tấm decal thật/);
  });

  it.each(real.map((t) => [t.name, t] as const))("%s: tên tham số giống hệt lệnh thật (thêm, bớt, đổi tên tham số thì phải sửa cả hai nơi)", (name, tool) => {
    expect(sorted(Object.keys(tool.inputSchema.properties))).toEqual(sorted(schemaKeys(name)));
    for (const r of tool.inputSchema.required ?? []) expect(Object.keys(tool.inputSchema.properties), r).toContain(r);
  });

  it("mọi lệnh tạo ảnh của hệ thống (CREATE_TOOLS) đều có trong bản khai: thêm lệnh tạo ảnh mới thì phải khai ở đây", () => {
    const names = new Set(real.map((t) => t.name));
    for (const t of CREATE_TOOLS) expect(names.has(t), t).toBe(true);
  });

  it("mục nào trong bản khai cũng là một lệnh đã khai loại việc (TOOL_CAPABILITY); xac_nhan và huy được xét riêng theo việc đang chờ; ba lối ra thì không phải lệnh", () => {
    for (const t of real) {
      if (t.name === "xac_nhan" || t.name === "huy") expect(roleAllows("FULL", t.name), t.name).toBe(true);
      else expect(TOOL_CAPABILITY[t.name], t.name).toBeTruthy();
    }
    for (const c of Object.values(CONTROL_TOOLS)) {
      expect(TOOL_CAPABILITY[c], c).toBeUndefined();
      expect(roleAllows("FULL", c), c).toBe(false);
    }
  });

  it("giá trị enum trong bản khai là giá trị lệnh thật nhận", () => {
    const enums = (name: string, key: string) => IMAGE_MANIFEST.find((t) => t.name === name)!.inputSchema.properties[key].enum!;
    for (const v of enums("tao_catalog", "kieu")) expect(source).toContain(`"${v}"`);
    expect(source).toContain(`z.enum(${JSON.stringify(enums("tao_catalog", "kieu")).replaceAll(",", ", ")})`);
    expect(source).toContain(`z.enum(${JSON.stringify(enums("tao_logo_theo_mau", "mau_sac")).replaceAll(",", ", ")})`);
  });
});

describe("catalog từ ảnh chụp (D202): nhiều ảnh, nhiều logo trong một ảnh, ảnh có vật thừa", () => {
  const tool = IMAGE_MANIFEST.find((t) => t.name === "tao_catalog_tu_anh_chup")!;
  const item = tool.inputSchema.properties.logos.items!;

  it("từng logo khai đúng các ô mà lệnh thật đọc (tools.ts), bắt buộc có số ảnh, tên và lời tả", () => {
    // khuôn một logo dùng chung cho lệnh này và luu_logo (D209)
    const at = source.indexOf("const photoLogoArg = z.object({");
    expect(at).toBeGreaterThan(0);
    const body = source.slice(at, source.indexOf("});", at));
    for (const k of Object.keys(item.properties!)) expect(body, k).toMatch(new RegExp(`\\b${k}: `));
    expect(source).toContain("logos: z.array(photoLogoArg).min(1).max(PHOTO_LOGOS_MAX),");
    expect(sorted(Object.keys(item.properties!))).toEqual(sorted(["anh", "ten", "mo_ta", "bo_qua", "vung", "dang_nhan", "anh_sach"]));
    expect(item.required).toEqual(["anh", "ten", "mo_ta"]);
    expect(tool.inputSchema.required).toEqual(["logos"]);
  });

  it("dặn rõ: logo trùng chỉ ghi một lần, hai logo một ảnh thì hai dòng có vùng, tên phải khác nhau, thứ phải bỏ phải nêu ra", () => {
    const text = describeTool(tool) + JSON.stringify(tool.inputSchema);
    expect(text).toMatch(/Cùng một logo xuất hiện ở nhiều ảnh[^.]*chỉ ghi MỘT dòng/);
    expect(text).toMatch(/Hai logo khác nhau trong cùng một ảnh thì HAI dòng/);
    expect(text).toMatch(/tên KHÁC NHAU/);
    expect(text).toMatch(/tấm nhựa trong hay miếng lót cắt thừa/);
    expect(text).toMatch(/PHẢI điền khi ảnh có từ hai logo trở lên/);
  });

  it("ví dụ nào cũng là một lời gọi hợp lệ: số ảnh, tên và lời tả đủ ở từng logo, vùng là bốn số", () => {
    for (const v of tool._meta.vi_du) {
      const logos = v.goi.logos as { anh: number; ten: string; mo_ta: string; vung?: number[] }[];
      expect(logos.length, v.noi).toBeGreaterThan(0);
      for (const l of logos) {
        expect(l.anh, v.noi).toBeGreaterThan(0);
        expect(l.ten && l.mo_ta, v.noi).toBeTruthy();
        for (const k of Object.keys(l)) expect(Object.keys(item.properties!), `${v.noi}: ${k}`).toContain(k);
        if (l.vung) expect(l.vung).toHaveLength(4);
      }
      // các logo trong một lệnh có tên khác nhau
      expect(new Set(logos.map((l) => l.ten)).size, v.noi).toBe(logos.length);
    }
  });

  it("các mục dễ nhầm chỉ sang lệnh này: catalog một ảnh, logo theo mẫu; và lệnh chọn mẫu theo số biết hỏi của logo nào", () => {
    const meta = (name: string) => IMAGE_MANIFEST.find((t) => t.name === name)!._meta.khong_dung.join(" | ");
    expect(meta("tao_catalog")).toContain("tao_catalog_tu_anh_chup");
    expect(meta("tao_logo_theo_mau")).toContain("tao_catalog_tu_anh_chup");
    expect(meta("tao_thiet_ke_tu_catalog")).toMatch(/NHIỀU logo.*hoi_lai/);
  });

  it("là lệnh tạo ảnh (tốn lượt, cần quyền Đầy đủ) và chỉ model nhìn được ảnh mới thấy nó", () => {
    expect(CREATE_TOOLS.has(tool.name)).toBe(true);
    expect(TOOL_CAPABILITY[tool.name]).toBe("IMAGES");
    expect(source).toMatch(/SIGHT_TOOLS: ReadonlySet<string> = new Set\(\["tao_catalog_tu_anh_chup"\]\)/);
  });
});

describe("phát triển thêm ý tưởng từ mẫu đã gửi (D218)", () => {
  const meta = (name: string) => IMAGE_MANIFEST.find((t) => t.name === name)!._meta;

  it("là lệnh tạo ảnh, dặn gọi một lần với tổng số ý tưởng", () => {
    const tool = IMAGE_MANIFEST.find((t) => t.name === "phat_trien_mau")!;
    expect(CREATE_TOOLS.has(tool.name)).toBe(true);
    expect(TOOL_CAPABILITY[tool.name]).toBe("IMAGES");
    // "tiếp tục đi" không kèm số cũng chạy được (D220)
    expect(tool.inputSchema.required ?? []).toEqual([]);
    expect(tool._meta.vi_du.some((v) => v.noi.endsWith("tiếp tục đi") && Object.keys(v.goi).length === 0)).toBe(true);
    expect(tool._meta.khong_dung.join(" | ")).toContain("tien_do");
    expect(tool.inputSchema.properties.so_kieu.description).toContain("BỎ TRỐNG: hệ thống làm bằng lượt trước");
    expect(tool.inputSchema.properties.so_kieu.description).toMatch(/TỔNG số ý tưởng.*Gọi MỘT lần/);
    expect(tool._meta.vi_du[0].goi).toEqual({ mau: [1, 8], so_kieu: 20 });
  });

  it("sửa mẫu theo góp ý, loại mẫu, và số ô chất liệu đều có ví dụ (D221)", () => {
    const calls = meta("phat_trien_mau").vi_du.map((v) => v.goi);
    expect(calls).toContainEqual({ tranh: [2, 5] });
    expect(calls).toContainEqual({ mau: [8], sua: true, chat_lieu: ["12"] });
    expect(calls.some((c) => c.sua === true && !("mau" in c))).toBe(true);
  });

  it("hai lệnh dễ nhầm chỉ qua lại cho nhau: chỉ khen thì lưu yêu thích, xin làm thêm thì phát triển mẫu", () => {
    expect(meta("phat_trien_mau").khong_dung.join(" | ")).toContain("luu_yeu_thich");
    expect(meta("luu_yeu_thich").khong_dung.join(" | ")).toContain("phat_trien_mau");
    expect(meta("tao_thiet_ke_tu_catalog").khong_dung.join(" | ")).toContain("phat_trien_mau");
  });
});

describe("lưu logo vào thư mục khách, không làm catalog (D209)", () => {
  const tool = IMAGE_MANIFEST.find((t) => t.name === "luu_logo")!;
  const photo = IMAGE_MANIFEST.find((t) => t.name === "tao_catalog_tu_anh_chup")!;
  const meta = (name: string) => IMAGE_MANIFEST.find((t) => t.name === name)!._meta.khong_dung.join(" | ");

  it("tham số khớp lệnh thật, từng logo dùng CHUNG khuôn với lệnh catalog từ ảnh chụp, và phải có danh sách logo", () => {
    expect(schemaKeys("luu_logo")).toEqual(["logos", "khach", "thuong_hieu", "logo_goc"]);
    expect(source).toContain("logos: list(photoLogoArg, PHOTO_LOGOS_MAX),");
    expect(tool.inputSchema.properties.logos).toBe(photo.inputSchema.properties.logos);
    expect(tool.inputSchema.required).toEqual(["logos"]);
    // bước phân tích nhìn được ảnh nên tên từng logo ghi ở logos; thuong_hieu chỉ dành cho model không nhìn ảnh
    expect(tool.inputSchema.properties.thuong_hieu.description).toMatch(/LUÔN BỎ TRỐNG/);
  });

  it("nói rõ là KHÔNG tạo catalog, mỗi logo một thương hiệu riêng, logo đã lưu thì không lưu trùng", () => {
    expect(tool.description).toMatch(/KHÔNG tạo catalog/);
    expect(tool.description).toMatch(/một thương hiệu riêng/);
    expect(tool.description).toMatch(/không lưu trùng/);
    expect(tool._meta.ton_luot).toMatch(/một lượt vẽ lại sạch/);
    expect(tool._meta.ton_luot).toMatch(/không tốn lượt/);
  });

  it("ảnh có đánh số cạnh từng logo thì đặt tên theo số đó, để người ra lệnh gọi lại đúng logo", () => {
    const ten = (tool.inputSchema.properties.logos.items!.properties!.ten as { description: string }).description;
    expect(ten).toMatch(/ĐÁNH SỐ/);
    expect(ten).toContain('"Gió Sport 71"');
    expect(ten).toMatch(/tên KHÁC NHAU/);
  });

  it("ví dụ nào cũng là một lời gọi hợp lệ, có ví dụ một ảnh nhiều logo (mỗi logo một vùng) và ví dụ nhiều ảnh", () => {
    const item = tool.inputSchema.properties.logos.items!;
    const all = tool._meta.vi_du.map((v) => ({ noi: v.noi, logos: v.goi.logos as { anh: number; ten: string; mo_ta: string; vung?: number[] }[] }));
    for (const v of all) {
      expect(v.logos.length, v.noi).toBeGreaterThan(0);
      for (const l of v.logos) {
        expect(l.anh, v.noi).toBeGreaterThan(0);
        expect(l.ten && l.mo_ta, v.noi).toBeTruthy();
        for (const k of Object.keys(l)) expect(Object.keys(item.properties!), `${v.noi}: ${k}`).toContain(k);
        if (l.vung) expect(l.vung).toHaveLength(4);
      }
      expect(new Set(v.logos.map((l) => l.ten)).size, v.noi).toBe(v.logos.length);
      // lệnh lưu không nhận kiểu catalog hay trang mẫu (logo_goc và thuong_hieu chỉ khi họ bảo đó là logo gốc, D211)
      expect(Object.keys(tool._meta.vi_du.find((x) => x.noi === v.noi)!.goi).filter((k) => k !== "logo_goc" && k !== "thuong_hieu"), v.noi).toEqual(["logos"]);
    }
    const sameImage = all.find((v) => v.logos.length > 1 && new Set(v.logos.map((l) => l.anh)).size === 1)!;
    expect(sameImage, "thiếu ví dụ một ảnh nhiều logo").toBeTruthy();
    for (const l of sameImage.logos) expect(l.vung, l.ten).toHaveLength(4);
    expect(all.some((v) => new Set(v.logos.map((l) => l.anh)).size > 1), "thiếu ví dụ nhiều ảnh").toBe(true);
  });

  it("các mục dễ nhầm chỉ sang lệnh này, và lệnh này chỉ lại các lệnh làm catalog khi họ nhờ LÀM", () => {
    expect(meta("tao_catalog")).toContain("luu_logo");
    expect(meta("tao_catalog_tu_anh_chup")).toContain("luu_logo");
    expect(meta("luu_yeu_thich")).toContain("luu_logo");
    expect(meta("luu_logo")).toContain("tao_catalog_tu_anh_chup");
    expect(meta("luu_logo")).toContain("luu_yeu_thich");
    // logo đã lưu rồi mà nhờ làm catalog: dùng logo đã có, không tách lại từ ảnh (vẽ lại lần nữa, sinh logo trùng)
    expect(meta("tao_catalog_tu_anh_chup")).toMatch(/ĐÃ ĐƯỢC LƯU[^|]*tao_catalog với logos/);
  });

  it("cần quyền Đầy đủ và thuộc nhóm việc tạo ảnh; model chỉ đọc chữ vẫn thấy lệnh (lưu nguyên ảnh), nên không nằm trong SIGHT_TOOLS", () => {
    expect(CREATE_TOOLS.has("luu_logo")).toBe(true);
    expect(TOOL_CAPABILITY.luu_logo).toBe("IMAGES");
    expect(tool._meta.nhom).toBe("tao_anh");
    expect(source).not.toMatch(/SIGHT_TOOLS[^\n]*luu_logo/);
    expect(source).not.toMatch(/DELIVERY_TOOLS[^\n]*luu_logo/);
    // gọi kèm logos mà không ai nhìn ảnh ở lượt này thì lệnh thật từ chối, bảo gọi lại không kèm logos
    expect(source).toContain("if (!ctx.seenImages?.length) return { error: \"Tham số logos chỉ dùng được khi bước phân tích đã NHÌN ảnh ở chính lượt này.");
  });

  it("sửa tên thương hiệu nhận thêm tên hiện tại của logo, cho lúc vừa lưu nhiều logo", () => {
    const fix = IMAGE_MANIFEST.find((t) => t.name === "sua_thuong_hieu")!;
    expect(schemaKeys("sua_thuong_hieu")).toEqual(["ten_moi", "logo"]);
    expect(fix.inputSchema.required).toEqual(["ten_moi"]);
    expect(fix._meta.vi_du.some((v) => typeof v.goi.logo === "string")).toBe(true);
  });
});

describe("mẫu trong ảnh đã có trong thư mục khách chưa (D210)", () => {
  const tool = IMAGE_MANIFEST.find((t) => t.name === "tim_logo_giong")!;
  const item = tool.inputSchema.properties.logos.items!;

  it("là lệnh tra cứu: không tốn lượt, không cần quyền tạo ảnh, không phải lệnh giao ảnh", () => {
    expect(TOOL_CAPABILITY.tim_logo_giong).toBe("LOOKUP");
    expect(CREATE_TOOLS.has("tim_logo_giong")).toBe(false);
    expect(tool._meta.nhom).toBe("tra_cuu");
    expect(tool.annotations.readOnlyHint).toBe(true);
    expect(source).not.toMatch(/SIGHT_TOOLS[^\n]*tim_logo_giong/);
    expect(source).not.toMatch(/DELIVERY_TOOLS[^\n]*tim_logo_giong/);
  });

  it("từng mẫu khai đúng các ô lệnh thật đọc; ví dụ hợp lệ, có ví dụ hai mẫu một ảnh kèm vùng", () => {
    const at = source.indexOf('  name: "tim_logo_giong",');
    const body = source.slice(at, source.indexOf("async run(", at));
    for (const k of Object.keys(item.properties!)) expect(body, k).toMatch(new RegExp(`\\b${k}: `));
    const all = tool._meta.vi_du.map((v) => v.goi.logos as { anh: number; ten: string; vung?: number[] }[]);
    for (const logos of all) for (const l of logos) for (const k of Object.keys(l)) expect(Object.keys(item.properties!)).toContain(k);
    expect(all.some((logos) => logos.length > 1 && logos.every((l) => l.vung?.length === 4))).toBe(true);
  });

  it("câu hỏi có ảnh không bị giao cho trợ lý thường (không nhìn được ảnh); lệnh LÀM thì vẫn là lệnh làm catalog", () => {
    expect(IMAGE_MANIFEST.find((t) => t.name === CONTROL_TOOLS.pass)!._meta.khong_dung.join(" | ")).toContain("tim_logo_giong");
    expect(tool._meta.khong_dung.join(" | ")).toMatch(/RA LỆNH làm[^|]*tao_catalog_tu_anh_chup/);
  });
});

describe("catalog mặc định là TOÀN BỘ chất liệu, AI chọn chỉ khi được nhờ chọn giúp (D206)", () => {
  const kieuOf = (name: string) => (IMAGE_MANIFEST.find((t) => t.name === name)!.inputSchema.properties!.kieu as { description: string }).description;

  it("máy chủ: lệnh không nêu kiểu thì làm toàn bộ chất liệu", () => {
    expect(source).toContain('const kieu = args.kieu ?? (args.trang_mau.length ? "trang_mau" : "tat_ca");');
    expect(source).not.toContain('"ai_chon" (mặc định');
  });

  it("bản khai của cả hai lệnh catalog nói rõ mặc định là tat_ca, ai_chon chỉ khi họ nhờ chọn giúp, và có ví dụ câu của chủ dự án", () => {
    for (const name of ["tao_catalog", "tao_catalog_tu_anh_chup"]) {
      const d = kieuOf(name);
      expect(d, name).toContain('"tat_ca" (MẶC ĐỊNH');
      expect(d, name).toContain('"ai_chon" (CHỈ khi họ nhờ CHỌN GIÚP');
      expect(d, name).toContain("decal");
      expect(d, name).not.toContain('"ai_chon" (mặc định');
    }
    const examples = (name: string) => (IMAGE_MANIFEST.find((t) => t.name === name)!._meta!.vi_du as { noi: string; goi: { kieu?: string } }[]);
    expect(examples("tao_catalog_tu_anh_chup").find((v) => v.noi.includes("các loại decal mà tôi có"))?.goi.kieu).toBe("tat_ca");
    expect(examples("tao_catalog").find((v) => v.noi.includes("chọn giúp"))?.goi.kieu).toBe("ai_chon");
  });
});

describe("tao_logo_theo_mau: gửi một lượt hai ảnh, một logo và một mẫu (D203)", () => {
  const tool = IMAGE_MANIFEST.find((t) => t.name === "tao_logo_theo_mau")!;
  const params = tool.inputSchema.properties as Record<string, { description?: string }>;

  it("tham số logo chỉ điền khi chính người ra lệnh nêu; logo là ảnh vừa gửi thì bỏ trống dù thư mục có logo khác", () => {
    expect(params.logo.description).toMatch(/CHỈ điền khi chính người ra lệnh nêu/);
    expect(params.logo.description).toMatch(/BỎ TRỐNG, kể cả khi thư mục khách đã có logo khác/);
  });

  it("có cách nhận ảnh nào là logo, ảnh nào là mẫu, và lời tả tấm mẫu giới hạn 500 ký tự như lệnh thật", () => {
    expect(params.mau_gui_sau.description).toMatch(/bản vẽ phẳng/);
    expect(params.mau_gui_sau.description).toMatch(/"hình 1", "hình 2" là thứ tự HỌ gửi/);
    expect(params.mo_ta_mau.description).toMatch(/Tối đa 500 ký tự/);
    expect(source).toContain("const SAMPLE_DESCRIBE_MAX = 500;");
    expect(source).toContain("mo_ta_mau: opt(SAMPLE_DESCRIBE_MAX),");
  });

  it("mặc định làm theo THIẾT KẾ của mẫu (sắp xếp lại logo, D204); giữ nguyên logo chỉ khi họ dặn, và lệnh thật không biến tấu khi có chọn chất liệu", () => {
    expect(tool.description).toMatch(/sắp xếp lại logo theo bố cục của mẫu/);
    expect(params.giu_nguyen_logo.description).toMatch(/true CHỈ khi họ dặn giữ nguyên logo/);
    expect(params.mo_ta_mau.description).toMatch(/BỐ CỤC: tên thương hiệu nằm đâu, biểu tượng nằm đâu/);
    expect(tool._meta.vi_du.some((x) => (x.goi as Record<string, unknown>).giu_nguyen_logo === true)).toBe(true);
    expect(source).toContain("const restyle = args.giu_nguyen_logo !== true && materials.length === 0;");
  });

  it("có ví dụ đúng ca người dùng báo: album hai ảnh, không điền logo, có vai hai ảnh và lời tả tấm mẫu", () => {
    const v = tool._meta.vi_du.find((x) => /hình 1 với hình 2/.test(x.noi))!;
    expect(v).toBeTruthy();
    const goi = v.goi as Record<string, unknown>;
    expect(goi.logo).toBeUndefined();
    expect(goi.mau_gui_sau).toBe(false);
    expect(String(goi.mo_ta_mau).length).toBeGreaterThan(40);
    expect(String(goi.mo_ta_mau).length).toBeLessThanOrEqual(500);
  });

  it("lệnh thật không đem logo đang làm dở ra làm khi hai ảnh vừa gửi là một cặp, và chỉ nhận lời tả mẫu của model đã nhìn ảnh", () => {
    expect(source).toMatch(/if \(ongoing && !pair\) \{[\s\S]{0,400}?return existing\(kept\.id/);
    expect(source).toContain("const seenSample = ctx.seenImages?.length ? clean(args.mo_ta_mau, SAMPLE_DESCRIBE_MAX) : null;");
  });
});

describe("logo gốc của thương hiệu (D211)", () => {
  const tool = IMAGE_MANIFEST.find((t) => t.name === "dat_logo_goc")!;
  const refLogo = IMAGE_MANIFEST.find((t) => t.name === "tao_logo_theo_mau")!;

  it("lệnh đặt logo gốc: ghi vào thư mục khách (quyền Đầy đủ, nhóm việc tạo ảnh), không tốn lượt, không phải lệnh giao ảnh", () => {
    expect(CREATE_TOOLS.has("dat_logo_goc")).toBe(true);
    expect(TOOL_CAPABILITY.dat_logo_goc).toBe("IMAGES");
    expect(tool._meta.nhom).toBe("sau_tao_anh");
    expect(tool.annotations.readOnlyHint).toBe(false);
    expect(tool._meta.ton_luot).toMatch(/Không tốn lượt/);
    expect(source).not.toMatch(/SIGHT_TOOLS[^\n]*dat_logo_goc/);
    expect(source).not.toMatch(/DELIVERY_TOOLS[^\n]*dat_logo_goc/);
    // ảnh chụp phải cắt, vẽ lại thì đi qua lệnh lưu logo
    expect(tool._meta.khong_dung.join(" | ")).toContain("luu_logo");
  });

  it("làm logo theo mẫu: nêu tên thương hiệu đã có logo gốc thì gọi luôn, không hỏi chọn biến thể; ảnh logo vừa gửi thì bật logo_moi", () => {
    expect(refLogo.description).toMatch(/LOGO GỐC[^.]*KHÔNG hỏi họ chọn biến thể/);
    const params = refLogo.inputSchema.properties as Record<string, { description?: string }>;
    expect(params.logo.description).toMatch(/LOGO GỐC thì điền đúng tên thương hiệu/);
    expect(params.logo_moi.description).toMatch(/không thay bằng logo gốc/);
    // chữ viết theo kiểu chữ của mẫu, chỉ giữ nội dung (yêu cầu của chủ dự án)
    expect(refLogo.description).toMatch(/KIỂU CHỮ của mẫu, chỉ giữ nội dung chữ/);
  });
});

describe("khuôn của bản khai (theo kiểu tools/list của MCP)", () => {
  it("tên không trùng, đúng dạng tên công cụ Anthropic nhận", () => {
    const names = IMAGE_MANIFEST.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });

  it("mục nào cũng đủ: tên gọi, mô tả, lược đồ tham số có mô tả, khi nào dùng, khi nào không, ví dụ", () => {
    const walk = (p: JsonProp, where: string) => {
      expect(p.description, where).toBeTruthy();
      if (p.type === "array") expect(p.items, where).toBeTruthy();
      for (const [k, v] of Object.entries(p.properties ?? {})) walk(v, `${where}.${k}`);
      for (const [k, v] of Object.entries(p.items?.properties ?? {})) walk(v, `${where}[].${k}`);
    };
    for (const t of IMAGE_MANIFEST) {
      expect(t.title.length, t.name).toBeGreaterThan(5);
      expect(t.description.length, t.name).toBeGreaterThan(30);
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.additionalProperties).toBe(false);
      for (const [k, v] of Object.entries(t.inputSchema.properties)) walk(v, `${t.name}.${k}`);
      expect(t._meta.khi_dung.length, t.name).toBeGreaterThan(0);
      expect(t._meta.khong_dung.length, t.name).toBeGreaterThan(0);
      expect(t._meta.vi_du.length, t.name).toBeGreaterThan(0);
      expect(t._meta.ton_luot, t.name).toBeTruthy();
      expect(t._meta.can_anh, t.name).toBeTruthy();
    }
  });

  it("ví dụ chỉ dùng tham số có trong lược đồ và đủ tham số bắt buộc", () => {
    for (const t of IMAGE_MANIFEST) {
      const known = Object.keys(t.inputSchema.properties);
      for (const v of t._meta.vi_du) {
        for (const k of Object.keys(v.goi)) expect(known, `${t.name}: ${v.noi}`).toContain(k);
        for (const r of t.inputSchema.required ?? []) expect(Object.keys(v.goi), `${t.name}: ${v.noi}`).toContain(r);
      }
    }
  });

  it("mục dẫn sang mục khác thì mục kia phải có thật", () => {
    const names = new Set(IMAGE_MANIFEST.map((t) => t.name));
    for (const t of IMAGE_MANIFEST) {
      for (const line of [...t._meta.khi_dung, ...t._meta.khong_dung, t.description]) {
        for (const m of line.matchAll(/\b(?:tao|gan|sua|luu|gui|hoi|bao|chuyen|xac|huy)_[a-z_]+\b/g)) {
          // tham số (so_phuong_an, mau_so...) không bắt đầu bằng các tiền tố này; tên lệnh thì phải có trong bản khai
          if (Object.keys(t.inputSchema.properties).includes(m[0])) continue;
          expect(names.has(m[0]), `${t.name} nhắc tới ${m[0]}`).toBe(true);
        }
      }
    }
  });

  it("chỉ lệnh tạo ảnh mới thuộc nhóm tốn lượt; ba lối ra không đổi dữ liệu", () => {
    for (const t of IMAGE_MANIFEST) {
      if (isControlTool(t.name)) {
        expect(t._meta.nhom).toBe("dieu_khien");
        expect(t.annotations.readOnlyHint).toBe(true);
      } else if (t._meta.nhom === "tao_anh") {
        expect(CREATE_TOOLS.has(t.name), t.name).toBe(true);
        expect(t.annotations.readOnlyHint).toBe(false);
      }
    }
    expect(OTHER_ABILITIES.length).toBeGreaterThan(3);
  });
});

describe("manifestFor: chỉ đưa cho AI lệnh mà người ra lệnh và bot này được dùng", () => {
  it("ba lối ra luôn có; lệnh thật chỉ khi được phép; giữ nguyên thứ tự của bản khai", () => {
    const only = manifestFor(new Set(["gan_logo_len_san_pham", "tao_catalog", "tinh_gia"]));
    expect(only.map((t) => t.name)).toEqual(["tao_catalog", "gan_logo_len_san_pham", "hoi_lai", "bao_khong_lam_duoc", "chuyen_tro_ly"]);
    expect(manifestFor(new Set()).map((t) => t.name)).toEqual(["hoi_lai", "bao_khong_lam_duoc", "chuyen_tro_ly"]);
  });

  it("cùng một bộ quyền thì cho ra đúng một chuỗi (phần đầu của yêu cầu gửi Anthropic giống nhau thì mới lưu đệm được)", () => {
    const allowed = new Set(IMAGE_MANIFEST.map((t) => t.name));
    expect(JSON.stringify(toAnalystTools(manifestFor(allowed)))).toBe(JSON.stringify(toAnalystTools(manifestFor(new Set([...allowed].reverse())))));
  });
});

describe("toAnalystTools: khai báo gửi cho AI", () => {
  const tools = toAnalystTools(IMAGE_MANIFEST);

  it("mục nào cũng có phần phân tích đứng ĐẦU và bắt buộc, kể cả lệnh không tham số", () => {
    for (const t of tools) {
      expect(Object.keys(t.inputSchema.properties)[0], t.name).toBe(ANALYSIS_KEY);
      expect(t.inputSchema.required?.[0], t.name).toBe(ANALYSIS_KEY);
    }
    const confirm = tools.find((t) => t.name === "xac_nhan")!;
    expect(Object.keys(confirm.inputSchema.properties)).toEqual([ANALYSIS_KEY]);
    const pick = tools.find((t) => t.name === "tao_thiet_ke_tu_catalog")!;
    expect(pick.inputSchema.required).toEqual([ANALYSIS_KEY, "chon"]);
  });

  it("không tham số nào của lệnh thật trùng tên với phần phân tích", () => {
    for (const t of IMAGE_MANIFEST) expect(Object.keys(t.inputSchema.properties), t.name).not.toContain(ANALYSIS_KEY);
  });

  it("phần phân tích bắt AI ghi vai của từng ảnh theo đúng các loại máy chủ đọc được", () => {
    const analysis = tools[0].inputSchema.properties[ANALYSIS_KEY];
    expect(analysis.required).toEqual(["yeu_cau", "can_cu", "anh", "chac_chan"]);
    expect(analysis.properties!.anh.items!.properties!.la.enum).toEqual([...IMAGE_KINDS]);
    expect(analysis.properties!.chac_chan.enum).toEqual(["cao", "vua", "thap"]);
  });

  it("lời mô tả gửi AI gói cả phần _meta: tốn lượt, ảnh, khi dùng, khi không dùng, ví dụ", () => {
    const t = IMAGE_MANIFEST.find((x) => x.name === "gan_logo_len_san_pham")!;
    const d = describeTool(t);
    expect(d).toContain(t.title);
    expect(d).toContain(t._meta.ton_luot);
    expect(d).toContain(t._meta.can_anh);
    expect(d).toContain("Dùng khi:");
    expect(d).toContain("KHÔNG dùng khi:");
    expect(d).toContain(t._meta.khong_dung[0]);
    expect(d).toContain(JSON.stringify(t._meta.vi_du[0].goi));
    expect(tools.find((x) => x.name === t.name)!.description).toBe(d);
  });

  it("lược đồ là JSON thuần (gửi được qua mạng, không có hàm hay giá trị undefined)", () => {
    expect(JSON.parse(JSON.stringify(tools))).toEqual(tools);
  });
});

describe("một lệnh cho nhiều logo đã có (D208)", () => {
  const tool = (name: string) => IMAGE_MANIFEST.find((t) => t.name === name)!;

  it("lệnh catalog và lệnh chọn mẫu theo số đều nhận danh sách logos (mảng tên), không bắt buộc", () => {
    for (const name of ["tao_catalog", "tao_thiet_ke_tu_catalog"]) {
      const t = tool(name);
      expect(t.inputSchema.properties.logos, name).toMatchObject({ type: "array", items: { type: "string" } });
      expect(t.inputSchema.required ?? [], name).not.toContain("logos");
      expect(t.inputSchema.properties.logos.description, name).toContain("ĐỦ");
    }
  });

  it('có ví dụ "làm cả 2 đi" cho cả hai lệnh, và ví dụ reply vào ảnh catalog để biết logo', () => {
    const many = (name: string) => tool(name)._meta.vi_du.filter((v) => Array.isArray(v.goi.logos) && (v.goi.logos as unknown[]).every((x) => typeof x === "string"));
    expect(many("tao_catalog").length).toBeGreaterThan(0);
    expect(many("tao_thiet_ke_tu_catalog").length).toBeGreaterThan(0);
    for (const v of [...many("tao_catalog"), ...many("tao_thiet_ke_tu_catalog")]) expect((v.goi.logos as string[]).length, v.noi).toBeGreaterThan(1);
    expect(tool("tao_thiet_ke_tu_catalog")._meta.vi_du.some((v) => /reply vào một ảnh catalog/.test(v.noi) && typeof v.goi.logo === "string")).toBe(true);
  });

  it("phần phân tích có ô viec_con_lai, không bắt buộc", () => {
    expect(ANALYSIS_SCHEMA.properties!.viec_con_lai).toEqual({ type: "string" });
    expect(ANALYSIS_SCHEMA.required).not.toContain("viec_con_lai");
  });
});
