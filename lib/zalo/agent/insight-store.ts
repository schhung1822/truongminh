import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { loadCustomerHistory } from "./history";
import { basisOf, dayRef, FACT_REF, insightLines, insightSourceOf, isInsightAspect, oldPortraitLine, type Insight, type InsightBasis, type NewInsight } from "./insight";
import { memoryKey } from "./memory";
import { rankMaterials } from "./plan";

/**
 * Đọc và ghi chân dung nhóm khách (D216, quy tắc ở insight.ts). Như trí nhớ: mọi truy vấn khóa theo đúng một nhóm, chân dung của nhóm này
 * không bao giờ được đọc ở nhóm khác.
 */

type Row = { id: string; aspect: string; text: string; source: string; status: string; saidAt: Date; basis: Prisma.JsonValue };
export type StoredInsight = Insight & { id: string; rejected: boolean; basis: InsightBasis[] };

function toInsight(r: Row): StoredInsight | null {
  if (!isInsightAspect(r.aspect)) return null;
  return { id: r.id, aspect: r.aspect, text: r.text, source: insightSourceOf(r.source), saidAt: r.saidAt, rejected: r.status === "REJECTED", basis: basisOf(r.basis) };
}

/** Mọi ý của nhóm, kể cả ý nhân viên đã bỏ (rejected). */
export async function loadInsights(contactId: string): Promise<StoredInsight[]> {
  const rows = await db.zaloInsight.findMany({ where: { contactId }, orderBy: { saidAt: "desc" }, take: 200 });
  return rows.map(toInsight).filter((x): x is StoredInsight => !!x);
}

/**
 * Chân dung của nhiều nhóm, mỗi nhóm một danh sách dòng, CHỈ gồm các mục dùng được trong nhóm khách. Nhóm chưa có chân dung thì tạm dùng
 * nhận xét kiểu cũ. Dùng cho lời dặn của trợ lý, kịch bản chăm sóc và hộp quản lý nhóm.
 */
export async function portraitsOf(groups: readonly { id: string; learnedInsight: string | null }[]): Promise<Map<string, string[]>> {
  if (groups.length === 0) return new Map();
  const rows = await db.zaloInsight.findMany({ where: { contactId: { in: groups.map((g) => g.id) }, status: "ACTIVE" } });
  const byGroup = new Map<string, Insight[]>();
  for (const r of rows) {
    const x = toInsight(r);
    if (x) byGroup.set(r.contactId, [...(byGroup.get(r.contactId) ?? []), x]);
  }
  return new Map(groups.map((g) => [g.id, byGroup.has(g.id) ? insightLines(byGroup.get(g.id)!) : oldPortraitLine(g.learnedInsight)]));
}

export async function portraitOf(group: { id: string; learnedInsight: string | null }): Promise<string[]> {
  return (await portraitsOf([group])).get(group.id) ?? [];
}

/**
 * Một điều đã nhớ (hoặc nhật ký một ngày) vừa bị xóa hay sửa trên web: ý AI rút ra từ nó cũng phải bỏ, và chữ trích điều đó không được nằm
 * lại ở căn cứ của các ý khác. Xóa mốc đã viết để lượt quét kế tiếp viết lại chân dung từ những gì còn lại.
 */
export async function forgetSource(contactId: string, ref: string): Promise<void> {
  const hit = (await loadInsights(contactId)).filter((x) => x.basis.some((b) => b.ref === ref));
  if (hit.length === 0) return;
  const kept = hit.filter((x) => x.source === "STAFF" || x.rejected);
  await db.$transaction([
    db.zaloInsight.deleteMany({ where: { contactId, id: { in: hit.filter((x) => !kept.includes(x)).map((x) => x.id) } } }),
    ...kept.map((x) => db.zaloInsight.updateMany({ where: { id: x.id, contactId }, data: { basis: x.basis.filter((b) => b.ref !== ref) } })),
    db.zaloContact.update({ where: { id: contactId }, data: { insightAt: null } }),
  ]);
}

/**
 * Thay các ý AI viết bằng bản mới. Trong lúc AI viết, trên web có thể vừa có người xóa trí nhớ, sửa điều gốc hay bỏ một ý: các mốc lúc bắt
 * đầu không còn như cũ thì bỏ cả lượt (trả null); căn cứ không còn hoặc đã đổi chữ thì bỏ ý đó. Ý giữ nguyên câu chữ thì giữ nguyên dòng.
 */
export async function replaceInsights(input: { contactId: string; items: readonly NewInsight[]; notes: ReadonlyMap<string, string>; seen: { memoryReadAt: Date | null; insightAt: Date | null }; startedAt: Date }): Promise<{ added: number; removed: number } | null> {
  const { contactId } = input;
  return db.$transaction(async (tx) => {
    const claimed = await tx.zaloContact.updateMany({
      where: { id: contactId, memoryOn: true, agentMode: "CUSTOMER", memoryReadAt: input.seen.memoryReadAt, insightAt: input.seen.insightAt },
      // mốc là lúc BẮT ĐẦU viết: điều được ghi trong lúc AI viết vẫn tính là mới cho lần sau
      data: { insightAt: input.startedAt, learnedInsight: null, learnedAt: null },
    });
    if (claimed.count === 0) return null;
    const [notes, days, rows] = await Promise.all([
      tx.zaloMemory.findMany({ where: { contactId }, select: { id: true, text: true } }),
      tx.zaloMemoryDay.findMany({ where: { contactId }, select: { day: true } }),
      tx.zaloInsight.findMany({ where: { contactId } }),
    ]);
    const alive = new Set([FACT_REF, ...notes.filter((n) => input.notes.get(n.id) === n.text).map((n) => n.id), ...days.map((d) => dayRef(d.day))]);
    const fixed = new Set(rows.filter((r) => r.status === "REJECTED" || r.source === "STAFF").map((r) => memoryKey(r.text)));
    const items = input.items.filter((x) => x.basis.every((b) => alive.has(b.ref)) && !fixed.has(memoryKey(x.text)));
    const old = rows.filter((r) => r.status === "ACTIVE" && r.source !== "STAFF");
    const same = (x: NewInsight) => old.find((r) => r.aspect === x.aspect && memoryKey(r.text) === memoryKey(x.text));
    const keep = new Set<string>();
    let added = 0;
    for (const x of items) {
      const data = { text: x.text, source: x.source, basis: x.basis, saidAt: x.saidAt ?? input.startedAt };
      const row = same(x);
      if (row) {
        keep.add(row.id);
        await tx.zaloInsight.update({ where: { id: row.id }, data });
      } else {
        await tx.zaloInsight.create({ data: { ...data, contactId, aspect: x.aspect } });
        added++;
      }
    }
    const gone = old.filter((r) => !keep.has(r.id)).map((r) => r.id);
    if (gone.length > 0) await tx.zaloInsight.deleteMany({ where: { id: { in: gone } } });
    return { added, removed: gone.length };
  });
}

const TALK_DAYS = 30;

/** Sự thật về nhóm lấy thẳng từ hệ thống, mỗi điều một dòng: AI dẫn làm căn cứ, không phải đoán từ lời nói. */
export async function insightFacts(group: { id: string; customerId: string | null }, day: (d: Date) => string, now: number): Promise<string[]> {
  const [customer, history, talk] = await Promise.all([
    group.customerId ? db.customer.findUnique({ where: { id: group.customerId }, select: { note: true, brands: { select: { name: true }, take: 12 } } }) : null,
    group.customerId ? loadCustomerHistory(group.customerId) : null,
    db.zaloMessage.groupBy({
      by: ["senderName"],
      where: { contactId: group.id, direction: "IN", createdAt: { gte: new Date(now - TALK_DAYS * 86400_000) } },
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 6,
    }),
  ]);
  const facts: string[] = [];
  const add = (label: string, items: (string | null | undefined)[]) => {
    const list = [...new Set(items.map((x) => x?.trim()).filter((x): x is string => !!x))];
    if (list.length > 0) facts.push(`${label}: ${list.join(", ")}`);
  };
  add("Thương hiệu trong thư mục khách", customer?.brands.map((b) => b.name) ?? []);
  if (history) {
    add("Chất liệu từng ưng, ưng nhiều đứng trước", rankMaterials(history.signals).slice(0, 6).map((m) => `${m.code} ${m.name}`));
    add("Kiểu cách điệu đã lưu vào Yêu thích", history.favorites.styles.slice(0, 8).map((s) => s.name));
    add("Sản phẩm đã làm ảnh thiết kế, mới nhất trước", history.sessions.map((s) => s.productType).slice(0, 12));
    if (history.sessions.length > 0) facts.push(`Đã làm ${history.sessions.length} phiên ảnh, gần nhất ${day(history.sessions[0].createdAt)}`);
  }
  add("Ghi chú của người bán", [customer?.note]);
  add(`Số tin mỗi người nhắn trong ${TALK_DAYS} ngày qua`, talk.filter((t) => t.senderName).map((t) => `${t.senderName} ${t._count._all}`));
  return facts;
}
