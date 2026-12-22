import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThreadType } from "zca-js";
import type { API, Message } from "zca-js";

vi.mock("server-only", () => ({}));
vi.mock("@/generated/prisma/client", () => {
  class PrismaClientKnownRequestError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  return { Prisma: { PrismaClientKnownRequestError } };
});
vi.mock("@/lib/db", () => ({
  db: {
    zaloContact: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    zaloMessage: { create: vi.fn() },
  },
}));
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ put: storagePut }) }));
vi.mock("../inbound-image", () => ({ fetchInboundImage: vi.fn() }));
vi.mock("../settings", () => ({ getZaloSettings: vi.fn() }));
vi.mock("./folder", () => ({ refreshGroupNameIfStale: vi.fn() }));

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { fetchInboundImage } from "../inbound-image";
import { getZaloSettings } from "../settings";
import { ingestPersonalMessage } from "./ingest";
import { keepGate } from "./keep";

const storagePut = vi.fn();
const m = db as unknown as {
  zaloContact: Record<"findUnique" | "create" | "update", ReturnType<typeof vi.fn>>;
  zaloMessage: Record<"create", ReturnType<typeof vi.fn>>;
};
const fetchImage = fetchInboundImage as unknown as ReturnType<typeof vi.fn>;
const settings = getZaloSettings as unknown as ReturnType<typeof vi.fn>;
const g = globalThis as unknown as { __zaloPersonalInbox?: unknown };

const api = {
  getGroupInfo: vi.fn(async (id: string) => ({ gridInfoMap: { [id]: { name: "Nhóm Khách Gió", avt: "" } } })),
  getUserInfo: vi.fn(async (id: string) => ({ changed_profiles: { [id]: { displayName: "Anh Nam" } } })),
} as unknown as API;

let seq = 0;
function msg(over: { group?: boolean; threadId?: string; isSelf?: boolean; content?: unknown; msgType?: string; mentions?: unknown[]; dName?: string }): Message {
  seq++;
  return {
    type: over.group === false ? ThreadType.User : ThreadType.Group,
    threadId: over.threadId ?? "g1",
    isSelf: over.isSelf ?? false,
    data: {
      msgId: `m${seq}`,
      msgType: over.msgType ?? "webchat",
      content: over.content ?? "xin chào",
      dName: over.dName ?? "Chị Lan",
      uidFrom: "u9",
      ts: "1766390000000",
      mentions: over.mentions,
    },
  } as unknown as Message;
}

const photo = { content: { href: "https://cdn.zalo/x.jpg", title: "" }, msgType: "chat.photo" };

beforeEach(() => {
  vi.clearAllMocks();
  keepGate().clear();
  g.__zaloPersonalInbox = undefined;
  settings.mockResolvedValue({ enabled: true, inbox: false });
  m.zaloContact.findUnique.mockResolvedValue(null);
  m.zaloContact.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "c-new", role: "CUSTOMER", agentMode: null, ...data }));
  m.zaloContact.update.mockResolvedValue({});
  m.zaloMessage.create.mockResolvedValue({ id: "row1" });
  fetchImage.mockResolvedValue({ ok: true, ext: "jpg", data: Buffer.from("x") });
});

describe("ingestPersonalMessage: nhóm chưa bật (D196)", () => {
  it("lần đầu thấy tin: ghi nhóm vào danh sách, không lưu tin, không tải ảnh", async () => {
    expect(await ingestPersonalMessage("acc", api, msg(photo))).toBeNull();
    expect(m.zaloContact.create).toHaveBeenCalledTimes(1);
    expect(m.zaloContact.create.mock.calls[0][0].data).toMatchObject({ chatId: "p:acc:g1", chatType: "GROUP", displayName: "Nhóm Khách Gió", threadId: "g1" });
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
    expect(m.zaloContact.update).not.toHaveBeenCalled();
    expect(fetchImage).not.toHaveBeenCalled();
    expect(storagePut).not.toHaveBeenCalled();
  });

  it("các tin sau đó: bỏ qua hẳn, không hỏi CSDL thêm lần nào", async () => {
    await ingestPersonalMessage("acc", api, msg({}));
    expect(m.zaloContact.findUnique).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) expect(await ingestPersonalMessage("acc", api, msg(i % 2 ? photo : {}))).toBeNull();
    expect(m.zaloContact.findUnique).toHaveBeenCalledTimes(1);
    expect(m.zaloContact.create).toHaveBeenCalledTimes(1);
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it("nhóm đã có trong danh sách mà chưa bật: không tạo lại, không lưu", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ id: "c1", agentMode: null, role: "CUSTOMER", chatType: "GROUP", displayName: "Nhóm A" });
    expect(await ingestPersonalMessage("acc", api, msg({}))).toBeNull();
    expect(m.zaloContact.create).not.toHaveBeenCalled();
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
  });

  it("tin tag tài khoản trong nhóm chưa bật cũng dừng ở đây: không lưu, không tới trợ lý (bot im lặng hoàn toàn)", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ id: "c1", agentMode: null, role: "CUSTOMER", chatType: "GROUP", displayName: "Nhóm A" });
    expect(await ingestPersonalMessage("acc", api, msg({ content: "@Lê Công làm catalog", mentions: [{ uid: "me", pos: 0, len: 8 }] }))).toBeNull();
    // tin tag kế tiếp đi theo điều đã nhớ: vẫn dừng, không hỏi CSDL
    expect(await ingestPersonalMessage("acc", api, msg({ content: "@Lê Công ơi", mentions: [{ uid: "me", pos: 0, len: 8 }] }))).toBeNull();
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
    expect(m.zaloContact.findUnique).toHaveBeenCalledTimes(1);
  });

  it("tin chính chủ gõ trong nhóm chưa bật cũng không lưu", async () => {
    expect(await ingestPersonalMessage("acc", api, msg({ isSelf: true, content: "@ai đó" }))).toBeNull();
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
  });
});

describe("ingestPersonalMessage: nhóm đã bật", () => {
  const on = { id: "c1", agentMode: "CUSTOMER", role: "CUSTOMER", chatType: "GROUP", displayName: "Nhóm A" };

  it("lưu tin chữ kèm người nói và cập nhật hội thoại", async () => {
    m.zaloContact.findUnique.mockResolvedValue(on);
    const r = await ingestPersonalMessage("acc", api, msg({ content: "mẫu này đẹp" }));
    expect(r).toMatchObject({ contactId: "c1", messageId: "row1", kind: "TEXT", text: "mẫu này đẹp" });
    expect(m.zaloMessage.create.mock.calls[0][0].data).toMatchObject({ contactId: "c1", direction: "IN", text: "Chị Lan: mẫu này đẹp", senderId: "u9", senderName: "Chị Lan" });
    expect(m.zaloContact.update).toHaveBeenCalledTimes(1);
  });

  it("tải ảnh về kho và ghi đường dẫn vào tin", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ ...on, agentMode: "INTERNAL" });
    const r = await ingestPersonalMessage("acc", api, msg(photo));
    expect(r).toMatchObject({ kind: "IMAGE", messageId: "row1", imageError: null });
    expect(storagePut).toHaveBeenCalledTimes(1);
    expect(storagePut.mock.calls[0][0]).toMatch(/^zalo\/c1\/m\d+\.jpg$/);
    expect(m.zaloMessage.create.mock.calls[0][0].data.mediaPath).toMatch(/^zalo\/c1\//);
  });

  it("không nhớ nhóm đã bật là 'không lưu': tin nào cũng xét lại, tắt nhóm là ngừng lưu", async () => {
    m.zaloContact.findUnique.mockResolvedValue(on);
    await ingestPersonalMessage("acc", api, msg({}));
    await ingestPersonalMessage("acc", api, msg({}));
    expect(m.zaloMessage.create).toHaveBeenCalledTimes(2);
    m.zaloContact.findUnique.mockResolvedValue({ ...on, agentMode: null });
    expect(await ingestPersonalMessage("acc", api, msg(photo))).toBeNull();
    expect(m.zaloMessage.create).toHaveBeenCalledTimes(2);
    expect(storagePut).not.toHaveBeenCalled();
  });

  it("nhóm chưa bật vừa được bật (quên điều đã nhớ): tin kế tiếp được lưu", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ ...on, agentMode: null });
    await ingestPersonalMessage("acc", api, msg({}));
    m.zaloContact.findUnique.mockResolvedValue(on);
    await ingestPersonalMessage("acc", api, msg({}));
    expect(m.zaloMessage.create).not.toHaveBeenCalled(); // còn đang nhớ là không lưu
    keepGate().forget("p:acc:g1"); // nút bật nhóm trên web làm việc này
    await ingestPersonalMessage("acc", api, msg({}));
    expect(m.zaloMessage.create).toHaveBeenCalledTimes(1);
  });

  it("tin Zalo gửi lại (trùng mã) thì bỏ qua", async () => {
    m.zaloContact.findUnique.mockResolvedValue(on);
    const Dup = Prisma.PrismaClientKnownRequestError as unknown as new (code: string) => Error;
    m.zaloMessage.create.mockRejectedValue(new Dup("P2002"));
    expect(await ingestPersonalMessage("acc", api, msg({}))).toBeNull();
    expect(m.zaloContact.update).not.toHaveBeenCalled();
  });
});

describe("ingestPersonalMessage: chat riêng", () => {
  const dm = { group: false, threadId: "u1", dName: "Anh Nam" };

  it("Hộp thư tắt: không lưu tin, không tạo hội thoại, không tải ảnh", async () => {
    expect(await ingestPersonalMessage("acc", api, msg({ ...dm, content: "alo em ơi" }))).toBeNull();
    expect(await ingestPersonalMessage("acc", api, msg({ ...dm, ...photo }))).toBeNull();
    expect(m.zaloContact.create).not.toHaveBeenCalled();
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
    expect(fetchImage).not.toHaveBeenCalled();
    expect(m.zaloContact.findUnique).toHaveBeenCalledTimes(1);
  });

  it("Hộp thư tắt, người lạ nhắn /ghepnoi: tạo hội thoại để ghép nối, tin vẫn không lưu, kể cả khi vừa nhắn tin thường trước đó", async () => {
    await ingestPersonalMessage("acc", api, msg({ ...dm, content: "alo" }));
    const r = await ingestPersonalMessage("acc", api, msg({ ...dm, content: "/ghepnoi 1234" }));
    expect(r).toMatchObject({ contactId: "c-new", messageId: null, text: "/ghepnoi 1234" });
    expect(m.zaloContact.create).toHaveBeenCalledTimes(1);
    expect(m.zaloContact.create.mock.calls[0][0].data).toMatchObject({ chatId: "p:acc:u1", chatType: "PRIVATE", displayName: "Anh Nam" });
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
  });

  it("Hộp thư tắt, nhân viên đã ghép nối nhắn riêng: tới trợ lý (để chỉ sang bot) nhưng không lưu", async () => {
    m.zaloContact.findUnique.mockResolvedValue({ id: "s1", role: "STAFF", agentMode: null, chatType: "PRIVATE", displayName: "Hùng" });
    expect(await ingestPersonalMessage("acc", api, msg({ ...dm, content: "làm catalog giúp anh" }))).toMatchObject({ contactId: "s1", messageId: null });
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
  });

  it("Hộp thư bật: lưu như trước", async () => {
    settings.mockResolvedValue({ enabled: true, inbox: true });
    const r = await ingestPersonalMessage("acc", api, msg({ ...dm, content: "alo em ơi" }));
    expect(r).toMatchObject({ contactId: "c-new", messageId: "row1" });
    expect(m.zaloMessage.create.mock.calls[0][0].data).toMatchObject({ direction: "IN", text: "alo em ơi", senderId: null });
  });

  it("Hộp thư bật nhưng Zalo đang tắt tổng: không lưu", async () => {
    settings.mockResolvedValue({ enabled: false, inbox: true });
    expect(await ingestPersonalMessage("acc", api, msg({ ...dm, content: "alo" }))).toBeNull();
    expect(m.zaloMessage.create).not.toHaveBeenCalled();
  });
});
