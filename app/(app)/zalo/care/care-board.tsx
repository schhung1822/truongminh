"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangleIcon,
  BarChart3Icon,
  CalendarDaysIcon,
  CheckCheckIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  FilmIcon,
  ImageIcon,
  LibraryIcon,
  Loader2Icon,
  MessageCircleIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  SendIcon,
  Settings2Icon,
  SparklesIcon,
  Trash2Icon,
  UploadIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { PinLibraryBrowser, usePinLibrary } from "@/components/pinterest/pin-library";
import { PinThumb } from "@/components/pinterest/pin-thumb";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { parseFixedTimes } from "@/lib/zalo/care-learn";
import { topicLabel } from "@/lib/zalo/care-topics";
import type { Bucket } from "@/lib/zalo/care-stats";
import {
  addPostAction,
  approveGroupAction,
  approvePostAction,
  clearLearnedAction,
  deleteAssetAction,
  deletePostAction,
  generateAllPlansAction,
  generatePlanAction,
  listMediaPicksAction,
  publishPostAction,
  relearnGroupAction,
  runDueAction,
  saveGroupCareAction,
  skipPostAction,
  updatePostAction,
  type MediaPick,
} from "./actions";

export type PostVM = {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  kind: "TEXT" | "IMAGE" | "VIDEO";
  text: string;
  status: "PLANNED" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";
  reason: string | null;
  error: string | null;
  topic: string | null;
  aiGenerated: boolean;
  edited: boolean;
  sentAt: string | null;
  /** value: "asset:<id>" (thư viện), "pin:<id>" (mẫu Pinterest, url là ảnh gốc trên CDN của Pinterest) hoặc "image:<id>" (ảnh xưởng đã tạo) */
  media: { value: string; kind: "IMAGE" | "VIDEO"; label: string; url: string | null } | null;
  /** phản hồi của khách sau bài (chỉ bài đã đăng trong khoảng tính hiệu quả) */
  result: { replies: number; people: number; firstReplyMin: number | null } | null;
  /** nhóm bật duyệt trước khi đăng (D180): bài đang chờ duyệt hay đã duyệt */
  approval: "NOT_NEEDED" | "WAITING" | "APPROVED";
  /** bài mang logo khách: phiên ảnh đang dựng hoặc đã dựng */
  sessionId: string | null;
};
export type GroupStatsVM = {
  posts: number;
  withReply: number;
  replies: number;
  people: number;
  byTopic: Bucket[];
  bySlot: Bucket[];
  byKind: Bucket[];
  best: { id: string; text: string; replies: number; sentAt: string; topic: string | null }[];
};
/** Lịch hệ thống sẽ dùng cho nhóm trong vài ngày tới, kèm lý do (D152). Tính ở máy chủ bằng đúng hàm của lúc lên kịch bản. */
export type ScheduleVM = {
  mode: "AUTO" | "FIXED";
  days: { date: string; label: string; times: string[]; trial: string | null }[];
  why: string[];
  /** các giờ đã từng đăng: số bài và số bài có phản hồi */
  hours: { hour: number; posts: number; withReply: number }[];
};
export type GroupVM = {
  id: string;
  name: string;
  insight: string;
  careEnabled: boolean;
  postsPerDay: number;
  /** số bài mỗi tuần; null = đăng theo ngày */
  postsPerWeek: number | null;
  requireApproval: boolean;
  logoPosts: boolean;
  /** nhóm của tài khoản Zalo cá nhân (D180); null = nhóm của bot. hasLogo = thư mục khách đã có logo */
  personal: { account: string; hasLogo: boolean } | null;
  scheduleMode: "AUTO" | "FIXED";
  /** các giờ cố định đã lưu, dạng "08:00, 20:00" */
  fixedTimes: string;
  /** bài học hệ thống tự rút từ các bài đã đăng; null = chưa có */
  learned: { text: string; at: string | null; posts: number } | null;
  /** số bài đã đăng trong khoảng tính hiệu quả */
  measured: number;
  schedule: ScheduleVM;
  posts: PostVM[];
  stats: GroupStatsVM | null;
};
export type AssetVM = { id: string; kind: "IMAGE" | "VIDEO"; title: string; description: string | null; url: string | null; sizeMb: number };

type R = { error?: string; ok?: string };

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  function act<T extends R>(fn: () => Promise<T>, after?: (r: T) => void) {
    start(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else if (r.ok) toast.success(r.ok);
      if (!r.error) after?.(r);
      router.refresh();
    });
  }
  return { act, pending };
}

/** "Thứ hai, 07/12" kèm "Hôm nay"/"Ngày mai"/"Hôm qua" khi gần. */
function dayTitle(d: string, today: string): { main: string; hint: string | null } {
  const dt = new Date(`${d}T12:00:00`);
  const main = dt.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit" });
  const diff = Math.round((dt.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400_000);
  const hint = diff === 0 ? "Hôm nay" : diff === 1 ? "Ngày mai" : diff === -1 ? "Hôm qua" : null;
  return { main, hint };
}

const pct = (b: { posts: number; withReply: number }) => (b.posts ? Math.round((b.withReply / b.posts) * 100) : 0);

/* ================================================================== */

export function CareBoard({
  groups,
  assets,
  autoRun,
  timeZone,
  today,
  recording,
  statsDays,
  initialGroupId,
}: {
  groups: GroupVM[];
  assets: AssetVM[];
  autoRun: boolean;
  timeZone: string;
  today: string;
  recording: boolean;
  statsDays: number;
  initialGroupId: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initialGroupId ?? groups.find((g) => g.careEnabled)?.id ?? groups[0]?.id ?? null);
  const [includeToday, setIncludeToday] = useState(false);
  const [useGenerated, setUseGenerated] = useState(false);
  const selected = groups.find((g) => g.id === selectedId) ?? null;

  function select(id: string) {
    setSelectedId(id);
    // giữ nhóm đang chọn trên địa chỉ trang để tải lại hoặc gửi link vẫn mở đúng nhóm
    const url = new URL(window.location.href);
    url.searchParams.set("nhom", id);
    window.history.replaceState(null, "", url);
  }

  return (
    <Tabs defaultValue="plan" className="gap-5">
      <TabsList>
        <TabsTrigger value="plan" className="px-3">
          <CalendarDaysIcon /> Kịch bản các nhóm
        </TabsTrigger>
        <TabsTrigger value="library" className="px-3">
          <LibraryIcon /> Thư viện ảnh, video ({assets.length})
        </TabsTrigger>
      </TabsList>

      <TabsContent value="plan" className="flex flex-col gap-5">
        <TodayBar
          groups={groups}
          today={today}
          autoRun={autoRun}
          timeZone={timeZone}
          includeToday={includeToday}
          setIncludeToday={setIncludeToday}
          useGenerated={useGenerated}
          setUseGenerated={setUseGenerated}
        />

        {groups.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
              <UsersIcon className="size-8 text-muted-foreground" />
              <p className="font-medium">Chưa có nhóm Zalo nào đang bật</p>
              <p className="text-sm text-muted-foreground">
                Thêm bot vào nhóm khách rồi bật nhóm ở Kết nối &gt; Zalo &gt; Nhóm. Với Zalo cá nhân: bật nhóm ở chế độ &quot;Có khách&quot; tại Kết nối &gt; Zalo &gt; Zalo cá nhân.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <GroupList groups={groups} selectedId={selectedId} onSelect={select} today={today} />
            {selected && (
              <GroupPane
                key={selected.id}
                group={selected}
                today={today}
                includeToday={includeToday}
                useGenerated={useGenerated}
                recording={recording}
                statsDays={statsDays}
              />
            )}
          </div>
        )}
      </TabsContent>

      <TabsContent value="library">
        <AssetLibrary assets={assets} />
      </TabsContent>
    </Tabs>
  );
}

/* ---------- Thanh tóm tắt hôm nay ---------- */

function TodayBar({
  groups,
  today,
  autoRun,
  timeZone,
  includeToday,
  setIncludeToday,
  useGenerated,
  setUseGenerated,
}: {
  groups: GroupVM[];
  today: string;
  autoRun: boolean;
  timeZone: string;
  includeToday: boolean;
  setIncludeToday: (v: boolean) => void;
  useGenerated: boolean;
  setUseGenerated: (v: boolean) => void;
}) {
  const { act, pending } = useAct();
  const [showOptions, setShowOptions] = useState(false);
  const all = groups.flatMap((g) => g.posts);
  const waitingToday = all.filter((p) => p.date === today && p.status === "PLANNED").length;
  const sentToday = all.filter((p) => p.date === today && p.status === "SENT").length;
  const failed = all.filter((p) => p.status === "FAILED").length;
  const upcoming = all.filter((p) => p.status === "PLANNED" && p.date > today).length;
  const enabled = groups.filter((g) => g.careEnabled).length;

  const tiles: { label: string; value: number; icon: React.ReactNode; tone?: string }[] = [
    { label: "Chờ đăng hôm nay", value: waitingToday, icon: <ClockIcon className="size-4" /> },
    { label: "Đã đăng hôm nay", value: sentToday, icon: <CheckCircle2Icon className="size-4" />, tone: "text-emerald-600" },
    { label: "Bài lỗi cần xem", value: failed, icon: <AlertTriangleIcon className="size-4" />, tone: failed ? "text-red-600" : undefined },
    { label: "Đã lên cho các ngày tới", value: upcoming, icon: <CalendarDaysIcon className="size-4" /> },
  ];

  return (
    <Card className="gap-4 py-4">
      <CardContent className="flex flex-col gap-4 px-4">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tiles.map((t) => (
            <li key={t.label} className="rounded-lg border bg-muted/30 px-3 py-2">
              <p className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", t.tone)}>
                {t.icon} {t.label}
              </p>
              <p className={cn("text-2xl font-semibold tabular-nums", t.tone)}>{t.value}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => act(() => generateAllPlansAction(includeToday, useGenerated))} disabled={pending || enabled === 0}>
            {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />} Lên kịch bản cho {enabled} nhóm đang chăm sóc
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowOptions((v) => !v)} aria-expanded={showOptions}>
            <Settings2Icon /> Tùy chọn {includeToday || useGenerated ? "(đang đổi)" : ""}
            <ChevronDownIcon className={cn("transition-transform", showOptions && "rotate-180")} />
          </Button>
          <Button
            type="button"
            variant="outline"
            className="ml-auto"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Đăng ngay tất cả các bài đã tới giờ vào các nhóm Zalo? Không thu hồi được.")) act(runDueAction);
            }}
          >
            <PlayIcon /> Đăng các bài đã tới giờ
          </Button>
        </div>
        {showOptions && (
          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={includeToday} onChange={(e) => setIncludeToday(e.target.checked)} className="mt-0.5 size-4" />
              <span>
                Lên cả cho hôm nay <span className="text-muted-foreground">(bình thường AI bắt đầu từ ngày mai)</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={useGenerated} onChange={(e) => setUseGenerated(e.target.checked)} className="mt-0.5 size-4" />
              <span>
                Lần này lấy ảnh xưởng đã tạo cho khách <span className="text-muted-foreground">(bình thường AI lấy ảnh từ kho Mẫu Pinterest; ảnh xưởng là mẫu làm riêng cho từng khách, xem kỹ trước khi đăng)</span>
              </span>
            </label>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Múi giờ {timeZone}. {autoRun ? "Máy chủ tự đăng bài khi tới giờ." : "Tự đăng đúng giờ đang tắt: bấm \"Đăng ngay\" ở từng bài hoặc nút \"Đăng các bài đã tới giờ\"."} Lên lại kịch bản chỉ
          thay các bài chưa đăng, chưa duyệt và chưa bị sửa tay.
        </p>
      </CardContent>
    </Card>
  );
}

/* ---------- Cột trái: danh sách nhóm ---------- */

function GroupList({ groups, selectedId, onSelect, today }: { groups: GroupVM[]; selectedId: string | null; onSelect: (id: string) => void; today: string }) {
  return (
    <nav aria-label="Các nhóm Zalo" className="sidebar-scroll flex gap-2 overflow-x-auto pb-1 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100svh-5.5rem)] lg:flex-col lg:overflow-x-visible lg:overflow-y-auto lg:pb-0 lg:pr-1">
      {groups.map((g) => {
        const waiting = g.posts.filter((p) => p.status === "PLANNED" && p.date >= today).length;
        const failed = g.posts.filter((p) => p.status === "FAILED").length;
        const active = g.id === selectedId;
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => onSelect(g.id)}
            aria-current={active ? "true" : undefined}
            className={cn(
              "flex min-w-52 shrink-0 flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors lg:min-w-0",
              active ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card hover:bg-muted/60",
            )}
          >
            <span className="flex items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-full", g.careEnabled ? "bg-emerald-500" : "bg-muted-foreground/40")} aria-hidden />
              <span className="truncate text-sm font-medium">{g.name}</span>
              {g.personal && (
                <span className="shrink-0 rounded border px-1 text-[10px] text-muted-foreground" title={`Tài khoản Zalo cá nhân ${g.personal.account}`}>
                  cá nhân
                </span>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-4 text-xs text-muted-foreground">
              {!g.careEnabled ? (
                <span>Chưa bật chăm sóc</span>
              ) : (
                <>
                  <span>{waiting} bài chờ</span>
                  {g.posts.some((p) => p.approval === "WAITING" && p.status === "PLANNED") && (
                    <span className="font-medium text-amber-700">{g.posts.filter((p) => p.approval === "WAITING" && p.status === "PLANNED").length} chờ duyệt</span>
                  )}
                  {failed > 0 && <span className="font-medium text-red-600">{failed} lỗi</span>}
                  {g.stats && g.stats.posts > 0 && <span title="Tỉ lệ bài có khách phản hồi">💬 {pct(g.stats)}%</span>}
                </>
              )}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/* ---------- Cột phải: một nhóm ---------- */

function GroupPane({
  group,
  today,
  includeToday,
  useGenerated,
  recording,
  statsDays,
}: {
  group: GroupVM;
  today: string;
  includeToday: boolean;
  useGenerated: boolean;
  recording: boolean;
  statsDays: number;
}) {
  const { act, pending } = useAct();
  const [enabled, setEnabled] = useState(group.careEnabled);
  const [tab, setTab] = useState(group.careEnabled || group.insight ? "plan" : "setup");
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = group.posts.find((p) => p.id === editingId) ?? null;
  const unapproved = group.posts.filter((p) => p.approval === "WAITING" && p.status === "PLANNED").length;

  const byDate = useMemo(() => {
    const m = new Map<string, PostVM[]>();
    for (const p of group.posts) m.set(p.date, [...(m.get(p.date) ?? []), p]);
    return [...m.entries()];
  }, [group.posts]);

  return (
    <Card className="min-w-0 gap-4">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="text-lg">{group.name}</CardTitle>
          {group.personal && <Badge variant="secondary">Zalo cá nhân · {group.personal.account}</Badge>}
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={enabled}
              disabled={pending}
              onCheckedChange={(c) => {
                setEnabled(c);
                act(() => saveGroupCareAction(group.id, { insight: group.insight, careEnabled: c, postsPerDay: group.postsPerDay }));
              }}
              aria-label={`Chăm sóc nhóm ${group.name}`}
            />
            <span className={enabled ? "font-medium" : "text-muted-foreground"}>{enabled ? "Đang chăm sóc" : "Chưa chăm sóc"}</span>
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            {unapproved > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Duyệt ${unapproved} bài đang chờ của nhóm "${group.name}"? Bài đã duyệt sẽ tự đăng đúng giờ khi bật chạy tự động.`)) act(() => approveGroupAction(group.id));
                }}
              >
                <CheckCheckIcon /> Duyệt tất cả ({unapproved})
              </Button>
            )}
            <Button type="button" size="sm" disabled={pending || !enabled} onClick={() => act(() => generatePlanAction(group.id, includeToday, useGenerated))}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />} AI lên kịch bản
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => act(() => addPostAction(group.id), (r) => r.id && setEditingId(r.id))}>
              <PlusIcon /> Viết bài tay
            </Button>
          </div>
        </div>
        {!enabled && (
          <CardDescription>
            Bật &quot;Chăm sóc nhóm này&quot; để AI lên kịch bản. Nên điền <b>mô tả nhóm</b> ở tab Thiết lập trước, AI viết sẽ sát hơn.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="gap-4">
          <TabsList>
            <TabsTrigger value="plan" className="px-3">
              <CalendarDaysIcon /> Lịch đăng
            </TabsTrigger>
            <TabsTrigger value="setup" className="px-3">
              <Settings2Icon /> Thiết lập nhóm
            </TabsTrigger>
            <TabsTrigger value="stats" className="px-3">
              <BarChart3Icon /> Hiệu quả
            </TabsTrigger>
          </TabsList>

          <TabsContent value="plan" className="flex flex-col gap-5">
            {byDate.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center">
                <SparklesIcon className="size-7 text-muted-foreground" />
                <p className="font-medium">Chưa có bài nào</p>
                <p className="max-w-sm text-sm text-muted-foreground">Bấm &quot;AI lên kịch bản&quot; để AI soạn bài cho các ngày tới, hoặc &quot;Viết bài tay&quot; để tự viết.</p>
              </div>
            ) : (
              byDate.map(([date, posts]) => {
                const t = dayTitle(date, today);
                return (
                  <section key={date} className="flex flex-col gap-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold capitalize">
                      {t.hint && <Badge variant={t.hint === "Hôm nay" ? "default" : "secondary"}>{t.hint}</Badge>}
                      <span className="text-muted-foreground">{t.main}</span>
                    </h3>
                    <ol className="flex flex-col gap-3 rounded-xl bg-sky-50/70 p-3 dark:bg-sky-950/20">
                      {posts.map((p) => (
                        <PostItem key={p.id} post={p} groupName={group.name} onEdit={() => setEditingId(p.id)} />
                      ))}
                    </ol>
                  </section>
                );
              })
            )}
          </TabsContent>

          <TabsContent value="setup">
            <GroupSetup group={group} enabled={enabled} />
          </TabsContent>

          <TabsContent value="stats">
            <StatsView stats={group.stats} hours={group.schedule.hours} recording={recording} statsDays={statsDays} />
          </TabsContent>
        </Tabs>
      </CardContent>

      {editing && <PostEditor key={editing.id} post={editing} groupName={group.name} onClose={() => setEditingId(null)} />}
    </Card>
  );
}

/* ---------- Một bài: xem trước kiểu tin nhắn Zalo ---------- */

const KIND_LABEL = { TEXT: "Chỉ chữ", IMAGE: "Kèm ảnh", VIDEO: "Kèm video" } as const;

function StatusBadge({ post }: { post: PostVM }) {
  if (post.status === "SENT")
    return (
      <Badge className="gap-1 bg-emerald-600 text-white">
        <CheckCircle2Icon className="size-3" /> Đã đăng {post.sentAt}
      </Badge>
    );
  if (post.status === "FAILED") return <Badge variant="destructive">Đăng lỗi</Badge>;
  if (post.status === "SKIPPED") return <Badge variant="secondary">Bỏ qua</Badge>;
  if (post.status === "SENDING") return <Badge variant="secondary">Đang đăng...</Badge>;
  return <Badge variant="outline">Chờ đăng</Badge>;
}

function MediaPreview({ media, className }: { media: PostVM["media"]; className?: string }) {
  if (!media) return null;
  if (media.url && media.value.startsWith("pin:")) return <PinThumb src={media.url} alt={media.label} sizes="320px" className={cn("object-cover", className)} />;
  if (media.url) return <img src={media.url} alt={media.label} className={cn("object-cover", className)} loading="lazy" />;
  return (
    <span className={cn("flex items-center justify-center gap-2 bg-muted text-sm text-muted-foreground", media.kind === "IMAGE" && "min-h-24", className)}>
      {media.kind === "IMAGE" ? <ImageIcon className="size-5" /> : <FilmIcon className="size-5" />} {media.label}
    </span>
  );
}

/**
 * Giờ đăng của một bài, sửa được ngay tại chỗ: bấm vào giờ, gõ giờ mới, Enter (hoặc bấm ra ngoài) là lưu; Esc là thôi.
 * Chỉ bài chưa đăng mới sửa được. Bài đổi giờ tay được coi là "đã sửa tay" nên AI lên lại kịch bản không ghi đè giờ đó.
 * Muốn đổi cả NGÀY thì dùng nút Sửa.
 */
function PostTime({ post }: { post: PostVM }) {
  const { act, pending } = useAct();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(post.time);
  const editable = post.status === "PLANNED" || post.status === "FAILED";

  function save() {
    setEditing(false);
    if (!value.trim() || value.trim() === post.time) return setValue(post.time);
    // nhận nhiều cách gõ: "9:40", "0940", "21h30", "21h" (cùng bộ đọc với ô giờ cố định của nhóm)
    const typed = /^\d{3,4}$/.test(value.trim()) ? value.trim().replace(/(\d{2})$/, ":$1") : value;
    const time = parseFixedTimes(typed)[0];
    if (!time) {
      toast.error("Giờ chưa đúng. Gõ dạng 09:30 hoặc 21h.");
      return setValue(post.time);
    }
    if (time === post.time) return setValue(post.time);
    setValue(time);
    // lỗi thì useAct tự báo; trang nạp lại xong thì giờ hiện theo dữ liệu thật (post.time)
    act(() => updatePostAction(post.id, { text: post.text, date: post.date, time, media: post.media ? "keep" : null }));
  }

  if (!editable) return <p className="py-0.5 text-sm font-semibold tabular-nums">{post.time}</p>;
  if (editing) {
    return (
      // ô chữ thường chứ không dùng ô giờ của trình duyệt: ô đó hiện kiểu 12 giờ (AM/PM) trên máy đặt tiếng Anh và bị cắt chữ
      <input
        type="text"
        inputMode="numeric"
        maxLength={5}
        placeholder="HH:MM"
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(post.time);
            setEditing(false);
          }
        }}
        aria-label="Giờ đăng mới"
        className="w-full rounded-md border border-primary bg-background px-0.5 py-0.5 text-center text-sm font-semibold tabular-nums outline-none"
      />
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        setValue(post.time);
        setEditing(true);
      }}
      title="Bấm để đổi giờ đăng"
      aria-label={`Giờ đăng ${post.time}, bấm để đổi`}
      className="group/time flex items-center gap-1 rounded-md px-1 py-0.5 text-sm font-semibold tabular-nums underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 hover:bg-background hover:decoration-solid"
    >
      {pending ? <Loader2Icon className="size-3 animate-spin text-muted-foreground" /> : <PencilIcon className="size-3 text-muted-foreground opacity-60 group-hover/time:opacity-100" />}
      {pending ? value : post.time}
    </button>
  );
}

function PostItem({ post, groupName, onEdit }: { post: PostVM; groupName: string; onEdit: () => void }) {
  const { act, pending } = useAct();
  const [expanded, setExpanded] = useState(false);
  const done = post.status === "SENT" || post.status === "SKIPPED";
  const locked = post.status === "SENT" || post.status === "SENDING";
  const long = post.text.length > 280 || post.text.split("\n").length > 6;

  return (
    <li className={cn("grid grid-cols-[4rem_minmax(0,1fr)] gap-3", done && "opacity-70")}>
      <div className="flex flex-col items-end pt-1.5 text-right">
        <PostTime post={post} />
        <p className="text-[11px] text-muted-foreground">{KIND_LABEL[post.media?.kind ?? "TEXT"]}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        {/* bong bóng tin nhắn: trông gần giống bài sẽ hiện trong nhóm Zalo */}
        <div className="max-w-xl overflow-hidden rounded-2xl rounded-tl-sm border bg-white shadow-sm dark:bg-card">
          {/* bài mang logo khách: người duyệt phải thấy đủ tấm ảnh sẽ gửi đi, không cắt đầu chân */}
          {post.media && <MediaPreview media={post.media} className={cn("block w-full", post.sessionId ? "max-h-[28rem] object-contain" : "max-h-64")} />}
          <div className="px-3.5 py-2.5">
            <p className={cn("whitespace-pre-line text-sm leading-relaxed", !expanded && long && "line-clamp-6")}>{post.text}</p>
            {long && (
              <button type="button" className="mt-1 text-xs font-medium text-sky-700 hover:underline" onClick={() => setExpanded((v) => !v)}>
                {expanded ? "Thu gọn" : "Xem thêm"}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <StatusBadge post={post} />
          {post.approval === "WAITING" && <Badge className="bg-amber-100 text-amber-900">Chờ duyệt</Badge>}
          {post.approval === "APPROVED" && (
            <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700">
              <CheckIcon className="size-3" /> Đã duyệt
            </Badge>
          )}
          {post.topic && <Badge variant="secondary">{topicLabel(post.topic)}</Badge>}
          {post.status === "SENT" && post.result && (
            <Badge variant="outline" className={cn("gap-1", post.result.replies > 0 && "border-sky-300 text-sky-800")}>
              <MessageCircleIcon className="size-3" />
              {post.result.replies > 0 ? `${post.result.replies} phản hồi · ${post.result.people} người` : "Chưa ai phản hồi"}
            </Badge>
          )}
          {post.edited && <span className="text-muted-foreground">đã sửa tay</span>}
          {post.sessionId && (
            <Link href={`/sessions/${post.sessionId}`} className="text-muted-foreground underline underline-offset-4">
              Xem phiên ảnh
            </Link>
          )}
        </div>
        {post.reason && <p className="max-w-xl text-xs text-muted-foreground">💡 {post.reason}</p>}
        {post.error && <p className="max-w-xl rounded-md bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/30">{post.error}</p>}

        {!locked && (
          <div className="flex flex-wrap items-center gap-1.5">
            {post.status === "PLANNED" && post.approval === "WAITING" && (
              <Button type="button" size="sm" disabled={pending || post.media?.value === "logo:pending"} onClick={() => act(() => approvePostAction(post.id, true))}>
                <CheckIcon /> Duyệt
              </Button>
            )}
            {post.status === "PLANNED" && post.approval === "APPROVED" && (
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => act(() => approvePostAction(post.id, false))}>
                Bỏ duyệt
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onEdit}>
              <PencilIcon /> Sửa
            </Button>
            {post.status !== "SKIPPED" && (
              <Button
                type="button"
                size="sm"
                variant={post.approval === "WAITING" ? "outline" : "default"}
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`Đăng bài này vào nhóm "${groupName}" ngay bây giờ? Không thu hồi được.`)) act(() => publishPostAction(post.id));
                }}
              >
                {pending ? <Loader2Icon className="animate-spin" /> : <SendIcon />} Đăng ngay
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Thao tác khác" disabled={pending} />}>
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44">
                {post.status === "SKIPPED" ? (
                  <DropdownMenuItem onClick={() => act(() => skipPostAction(post.id, false))}>
                    <RotateCcwIcon /> Khôi phục
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={() => act(() => skipPostAction(post.id, true))}>
                    <XIcon /> Bỏ qua bài này
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => window.confirm("Xóa hẳn bài này?") && act(() => deletePostAction(post.id))}>
                  <Trash2Icon /> Xóa
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </li>
  );
}

/* ---------- Hộp sửa bài ---------- */

function PostEditor({ post, groupName, onClose }: { post: PostVM; groupName: string; onClose: () => void }) {
  const { act, pending } = useAct();
  const [text, setText] = useState(post.text);
  const [date, setDate] = useState(post.date);
  const [time, setTime] = useState(post.time);
  const [media, setMedia] = useState(post.media);
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Sửa bài · {groupName}</DialogTitle>
          <DialogDescription>Bài đã sửa tay sẽ được giữ nguyên khi AI lên lại kịch bản.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_15rem]">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="post-date">Ngày đăng</Label>
                <Input id="post-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="post-time">Giờ đăng</Label>
                <Input id="post-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-9 w-32" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="post-text">Nội dung</Label>
              <Textarea id="post-text" value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={4000} />
              <p className="text-right text-xs text-muted-foreground">{text.length}/4000 ký tự</p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Ảnh hoặc video đính kèm</Label>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-dashed bg-muted/40 text-sm text-muted-foreground hover:bg-muted"
            >
              {media ? (
                <MediaPreview media={media} className="size-full" />
              ) : (
                <span className="flex flex-col items-center gap-1">
                  <ImageIcon className="size-7" /> Bấm để chọn ảnh
                </span>
              )}
            </button>
            {media ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-muted-foreground">{media.label}</span>
                <button type="button" className="shrink-0 underline" onClick={() => setMedia(null)}>
                  Bỏ
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Không chọn thì chỉ đăng chữ.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => act(() => updatePostAction(post.id, { text, date, time, media: media && media.value === post.media?.value ? "keep" : (media?.value ?? null) }), onClose)}
          >
            {pending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />} Lưu bài
          </Button>
        </DialogFooter>
        <MediaPicker
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onPick={(m) => {
            setMedia(m);
            setPickerOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Thiết lập nhóm ---------- */

function GroupSetup({ group, enabled }: { group: GroupVM; enabled: boolean }) {
  const { act, pending } = useAct();
  const [insight, setInsight] = useState(group.insight);
  const [perDay, setPerDay] = useState(group.postsPerDay);
  const [mode, setMode] = useState(group.scheduleMode);
  const [fixedTimes, setFixedTimes] = useState(group.fixedTimes || "08:00, 20:00");
  const [perWeek, setPerWeek] = useState(group.postsPerWeek);
  const [requireApproval, setRequireApproval] = useState(group.requireApproval);
  const [logoPosts, setLogoPosts] = useState(group.logoPosts);
  const scheduleDirty = perDay !== group.postsPerDay || mode !== group.scheduleMode || (mode === "FIXED" && fixedTimes !== group.fixedTimes) || perWeek !== group.postsPerWeek;
  const dirty = scheduleDirty || insight !== group.insight || requireApproval !== group.requireApproval || logoPosts !== group.logoPosts;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`insight-${group.id}`}>Mô tả nhóm cho AI (bạn nhập)</Label>
          <Textarea
            id={`insight-${group.id}`}
            value={insight}
            onChange={(e) => setInsight(e.target.value)}
            rows={7}
            maxLength={3000}
            placeholder="Ví dụ: Nhóm chủ quán cafe và nhà hàng ở Hà Nội, hay làm bảng hiệu, ly sứ, thẻ tên nhân viên. Quan tâm giá tốt và làm nhanh. Thích giọng thân mật, ngắn gọn."
          />
          <p className="text-xs text-muted-foreground">Nên có: khách là ai, làm nghề gì, hay đặt sản phẩm gì, quan tâm điều gì, thích giọng văn thế nào.</p>
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`freq-${group.id}`}>Tần suất đăng</Label>
            <NativeSelect id={`freq-${group.id}`} value={perWeek ?? 0} onChange={(e) => setPerWeek(Number(e.target.value) || null)} className="h-9">
              <option value={1}>1 bài mỗi tuần</option>
              <option value={2}>2 bài mỗi tuần</option>
              <option value={3}>3 bài mỗi tuần</option>
              <option value={4}>4 bài mỗi tuần</option>
              {perWeek !== null && perWeek > 4 && <option value={perWeek}>{perWeek} bài mỗi tuần</option>}
              <option value={0}>Mỗi ngày</option>
            </NativeSelect>
            {group.personal && perWeek === null && <p className="text-xs text-amber-700">Zalo cá nhân tự đăng hằng ngày dễ bị Zalo để ý hoặc khóa. Nên để theo tuần.</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`mode-${group.id}`}>Lịch và giờ đăng</Label>
            <NativeSelect id={`mode-${group.id}`} value={mode} onChange={(e) => setMode(e.target.value === "FIXED" ? "FIXED" : "AUTO")} className="h-9">
              <option value="AUTO">Hệ thống tự chỉnh theo phản hồi</option>
              <option value="FIXED">Giờ cố định do tôi đặt</option>
            </NativeSelect>
          </div>
          {mode === "AUTO" && perWeek !== null ? (
            <p className="text-xs text-muted-foreground">Hệ thống chọn ngày trong tuần và giờ đăng theo phản hồi của nhóm, mỗi ngày đăng một bài.</p>
          ) : mode === "AUTO" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`perday-${group.id}`}>Tối đa mỗi ngày</Label>
              <NativeSelect id={`perday-${group.id}`} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} className="h-9">
                <option value={1}>1 bài</option>
                <option value={2}>2 bài</option>
                <option value={3}>3 bài</option>
              </NativeSelect>
              <p className="text-xs text-muted-foreground">Nhóm ít phản hồi thì hệ thống tự đăng thưa lại, phản hồi tốt thì tăng lại, không bao giờ vượt mức này.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`times-${group.id}`}>Các giờ đăng mỗi ngày</Label>
              <Input id={`times-${group.id}`} value={fixedTimes} onChange={(e) => setFixedTimes(e.target.value)} maxLength={60} placeholder="08:00, 12:00, 20:00" className="h-9" />
              <p className="text-xs text-muted-foreground">
                {perWeek !== null ? "Đăng theo tuần thì chỉ dùng giờ đầu tiên, vào những ngày hệ thống chọn." : "Một đến ba giờ, cách nhau bằng dấu phẩy. Mỗi giờ một bài, ngày nào cũng vậy."}
              </p>
            </div>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} className="mt-0.5 size-4" />
            <span>
              Duyệt trước khi đăng
              <span className="block text-xs text-muted-foreground">Bài chưa duyệt không tự đăng; quá giờ 6 tiếng thì bỏ. Duyệt ở đây hoặc nhắn &quot;duyệt B1&quot; cho bot.</span>
            </span>
          </label>
          {group.personal && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={logoPosts} onChange={(e) => setLogoPosts(e.target.checked)} className="mt-0.5 size-4" />
              <span>
                Bài mang logo khách
                <span className="block text-xs text-muted-foreground">Mỗi tuần một bài: dựng thử logo mới nhất trong thư mục khách theo mẫu Pinterest. Mỗi ảnh tốn một lượt tạo ảnh.</span>
                {logoPosts && !group.personal.hasLogo && <span className="block text-xs text-amber-700">Thư mục khách của nhóm chưa có logo nào nên chưa dựng được.</span>}
              </span>
            </label>
          )}
          <Button
            type="button"
            disabled={pending || !dirty}
            onClick={() =>
              act(() =>
                saveGroupCareAction(group.id, {
                  insight,
                  careEnabled: enabled,
                  postsPerDay: perDay,
                  schedule: { mode, fixedTimes },
                  plan: { postsPerWeek: perWeek, requireApproval, logoPosts },
                }),
              )
            }
          >
            {pending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />} Lưu thiết lập
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SchedulePreview schedule={group.schedule} unsaved={scheduleDirty} />
        <LearnedBox group={group} />
      </div>

      <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
        Khi lên kịch bản, AI xem mô tả bạn nhập, bài học hệ thống tự rút, thời tiết, dịp lễ sắp tới và các bài đã đăng (để không lặp).
      </p>
    </div>
  );
}

/** Lịch hệ thống sẽ dùng cho ba ngày tới và vì sao: để người dùng thấy lịch tự chỉnh đang chỉnh gì, không phải hộp đen. */
function SchedulePreview({ schedule, unsaved }: { schedule: ScheduleVM; unsaved: boolean }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ClockIcon className="size-4 text-muted-foreground" />
        <h4 className="text-sm font-semibold">Lịch đang áp dụng</h4>
        <Badge variant="secondary">{schedule.mode === "AUTO" ? "Tự chỉnh" : "Cố định"}</Badge>
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {schedule.days.map((d) => (
          <li key={d.date} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="w-32 shrink-0 text-muted-foreground capitalize">{d.label}</span>
            <span className="flex flex-wrap gap-1.5">
              {d.times.map((t) => (
                <span
                  key={t}
                  className={cn("rounded-md border px-2 py-0.5 text-xs tabular-nums", t === d.trial ? "border-amber-400 bg-amber-50 text-amber-900" : "bg-muted/50")}
                  title={t === d.trial ? "Giờ đăng thử để học thêm" : undefined}
                >
                  {t}
                  {t === d.trial && " · thử"}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
        {schedule.why.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      {unsaved && <p className="text-xs text-amber-800">Bạn vừa đổi thiết lập: bấm Lưu để lịch ở đây tính lại.</p>}
    </div>
  );
}

/** Bài học hệ thống tự rút từ kết quả các bài đã đăng. Người dùng xem, cho học lại ngay, hoặc xóa khi thấy sai. */
function LearnedBox({ group }: { group: GroupVM }) {
  const { act, pending } = useAct();
  const lines = group.learned?.text.split("\n").map((l) => l.replace(/^- /, "").trim()).filter(Boolean) ?? [];
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SparklesIcon className="size-4 text-muted-foreground" />
        <h4 className="text-sm font-semibold">Bài học hệ thống tự rút</h4>
        {group.learned?.at && <span className="text-xs text-muted-foreground">cập nhật {group.learned.at}, từ {group.learned.posts} bài</span>}
      </div>
      {lines.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-4 text-sm">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Chưa có. Sau khi nhóm có khoảng 6 bài đã đăng, hệ thống tự đọc kết quả (bài nào được phản hồi, đăng lúc nào, khách nói gì) và ghi lại vài điều rút ra ở đây. Hiện nhóm có{" "}
          {group.measured} bài đã đăng trong khoảng tính.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={pending || group.measured < 3} onClick={() => act(() => relearnGroupAction(group.id))}>
          {pending ? <Loader2Icon className="animate-spin" /> : <RotateCcwIcon />} Học lại ngay
        </Button>
        {group.learned && (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => act(() => clearLearnedAction(group.id))}>
            <Trash2Icon /> Xóa bài học
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Hệ thống tự học lại mỗi khi nhóm có thêm khoảng 5 bài đã đăng. Bài học được dùng cùng với mô tả bạn nhập, không thay thế nó.</p>
    </div>
  );
}

/* ---------- Hiệu quả ---------- */

function BucketBars({ title, buckets }: { title: string; buckets: Bucket[] }) {
  if (buckets.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl border p-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="flex flex-col gap-2">
        {buckets.map((b) => (
          <li key={b.key} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate">{b.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <b className="text-foreground">{pct(b)}%</b> · {b.withReply}/{b.posts} bài
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.max(pct(b), b.posts ? 2 : 0)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatsView({ stats, hours, recording, statsDays }: { stats: GroupStatsVM | null; hours: ScheduleVM["hours"]; recording: boolean; statsDays: number }) {
  // theo từng giờ đã đăng (xếp theo giờ trong ngày, không theo tỉ lệ): đây là số liệu hệ thống dùng để tự chỉnh giờ đăng (D152)
  const hourBuckets: Bucket[] = hours.map((h) => ({ key: String(h.hour), label: `${h.hour}h`, posts: h.posts, withReply: h.withReply, replies: 0 }));
  const notice = (
    <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
      &quot;Phản hồi&quot; là tin khách trả lời bài của bot hoặc tag bot trong vòng 24 giờ sau khi đăng (Zalo chỉ cho bot thấy những tin này). Tin của nhân viên đã ghép nối
      không tính. Bài đăng đủ 24 giờ thì kết quả được ghi hẳn vào bài, dọn tin nhắn cũ không làm mất số liệu.
      {!recording && " Hiện chưa đo được: cần bật Hộp thư Zalo hoặc Trợ lý nhận lệnh (Kết nối > Zalo > Cài đặt chung > Trợ lý AI) để hệ thống lưu tin trong nhóm."}
    </p>
  );
  if (!stats || stats.posts === 0) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center">
          <BarChart3Icon className="size-7 text-muted-foreground" />
          <p className="font-medium">Chưa có bài nào đã đăng trong {statsDays} ngày qua</p>
          <p className="text-sm text-muted-foreground">Đăng vài bài rồi quay lại đây để xem loại bài nào khách hay phản hồi.</p>
        </div>
        {notice}
      </div>
    );
  }
  const tiles = [
    ["Bài đã đăng", stats.posts],
    ["Bài có phản hồi", `${pct(stats)}%`],
    ["Tổng phản hồi", stats.replies],
    ["Số khách phản hồi", stats.people],
  ] as const;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{statsDays} ngày gần nhất.</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <li key={label} className="rounded-lg border px-3 py-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 lg:grid-cols-3">
        <BucketBars title="Theo loại bài" buckets={stats.byTopic} />
        <BucketBars title="Theo buổi đăng" buckets={stats.bySlot} />
        <BucketBars title="Theo dạng bài" buckets={stats.byKind} />
      </div>
      {hourBuckets.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <BucketBars title="Theo giờ đăng" buckets={hourBuckets} />
          <p className="text-xs text-muted-foreground">Hệ thống dựa vào bảng này để tự chọn giờ đăng cho nhóm (tab Thiết lập nhóm, mục Lịch đang áp dụng).</p>
        </div>
      )}
      {stats.best.some((b) => b.replies > 0) && (
        <div className="flex flex-col gap-2 rounded-xl border p-4">
          <h4 className="text-sm font-semibold">Bài được phản hồi nhiều nhất</h4>
          <ol className="flex flex-col gap-2">
            {stats.best
              .filter((b) => b.replies > 0)
              .map((b) => (
                <li key={b.id} className="flex gap-3 rounded-lg bg-muted/40 p-2.5 text-sm">
                  <Badge className="h-fit shrink-0 gap-1 bg-sky-600 text-white">
                    <MessageCircleIcon className="size-3" /> {b.replies}
                  </Badge>
                  <div className="min-w-0">
                    <p className="line-clamp-2">{b.text}</p>
                    <p className="text-xs text-muted-foreground">
                      {b.sentAt} · {topicLabel(b.topic)}
                    </p>
                  </div>
                </li>
              ))}
          </ol>
        </div>
      )}
      {notice}
    </div>
  );
}

/* ---------- Chọn tư liệu ---------- */

type PickerTab = "pin" | "asset" | "image";

/**
 * Hộp chọn tư liệu cho một bài, ba nguồn (D139): kho Mẫu Pinterest đã đồng bộ (duyệt theo board), Thư viện tải lên, và ảnh
 * xưởng đã tạo 30 ngày gần đây. Người dùng tự chọn nên nguồn nào cũng được; chỉ AI mới bị giới hạn nguồn mặc định.
 */
function MediaPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (m: PostVM["media"]) => void }) {
  const [tab, setTab] = useState<PickerTab>("pin");
  const [picks, setPicks] = useState<MediaPick[] | null>(null);
  const lib = usePinLibrary("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void listMediaPicksAction().then((r) => alive && setPicks(r.picks));
    return () => {
      alive = false;
    };
  }, [open]);

  // kho mẫu chỉ nạp khi thật sự mở tab Mẫu Pinterest; load() tự bỏ qua các lần gọi sau
  useEffect(() => {
    if (open && tab === "pin") lib.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lib đổi tham chiếu mỗi lần vẽ lại
  }, [open, tab]);

  const grid = (list: MediaPick[] | undefined, empty: string) => (
    <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
      {picks === null && <p className="col-span-full p-4 text-center text-sm text-muted-foreground">Đang tải...</p>}
      {list?.length === 0 && <p className="col-span-full p-4 text-center text-sm text-muted-foreground">{empty}</p>}
      {list?.map((p) => (
        <button key={p.value} type="button" onClick={() => onPick({ value: p.value, kind: p.kind, label: p.label, url: p.url })} className="flex flex-col gap-1 rounded-lg border p-1.5 text-left hover:border-primary">
          <span className="flex aspect-square items-center justify-center overflow-hidden rounded bg-muted">
            {p.url ? <img src={p.url} alt="" className="size-full object-cover" loading="lazy" /> : <FilmIcon className="size-8 text-muted-foreground" />}
          </span>
          <span className="line-clamp-2 text-[11px] leading-tight">{p.label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Chọn ảnh hoặc video đính kèm</DialogTitle>
          <DialogDescription>Lấy từ kho Mẫu Pinterest, từ Thư viện tải lên, hoặc từ ảnh xưởng đã tạo 30 ngày gần đây.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as PickerTab)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="pin" className="px-3">
                Mẫu Pinterest
              </TabsTrigger>
              <TabsTrigger value="asset" className="px-3">
                Thư viện
              </TabsTrigger>
              <TabsTrigger value="image" className="px-3">
                Ảnh đã tạo
              </TabsTrigger>
            </TabsList>
            <Button type="button" variant="outline" size="sm" onClick={() => onPick(null)}>
              Chỉ đăng chữ
            </Button>
          </div>
          <TabsContent value="pin">
            <div className="max-h-[26rem] overflow-y-auto pr-1">
              <PinLibraryBrowser
                lib={lib}
                selected={[]}
                max={1}
                hideCount
                onToggle={(pin) => onPick({ value: `pin:${pin.id}`, kind: "IMAGE", label: pin.title?.trim() || "Mẫu Pinterest", url: pin.sourceImageUrl })}
              />
            </div>
          </TabsContent>
          <TabsContent value="asset">{grid(picks?.filter((p) => p.value.startsWith("asset:")), "Thư viện đang trống. Tải ảnh hoặc video lên ở tab Thư viện ảnh, video.")}</TabsContent>
          <TabsContent value="image">
            <p className="mb-2 text-xs text-muted-foreground">Đây là mẫu xưởng làm riêng cho từng khách, hãy cân nhắc trước khi đăng vào nhóm của khách khác.</p>
            {grid(picks?.filter((p) => p.value.startsWith("image:")), "Chưa có ảnh nào tạo xong trong 30 ngày gần đây.")}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Thư viện ảnh, video ---------- */

function AssetLibrary({ assets }: { assets: AssetVM[] }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [uploading, setUploading] = useState(false);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return void toast.error("Vui lòng chọn một file ảnh hoặc video.");
    const isVideo = file.type.startsWith("video/") || /.(mp4|mov|m4v)$/i.test(file.name);
    const sizeMb = file.size / 1024 / 1024;
    if (isVideo && sizeMb > 50) return void toast.error(`Video ${sizeMb.toFixed(1)}MB vượt giới hạn 50MB của Zalo. Hãy nén video nhỏ lại rồi tải lên.`);
    if (!isVideo && sizeMb > 10) return void toast.error(`Ảnh ${sizeMb.toFixed(1)}MB quá lớn (tối đa 10MB).`);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("title", title);
      fd.set("description", description);
      const res = await fetch("/api/zalo/assets", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return void toast.error(body.error ?? `Không tải lên được (mã lỗi ${res.status}). Thử file nhỏ hơn.`);
      toast.success("Đã thêm vào thư viện.");
      setTitle("");
      setDescription("");
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch {
      toast.error("Mất kết nối khi tải lên. Vui lòng thử lại.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thư viện ảnh và video</CardTitle>
        <CardDescription>
          Ảnh mẫu mới, video giới thiệu để AI chọn đính kèm vào bài. Mô tả ngắn giúp AI biết nên dùng khi nào. Video gửi dạng file (mp4, mov, tối đa 50MB).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-2 rounded-xl border border-dashed p-3 sm:grid-cols-[1fr_1fr_auto]">
          <Input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,.mp4,.mov,.m4v" className="h-10 pt-1.5" aria-label="File ảnh hoặc video" />
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tên (ví dụ: Ly sứ in logo mẫu mới)" maxLength={150} className="h-10" aria-label="Tên tư liệu" />
          <Button type="button" className="h-10" onClick={upload} disabled={uploading}>
            {uploading ? <Loader2Icon className="animate-spin" /> : <UploadIcon />} Tải lên
          </Button>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mô tả cho AI (không bắt buộc): dịp nào, hợp với nhóm nào..." maxLength={1000} className="h-10 sm:col-span-3" aria-label="Mô tả tư liệu" />
        </div>
        {assets.length === 0 ? (
          <p className="text-sm text-muted-foreground">Thư viện đang trống.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {assets.map((a) => (
              <li key={a.id} className="flex flex-col gap-1.5 rounded-lg border p-2">
                <span className="flex aspect-square items-center justify-center overflow-hidden rounded bg-muted">
                  {a.url ? <img src={a.url} alt={a.title} className="size-full object-cover" loading="lazy" /> : <FilmIcon className="size-8 text-muted-foreground" />}
                </span>
                <span className="line-clamp-2 text-xs font-medium">{a.title}</span>
                <span className="text-[11px] text-muted-foreground">
                  {a.kind === "VIDEO" ? "Video" : "Ảnh"} · {a.sizeMb} MB
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-red-600"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`Xóa "${a.title}" khỏi thư viện?`)) act(() => deleteAssetAction(a.id));
                  }}
                >
                  <Trash2Icon /> Xóa
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
