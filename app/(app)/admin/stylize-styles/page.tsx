import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { VISIBLE_BOARD } from "@/lib/pinterest/board-use";
import { GuBoard, type BoardChoice, type GuItem } from "./gu-board";

export const metadata: Metadata = { title: "Gu cách điệu" };

export default async function StylizeStylesPage() {
  await requireAdmin();
  const [rows, boards, unseen, skipped] = await Promise.all([
    db.stylizeStyle.findMany({ where: { usable: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] }),
    db.pinterestBoard.findMany({ where: VISIBLE_BOARD, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { pins: true } } } }),
    db.pinterestPin.groupBy({ by: ["boardId"], where: { stylizeStyle: { is: null } }, _count: { _all: true } }),
    db.stylizeStyle.count({ where: { usable: false } }),
  ]);
  const left = new Map(unseen.map((u) => [u.boardId, u._count._all]));
  const choices: BoardChoice[] = boards.map((b) => ({ id: b.id, name: b.name, total: b._count.pins, unseen: left.get(b.id) ?? 0 }));
  const items: GuItem[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    recipe: r.recipe,
    imageUrl: r.imageUrl,
    boardName: r.boardName,
    forCut: r.forCut,
    isActive: r.isActive,
  }));
  const active = items.filter((i) => i.isActive).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Gu cách điệu</h1>
        <p className="max-w-3xl text-muted-foreground">
          Hệ thống học phong cách từ các mẫu mác, patch bạn chọn trên Pinterest rồi làm ảnh <b>Cách điệu logo</b> theo đúng gu đó.{" "}
          {active > 0 ? (
            <>
              Đang có <b>{active} gu bật</b>: ảnh cách điệu mới chỉ làm theo các gu này.
            </>
          ) : (
            <>
              Chưa có gu nào bật nên ảnh cách điệu vẫn dùng bộ kiểu dựng sẵn.
            </>
          )}
        </p>
      </div>
      <GuBoard boards={choices} items={items} skipped={skipped} />
    </div>
  );
}
