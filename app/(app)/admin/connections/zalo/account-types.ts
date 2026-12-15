import type { GroupSummary } from "@/lib/zalo/personal/overview-stats";

/** Một tài khoản Zalo cá nhân như trang quản lý hiện ra. */
export type AccountRow = {
  id: string;
  name: string;
  phone: string | null;
  avatarUrl: string | null;
  status: "CONNECTED" | "CONNECTING" | "DISCONNECTED" | "LOGGED_OUT";
  lastError: string | null;
  lastConnectedAt: string | null;
  autoConnect: boolean;
  contacts: number;
  /** vai trò của trợ lý chạy trên tài khoản này; null = tắt (D165) */
  agentRole: string | null;
  /** số nhóm theo từng loại (D166) và số bài chờ duyệt (D180) */
  summary: GroupSummary;
};

export const ACCOUNT_STATUS: Record<AccountRow["status"], { label: string; className: string }> = {
  CONNECTED: { label: "Đang kết nối", className: "bg-emerald-100 text-emerald-800 hover:bg-emerald-100" },
  CONNECTING: { label: "Đang nối...", className: "bg-amber-100 text-amber-800 hover:bg-amber-100" },
  DISCONNECTED: { label: "Đã ngắt", className: "bg-muted text-muted-foreground hover:bg-muted" },
  LOGGED_OUT: { label: "Cần quét QR lại", className: "bg-red-100 text-red-800 hover:bg-red-100" },
};
