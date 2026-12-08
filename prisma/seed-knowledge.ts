// Nạp nội dung khởi đầu cho kho kiến thức: hồ sơ doanh nghiệp và các bài kiến thức (prisma/knowledge-seed-data.ts).
// Chạy: npm run db:seed-knowledge            (thêm phần còn thiếu, đưa vào dùng ngay)
//       npm run db:seed-knowledge -- --dry-run   chỉ in kế hoạch, không ghi gì
//       npm run db:seed-knowledge -- --draft     bài mới ở trạng thái NHÁP để admin duyệt rồi mới bật
//       npm run db:seed-knowledge -- --overwrite ghi đè cả bài trùng tiêu đề (mất phần admin đã sửa ở các bài đó)
// An toàn khi chạy lại: trường hồ sơ đã có nội dung thì giữ nguyên, bài trùng tiêu đề thì bỏ qua (trừ khi --overwrite).
// Không đụng tới tên xưởng (settings.workshopName), thông số tính giá, hay bài nào không nằm trong file dữ liệu.
import "dotenv/config";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { articleSchema, firstIssue, normalizeArticle } from "../app/(app)/admin/business/article-schema";
import { PrismaClient, type Prisma } from "../generated/prisma/client";
import { AI_ROLES, PROFILE_FIELDS, ROLE_INFO, visibilitiesFor, type AiRole } from "../lib/knowledge/roles";
import { articleText } from "../lib/knowledge/select";
import { ARTICLE_SEEDS, PROFILE_SEED } from "./knowledge-seed-data";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Thiếu DATABASE_URL trong .env");
const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const DRAFT = args.has("--draft");
const OVERWRITE = args.has("--overwrite");
const PROFILE_ID = "main"; // trùng PROFILE_ID ở lib/knowledge/index.ts (file đó "server-only" nên không import được ở đây)

async function seedProfile() {
  const row = await db.businessProfile.findUnique({ where: { id: PROFILE_ID } });
  const visibility: Record<string, unknown> = row?.visibility && typeof row.visibility === "object" ? { ...(row.visibility as Record<string, unknown>) } : {};
  const data: Record<string, string> = {};
  for (const f of PROFILE_FIELDS) {
    const seed = PROFILE_SEED[f.key];
    if (!seed) continue;
    if (row?.[f.key]?.trim()) {
      console.log(`  giữ nguyên  ${f.label} (đã có nội dung)`);
      continue;
    }
    data[f.key] = seed.value;
    visibility[f.key] = seed.visibility;
    console.log(`  điền        ${f.label} [${seed.visibility}]`);
  }
  const empty = PROFILE_FIELDS.filter((f) => !PROFILE_SEED[f.key] && !row?.[f.key]?.trim()).map((f) => f.label);
  if (empty.length) console.log(`  còn trống (tài liệu không có, xưởng tự điền): ${empty.join(", ")}`);
  if (DRY || Object.keys(data).length === 0) return;
  const json = visibility as Prisma.InputJsonValue;
  await db.businessProfile.upsert({ where: { id: PROFILE_ID }, create: { id: PROFILE_ID, ...data, visibility: json }, update: { ...data, visibility: json } });
}

async function seedArticles() {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const seed of ARTICLE_SEEDS) {
    const parsed = articleSchema.safeParse({ ...seed, alwaysInclude: seed.alwaysInclude ?? false, status: DRAFT ? "DRAFT" : "ACTIVE", effectiveFrom: null });
    if (!parsed.success) throw new Error(`Bài "${seed.title}" không hợp lệ: ${firstIssue(parsed.error)}`);
    const a = normalizeArticle(parsed.data);
    const data = { title: a.title, category: a.category, body: a.body, visibility: a.visibility, tags: a.tags as Prisma.InputJsonValue, priority: a.priority, alwaysInclude: a.alwaysInclude };

    const existing = await db.knowledgeArticle.findFirst({ where: { title: a.title }, select: { id: true } });
    if (existing && !OVERWRITE) {
      skipped++;
      continue;
    }
    console.log(`  ${existing ? "ghi đè" : "thêm  "}  [${a.visibility}] ${a.title}`);
    if (DRY) {
      if (existing) updated++;
      else created++;
      continue;
    }
    if (existing) {
      // ghi đè nội dung, giữ nguyên trạng thái admin đang đặt
      await db.$transaction([
        db.knowledgeArticle.update({ where: { id: existing.id }, data }),
        db.knowledgeArticleRole.deleteMany({ where: { articleId: existing.id } }),
        db.knowledgeArticleRole.createMany({ data: a.roles.map((role) => ({ articleId: existing.id, role })) }),
      ]);
      updated++;
    } else {
      await db.knowledgeArticle.create({ data: { ...data, status: a.status, roles: { create: a.roles.map((role) => ({ role })) } } });
      created++;
    }
  }
  console.log(`  ${DRY ? "Sẽ thêm" : "Đã thêm"} ${created} bài, ghi đè ${updated} bài, bỏ qua ${skipped} bài đã có.`);
}

/** So tổng số ký tự bài ĐANG DÙNG của từng vai với ngân sách: vượt thì AI chỉ nhận các bài liên quan nhất tới câu hỏi. */
async function reportBudgets() {
  const rows = await db.knowledgeArticle.findMany({ where: { status: "ACTIVE" }, select: { title: true, body: true, visibility: true, roles: { select: { role: true } } } });
  for (const role of AI_ROLES as readonly AiRole[]) {
    const mine = rows.filter((r) => visibilitiesFor(role).includes(r.visibility) && r.roles.some((x) => x.role === role));
    const total = mine.reduce((n, r) => n + articleText(r).length + 2, 0);
    const setting = await db.setting.findUnique({ where: { key: `knowledge.budget.${role}` } });
    const budget = typeof setting?.value === "number" ? setting.value : ROLE_INFO[role].budgetChars;
    const verdict = total <= budget ? "vừa ngân sách, AI đọc đủ mọi bài" : "vượt ngân sách, mỗi lượt AI chỉ nhận các bài liên quan nhất";
    console.log(`  ${ROLE_INFO[role].label}: ${mine.length} bài, ${total.toLocaleString("vi-VN")} ký tự / ngân sách ${budget.toLocaleString("vi-VN")} (${verdict})`);
  }
}

async function main() {
  console.log(`Kho kiến thức${DRY ? " (chạy thử, không ghi gì)" : ""}:`);
  console.log("Hồ sơ doanh nghiệp:");
  await seedProfile();
  console.log(`Bài kiến thức (${ARTICLE_SEEDS.length} bài trong file dữ liệu${DRAFT ? ", bài mới là NHÁP" : ""}):`);
  await seedArticles();
  console.log("Ngân sách ký tự theo vai AI (tính trên các bài đang dùng trong CSDL):");
  await reportBudgets();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
