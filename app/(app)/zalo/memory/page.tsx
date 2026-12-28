import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { isMemoryKind, memorySourceOf } from "@/lib/zalo/agent/memory";
import { basisOf, insightSourceOf, isInsightAspect } from "@/lib/zalo/agent/insight";
import { memoryGroupsWhere } from "@/lib/zalo/agent/memory-store";
import { isEnabledGroupMode } from "@/lib/zalo/personal/keep";
import { getZaloSettings } from "@/lib/zalo/settings";
import { MemoryBoard, type GroupItem, type GroupMemory } from "./memory-board";

export const metadata: Metadata = { title: "Trí nhớ nhóm" };

const OLD_NOTES = 50;
const DAYS_SHOWN = 60;

export default async function MemoryPage({ searchParams }: { searchParams: Promise<{ nhom?: string | string[] }> }) {
  const user = await requireUser();
  const admin = user.role === "ADMIN";
  const [{ nhom }, s, groups] = await Promise.all([
    searchParams,
    getZaloSettings(),
    db.zaloContact.findMany({
      where: memoryGroupsWhere(user),
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, agentMode: true, memoryOn: true, memoryReadAt: true, learnedInsight: true, insightAt: true, account: { select: { name: true } }, _count: { select: { memories: { where: { status: "ACTIVE" } } } } },
    }),
  ]);
  const picked = groups.find((g) => g.id === nhom) ?? groups.find((g) => g._count.memories > 0) ?? groups[0] ?? null;

  const [notes, old, days, insights] = picked
    ? await Promise.all([
        db.zaloMemory.findMany({ where: { contactId: picked.id, status: "ACTIVE" }, orderBy: { saidAt: "desc" } }),
        db.zaloMemory.findMany({ where: { contactId: picked.id, status: { not: "ACTIVE" } }, orderBy: { updatedAt: "desc" }, take: OLD_NOTES }),
        db.zaloMemoryDay.findMany({ where: { contactId: picked.id }, orderBy: { day: "desc" }, take: DAYS_SHOWN }),
        db.zaloInsight.findMany({ where: { contactId: picked.id }, orderBy: { saidAt: "desc" } }),
      ])
    : [[], [], [], []];

  const tz = getEnv().APP_TIMEZONE;
  const dateFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" });
  const timeFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const dayFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const noteVM = (n: (typeof notes)[number]) => ({
    id: n.id,
    kind: isMemoryKind(n.kind) ? n.kind : ("TIN" as const),
    person: n.person,
    text: n.text,
    source: memorySourceOf(n.source),
    byName: n.byName,
    done: n.status === "DONE",
    date: dateFmt.format(n.saidAt),
  });
  const insightVM = (status: string) =>
    insights.flatMap((x) => (x.status === status && isInsightAspect(x.aspect) ? [{ id: x.id, aspect: x.aspect, text: x.text, source: insightSourceOf(x.source), byName: x.byName, basis: basisOf(x.basis).map((b) => b.label) }] : []));
  const list: GroupItem[] = groups.map((g) => ({ id: g.id, name: g.displayName, notes: g._count.memories, internal: g.agentMode === "INTERNAL", active: isEnabledGroupMode(g.agentMode) && g.memoryOn }));
  const current: GroupMemory | null = picked && {
    id: picked.id,
    name: picked.displayName,
    account: picked.account?.name ?? null,
    mode: isEnabledGroupMode(picked.agentMode) ? picked.agentMode : null,
    memoryOn: picked.memoryOn,
    readAt: picked.memoryReadAt ? timeFmt.format(picked.memoryReadAt) : null,
    insights: { items: insightVM("ACTIVE"), dropped: insightVM("REJECTED"), writtenAt: picked.insightAt ? timeFmt.format(picked.insightAt) : null, oldText: picked.learnedInsight ?? "" },
    notes: notes.map(noteVM),
    old: old.map(noteVM),
    days: days.map((d) => ({ day: d.day, label: dayFmt.format(new Date(`${d.day}T00:00:00Z`)), text: d.text })),
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Trí nhớ nhóm</h1>
        <p className="text-sm text-muted-foreground">
          Những điều trợ lý Zalo nhớ lâu dài về từng nhóm. Trợ lý tự ghi sau khi nhóm nói chuyện, hoặc khi có người nhờ &quot;nhớ giúp&quot;; với nhóm khách còn viết chân dung khách. Sửa và xóa chỉ làm được ở trang này.
        </p>
      </div>
      {(!s.enabled || !s.agent) && <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">Trợ lý Zalo đang tắt ở Cài đặt chung nên không đọc tin mới.</p>}
      {current ? (
        <MemoryBoard key={current.id} groups={list} current={current} admin={admin} />
      ) : (
        <p className="text-muted-foreground">
          Chưa có nhóm Zalo cá nhân nào bật trợ lý.{" "}
          {admin && (
            <>
              Bật ở <Link href="/admin/connections/zalo" className="underline">Bot Zalo</Link>, phần Zalo cá nhân.
            </>
          )}
        </p>
      )}
    </div>
  );
}
