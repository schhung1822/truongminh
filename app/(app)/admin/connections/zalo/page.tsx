import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { whyCannotAddBot } from "@/lib/zalo/bot-access";
import { getZaloSettings } from "@/lib/zalo/settings";
import { loadMyZalo } from "@/lib/zalo/staff";
import { loadBotViews } from "./bot-data";
import { BotsHub } from "./bots-hub";

export const metadata: Metadata = { title: "Kết nối: Zalo" };

/**
 * Kết nối > Zalo, mục Bot (D150): mọi vai trò vào được. Mỗi người thấy bot của mình và bot chung của xưởng; quản lý thấy thêm
 * bot của từng nhân viên. Mọi việc với một bot làm ở trang riêng của bot đó (./bot/[id]).
 */
export default async function ZaloConnectionPage() {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  const [settings, bots, my, owned] = await Promise.all([getZaloSettings(), loadBotViews(user), loadMyZalo(user.id), db.zaloBot.count({ where: { ownerId: user.id } })]);

  return (
    <div className="flex flex-col gap-6">
      {!settings.enabled && (
        <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          Zalo đang tắt: bot chưa gửi, chưa nhận tin.{" "}
          {isAdmin ? (
            <>
              Bật lại ở{" "}
              <Link href="/admin/connections/zalo/settings" className="underline underline-offset-4">
                Cài đặt chung
              </Link>
              .
            </>
          ) : (
            "Báo quản lý bật lại."
          )}
        </p>
      )}
      <BotsHub
        bots={bots}
        isAdmin={isAdmin}
        addBlocked={whyCannotAddBot(user, my?.access ?? "NONE", owned)}
        isHttps={getEnv().APP_URL.startsWith("https://")}
        me={{
          code: my?.code ?? null,
          pairingOn: settings.enabled && settings.pairing,
          zalo: (my?.zalo ?? []).map((z) => ({ contactId: z.contactId, zaloName: z.zaloName, botName: z.botName })),
        }}
      />
    </div>
  );
}
