import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({}) }));
vi.mock("../inbound-image", () => ({ fetchInboundImage: async () => ({ ok: false, error: "không dùng trong test" }) }));

import { rememberLostImage, resetLostImages, retryLostImage, type RetryDeps } from "./image-retry";

type Fetched = Awaited<ReturnType<RetryDeps["fetchImage"]>>;
const OK = { ok: true, data: Buffer.from("jpeg"), ext: "jpg" } as unknown as Fetched;
const BAD = { ok: false, error: "quá giờ" } as unknown as Fetched;

function harness(results: Fetched[] | (() => Promise<Fetched>)) {
  const saved: string[] = [];
  const marked: { id: string; key: string }[] = [];
  const clock = { t: 1_000_000 };
  let calls = 0;
  const deps: RetryDeps = {
    fetchImage: async () => {
      calls++;
      return typeof results === "function" ? results() : (results[calls - 1] ?? BAD);
    },
    save: async (key) => {
      saved.push(key);
    },
    markLoaded: async (id, key) => {
      marked.push({ id, key });
    },
    now: () => clock.t,
  };
  return { deps, saved, marked, clock, calls: () => calls };
}

const LINK = { contactId: "c1", msgId: "88/99", url: "https://example.invalid/a.jpg" };

beforeEach(() => resetLostImages());

describe("thử tải lại ảnh gửi vào nhóm mà lúc nhận tải hỏng (D208)", () => {
  it("không nhớ link của tin đó thì không làm gì", async () => {
    const h = harness([OK]);
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(0);
  });

  it("tải lại được: lưu vào kho, sửa dòng tin, và quên link", async () => {
    const h = harness([OK]);
    rememberLostImage("m1", LINK, h.clock.t);
    const key = await retryLostImage("m1", h.deps);
    expect(key).toBe("zalo/c1/88_99.jpg");
    expect(h.saved).toEqual(["zalo/c1/88_99.jpg"]);
    expect(h.marked).toEqual([{ id: "m1", key: "zalo/c1/88_99.jpg" }]);
    // đã xong: gọi lại không tải thêm lần nào
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(1);
  });

  it("vẫn hỏng: lần sau phải cách ít nhất 20 giây, và tối đa hai lần", async () => {
    const h = harness([BAD, BAD, OK]);
    rememberLostImage("m1", LINK, h.clock.t);
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    // gọi lại ngay: chưa đủ giãn cách, không tải
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(1);
    h.clock.t += 21_000;
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(2);
    // đã đủ hai lần: thôi hẳn, dù lần thứ ba sẽ được
    h.clock.t += 60_000;
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(2);
    expect(h.saved).toEqual([]);
  });

  it("lần đầu hỏng, lần hai được", async () => {
    const h = harness([BAD, OK]);
    rememberLostImage("m1", LINK, h.clock.t);
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    h.clock.t += 25_000;
    expect(await retryLostImage("m1", h.deps)).toBe("zalo/c1/88_99.jpg");
  });

  it("link quá 24 giờ thì không thử nữa", async () => {
    const h = harness([OK]);
    rememberLostImage("m1", LINK, h.clock.t);
    h.clock.t += 24 * 3600_000 + 1;
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    expect(h.calls()).toBe(0);
  });

  it("hai nơi cùng thử một ảnh: chỉ tải MỘT lần, cả hai nhận cùng kết quả", async () => {
    let release: (v: Fetched) => void = () => {};
    const h = harness(() => new Promise<Fetched>((res) => (release = res)));
    rememberLostImage("m1", LINK, h.clock.t);
    const a = retryLostImage("m1", h.deps);
    const b = retryLostImage("m1", h.deps);
    release(OK);
    expect(await a).toBe("zalo/c1/88_99.jpg");
    expect(await b).toBe("zalo/c1/88_99.jpg");
    expect(h.calls()).toBe(1);
    expect(h.saved).toHaveLength(1);
  });

  it("lỗi khi lưu kho hay sửa dòng tin không ném ra ngoài", async () => {
    const h = harness([OK]);
    h.deps.save = async () => {
      throw new Error("kho lỗi");
    };
    rememberLostImage("m1", LINK, h.clock.t);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await retryLostImage("m1", h.deps)).toBeNull();
    quiet.mockRestore();
    expect(h.marked).toEqual([]);
  });
});
