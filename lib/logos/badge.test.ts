import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ IMAGE_PROVIDER: "mock", KIE_API_BASE: "https://api.kie.ai" }) }));

import { MockChat, text } from "@/lib/ai/chat";
import { buildPickMessages } from "@/lib/materials/suggest";
import { BADGE_DEFINITION, buildBadgeMessages, LOGO_SHAPE_MARKER, parseBadgeResponse } from "./badge";

describe("buildBadgeMessages (D191)", () => {
  const { system, user } = buildBadgeMessages();

  it("mở đầu bằng dấu hiệu để bản chat giả nhận ra", () => {
    expect(system.startsWith(LOGO_SHAPE_MARKER)).toBe(true);
  });

  it("nêu đủ các ý của định nghĩa: tấm nền riêng, nền phủ kín ảnh và viền sticker không tính, bản duyệt mẫu nhiều hình", () => {
    expect(user).toContain(BADGE_DEFINITION);
    expect(BADGE_DEFINITION).toContain("MỘT TẤM NỀN riêng");
    expect(BADGE_DEFINITION).toContain("Tấm có đường viền hay không đều tính");
    expect(BADGE_DEFINITION).toContain("phủ kín tới bốn mép ảnh");
    expect(BADGE_DEFINITION).toContain("viền kiểu sticker");
    expect(BADGE_DEFINITION).toContain("bản duyệt mẫu gồm nhiều hình");
  });

  it("dặn dạng JSON phải trả về", () => {
    expect(user).toContain('{"isBadge":true hoặc false,"reason":');
  });

  it("lượt AI chọn chất liệu dùng đúng định nghĩa này", () => {
    const pick = buildPickMessages({ count: 1, materials: [] });
    expect(pick.user).toContain(BADGE_DEFINITION);
  });
});

describe("parseBadgeResponse (D191)", () => {
  it("đọc JSON chuẩn", () => {
    expect(parseBadgeResponse('{"isBadge":true,"reason":"Chữ nằm trên tấm chữ nhật bo góc màu đen."}')).toEqual({ isBadge: true, reason: "Chữ nằm trên tấm chữ nhật bo góc màu đen." });
    expect(parseBadgeResponse('{"isBadge": false, "reason": "Chỉ có chữ trên nền trống."}')).toEqual({ isBadge: false, reason: "Chỉ có chữ trên nền trống." });
  });

  it("đọc JSON bọc trong thẻ hoặc khối mã, có chữ thừa trước sau", () => {
    expect(parseBadgeResponse('<escape>{"isBadge":true,"reason":"Nhãn chữ nhật."}</escape>')?.isBadge).toBe(true);
    expect(parseBadgeResponse('```json\n{"isBadge":false,"reason":"Logo thường."}\n```')?.isBadge).toBe(false);
    expect(parseBadgeResponse('Kết quả: {"isBadge":true,"reason":"Huy hiệu tròn."} ạ.')?.reason).toBe("Huy hiệu tròn.");
  });

  it("vớt được câu trả lời kiểu đối tượng JavaScript bọc hàm và thẻ (tên khóa không nháy)", () => {
    const a = parseBadgeResponse('<text preserveWhitespace>{JSON.stringify({isBadge: true, reason: "Chữ nằm trên tấm nền đen bo góc."}, null, 2)}</text>');
    expect(a).toEqual({ isBadge: true, reason: "Chữ nằm trên tấm nền đen bo góc." });
    expect(parseBadgeResponse("{isBadge: false, reason: 'Chỉ có biểu tượng và chữ.'}")).toEqual({ isBadge: false, reason: "Chỉ có biểu tượng và chữ." });
  });

  it("thiếu lý do vẫn đọc được, lý do quá dài thì cắt", () => {
    expect(parseBadgeResponse('{"isBadge":true}')).toEqual({ isBadge: true, reason: "" });
    expect(parseBadgeResponse(`{"isBadge":false,"reason":"${"a".repeat(500)}"}`)?.reason).toHaveLength(300);
  });

  it("không thấy true / false rõ ràng thì trả null để nơi gọi hỏi lại, không tự đoán", () => {
    expect(parseBadgeResponse("")).toBeNull();
    expect(parseBadgeResponse("Em nghĩ đây là logo dạng nhãn.")).toBeNull();
    expect(parseBadgeResponse('{"isBadge":"có","reason":"x"}')).toBeNull();
    expect(parseBadgeResponse('{"reason":"thiếu khóa"}')).toBeNull();
  });

  it("bản chat giả trả lời đọc được và là logo thường", async () => {
    const { system, user } = buildBadgeMessages();
    const r = await new MockChat().complete({ messages: [{ role: "system", content: [text(system)] }, { role: "user", content: [text(user)] }] });
    expect(parseBadgeResponse(r.text)).toEqual({ isBadge: false, reason: "(Mock) Logo chỉ gồm biểu tượng và chữ." });
  });
});
