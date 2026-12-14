import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_AGE_MS, triage } from "./triage";

const base = { isSelf: false, isGroup: false, kind: "TEXT" as const, text: "làm catalog", ageMs: 1000, mentions: [], ownUid: "1111", names: ["Xưởng Gió"] };

describe("triage: tin nhắn riêng", () => {
  it("tin riêng của người khác đi tiếp (việc người đó có phải nhân viên không xét sau)", () => {
    expect(triage(base)).toEqual({ act: "direct" });
  });

  it("ảnh cũng đi tiếp; sticker, tin thoại, file thì bỏ", () => {
    expect(triage({ ...base, kind: "IMAGE" })).toEqual({ act: "direct" });
    for (const kind of ["STICKER", "VOICE", "FILE", "OTHER"] as const) expect(triage({ ...base, kind }).act).toBe("ignore");
  });
});

describe("triage: tin của chính tài khoản", () => {
  it("không bao giờ là lệnh, dù là chat riêng hay nhóm có tag chính mình", () => {
    expect(triage({ ...base, isSelf: true }).act).toBe("ignore");
    expect(triage({ ...base, isSelf: true, isGroup: true, text: "@Xưởng Gió làm đi" }).act).toBe("ignore");
  });
});

describe("triage: tin cũ", () => {
  it("quá hạn thì bỏ, đúng hạn thì còn", () => {
    expect(triage({ ...base, ageMs: MAX_MESSAGE_AGE_MS + 1 }).act).toBe("ignore");
    expect(triage({ ...base, ageMs: MAX_MESSAGE_AGE_MS }).act).toBe("direct");
  });
});

describe("triage: nhóm", () => {
  const group = { ...base, isGroup: true };

  it("tin thường trong nhóm (khách nói chuyện với nhau) bị bỏ qua", () => {
    expect(triage({ ...group, text: "anh ơi làm catalog giúp em" }).act).toBe("ignore");
  });

  it("tag đúng tài khoản thì đi tiếp, kèm lời dặn đã bỏ chữ tag", () => {
    const r = triage({ ...group, text: "@Xưởng Gió làm catalog cho khách Minh", mentions: [{ uid: "1111", pos: 0, len: 10, type: 0 }] });
    expect(r).toEqual({ act: "group", text: "làm catalog cho khách Minh" });
  });

  it("tag người khác thì bỏ qua", () => {
    expect(triage({ ...group, text: "@Hùng xem giúp", mentions: [{ uid: "2222", pos: 0, len: 5, type: 0 }] }).act).toBe("ignore");
  });

  it("gõ tay @tên cũng được; sticker trong nhóm thì không", () => {
    expect(triage({ ...group, text: "@xuong gio làm đi" })).toEqual({ act: "group", text: "làm đi" });
    expect(triage({ ...group, kind: "STICKER", text: "[Sticker]" }).act).toBe("ignore");
  });
});
