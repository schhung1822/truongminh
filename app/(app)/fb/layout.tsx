import { notFound } from "next/navigation";
import { FB_LEAD_ENABLED } from "@/lib/fb/feature";

/** Module Lead Facebook đang tạm đóng (lib/fb/feature.ts) thì mọi trang /fb/* coi như không có. */
export default function FbLayout({ children }: { children: React.ReactNode }) {
  if (!FB_LEAD_ENABLED) notFound();
  return children;
}
