import { describe, expect, it } from "vitest";
import { albums, albumSpans, avatarColor, AVATAR_COLORS, bodyOf, dayLabel, initials, linkParts, listTime, onlyImage, threadRows, type MessageItem } from "./inbox-view";

// giờ theo máy chạy test: dùng new Date(năm, tháng, ngày...) để không phụ thuộc múi giờ
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const now = new Date(2026, 11, 15, 15, 0);
const msg = (over: Partial<MessageItem> = {}): MessageItem => ({ id: "m", direction: "IN", author: "CONTACT", kind: "TEXT", text: "chào", mediaUrl: null, failed: false, error: null, at: at(15, 9), byName: null, senderId: "1", senderName: "Anh Minh", ...over });

describe("thời gian ở danh sách", () => {
  it("trong ngày thì tương đối, hôm qua và trong tuần ghi tên ngày, xa hơn ghi ngày tháng", () => {
    expect(listTime(at(15, 15), now)).toBe("Vừa xong");
    expect(listTime(at(15, 14, 55), now)).toBe("5 phút");
    expect(listTime(at(15, 9), now)).toBe("6 giờ");
    expect(listTime(at(14, 23), now)).toBe("Hôm qua");
    expect(listTime(at(11, 8), now)).toBe("T6");
    expect(listTime(at(1, 8), now)).toBe("01/12");
    expect(listTime(new Date(2025, 0, 5).toISOString(), now)).toBe("05/01/25");
    expect(listTime(null, now)).toBe("");
  });

  it("vạch ngăn ngày trong khung chat", () => {
    expect(dayLabel(at(15, 1), now)).toBe("Hôm nay");
    expect(dayLabel(at(14, 23), now)).toBe("Hôm qua");
    expect(dayLabel(at(11, 8), now)).toBe("Thứ Sáu, 11/12/2026");
  });
});

describe("gom tin theo ngày và người gửi", () => {
  it("cùng người, cách nhau dưới 5 phút thì một cụm; đổi người, đổi ngày hay cách lâu thì tách", () => {
    const rows = threadRows(
      [
        msg({ id: "a", at: at(14, 9) }),
        msg({ id: "b", at: at(15, 9, 0) }),
        msg({ id: "c", at: at(15, 9, 2) }),
        msg({ id: "d", at: at(15, 9, 3), senderId: "2", senderName: "Chị Lan" }),
        msg({ id: "e", at: at(15, 9, 30), senderId: "2", senderName: "Chị Lan" }),
      ],
      now,
    );
    expect(rows.map((r) => [r.message.id, r.day !== null, r.first, r.last])).toEqual([
      ["a", true, true, true],
      ["b", true, true, false],
      ["c", false, false, true],
      ["d", false, true, true],
      ["e", false, true, true],
    ]);
  });

  it("tin của bot và của nhân viên không gộp chung; tin lỗi và tin hệ thống đứng riêng", () => {
    const rows = threadRows(
      [
        msg({ id: "bot", direction: "OUT", author: "BOT" }),
        msg({ id: "nv", direction: "OUT", author: "HUMAN", byName: "Hà" }),
        msg({ id: "loi", direction: "OUT", author: "HUMAN", byName: "Hà", failed: true }),
      ],
      now,
    );
    expect(rows.every((r) => r.first && r.last)).toBe(true);
  });
});

describe("album ảnh", () => {
  const photo = (id: string, second: number, over: Partial<MessageItem> = {}) => msg({ id, kind: "IMAGE", text: "[Ảnh]", mediaUrl: `/${id}.jpg`, at: new Date(2026, 11, 15, 9, 0, second).toISOString(), ...over });
  const ids = (xs: MessageItem[][]) => xs.map((g) => g.map((m) => m.id).join("+"));

  it("ảnh liền nhau của cùng người, cách nhau dưới một phút, thành một album", () => {
    expect(ids(albums([photo("a", 0), photo("b", 2), photo("c", 50), photo("d", 100)]))).toEqual(["a+b+c+d"]);
  });

  it("tách khi có tin chữ chen giữa, đổi người, cách quá một phút", () => {
    expect(ids(albums([photo("a", 0), msg({ id: "t", at: new Date(2026, 11, 15, 9, 0, 1).toISOString() }), photo("b", 2), photo("c", 3, { senderId: "2", senderName: "Chị Lan" }), photo("d", 70, { senderId: "2", senderName: "Chị Lan" })]))).toEqual(["a", "t", "b", "c", "d"]);
  });

  it("một album một lời kèm: lời khác thì mở album mới; ảnh gửi hỏng hay không tải được thì đứng riêng", () => {
    const said = (id: string, s: number, text: string) => photo(id, s, { text: `Anh Minh: ${text}` });
    expect(ids(albums([photo("a", 0), said("b", 1, "mẫu này"), photo("c", 2), said("d", 3, "mẫu kia"), photo("e", 4)]))).toEqual(["a+b+c", "d+e"]);
    expect(ids(albums([photo("a", 0), photo("b", 1, { mediaUrl: null }), photo("c", 2, { failed: true })]))).toEqual(["a", "b", "c"]);
  });

  it("ảnh gửi từ web mang lời riêng thì lời không phủ sang ảnh khác", () => {
    const web = (id: string, second: number, text: string | null = null) => photo(id, second, { direction: "OUT", author: "HUMAN", byName: "Hà", senderId: null, senderName: null, text });
    expect(ids(albums([web("a", 0, "lw102 · Decal"), web("b", 1, "lw103 · Jeans"), web("c", 2), web("d", 3)]))).toEqual(["a", "b", "c+d"]);
    expect(ids(albums([web("a", 0, "Quán Lá"), web("b", 1, "Quán Lá"), web("c", 2, "[Ảnh]")]))).toEqual(["a+b", "c"]);
  });

  it("dòng của album: giữ tin đầu, kèm cả loạt; cụm người gửi tính theo ảnh cuối", () => {
    const rows = threadRows([photo("a", 0), photo("b", 1), msg({ id: "t", at: new Date(2026, 11, 15, 9, 0, 5).toISOString() })], now);
    expect(rows.map((r) => [r.message.id, r.album?.length ?? 0, r.first, r.last])).toEqual([
      ["a", 2, true, false],
      ["t", 0, false, true],
    ]);
  });

  it("chia lưới sao cho hàng nào cũng đầy", () => {
    expect(albumSpans(2)).toEqual([3, 3]);
    expect(albumSpans(3)).toEqual([2, 2, 2]);
    expect(albumSpans(4)).toEqual([3, 3, 3, 3]);
    expect(albumSpans(5)).toEqual([3, 3, 2, 2, 2]);
    expect(albumSpans(7)).toEqual([3, 3, 3, 3, 2, 2, 2]);
    for (let n = 2; n <= 30; n++) expect(albumSpans(n).reduce((a, b) => a + b, 0) % 6, String(n)).toBe(0);
  });
});

describe("chữ trong bong bóng", () => {
  it("tin nhóm của Zalo cá nhân bỏ 'Tên: ' ở đầu vì tên đã hiện riêng", () => {
    expect(bodyOf(msg({ text: "Anh Minh: mai lấy hàng nhé" }))).toBe("mai lấy hàng nhé");
    expect(bodyOf(msg({ text: "Lưu ý: mai lấy hàng" }))).toBe("Lưu ý: mai lấy hàng");
    expect(bodyOf(msg({ text: "Anh Minh: x", direction: "OUT" }))).toBe("Anh Minh: x");
  });

  it("tin chỉ có ảnh thì không hiện chữ nhãn", () => {
    expect(onlyImage(msg({ kind: "IMAGE", mediaUrl: "/a.jpg", text: "[Ảnh]" }))).toBe(true);
    expect(onlyImage(msg({ kind: "IMAGE", mediaUrl: "/a.jpg", text: null }))).toBe(true);
    expect(onlyImage(msg({ kind: "IMAGE", mediaUrl: "/a.jpg", text: "Anh Minh: mẫu này" }))).toBe(false);
  });

  it("nhận link http/https, không nuốt dấu câu cuối, chữ khác giữ nguyên", () => {
    expect(linkParts("Xem https://a.vn/x?y=1. Rồi báo em")).toEqual([
      { text: "Xem ", href: null },
      { text: "https://a.vn/x?y=1", href: "https://a.vn/x?y=1" },
      { text: ". Rồi báo em", href: null },
    ]);
    expect(linkParts("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)", href: null }]);
    expect(linkParts("")).toEqual([]);
  });
});

describe("ảnh đại diện thay thế", () => {
  it("chữ cái đầu của từ đầu và từ cuối", () => {
    expect(initials("Anh Minh")).toBe("AM");
    expect(initials("cà phê gió - đặt mẫu")).toBe("CM");
    expect(initials("Lan")).toBe("L");
    expect(initials("  ")).toBe("?");
  });

  it("cùng tên luôn cùng màu", () => {
    expect(avatarColor("Anh Minh")).toBe(avatarColor("Anh Minh"));
    expect(AVATAR_COLORS).toContain(avatarColor("Chị Lan"));
  });
});
