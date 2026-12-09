import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { addDays } from "@/lib/stats/range";
import { todayKey } from "@/lib/jobs/limits";
import { LEARN_WINDOW_DAYS, scheduleOf } from "@/lib/zalo/care";
import { scheduleModeOf } from "@/lib/zalo/care-learn";
import { loadCareStats, measureDuePosts } from "@/lib/zalo/care-stats-load";
import { getZaloSettings } from "@/lib/zalo/settings";
import { zonedStartOfDay } from "@/lib/time";
import { CareBoard, type AssetVM, type GroupVM, type PostVM } from "./care-board";

export const metadata: Metadata = { title: "Kịch bản chăm sóc" };

/** Số ngày tính hiệu quả ở tab Hiệu quả và ở danh sách nhóm: cùng khoảng với số liệu hệ thống dùng để tự chỉnh lịch (D152). */
const STATS_DAYS = LEARN_WINDOW_DAYS;

const fileUrl = (p: string | null | undefined) => (p ? `/api/files/${p.split("/").map(encodeURIComponent).join("/")}` : null);

/** Tư liệu đang gắn với một bài: thư viện, mẫu Pinterest (D139) hoặc ảnh xưởng đã tạo. */
function mediaOf(p: {
  asset: { id: string; kind: string; title: string; path: string } | null;
  pin: { id: string; title: string | null; sourceImageUrl: string; board: { name: string } } | null;
  image: { id: string; finalPath: string | null } | null;
}): PostVM["media"] {
  if (p.asset) return { value: `asset:${p.asset.id}`, kind: p.asset.kind === "VIDEO" ? "VIDEO" : "IMAGE", label: p.asset.title, url: p.asset.kind === "IMAGE" ? fileUrl(p.asset.path) : null };
  // url của mẫu Pinterest là ảnh gốc trên CDN của Pinterest; bảng tự đổi sang bản thu nhỏ khi hiển thị (PinThumb)
  if (p.pin) return { value: `pin:${p.pin.id}`, kind: "IMAGE", label: p.pin.title?.trim() || `Mẫu Pinterest · ${p.pin.board.name}`, url: p.pin.sourceImageUrl };
  if (p.image) return { value: `image:${p.image.id}`, kind: "IMAGE", label: "Ảnh mẫu đã tạo", url: fileUrl(p.image.finalPath) };
  return null;
}

export default async function CarePage({ searchParams }: { searchParams: Promise<{ nhom?: string }> }) {
  const user = await requireUser();
  const s = await getZaloSettings();

  if (!s.enabled || !s.care) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Kịch bản chăm sóc</h1>
        <p className="text-muted-foreground">
          Kịch bản chăm sóc đang tắt.{" "}
          {user.role === "ADMIN" ? (
            <>
              Bật ở <Link href="/admin/connections/zalo/settings?muc=cham-soc" className="underline">Kết nối &gt; Zalo &gt; Cài đặt chung &gt; Chăm sóc nhóm</Link>.
            </>
          ) : (
            "Báo quản trị viên nếu cần dùng."
          )}
        </p>
      </div>
    );
  }

  const { nhom } = await searchParams;
  const tz = getEnv().APP_TIMEZONE;
  const today = todayKey();
  const since = zonedStartOfDay(addDays(today, -2), tz)!;
  const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  const sentFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: tz, dateStyle: "short", timeStyle: "short" });

  const [groups, assets] = await Promise.all([
    db.zaloGroup.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        posts: {
          where: { scheduledAt: { gte: since } },
          orderBy: { scheduledAt: "asc" },
          include: {
            asset: true,
            image: { select: { id: true, finalPath: true } },
            pin: { select: { id: true, title: true, sourceImageUrl: true, board: { select: { name: true } } } },
          },
        },
      },
    }),
    db.zaloAsset.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
  ]);
  // Tự đo (D152): bài nào đăng đã đủ 24 giờ thì ghi kết quả vào bài, để số liệu không mất khi dọn tin nhắn cũ. Lỗi thì bỏ qua.
  await measureDuePosts(groups.map((g) => g.id)).catch(() => 0);
  // số liệu phản hồi không lấy được (ví dụ máy chủ chưa chạy migration) thì trang vẫn mở, chỉ tab Hiệu quả trống
  const stats = await loadCareStats({ groupIds: groups.map((g) => g.id), days: STATS_DAYS }).catch(() => null);

  // lịch hệ thống sẽ dùng cho ba ngày tới, tính bằng đúng hàm của lúc lên kịch bản
  const nextDays = [1, 2, 3].map((i) => addDays(today, i));
  const dayFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit" });
  const groupVMs: GroupVM[] = groups.map((g) => {
    const st = stats?.get(g.id);
    const plan = scheduleOf(g, st, nextDays);
    return {
      id: g.id,
      name: g.name,
      insight: g.insight ?? "",
      careEnabled: g.careEnabled,
      postsPerDay: g.postsPerDay,
      scheduleMode: scheduleModeOf(g.scheduleMode),
      fixedTimes: (g.fixedTimes ?? "").split(",").filter(Boolean).join(", "),
      learned: g.learnedInsight ? { text: g.learnedInsight, at: g.learnedAt ? sentFmt.format(g.learnedAt) : null, posts: g.learnedPosts } : null,
      measured: st?.measured.length ?? 0,
      schedule: {
        mode: plan.mode,
        days: plan.days.map((d) => ({ date: d.date, label: dayFmt.format(new Date(`${d.date}T00:00:00Z`)), times: d.times, trial: d.trial })),
        why: plan.why,
        hours: plan.hours.filter((h) => h.posts > 0).map((h) => ({ hour: h.hour, posts: h.posts, withReply: h.withReply })),
      },
      posts: g.posts.map((p) => ({
        id: p.id,
        date: dateFmt.format(p.scheduledAt),
        time: timeFmt.format(p.scheduledAt),
        kind: p.kind,
        text: p.text,
        status: p.status,
        reason: p.reason,
        error: p.error,
        topic: p.topic,
        aiGenerated: p.aiGenerated,
        edited: !!p.editedAt,
        sentAt: p.sentAt ? sentFmt.format(p.sentAt) : null,
        media: mediaOf(p),
        result: st?.results.get(p.id) ?? null,
      })),
      stats: st
        ? {
            ...st.summary,
            best: st.best.slice(0, 5).map((b) => ({ id: b.id, text: b.text, replies: b.replies, sentAt: sentFmt.format(b.sentAt), topic: b.topic })),
          }
        : null,
    };
  });

  const assetVMs: AssetVM[] = assets.map((a) => ({
    id: a.id,
    kind: a.kind === "VIDEO" ? "VIDEO" : "IMAGE",
    title: a.title,
    description: a.description,
    url: a.kind === "IMAGE" ? fileUrl(a.path) : null,
    sizeMb: Math.round((a.sizeBytes / 1024 / 1024) * 10) / 10,
  }));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Kịch bản chăm sóc nhóm Zalo</h1>
        <p className="text-sm text-muted-foreground">
          AI lên lịch đăng bài cho từng nhóm theo mô tả nhóm, thời tiết, dịp lễ và những bài nhóm hay phản hồi. Bạn xem, sửa rồi đăng
          {s.careAutoRun ? ", hoặc để máy chủ tự đăng đúng giờ." : " (chưa bật tự đăng đúng giờ)."}{" "}
          <Link href="/zalo/guide#cham-soc" className="underline underline-offset-4">
            Xem hướng dẫn
          </Link>
        </p>
      </div>
      <CareBoard
        groups={groupVMs}
        assets={assetVMs}
        autoRun={s.careAutoRun}
        timeZone={tz}
        today={today}
        recording={s.inbox || s.agent}
        statsDays={STATS_DAYS}
        initialGroupId={groupVMs.some((g) => g.id === nhom) ? nhom! : null}
      />
    </div>
  );
}
