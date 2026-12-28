import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_AGE_MS, replyIsCommand, triage } from "./triage";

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

describe("triage: trả lời (reply) vào tin của tài khoản (D214)", () => {
  const reply = { ...base, isGroup: true, text: "đổi sang màu đen giúp em", quoteOwner: "1111" };

  it("không cần tag, nhưng còn phải xem tin gốc có phải của trợ lý", () => {
    expect(triage(reply)).toEqual({ act: "reply", text: "đổi sang màu đen giúp em" });
  });
  it("có tag tài khoản thì là lệnh như thường", () => {
    expect(triage({ ...reply, text: "@Xưởng Gió đổi màu", mentions: [{ uid: "1111", pos: 0, len: 10, type: 0 }] })).toEqual({ act: "group", text: "đổi màu" });
  });
  it("trả lời tin của người khác, hoặc trả lời mà tag người khác hay @All, thì im", () => {
    expect(triage({ ...reply, quoteOwner: "2222" }).act).toBe("ignore");
    expect(triage({ ...reply, quoteOwner: null }).act).toBe("ignore");
    expect(triage({ ...reply, ownUid: null }).act).toBe("ignore");
    expect(triage({ ...reply, text: "@Hùng xem giúp", mentions: [{ uid: "2222", pos: 0, len: 5, type: 0 }] }).act).toBe("ignore");
    expect(triage({ ...reply, text: "@All xem nhé", mentions: [{ uid: "-1", pos: 0, len: 4, type: 1 }] }).act).toBe("ignore");
  });
  it("chính tài khoản trả lời tin của mình thì không bao giờ là lệnh; sticker, ảnh không tag cũng vậy", () => {
    expect(triage({ ...reply, isSelf: true }).act).toBe("ignore");
    expect(triage({ ...reply, kind: "STICKER" }).act).toBe("ignore");
    expect(triage({ ...reply, kind: "IMAGE" }).act).toBe("ignore");
  });
});

describe("replyIsCommand", () => {
  it("lời nhờ việc hay câu hỏi là lệnh", () => {
    for (const t of ["đổi sang màu đen giúp em", "mẫu 3 nhé", "giá bao nhiêu", "sao chậm vậy?", "đẹp quá, làm thêm mẫu 5", "được không em?"]) expect(replyIsCommand(t, false), t).toBe(true);
  });
  it("cảm ơn, khen, biểu tượng thì trợ lý im, kể cả khi đang chờ", () => {
    for (const t of ["cảm ơn em nhiều", "đẹp quá", "đẹp quá em ơi", "👍👍", "haha", "tuyệt vời", "thanks em"]) {
      expect(replyIsCommand(t, false), t).toBe(false);
      expect(replyIsCommand(t, true), t).toBe(false);
    }
  });
  it("ok, thôi: chỉ là lệnh khi trợ lý đang chờ họ trả lời", () => {
    for (const t of ["ok em", "oke", "làm đi", "thôi khỏi"]) {
      expect(replyIsCommand(t, true), t).toBe(true);
      expect(replyIsCommand(t, false), t).toBe(false);
    }
  });
});
