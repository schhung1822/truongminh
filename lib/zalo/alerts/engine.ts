import { alertText, settleSlot, stepSlot, type AlertAction, type AlertCheck, type AlertConfig, type AlertGroup, type AlertSlot, type AlertSlots, type MessageCtx } from "./rules";

/**
 * Một vòng cảnh báo (D187), tách khỏi CSDL, mạng và đồng hồ để thử được: nhận các hàm đo, trạng thái cũ và hàm gửi, trả về trạng
 * thái mới. Mọi điều cần báo trong CÙNG một vòng gộp thành MỘT tin (nhiều Zalo cá nhân rớt cùng lúc thì không nhắn mỗi cái một tin).
 */

export type ProbeResult = {
  checks: AlertCheck[];
  /** true = danh sách đã đủ: khóa nào không còn trong đó (ví dụ tài khoản đã xóa) thì bỏ ngăn trạng thái của nó */
  complete: boolean;
};

/** null = lần này không đo được: giữ nguyên trạng thái cũ (không coi là "đã ổn", cũng không coi là "có vấn đề"). */
export type Probe = () => Promise<ProbeResult | null>;

export type AlertLogEntry = { at: number; action: AlertAction; key: string; title: string; delivered: boolean };

export type EngineDeps = {
  now: number;
  config: AlertConfig;
  slots: AlertSlots;
  probes: Partial<Record<AlertGroup, Probe>>;
  /** gửi một tin tới những người nhận; true = ít nhất một người nhận được */
  send: (text: string) => Promise<boolean>;
  ctx: Omit<MessageCtx, "now">;
};

export type CycleResult = { slots: AlertSlots; log: AlertLogEntry[] };

const GROUPS: AlertGroup[] = ["credits", "accounts", "kie", "system"];

const GROUP_ENABLED: Record<AlertGroup, (c: AlertConfig) => boolean> = {
  credits: (c) => c.alertCredits,
  accounts: (c) => c.alertAccounts,
  kie: (c) => c.alertKie,
  system: (c) => c.alertSystem,
};

const ORDER: Record<AlertAction, number> = { alert: 0, repeat: 1, recovered: 2 };

type Item = { check: AlertCheck; action: AlertAction; slot: AlertSlot };

export async function runAlertCycle(d: EngineDeps): Promise<CycleResult> {
  const slots: AlertSlots = { ...d.slots };
  // nhóm đã tắt: bỏ trạng thái của nó, bật lại sau thì tính từ đầu
  for (const [key, s] of Object.entries(slots)) if (!GROUP_ENABLED[s.group](d.config)) delete slots[key];

  const items: Item[] = [];
  for (const group of GROUPS) {
    const probe = d.probes[group];
    if (!probe || !GROUP_ENABLED[group](d.config)) continue;
    let result: ProbeResult | null;
    try {
      result = await probe();
    } catch {
      result = null;
    }
    if (!result) continue;
    if (result.complete) {
      const keep = new Set(result.checks.map((c) => c.key));
      for (const [key, s] of Object.entries(slots)) if (s.group === group && !keep.has(key)) delete slots[key];
    }
    for (const check of result.checks) {
      const r = stepSlot(slots[check.key], check, d.now);
      if (r.action === "recovered") delete slots[check.key];
      else if (r.slot) slots[check.key] = r.slot;
      else delete slots[check.key];
      if (r.action && r.slot) items.push({ check, action: r.action, slot: r.slot });
    }
  }

  if (items.length === 0) return { slots, log: [] };

  items.sort((a, b) => ORDER[a.action] - ORDER[b.action]);
  const ctx: MessageCtx = { ...d.ctx, now: d.now };
  const text = items.map((i) => alertText(i.action, i.slot, i.check, ctx)).join("\n\n");
  let delivered = false;
  try {
    delivered = await d.send(text);
  } catch {
    delivered = false;
  }
  for (const i of items) {
    if (i.action !== "recovered") slots[i.check.key] = settleSlot(i.slot, i.action, delivered, d.now);
  }
  return { slots, log: items.map((i) => ({ at: d.now, action: i.action, key: i.check.key, title: i.slot.title, delivered })) };
}
