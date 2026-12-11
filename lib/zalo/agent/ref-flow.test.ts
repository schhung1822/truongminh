import { describe, expect, it } from "vitest";
import { confirmIntent } from "./protocol";
import { FLOW_MAX_AGE_MS, isRefStart, isSwap, newFlow, parseFlowNames, readFlow, sentTogether, startText } from "./ref-flow";

describe("isRefStart: câu mở đầu làm logo theo mẫu (D164)", () => {
  it("các cách gọi quen miệng, có dấu hay không", () => {
    for (const t of ["theo mẫu", "Theo mau", "làm theo mẫu", "làm logo theo mẫu", "làm ảnh logo theo mẫu", "tạo logo theo ảnh mẫu", "ảnh tham chiếu", "ghép ảnh tham chiếu", "làm theo mẫu nhé", "/theomau"]) {
      expect(isRefStart(t), t).toBe(true);
    }
  });

  it("câu đã kèm tên, câu hỏi hay việc khác thì không phải", () => {
    for (const t of [
      "theo mẫu, anh Hùng, adidas",
      "làm logo Gió theo mẫu này",
      "tạo ảnh cho khách Minh theo mẫu khách từng ưng",
      "gửi lại mẫu lần trước",
      "mẫu lệnh",
      "theo mẫu số 3",
      "catalog",
    ]) {
      expect(isRefStart(t), t).toBe(false);
    }
  });
});

describe("parseFlowNames: tin đưa tên khách và thương hiệu", () => {
  it("hai tên cách nhau bằng dấu phẩy: khách rồi thương hiệu", () => {
    expect(parseFlowNames("Luận, DAS 2")).toEqual({ khach: "Luận", thuongHieu: "DAS 2" });
    expect(parseFlowNames("anh Hùng, adidas")).toEqual({ khach: "anh Hùng", thuongHieu: "adidas" });
    expect(parseFlowNames("Luận, DAS, gửi nhóm Gió")).toEqual({ khach: "Luận", thuongHieu: "DAS", guiNhom: "Gió" });
  });

  it("ghi rõ nhãn thì thiếu dấu phẩy hay đảo thứ tự vẫn đúng", () => {
    expect(parseFlowNames("khách Luận, thương hiệu DAS 2")).toEqual({ khach: "Luận", thuongHieu: "DAS 2" });
    expect(parseFlowNames("khách Luận thương hiệu DAS 2")).toEqual({ khach: "Luận", thuongHieu: "DAS 2" });
    expect(parseFlowNames("tên khách Luận tên thương hiệu DAS")).toEqual({ khach: "Luận", thuongHieu: "DAS" });
    expect(parseFlowNames("thương hiệu DAS khách Luận")).toEqual({ khach: "Luận", thuongHieu: "DAS" });
    expect(parseFlowNames("thương hiệu DAS")).toEqual({ thuongHieu: "DAS" });
  });

  it("câu cũ chép từ tin mẫu trước đây vẫn nhận", () => {
    expect(parseFlowNames("theo mẫu, khách Luận, thương hiệu DAS 2")).toEqual({ khach: "Luận", thuongHieu: "DAS 2" });
  });

  it("một tên không ghi nhãn thì đánh dấu riêng để đối chiếu thương hiệu đã có", () => {
    expect(parseFlowNames("DAS 2")).toEqual({ single: "DAS 2" });
  });

  it("câu nói thường, câu hỏi, lệnh khác thì không coi là tên", () => {
    for (const t of [
      "chờ chút",
      "đợi anh tí, gửi ngay",
      "ảnh đây em",
      "ok em",
      "chào em",
      "xong chưa",
      "còn bao nhiêu lượt?",
      "cảm ơn em",
      "catalog, Luận, DAS",
      "tính giá số 3, logo rộng 5 cm",
      "làm logo Gió theo mẫu này",
      "gửi lại mẫu lần trước",
      "theo mẫu",
      "cho anh xem lại hai cái ảnh vừa rồi",
    ]) {
      expect(parseFlowNames(t), t).toBeNull();
    }
  });
});

describe("đổi hai ảnh", () => {
  it("nhận các cách nói đổi; 'đợi' thì không", () => {
    for (const t of ["đổi", "Đổi lại", "ngược rồi em", "nhầm rồi", "doi"]) expect(isSwap(t), t).toBe(true);
    for (const t of ["đợi", "đợi anh chút", "đổi màu logo sang đỏ", "ok"]) expect(isSwap(t), t).toBe(false);
  });

  it("câu đổi không bị hiểu là đồng ý hay hủy", () => {
    for (const t of ["đổi", "đổi lại", "ngược lại"]) expect(confirmIntent(t), t).toBeNull();
  });
});

describe("trạng thái của việc đang chờ", () => {
  it("đọc lại được, quá hạn hoặc hỏng thì bỏ", () => {
    const now = Date.now();
    const flow = { ...newFlow({ images: ["a", "b", "c"], khach: "Luận" }, now), checking: true };
    expect(flow.images).toEqual(["b", "c"]); // giữ hai ảnh sau cùng
    expect(readFlow(JSON.parse(JSON.stringify(flow)), now + 1000)).toEqual(flow);
    expect(readFlow(flow, now + FLOW_MAX_AGE_MS + 1)).toBeNull();
    expect(readFlow(null)).toBeNull();
    expect(readFlow({ at: "hôm qua", images: [] })).toBeNull();
  });

  it("hai ảnh cách nhau vài giây là gửi cùng lúc", () => {
    const t = new Date("2026-12-11T10:00:00Z");
    expect(sentTogether(t, new Date(t.getTime() + 1500))).toBe(true);
    expect(sentTogether(t, new Date(t.getTime() + 15_000))).toBe(false);
  });

  it("trong nhóm thì dặn tag bot ở mỗi tin", () => {
    expect(startText(true)).toContain("tag em");
    expect(startText(false)).not.toContain("tag em");
  });
});
