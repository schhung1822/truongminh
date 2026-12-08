import { describe, expect, it } from "vitest";
import { articleSchema } from "@/app/(app)/admin/business/article-schema";
import { PROFILE_FIELDS, ROLE_INFO, visibilitiesFor, type AiRole } from "@/lib/knowledge/roles";
import { articleText, relevance, type Candidate } from "@/lib/knowledge/select";
import { ARTICLE_SEEDS, PROFILE_SEED } from "./knowledge-seed-data";

const asCandidate = (i: number): Candidate => {
  const a = ARTICLE_SEEDS[i];
  return { id: String(i), title: a.title, category: a.category, body: a.body, tags: a.tags, priority: a.priority, alwaysInclude: !!a.alwaysInclude, updatedAt: new Date(0) };
};

/** Bài mà vai này thật sự đọc được (đúng mức hiển thị và có vai). */
const forRole = (role: AiRole) => ARTICLE_SEEDS.map((a, i) => ({ a, i })).filter(({ a }) => visibilitiesFor(role).includes(a.visibility) && a.roles.includes(role));

describe("dữ liệu khởi đầu của kho kiến thức", () => {
  it("mỗi bài qua được kiểm tra của form bài kiến thức", () => {
    for (const a of ARTICLE_SEEDS) {
      const r = articleSchema.safeParse({ ...a, alwaysInclude: a.alwaysInclude ?? false, status: "ACTIVE", effectiveFrom: null });
      expect(r.success, `${a.title}: ${r.success ? "" : r.error.issues[0]?.message}`).toBe(true);
    }
  });

  it("tiêu đề không trùng nhau (tiêu đề là khóa để lệnh nạp nhận ra bài đã có)", () => {
    const titles = ARTICLE_SEEDS.map((a) => a.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("bài nào cũng có ít nhất một vai AI đọc được, không gán vai vô ích", () => {
    for (const a of ARTICLE_SEEDS) {
      expect(a.roles.length, a.title).toBeGreaterThan(0);
      // bài NỘI BỘ mà gán vai viết chữ cho khách thì vai đó không bao giờ đọc được: dấu hiệu chọn nhầm mức
      for (const role of a.roles) expect(visibilitiesFor(role), `${a.title} gán ${role}`).toContain(a.visibility);
    }
  });

  it("nội dung là chữ thường, không Markdown", () => {
    for (const a of ARTICLE_SEEDS) expect(a.body, a.title).not.toMatch(/\*\*|^#{1,6} |`/m);
  });

  it("từng bài đủ nhỏ để lọt ngân sách của mọi vai được gán", () => {
    for (const a of ARTICLE_SEEDS) for (const role of a.roles) expect(articleText(a).length, `${a.title} / ${role}`).toBeLessThanOrEqual(ROLE_INFO[role].budgetChars / 2);
  });

  it("các bài luôn kèm của mỗi vai cộng lại không quá nửa ngân sách, còn chỗ cho bài theo câu hỏi", () => {
    for (const role of Object.keys(ROLE_INFO) as AiRole[]) {
      const always = forRole(role).filter(({ a }) => a.alwaysInclude);
      const total = always.reduce((n, { a }) => n + articleText(a).length + 2, 0);
      expect(total, role).toBeLessThanOrEqual(ROLE_INFO[role].budgetChars / 2);
    }
  });

  it("hồ sơ chỉ dùng trường có thật và không để trống", () => {
    const keys = PROFILE_FIELDS.map((f) => f.key as string);
    for (const [key, f] of Object.entries(PROFILE_SEED)) {
      expect(keys, key).toContain(key);
      expect(f.value.trim().length, key).toBeGreaterThan(0);
    }
  });

  // Khi vượt ngân sách, bài được chọn theo điểm liên quan: câu hỏi hay gặp phải kéo đúng bài lên đầu.
  it.each([
    ["xưởng nhận tối thiểu bao nhiêu cái một mẫu", "Số lượng tối thiểu mỗi đơn"],
    ["khách hỏi in pet có bền không giặt có bong không", "In PET kỹ thuật số (DTF, decal ép nhiệt)"],
    ["thêu logo có chân keo ép lên mũ được không", "Thêu vi tính và thêu ép chân keo"],
    ["in chuyển nhiệt nguyên cây vải cần chất liệu gì", "In chuyển nhiệt"],
    ["khắc laser đục lỗ trên áo lông vũ", "Decal chuyển nhiệt và khắc laser"],
    ["mã số thuế công ty để xuất hóa đơn", "Thông tin pháp lý công ty (làm hợp đồng, hóa đơn)"],
    ["BTP nghĩa là gì", "Giải thích từ ngữ hay dùng trong xưởng"],
    ["xưởng có bán mực dtf và màng pet không", "Cung cấp nguyên phụ liệu ngành in PET"],
    // các câu dưới chỉ khớp nhờ từ đồng nghĩa và ý hỏi (lib/knowledge/synonyms.ts)
    ["shop em muốn in 30 áo thôi có nhận không ạ", "Số lượng tối thiểu mỗi đơn"],
    ["bên mình có in lụa không", "In lưới cao cấp (in lụa): các kiểu in"],
    ["ép đề can lên áo phao được không", "Decal chuyển nhiệt và khắc laser"],
    ["hàng btp thì in được kiểu nào", "Xưởng nhận hàng ở dạng nào: cây vải, bán thành phẩm, thành phẩm"],
    ["xưởng ở đâu vậy em", "Liên hệ với xưởng"],
  ])('câu "%s" xếp bài "%s" trong ba bài liên quan nhất của trợ lý sale', (question, title) => {
    const ranked = forRole("SALE_ASSISTANT")
      .map(({ a, i }) => ({ title: a.title, score: relevance(question, asCandidate(i)) }))
      .sort((x, y) => y.score - x.score)
      .slice(0, 3)
      .map((x) => x.title);
    expect(ranked).toContain(title);
  });
});
