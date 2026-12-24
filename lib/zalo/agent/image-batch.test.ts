import { describe, expect, it } from "vitest";
import { lostBesideImages, lostInBatchNote, mentionsLostImage, pickUsableImages, SAME_BATCH_MS, type BatchImage } from "./image-batch";

const T0 = Date.parse("2026-12-24T04:31:00Z");
/** ảnh gửi `sec` giây trước mốc T0; `ok: false` = tải hỏng */
const img = (id: string, sec: number, ok = true): BatchImage => ({ id, mediaPath: ok ? `zalo/c/${id}.jpg` : null, createdAt: new Date(T0 - sec * 1000) });
const ids = (rows: readonly BatchImage[]) => rows.map((r) => r.id);

describe("pickUsableImages: ảnh nào còn dùng được khi có ảnh tải hỏng (D158, nới ở D208)", () => {
  it("không ảnh nào hỏng thì lấy hết, giữ thứ tự", () => {
    const r = pickUsableImages([img("a", 0), img("b", 2), img("c", 3600)], null);
    expect(ids(r.images)).toEqual(["a", "b", "c"]);
    expect(r.lostAt).toBeNull();
    expect(r.lost).toEqual([]);
  });

  it("loạt ba ảnh có MỘT ảnh hỏng: hai ảnh tải được của loạt vẫn dùng (ca ngày 24/12/2026)", () => {
    const r = pickUsableImages([img("a", 0, false), img("b", 1), img("c", 2)], null);
    expect(ids(r.images)).toEqual(["b", "c"]);
    expect(ids(r.lost)).toEqual(["a"]);
    expect(r.lostAt).toEqual(new Date(T0));
  });

  it("ảnh hỏng nằm giữa loạt cũng vậy", () => {
    const r = pickUsableImages([img("a", 0), img("b", 1, false), img("c", 2)], null);
    expect(ids(r.images)).toEqual(["a", "c"]);
    expect(ids(r.lost)).toEqual(["b"]);
  });

  it("ảnh CŨ HƠN đợt của ảnh hỏng vẫn bị chặn: không lùi về tấm logo của hôm trước (D158)", () => {
    const r = pickUsableImages([img("a", 0, false), img("b", 1), img("old", 3 * 3600)], null);
    expect(ids(r.images)).toEqual(["b"]);
    // ảnh mới nhất hỏng và không còn ảnh nào cùng đợt: không dùng ảnh nào
    const alone = pickUsableImages([img("a", 0, false), img("old", 3 * 3600)], null);
    expect(alone.images).toEqual([]);
    expect(alone.lostAt).toEqual(new Date(T0));
  });

  it("ranh giới một đợt là SAME_BATCH_MS tính từ ảnh hỏng mới nhất", () => {
    const edge = SAME_BATCH_MS / 1000;
    expect(ids(pickUsableImages([img("a", 0, false), img("b", edge)], null).images)).toEqual(["b"]);
    expect(pickUsableImages([img("a", 0, false), img("b", edge + 1)], null).images).toEqual([]);
  });

  it("ảnh mới hơn ảnh hỏng thì luôn dùng được, dù ảnh hỏng thuộc một đợt cũ", () => {
    const r = pickUsableImages([img("new", 0), img("lost", 2 * 3600, false), img("older", 2 * 3600 + 5), img("ancient", 9 * 3600)], null);
    expect(ids(r.images)).toEqual(["new", "older"]);
    expect(ids(r.lost)).toEqual(["lost"]);
  });

  it("nhiều ảnh hỏng trong loạt: đếm đủ, mốc chặn tính từ ảnh hỏng mới nhất", () => {
    const r = pickUsableImages([img("a", 0, false), img("b", 1, false), img("c", 2)], null);
    expect(ids(r.images)).toEqual(["c"]);
    expect(ids(r.lost)).toEqual(["a", "b"]);
  });

  it("ảnh được reply mà hỏng: không dùng ảnh nào, vì họ đang nói đúng ảnh đó", () => {
    const pinned = img("p", 7200, false);
    const r = pickUsableImages([pinned, img("a", 0), img("b", 1)], "p");
    expect(r.images).toEqual([]);
    expect(ids(r.lost)).toEqual(["p"]);
    expect(r.lostAt).toEqual(pinned.createdAt);
  });

  it("ảnh được reply tải được thì luôn đứng đầu, kể cả khi ảnh mới nhất của nhóm hỏng", () => {
    const r = pickUsableImages([img("p", 7200), img("a", 0, false), img("b", 600)], "p");
    expect(ids(r.images)).toEqual(["p"]);
    expect(ids(r.lost)).toEqual(["a"]);
  });
});

describe("lostBesideImages: ảnh hỏng nào liên quan tới các ảnh đang dùng", () => {
  it("chỉ tính ảnh hỏng gửi cùng đợt với ít nhất một ảnh đang dùng", () => {
    const used = [img("b", 1), img("c", 2)];
    expect(ids(lostBesideImages(used, [img("a", 0, false)]))).toEqual(["a"]);
    // ảnh hỏng từ hai giờ trước không liên quan tới ảnh vừa gửi: không nhắc
    expect(lostBesideImages([img("new", 0)], [img("lost", 7200, false)])).toEqual([]);
    expect(lostBesideImages([], [img("a", 0, false)])).toEqual([]);
  });
});

describe("câu báo ảnh tải hỏng", () => {
  it("nêu số ảnh, giờ gửi và cách làm tiếp", () => {
    expect(lostInBatchNote(1, "11:31")).toBe("Lưu ý: có 1 ảnh anh/chị gửi lúc 11:31 em không tải được nên em chưa dùng ảnh đó. Cần làm cả ảnh đó thì anh/chị gửi lại rồi tag em giúp ạ.");
    expect(lostInBatchNote(2, "09:05")).toContain("có 2 ảnh anh/chị gửi lúc 09:05");
  });

  it("câu trả lời đã nói về ảnh hỏng thì không nói lần hai", () => {
    expect(mentionsLostImage("Ảnh anh/chị gửi lúc 11:31 em không tải được về.")).toBe(true);
    expect(mentionsLostImage("Ảnh vừa gửi bị tải hỏng ạ.")).toBe(true);
    expect(mentionsLostImage("Dạ em nhận rồi ạ, em làm cho 2 logo.")).toBe(false);
  });
});
