import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ stylizeStyle: { findMany: vi.fn(), createMany: vi.fn() } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: m }));
vi.mock("./throttle", () => ({ once: <T,>(_k: string, fn: () => Promise<T>) => fn() }));

import { SEED_BOARD, SEED_STYLES, seedKey } from "@/lib/design/stylize-seed";
import { addSeedStyles, countMissingSeedStyles } from "./stylize-seed";

beforeEach(() => {
  vi.clearAllMocks();
  m.stylizeStyle.findMany.mockResolvedValue([]);
  m.stylizeStyle.createMany.mockResolvedValue({ count: 0 });
});

describe("addSeedStyles", () => {
  it("bảng chưa có gu dựng sẵn nào: thêm đủ cả bộ, bật sẵn, không gắn pin", async () => {
    const r = await addSeedStyles();
    expect(r).toEqual({ added: SEED_STYLES.length, total: SEED_STYLES.length });
    expect(m.stylizeStyle.findMany).toHaveBeenCalledWith({ where: { imageUrl: { startsWith: "builtin:" } }, select: { imageUrl: true } });
    const rows = m.stylizeStyle.createMany.mock.calls[0][0].data as Record<string, unknown>[];
    expect(rows).toHaveLength(SEED_STYLES.length);
    expect(rows[0]).toMatchObject({ pinId: null, imageUrl: seedKey(SEED_STYLES[0].id), boardName: SEED_BOARD, usable: true, isActive: true, name: SEED_STYLES[0].name, recipe: SEED_STYLES[0].recipe });
    expect(new Set(rows.map((x) => x.imageUrl)).size).toBe(SEED_STYLES.length);
  });

  it("chỉ thêm gu còn thiếu; gu đã có (kể cả đã tắt hay đã bỏ) không bị đụng tới", async () => {
    m.stylizeStyle.findMany.mockResolvedValue([{ imageUrl: seedKey(SEED_STYLES[0].id) }, { imageUrl: seedKey(SEED_STYLES[1].id) }]);
    const r = await addSeedStyles();
    expect(r.added).toBe(SEED_STYLES.length - 2);
    const rows = m.stylizeStyle.createMany.mock.calls[0][0].data as { imageUrl: string }[];
    expect(rows.map((x) => x.imageUrl)).not.toContain(seedKey(SEED_STYLES[0].id));
    expect(rows.map((x) => x.imageUrl)).not.toContain(seedKey(SEED_STYLES[1].id));
  });

  it("đã đủ thì không ghi gì", async () => {
    m.stylizeStyle.findMany.mockResolvedValue(SEED_STYLES.map((s) => ({ imageUrl: seedKey(s.id) })));
    expect(await addSeedStyles()).toEqual({ added: 0, total: SEED_STYLES.length });
    expect(m.stylizeStyle.createMany).not.toHaveBeenCalled();
  });
});

describe("countMissingSeedStyles", () => {
  it("đếm số gu dựng sẵn chưa có dòng", async () => {
    expect(await countMissingSeedStyles()).toBe(SEED_STYLES.length);
    m.stylizeStyle.findMany.mockResolvedValue([{ imageUrl: seedKey(SEED_STYLES[2].id) }]);
    expect(await countMissingSeedStyles()).toBe(SEED_STYLES.length - 1);
  });
});
