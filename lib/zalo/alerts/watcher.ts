import "server-only";
import os from "node:os";
import { chatVendor } from "@/lib/ai/vendor";
import { getEnv } from "@/lib/env";
import { countChatGroups } from "../agent/converse/usage";
import { getZaloSettings, type ZaloSettings } from "../settings";
import { sendAlertText } from "./deliver";
import { runAlertCycle } from "./engine";
import { accountsProbe, creditsProbe, kieProbe, systemProbe } from "./probes";
import { RESTART_GAP_MS } from "./rules";
import { ALERT_LOG_MAX, loadState, readHeartbeat, saveState, writeHeartbeat } from "./store";

/**
 * Vòng theo dõi cảnh báo cho quản lý (D187), bật từ instrumentation.ts cùng các việc chạy nền khác. Mỗi phút một lượt:
 *  - ghi "nhịp tim" (web còn sống) để lần khởi động sau biết web đã ngừng bao lâu;
 *  - nếu cảnh báo đang tắt thì xong ngay (không đo gì, không gọi ai);
 *  - nếu bật thì đo: Zalo cá nhân + máy chủ mỗi phút, lỗi kie.ai mỗi 5 phút, token kie.ai mỗi 10 phút, rồi runAlertCycle quyết định.
 * Không bao giờ ném lỗi ra ngoài: cảnh báo hỏng không được kéo web hỏng theo.
 */

const TICK_MS = 60_000;
/** Chờ các Zalo cá nhân nối lại xong rồi mới đo lượt đầu, khỏi báo nhầm lúc web vừa chạy. */
const FIRST_TICK_MS = 45_000;
const BOOT_KEEP_MS = 30 * 60_000;

type Boot = { at: number; boots: number[]; restart: { downAt: number; upAt: number } | null };
type Runtime = { tick: number; boot: Boot | null; settings: ZaloSettings | null; timer: NodeJS.Timeout | null };

const g = globalThis as unknown as { __alertWatcher?: Runtime };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 200);

/** Có việc nào đang gọi Claude không (bộ não chính, dự phòng, bước Claude nhìn ảnh, hoặc nhóm bật trò chuyện): không dùng thì không báo chuyện hạn mức của Claude. */
const usesClaude = async (s: ZaloSettings) =>
  chatVendor(s.chatModel) === "anthropic" || (!!s.chatFallbackModel && chatVendor(s.chatFallbackModel) === "anthropic") || s.requestAnalysis || (await countChatGroups().catch(() => 0)) > 0;

function formatter() {
  const f = new Intl.DateTimeFormat("vi-VN", { timeZone: getEnv().APP_TIMEZONE, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hourCycle: "h23" });
  return (ms: number) => f.format(new Date(ms));
}

async function init(rt: Runtime): Promise<void> {
  const now = Date.now();
  let last: Awaited<ReturnType<typeof readHeartbeat>> = null;
  try {
    last = await readHeartbeat();
  } catch {
    // chưa đọc được: coi như lần chạy đầu
  }
  const boots = [...(last?.boots ?? []).filter((t) => now - t <= BOOT_KEEP_MS), now];
  rt.boot = { at: now, boots, restart: last && now - last.at >= RESTART_GAP_MS ? { downAt: last.at, upAt: now } : null };
  await writeHeartbeat({ at: now, boots }).catch(() => {});
}

async function tick(rt: Runtime): Promise<void> {
  const boot = rt.boot;
  if (!boot) return;
  const now = Date.now();
  rt.tick++;
  await writeHeartbeat({ at: now, boots: boot.boots }).catch(() => {});

  let settings: ZaloSettings | null;
  try {
    settings = await getZaloSettings();
    rt.settings = settings;
  } catch {
    settings = rt.settings; // CSDL không trả lời: vẫn đo tiếp bằng cấu hình đã biết, để còn báo được chuyện CSDL hỏng
  }
  if (!settings) return;

  const state = await loadState();
  if (!settings.enabled || !settings.alertEnabled) {
    // Tắt cảnh báo: xóa trạng thái cũ để lần bật sau tính từ đầu (không báo "đã ổn sau 3 ngày" cho chuyện đã quên)
    if (Object.keys(state.slots).length > 0) await saveState({ slots: {}, log: state.log });
    return;
  }

  const due = (every: number) => rt.tick === 1 || rt.tick % every === 0;
  const fmt = formatter();
  const result = await runAlertCycle({
    now,
    config: settings,
    slots: state.slots,
    probes: {
      credits: creditsProbe(settings, { withBalance: due(10), claudeInUse: await usesClaude(settings) }),
      accounts: accountsProbe(settings),
      kie: due(5) ? kieProbe(settings, now) : undefined,
      system: systemProbe({ now, fmt, checkStorage: due(5), boots: boot.boots, restart: boot.restart }),
    },
    send: async (text) => (await sendAlertText(text, settings.alertUserIds)).delivered,
    ctx: { host: os.hostname(), fmt },
  });
  const changed = result.log.length > 0 || JSON.stringify(result.slots) !== JSON.stringify(state.slots);
  if (changed) await saveState({ slots: result.slots, log: [...state.log, ...result.log].slice(-ALERT_LOG_MAX) });
  for (const e of result.log) console.log(`Cảnh báo quản lý: ${e.action} ${e.key} (${e.title}) ${e.delivered ? "đã gửi" : "CHƯA gửi được"}.`);
}

/** Bật vòng theo dõi (một lần cho mỗi tiến trình). Gọi từ instrumentation.ts, không chờ. */
export function startAlertWatcher(): void {
  if (g.__alertWatcher) return;
  const rt: Runtime = { tick: 0, boot: null, settings: null, timer: null };
  g.__alertWatcher = rt;

  const loop = async () => {
    try {
      await tick(rt);
    } catch (e) {
      console.error("Cảnh báo quản lý: lượt đo lỗi:", errText(e));
    }
    rt.timer = setTimeout(loop, TICK_MS);
    rt.timer.unref();
  };

  void init(rt)
    .catch((e) => console.error("Cảnh báo quản lý: không khởi động được:", errText(e)))
    .finally(() => {
      rt.timer = setTimeout(loop, FIRST_TICK_MS);
      rt.timer.unref();
    });
}
