import sharp from "sharp";
import { ThreadType } from "zca-js";
import { beforeEach, describe, expect, it } from "vitest";
import { ZaloError } from "../client";
import { ALBUM_MAX, GAP_JITTER_MS, MIN_GAP_MS, PersonalChatClient, chunkAlbums, quoteFromMessage, withMention, withReplyTo, type PersonalApi } from "./client-core";

type Call = { content: unknown; threadId: string; type: ThreadType | undefined };

function fakeApi(opts: { fail?: boolean; withMessage?: boolean } = {}) {
  const calls: Call[] = [];
  const typing: { threadId: string; type: ThreadType | undefined }[] = [];
  let n = 100;
  const api = {
    sendMessage: async (content: unknown, threadId: string, type?: ThreadType) => {
      calls.push({ content, threadId, type });
      if (opts.fail) throw new Error("mạng đứt");
      const id = ++n;
      return opts.withMessage === false ? { message: null, attachment: [{ msgId: id }] } : { message: { msgId: id }, attachment: [] };
    },
    sendTypingEvent: async (threadId: string, type?: ThreadType) => {
      typing.push({ threadId, type });
      return { status: 0 };
    },
  } as unknown as PersonalApi;
  return { api, calls, typing };
}

function makeClient(account: string, api: PersonalApi | null, kind: "GROUP" | "PRIVATE" | null = "PRIVATE", clock = { t: 1_000_000 }) {
  const slept: number[] = [];
  const client = new PersonalChatClient(account, {
    getApi: () => api,
    chatTypeOf: async () => kind,
    sleep: async (ms) => {
      slept.push(ms);
      clock.t += ms;
    },
    now: () => clock.t,
    random: () => 0,
  });
  return { client, slept, clock };
}

// mỗi bài kiểm tra dùng tài khoản riêng: mốc giãn cách nằm trên globalThis nên không dùng chung được
let seq = 0;
const acc = () => `acc${++seq}`;

describe("PersonalChatClient.sendMessage", () => {
  it("chat riêng gửi theo kiểu người, trả mã tin có tiền tố p:<tài khoản>:", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "PRIVATE");
    const r = await client.sendMessage(`p:${a}:555`, "Xin chào");
    expect(f.calls).toEqual([{ content: "Xin chào", threadId: "555", type: ThreadType.User }]);
    expect(r).toEqual({ message_id: `p:${a}:101` });
  });

  it("nhóm gửi theo kiểu nhóm", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    await client.sendMessage(`p:${a}:777`, "Xong rồi ạ");
    expect(f.calls[0]).toMatchObject({ threadId: "777", type: ThreadType.Group });
  });

  it("cắt tin dài quá 2000 ký tự", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    await client.sendMessage(`p:${a}:1`, "a".repeat(3000));
    expect((f.calls[0].content as string).length).toBe(2000);
  });

  it("chưa kết nối: báo lỗi mã 401 (vòng gửi dừng hẳn, không thử lại) và không gửi gì", async () => {
    const a = acc();
    const { client } = makeClient(a, null);
    const err = await client.sendMessage(`p:${a}:1`, "x").catch((e) => e);
    expect(err).toBeInstanceOf(ZaloError);
    expect(err.code).toBe(401);
    expect(err.retryable).toBe(false);
    expect(err.message).toContain("chưa kết nối");
  });

  it("mã hội thoại của tài khoản khác hoặc của bot thì từ chối, không gửi", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    await expect(client.sendMessage("p:tai-khoan-khac:1", "x")).rejects.toBeInstanceOf(ZaloError);
    await expect(client.sendMessage("chat-cua-bot", "x")).rejects.toBeInstanceOf(ZaloError);
    expect(f.calls).toHaveLength(0);
  });

  it("hội thoại không còn trong CSDL thì từ chối", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, null);
    await expect(client.sendMessage(`p:${a}:1`, "x")).rejects.toMatchObject({ code: 410 });
    expect(f.calls).toHaveLength(0);
  });

  it("lỗi từ Zalo được gói thành ZaloError tiếng Việt", async () => {
    const f = fakeApi({ fail: true });
    const a = acc();
    const { client } = makeClient(a, f.api);
    const err = await client.sendMessage(`p:${a}:1`, "x").catch((e) => e);
    expect(err).toBeInstanceOf(ZaloError);
    expect(err.message).toContain("mạng đứt");
  });
});

describe("PersonalChatClient: giãn cách tin", () => {
  let a = "";
  beforeEach(() => {
    a = acc();
  });

  it("tin đầu đi ngay, các tin sau cách nhau tối thiểu MIN_GAP_MS", async () => {
    const f = fakeApi();
    const { client, slept } = makeClient(a, f.api);
    await client.sendMessage(`p:${a}:1`, "1");
    await client.sendMessage(`p:${a}:1`, "2");
    await client.sendMessage(`p:${a}:1`, "3");
    expect(slept).toEqual([MIN_GAP_MS, MIN_GAP_MS]);
  });

  it("độ lệch ngẫu nhiên nằm trong 0..GAP_JITTER_MS", async () => {
    const f = fakeApi();
    const slept: number[] = [];
    const clock = { t: 5_000_000 };
    const client = new PersonalChatClient(a, {
      getApi: () => f.api,
      chatTypeOf: async () => "PRIVATE",
      sleep: async (ms) => {
        slept.push(ms);
        clock.t += ms;
      },
      now: () => clock.t,
      random: () => 0.999,
    });
    await client.sendMessage(`p:${a}:1`, "1");
    await client.sendMessage(`p:${a}:1`, "2");
    expect(slept).toHaveLength(1);
    expect(slept[0]).toBeGreaterThanOrEqual(MIN_GAP_MS);
    expect(slept[0]).toBeLessThan(MIN_GAP_MS + GAP_JITTER_MS);
  });

  it("hai cuộc chat khác nhau của cùng một tài khoản vẫn nối đuôi nhau (cùng một mốc)", async () => {
    const f = fakeApi();
    const { client, slept } = makeClient(a, f.api);
    await Promise.all([client.sendMessage(`p:${a}:1`, "a"), client.sendMessage(`p:${a}:2`, "b")]);
    expect(slept).toHaveLength(1);
    expect(slept[0]).toBeGreaterThanOrEqual(MIN_GAP_MS);
  });

  it("tài khoản khác nhau không chờ nhau", async () => {
    const f = fakeApi();
    const a1 = acc();
    const a2 = acc();
    const c1 = makeClient(a1, f.api);
    const c2 = makeClient(a2, f.api);
    await c1.client.sendMessage(`p:${a1}:1`, "a");
    await c2.client.sendMessage(`p:${a2}:1`, "b");
    expect(c1.slept).toEqual([]);
    expect(c2.slept).toEqual([]);
  });
});

describe("PersonalChatClient: ảnh và file", () => {
  it("gửi ảnh kèm kích thước thật và chú thích; mã tin lấy từ phần đính kèm", async () => {
    const f = fakeApi({ withMessage: false });
    const a = acc();
    const { client } = makeClient(a, f.api);
    const img = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    const r = await client.sendPhoto({ chatId: `p:${a}:9`, image: img, fileName: "logo.jpg", caption: "Logo đây ạ" });
    const sent = f.calls[0].content as { msg: string; attachments: { filename: string; metadata: { totalSize: number; width?: number; height?: number } } };
    expect(sent.msg).toBe("Logo đây ạ");
    expect(sent.attachments.filename).toBe("logo.jpg");
    expect(sent.attachments.metadata).toMatchObject({ totalSize: img.length, width: 40, height: 30 });
    expect(r).toEqual({ message_id: `p:${a}:101`, message_ids: [`p:${a}:101`] });
  });

  it("tên file không có đuôi được thêm đuôi, ký tự cấm bị thay", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    await client.sendFile({ chatId: `p:${a}:9`, data: Buffer.from("abc"), fileName: "bao/gia" });
    const sent = f.calls[0].content as { attachments: { filename: string } };
    expect(sent.attachments.filename).toBe("bao_gia.bin");
  });

  it("file trên 50MB bị từ chối trước khi gửi", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    await expect(client.sendFile({ chatId: `p:${a}:9`, data: Buffer.alloc(51 * 1024 * 1024), fileName: "to.zip" })).rejects.toMatchObject({ code: 433 });
    expect(f.calls).toHaveLength(0);
  });
});

describe("PersonalChatClient.sendPhotos (album)", () => {
  const jpeg = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();

  it("nhiều ảnh đi trong MỘT lần gửi, không kèm chữ, mỗi ảnh có kích thước riêng", async () => {
    const f = fakeApi({ withMessage: false });
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    const r = await client.sendPhotos!({
      chatId: `p:${a}:9`,
      images: [
        { image: await jpeg(40, 30), fileName: "a.jpg" },
        { image: await jpeg(20, 50), fileName: "b.jpg" },
        { image: await jpeg(10, 10), fileName: "c.jpg" },
      ],
    });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].type).toBe(ThreadType.Group);
    const sent = f.calls[0].content as { msg: string; quote?: unknown; attachments: { filename: string; metadata: { width?: number; height?: number } }[] };
    expect(sent.msg).toBe("");
    expect(sent.quote).toBeUndefined();
    expect(sent.attachments.map((x) => x.filename)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(sent.attachments.map((x) => [x.metadata.width, x.metadata.height])).toEqual([[40, 30], [20, 50], [10, 10]]);
    expect(r).toEqual({ message_id: `p:${a}:101`, message_ids: [`p:${a}:101`] });
  });

  it("album trả về mã tin của TỪNG ảnh (D208: để ghi nhãn ảnh đó thuộc kết quả của logo nào)", async () => {
    const calls: unknown[] = [];
    const api = {
      sendMessage: async (content: unknown) => {
        calls.push(content);
        return { message: null, attachment: [{ msgId: 201 }, { msgId: 202 }, { msgId: null }, { msgId: 204 }] };
      },
    } as unknown as PersonalApi;
    const a = acc();
    const { client } = makeClient(a, api, "GROUP");
    const one = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    const r = await client.sendPhotos({ chatId: `p:${a}:9`, images: [1, 2, 3, 4].map((n) => ({ image: one, fileName: `${n}.jpg` })) });
    expect(calls).toHaveLength(1);
    // ảnh nào Zalo không trả mã thì bỏ qua, không làm lệch mã của ảnh khác
    expect(r).toEqual({ message_id: `p:${a}:201`, message_ids: [`p:${a}:201`, `p:${a}:202`, `p:${a}:204`] });
  });

  it("một ảnh thì gửi như ảnh thường (không thành mảng); không có ảnh thì không gửi gì", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    expect(await client.sendPhotos!({ chatId: `p:${a}:9`, images: [] })).toBeUndefined();
    await client.sendPhotos!({ chatId: `p:${a}:9`, images: [{ image: await jpeg(8, 8), fileName: "m.jpg" }] });
    expect(f.calls).toHaveLength(1);
    const sent = f.calls[0].content as { attachments: unknown };
    expect(Array.isArray(sent.attachments)).toBe(false);
  });

  it("quá ALBUM_MAX ảnh bị từ chối trước khi gửi", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api);
    const one = await jpeg(4, 4);
    const images = Array.from({ length: ALBUM_MAX + 1 }, (_, i) => ({ image: one, fileName: `${i}.jpg` }));
    await expect(client.sendPhotos!({ chatId: `p:${a}:9`, images })).rejects.toBeInstanceOf(ZaloError);
    expect(f.calls).toHaveLength(0);
  });

  it("album không trích dẫn tin người ra lệnh; khung trích dẫn để dành cho tin chữ gửi sau", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    const one = await jpeg(4, 4);
    const quote = quoteFromMessage({ content: "tạo logo", msgType: "webchat", propertyExt: undefined, uidFrom: "u1", msgId: "1", cliMsgId: "2", ts: "3", ttl: 0 } as never);
    await withReplyTo(quote, async () => {
      await client.sendPhotos!({ chatId: `p:${a}:9`, images: [{ image: one, fileName: "a.jpg" }, { image: one, fileName: "b.jpg" }] });
      await client.sendMessage(`p:${a}:9`, "Xong rồi ạ");
    });
    expect((f.calls[0].content as { quote?: unknown }).quote).toBeUndefined();
    // tin chữ gửi sau vẫn được trích dẫn như thường lệ
    expect((f.calls[1].content as { quote?: unknown }).quote).toBeDefined();
  });

  it("Zalo từ chối thì báo lỗi, không gửi lại thành tin khác (tránh ảnh bị trùng)", async () => {
    const f = fakeApi({ fail: true });
    const a = acc();
    const { client } = makeClient(a, f.api);
    const one = await jpeg(4, 4);
    await expect(client.sendPhotos!({ chatId: `p:${a}:9`, images: [{ image: one, fileName: "a.jpg" }, { image: one, fileName: "b.jpg" }] })).rejects.toBeInstanceOf(ZaloError);
    expect(f.calls).toHaveLength(1);
  });
});

describe("chunkAlbums", () => {
  const nums = (n: number) => Array.from({ length: n }, (_, i) => i);
  it("ít hơn mức tối đa thì một album", () => {
    expect(chunkAlbums(nums(1))).toEqual([[0]]);
    expect(chunkAlbums(nums(ALBUM_MAX))).toHaveLength(1);
    expect(chunkAlbums([])).toEqual([]);
  });
  it("chia đều, không bỏ lại album một ảnh, giữ nguyên thứ tự", () => {
    const parts = chunkAlbums(nums(ALBUM_MAX + 1));
    expect(parts.map((p) => p.length)).toEqual([6, 5]);
    expect(parts.flat()).toEqual(nums(ALBUM_MAX + 1));
    for (const n of [11, 19, 20, 21, 25, 31, 47]) {
      const ps = chunkAlbums(nums(n));
      expect(ps.flat()).toEqual(nums(n));
      expect(Math.max(...ps.map((p) => p.length))).toBeLessThanOrEqual(ALBUM_MAX);
      expect(Math.min(...ps.map((p) => p.length))).toBeGreaterThanOrEqual(2);
    }
  });
  it("tham số max tùy chỉnh", () => {
    expect(chunkAlbums(nums(7), 3).map((p) => p.length)).toEqual([3, 2, 2]);
  });
});

describe("PersonalChatClient.sendTyping", () => {
  it("chat riêng: báo đang soạn tin; nhóm thì không", async () => {
    const f = fakeApi();
    const a = acc();
    await makeClient(a, f.api, "PRIVATE").client.sendTyping(`p:${a}:5`);
    await makeClient(a, f.api, "GROUP").client.sendTyping(`p:${a}:6`);
    expect(f.typing).toEqual([{ threadId: "5", type: ThreadType.User }]);
  });

  it("không bao giờ ném lỗi (chưa kết nối, mã lạ)", async () => {
    const a = acc();
    await expect(makeClient(a, null).client.sendTyping(`p:${a}:5`)).resolves.toBeUndefined();
    await expect(makeClient(a, null).client.sendTyping("lạ")).resolves.toBeUndefined();
  });
});

describe("PersonalChatClient: trích dẫn tin người ra lệnh (withReplyTo)", () => {
  const data = { content: "@Xưởng làm catalog", msgType: "webchat", propertyExt: undefined, uidFrom: "8888", msgId: "m1", cliMsgId: "c1", ts: "1700000000000", ttl: 0 } as unknown as Parameters<typeof quoteFromMessage>[0];

  it("quoteFromMessage chỉ lấy các trường thư viện cần", () => {
    const q = quoteFromMessage({ ...data, dName: "Hùng", status: 1 } as unknown as Parameters<typeof quoteFromMessage>[0]);
    expect(Object.keys(q).sort()).toEqual(["cliMsgId", "content", "msgId", "msgType", "propertyExt", "ts", "ttl", "uidFrom"]);
    expect(q.uidFrom).toBe("8888");
  });

  it("tin gửi ĐẦU TIÊN trích dẫn tin người ra lệnh, các tin sau thì không", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    await withReplyTo(quoteFromMessage(data), async () => {
      await client.sendMessage(`p:${a}:7`, "Em nhận việc rồi ạ");
      await client.sendMessage(`p:${a}:7`, "Em làm xong rồi ạ");
    });
    expect(f.calls[0].content).toMatchObject({ msg: "Em nhận việc rồi ạ", quote: { msgId: "m1", uidFrom: "8888" } });
    expect(f.calls[1].content).toBe("Em làm xong rồi ạ");
  });

  it("ngoài withReplyTo (việc nền) thì không có trích dẫn, tin giữ dạng chữ thuần", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    await client.sendMessage(`p:${a}:7`, "Xong rồi ạ");
    expect(f.calls[0].content).toBe("Xong rồi ạ");
  });

  it("ảnh đi trước chữ cũng nhận trích dẫn (chỉ một lần)", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    const img = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).jpeg().toBuffer();
    await withReplyTo(quoteFromMessage(data), async () => {
      await client.sendPhoto({ chatId: `p:${a}:7`, image: img, fileName: "a.jpg" });
      await client.sendMessage(`p:${a}:7`, "Đây ạ");
    });
    expect(f.calls[0].content).toHaveProperty("quote");
    expect(f.calls[1].content).toBe("Đây ạ");
  });

  it("Zalo từ chối tin có trích dẫn thì gửi lại thành tin thường, người dùng vẫn nhận được", async () => {
    const calls: unknown[] = [];
    const api = {
      sendMessage: async (content: unknown) => {
        calls.push(content);
        if (typeof content === "object" && content !== null && "quote" in content) throw new Error("quote lỗi");
        return { message: { msgId: 5 }, attachment: [] };
      },
      sendTypingEvent: async () => ({ status: 0 }),
    } as unknown as PersonalApi;
    const a = acc();
    const { client } = makeClient(a, api, "GROUP");
    const r = await withReplyTo(quoteFromMessage(data), () => client.sendMessage(`p:${a}:7`, "Xin chào"));
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe("Xin chào");
    expect(r).toEqual({ message_id: `p:${a}:5` });
  });

  it("lỗi cả hai lần thì ném ZaloError", async () => {
    const f = fakeApi({ fail: true });
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    await expect(withReplyTo(quoteFromMessage(data), () => client.sendMessage(`p:${a}:7`, "x"))).rejects.toBeInstanceOf(ZaloError);
    expect(f.calls).toHaveLength(2);
  });
});

describe("PersonalChatClient: tag người giao việc", () => {
  it("withMention đặt @Tên ở đầu và ghi đúng vị trí, độ dài đoạn tag", () => {
    const r = withMention("Xong rồi ạ", { uid: "8888", name: "  Hùng  Nguyễn " });
    expect(r.msg).toBe("@Hùng Nguyễn Xong rồi ạ");
    expect(r.mentions).toEqual([{ pos: 0, uid: "8888", len: "@Hùng Nguyễn".length }]);
  });

  it("tin báo việc xong gửi kèm mentions", async () => {
    const f = fakeApi();
    const a = acc();
    const { client } = makeClient(a, f.api, "GROUP");
    await client.sendMessage(`p:${a}:7`, "Xong rồi ạ", { mention: { uid: "8888", name: "Hùng" } });
    expect(f.calls[0].content).toEqual({ msg: "@Hùng Xong rồi ạ", mentions: [{ pos: 0, uid: "8888", len: 5 }] });
  });

  it("tên rỗng không làm hỏng tin", () => {
    expect(withMention("a", { uid: "1", name: "   " }).msg).toBe("@bạn a");
  });
});
