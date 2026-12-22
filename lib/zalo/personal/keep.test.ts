import { describe, expect, it } from "vitest";
import { isPairRequest, KeepGate, keepsMessages, ownMediaKey, unstoredNeedsAgent } from "./keep";

describe("keepsMessages: cuộc chat nào của Zalo cá nhân được lưu tin (D196)", () => {
  it("nhóm chỉ lưu khi đã bật trợ lý, Hộp thư bật hay tắt không đổi được điều đó", () => {
    expect(keepsMessages({ isGroup: true, agentMode: "CUSTOMER", inboxOn: false })).toBe(true);
    expect(keepsMessages({ isGroup: true, agentMode: "INTERNAL", inboxOn: false })).toBe(true);
    for (const agentMode of [null, undefined, "", "OFF"]) {
      expect(keepsMessages({ isGroup: true, agentMode, inboxOn: false }), String(agentMode)).toBe(false);
      expect(keepsMessages({ isGroup: true, agentMode, inboxOn: true }), String(agentMode)).toBe(false);
    }
  });

  it("chat riêng chỉ lưu khi Hộp thư đang bật", () => {
    expect(keepsMessages({ isGroup: false, agentMode: null, inboxOn: true })).toBe(true);
    expect(keepsMessages({ isGroup: false, agentMode: null, inboxOn: false })).toBe(false);
  });
});

describe("tin không lưu: có còn đưa cho trợ lý không", () => {
  it("nhận ra lệnh xin ghép nối ở chat riêng", () => {
    expect(isPairRequest("TEXT", "/ghepnoi 1234")).toBe(true);
    expect(isPairRequest("TEXT", "/pair")).toBe(true);
    expect(isPairRequest("TEXT", "ghép nối giúp em")).toBe(false);
    expect(isPairRequest("TEXT", "/help")).toBe(false);
    expect(isPairRequest("IMAGE", "/ghepnoi 1234")).toBe(false);
  });

  it("nhóm chưa bật: không tin nào đi tiếp, kể cả tin tag tài khoản hay tin của nhân viên", () => {
    const base = { isGroup: true, kind: "TEXT" as const };
    expect(unstoredNeedsAgent({ ...base, text: "@Lê Công làm catalog", staff: false })).toBe(false);
    expect(unstoredNeedsAgent({ ...base, text: "@Lê Công làm catalog", staff: true })).toBe(false);
    expect(unstoredNeedsAgent({ ...base, text: "/ghepnoi 1234", staff: false })).toBe(false);
    expect(unstoredNeedsAgent({ ...base, text: "mai giao hàng nhé", staff: false })).toBe(false);
    expect(unstoredNeedsAgent({ ...base, kind: "IMAGE", text: "@Lê Công", staff: false })).toBe(false);
  });

  it("chat riêng không lưu: chỉ nhân viên đã ghép nối và lệnh ghép nối đi tiếp", () => {
    const base = { isGroup: false, kind: "TEXT" as const };
    expect(unstoredNeedsAgent({ ...base, text: "chào em", staff: true })).toBe(true);
    expect(unstoredNeedsAgent({ ...base, text: "/ghepnoi 1234", staff: false })).toBe(true);
    expect(unstoredNeedsAgent({ ...base, text: "chào em", staff: false })).toBe(false);
    expect(unstoredNeedsAgent({ ...base, text: "gửi anh mail a@b.vn", staff: false })).toBe(false);
  });
});

describe("KeepGate: nhớ ngắn hạn các cuộc chat không lưu", () => {
  it("trong hạn thì trả điều đã nhớ, hết hạn thì quên", () => {
    const gate = new KeepGate(1000);
    gate.set("p:a:1", { contactId: "c1", staff: false }, 0);
    expect(gate.get("p:a:1", 999)).toEqual({ contactId: "c1", staff: false });
    expect(gate.get("p:a:1", 1000)).toBeNull();
    expect(gate.size).toBe(0);
    expect(gate.get("p:a:2", 0)).toBeNull();
  });

  it("bật / tắt nhóm thì quên ngay cuộc chat đó, không đụng cuộc chat khác", () => {
    const gate = new KeepGate(60_000);
    gate.set("p:a:1", { contactId: "c1", staff: false }, 0);
    gate.set("p:a:2", { contactId: null, staff: false }, 0);
    gate.forget("p:a:1");
    expect(gate.get("p:a:1", 1)).toBeNull();
    expect(gate.get("p:a:2", 1)).toEqual({ contactId: null, staff: false });
  });

  it("không lớn mãi: đầy thì bỏ hết rồi nhớ lại từ đầu", () => {
    const gate = new KeepGate(60_000, 3);
    for (const id of ["1", "2", "3"]) gate.set(id, { contactId: id, staff: false }, 0);
    gate.set("2", { contactId: "2b", staff: false }, 0); // cuộc chat đã nhớ: không tính là thêm
    expect(gate.size).toBe(3);
    gate.set("4", { contactId: "4", staff: true }, 0);
    expect(gate.size).toBe(1);
    expect(gate.get("4", 1)).toEqual({ contactId: "4", staff: true });
  });
});

describe("ownMediaKey: file nào thuộc riêng một tin (được xóa theo tin)", () => {
  it("ảnh tải về từ Zalo của đúng hội thoại đó", () => {
    expect(ownMediaKey("c1", "zalo/c1/123.jpg")).toBe("zalo/c1/123.jpg");
    expect(ownMediaKey("c1", "zalo/c1/out-abc.jpg")).toBe("zalo/c1/out-abc.jpg");
  });

  it("ảnh dùng chung, ảnh của hội thoại khác, đường dẫn lạ: không xóa", () => {
    expect(ownMediaKey("c1", "mockups/b1/2026-12/x.webp")).toBeNull();
    expect(ownMediaKey("c1", "materials/zy-12.jpg")).toBeNull();
    expect(ownMediaKey("c1", "zalo/c2/123.jpg")).toBeNull();
    expect(ownMediaKey("c1", "zalo/c10/123.jpg")).toBeNull();
    expect(ownMediaKey("c1", "zalo/c1/../c2/123.jpg")).toBeNull();
    expect(ownMediaKey("c1", null)).toBeNull();
    expect(ownMediaKey("", "zalo//123.jpg")).toBeNull();
  });
});
