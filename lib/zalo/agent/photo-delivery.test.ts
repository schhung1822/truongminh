import { describe, expect, it } from "vitest";
import { ZaloError } from "../client";
import { ALBUM_MAX } from "../personal/client-core";
import { deliverPhotos, type DeliveryDeps, type DeliveryImage } from "./photo-delivery";

type Sent = { kind: "photo"; ids: string[] } | { kind: "album"; ids: string[] };

/** Bộ gửi giả: ghi lại từng lượt gửi; `failAlbum`/`failPhoto` quyết định lượt nào lỗi. */
function harness(opts: { album?: boolean; ids?: boolean; failAlbum?: (n: number) => Error | undefined; failPhoto?: (id: string, n: number) => Error | undefined } = {}) {
  const sent: Sent[] = [];
  const slept: number[] = [];
  let gates = 0;
  let albumCalls = 0;
  const photoTries = new Map<string, number>();
  const idOf = (fileName: string) => fileName.replace(/\.jpg$/, "");
  const client: DeliveryDeps["client"] = {
    sendPhoto: async (i) => {
      const id = idOf(i.fileName);
      const n = (photoTries.get(id) ?? 0) + 1;
      photoTries.set(id, n);
      const e = opts.failPhoto?.(id, n);
      if (e) throw e;
      sent.push({ kind: "photo", ids: [id] });
      return opts.ids ? { message_id: `m-${id}` } : {};
    },
    ...(opts.album === false
      ? {}
      : {
          sendPhotos: async (i) => {
            const e = opts.failAlbum?.(++albumCalls);
            if (e) throw e;
            const ids = i.images.map((x) => idOf(x.fileName));
            sent.push({ kind: "album", ids });
            return opts.ids ? { message_id: `m-${ids[0]}`, message_ids: ids.map((x) => `m-${x}`) } : {};
          },
        }),
  };
  const deps: DeliveryDeps = {
    client,
    chatId: "p:a:1",
    gate: async (fn) => {
      gates++;
      return fn();
    },
    sleep: async (ms) => {
      slept.push(ms);
    },
    gapMs: 5,
    retryDelaysMs: [30, 80],
    stopCodes: new Set([401, 410, 422, 429]),
  };
  return { deps, sent, slept, gates: () => gates, photoTries };
}

const imgs = (n: number, bad: string[] = []): DeliveryImage[] =>
  Array.from({ length: n }, (_, i) => {
    const id = `i${i + 1}`;
    return {
      id,
      load: async () => {
        if (bad.includes(id)) throw new Error("không đọc được ảnh");
        return Buffer.from(id);
      },
    };
  });

describe("deliverPhotos: album", () => {
  it("bộ gửi có album và từ 2 ảnh: cả loạt đi thành MỘT album, một lượt trong hàng đợi", async () => {
    const h = harness();
    const r = await deliverPhotos(imgs(4), h.deps);
    expect(h.sent).toEqual([{ kind: "album", ids: ["i1", "i2", "i3", "i4"] }]);
    expect(h.gates()).toBe(1);
    expect(r).toEqual({ sent: 4, lastError: null, albums: 1, messageIds: [] });
  });

  it("trả về mã tin của mọi ảnh đã gửi, cả ảnh trong album lẫn ảnh gửi lẻ (D208)", async () => {
    const album = harness({ ids: true });
    expect((await deliverPhotos(imgs(3), album.deps)).messageIds).toEqual(["m-i1", "m-i2", "m-i3"]);
    const single = harness({ ids: true, album: false });
    expect((await deliverPhotos(imgs(2), single.deps)).messageIds).toEqual(["m-i1", "m-i2"]);
    // album hỏng rồi gửi lẻ: vẫn đủ mã của từng ảnh, không trùng
    const fallback = harness({ ids: true, failAlbum: () => new ZaloError("Zalo cá nhân không gửi được: quá số ảnh", 0, false) });
    expect((await deliverPhotos(imgs(2), fallback.deps)).messageIds).toEqual(["m-i1", "m-i2"]);
  });

  it("loạt dài hơn mức tối đa được chia thành nhiều album, giữ thứ tự", async () => {
    const h = harness();
    const r = await deliverPhotos(imgs(ALBUM_MAX + 1), h.deps);
    expect(h.sent.map((s) => s.kind)).toEqual(["album", "album"]);
    expect(h.sent.flatMap((s) => s.ids)).toEqual(imgs(ALBUM_MAX + 1).map((x) => x.id));
    expect(r.sent).toBe(ALBUM_MAX + 1);
    expect(r.albums).toBe(2);
  });

  it("một ảnh thì gửi như ảnh thường", async () => {
    const h = harness();
    const r = await deliverPhotos(imgs(1), h.deps);
    expect(h.sent).toEqual([{ kind: "photo", ids: ["i1"] }]);
    expect(r).toEqual({ sent: 1, lastError: null, albums: 0, messageIds: [] });
  });

  it("album lỗi thường: gửi lẻ từng ảnh của album đó, người nhận vẫn có đủ ảnh", async () => {
    const h = harness({ failAlbum: () => new ZaloError("Zalo cá nhân không gửi được: quá số ảnh", 0, false) });
    const r = await deliverPhotos(imgs(3), h.deps);
    expect(h.sent).toEqual([
      { kind: "photo", ids: ["i1"] },
      { kind: "photo", ids: ["i2"] },
      { kind: "photo", ids: ["i3"] },
    ]);
    expect(r.sent).toBe(3);
    expect(r.albums).toBe(0);
  });

  it("album lỗi 'dừng hẳn' (mất kết nối): không gửi lẻ, không thử các album sau", async () => {
    const h = harness({ failAlbum: () => new ZaloError("chưa kết nối", 401, false) });
    const r = await deliverPhotos(imgs(ALBUM_MAX + 1), h.deps);
    expect(h.sent).toEqual([]);
    expect(r.sent).toBe(0);
    expect(r.lastError).toContain("chưa kết nối");
  });

  it("album đầu lỗi thường, các album sau vẫn đi", async () => {
    const h = harness({ failAlbum: (n) => (n === 1 ? new ZaloError("lỗi tạm", 0, false) : undefined) });
    const r = await deliverPhotos(imgs(ALBUM_MAX + 1), h.deps);
    // album 1 (6 ảnh) rơi về gửi lẻ, album 2 (5 ảnh) đi nguyên
    expect(h.sent.filter((s) => s.kind === "photo")).toHaveLength(6);
    expect(h.sent.filter((s) => s.kind === "album")).toHaveLength(1);
    expect(r.sent).toBe(ALBUM_MAX + 1);
    expect(r.albums).toBe(1);
  });

  it("lỗi tạm thời (retryable) của album được thử lại trước khi gửi lẻ", async () => {
    const h = harness({ failAlbum: (n) => (n === 1 ? new ZaloError("mạng chập chờn", 0, true) : undefined) });
    const r = await deliverPhotos(imgs(3), h.deps);
    expect(h.sent).toEqual([{ kind: "album", ids: ["i1", "i2", "i3"] }]);
    expect(h.slept).toContain(30);
    expect(r).toMatchObject({ sent: 3, albums: 1 });
  });

  it("một ảnh không đọc được: album vẫn đi với các ảnh còn lại, ảnh hỏng tính là chưa gửi", async () => {
    const h = harness();
    const r = await deliverPhotos(imgs(4, ["i2"]), h.deps);
    expect(h.sent).toEqual([{ kind: "album", ids: ["i1", "i3", "i4"] }]);
    expect(r.sent).toBe(3);
    expect(r.lastError).toContain("không đọc được ảnh");
  });

  it("chỉ còn một ảnh đọc được thì gửi như ảnh thường", async () => {
    const h = harness();
    const r = await deliverPhotos(imgs(3, ["i1", "i3"]), h.deps);
    expect(h.sent).toEqual([{ kind: "photo", ids: ["i2"] }]);
    expect(r.sent).toBe(1);
  });

  it("nghỉ giữa các lượt: một lần sau mỗi album", async () => {
    const h = harness();
    await deliverPhotos(imgs(ALBUM_MAX + 1), h.deps);
    expect(h.slept.filter((ms) => ms === 5)).toHaveLength(2);
  });
});

describe("deliverPhotos: gửi lẻ (bot Zalo, không có album)", () => {
  it("gửi từng ảnh theo thứ tự, mỗi ảnh một lượt trong hàng đợi", async () => {
    const h = harness({ album: false });
    const r = await deliverPhotos(imgs(3), h.deps);
    expect(h.sent.map((s) => s.ids[0])).toEqual(["i1", "i2", "i3"]);
    expect(h.sent.every((s) => s.kind === "photo")).toBe(true);
    expect(h.gates()).toBe(3);
    expect(r).toEqual({ sent: 3, lastError: null, albums: 0, messageIds: [] });
  });

  it("lỗi tạm thời thì chờ rồi thử lại, hết lượt thử thì ghi lỗi và đi tiếp ảnh sau", async () => {
    const h = harness({ album: false, failPhoto: (id) => (id === "i1" ? new ZaloError("bảo trì", 0, true) : undefined) });
    const r = await deliverPhotos(imgs(2), h.deps);
    expect(h.photoTries.get("i1")).toBe(3); // 1 lần đầu + 2 lần thử lại
    expect(h.slept.slice(0, 2)).toEqual([30, 80]);
    expect(h.sent.map((s) => s.ids[0])).toEqual(["i2"]);
    expect(r.sent).toBe(1);
    expect(r.lastError).toContain("bảo trì");
  });

  it("lỗi 'dừng hẳn' thì không gửi các ảnh sau", async () => {
    const h = harness({ album: false, failPhoto: (id) => (id === "i2" ? new ZaloError("bị chặn", 429, false) : undefined) });
    const r = await deliverPhotos(imgs(4), h.deps);
    expect(h.sent.map((s) => s.ids[0])).toEqual(["i1"]);
    expect(r.sent).toBe(1);
  });

  it("ảnh không đọc được thì bỏ qua, ảnh khác vẫn gửi", async () => {
    const h = harness({ album: false });
    const r = await deliverPhotos(imgs(3, ["i2"]), h.deps);
    expect(h.sent.map((s) => s.ids[0])).toEqual(["i1", "i3"]);
    expect(r.sent).toBe(2);
    expect(r.lastError).toContain("không đọc được ảnh");
  });
});
