import { describe, expect, it } from "vitest";
import { hintForError, imageIssueKind } from "@/lib/jobs/error-hint";
import { aiNotice, chatIssueKind, withTechnicalDetail, type AiIssueKind } from "./notice";

const KINDS: AiIssueKind[] = ["tokens", "busy", "setup", "rejected", "content", "system"];

describe("câu thông báo lỗi AI cho người dùng", () => {
  it("mỗi loại lỗi có câu cho web và cho Zalo, lịch sự, không lộ tên nhà cung cấp hay mã lỗi", () => {
    for (const kind of KINDS) {
      for (const voice of ["web", "zalo"] as const) {
        const text = aiNotice(kind, voice);
        expect(text, `${kind}/${voice}`).toMatch(/[Vv]ui lòng/);
        expect(text, `${kind}/${voice}`).not.toMatch(/kie\.ai|credits|\(mã \d+\)|HTTP/i);
      }
      // lời của bot: xưng em, gọi anh/chị; câu trên web thì không
      expect(aiNotice(kind, "zalo")).toMatch(/[Aa]nh\/chị/);
      expect(aiNotice(kind, "web")).not.toMatch(/\bem\b|[Aa]nh\/chị/);
    }
  });

  it("nói đúng ý theo từng loại", () => {
    expect(aiNotice("tokens")).toMatch(/hết token/);
    expect(aiNotice("tokens")).toMatch(/hạn mức token/);
    expect(aiNotice("busy")).toMatch(/Máy chủ AI đang gặp sự cố hoặc quá tải.*thử lại sau vài phút/);
    expect(aiNotice("system")).toMatch(/Hệ thống đang gặp trục trặc.*thử lại sau/);
    expect(aiNotice("setup")).toMatch(/quản trị viên/);
  });
});

describe("xếp loại lỗi chat của kie.ai", () => {
  it.each([
    [402, "", "tokens"],
    [500, "Credits insufficient", "tokens"], // có nơi kie.ai trả mã khác nhưng câu vẫn nói về số dư
    [422, "Insufficient balance, please recharge", "tokens"],
    [401, "Unauthorized", "setup"],
    [404, "", "setup"],
    [401, "invalid token", "setup"], // "token" ở đây là khóa API, không phải số dư
    [429, "Too many requests", "busy"],
    [500, "Internal error", "busy"],
    [503, "", "busy"],
    [0, "Không kết nối được kie.ai: TimeoutError.", "busy"],
    [200, "AI không trả về nội dung.", "busy"],
    [422, "channel is not supported", "rejected"],
    [400, "Request violates our content policy", "content"],
  ] as const)("mã %d (%s) -> %s", (code, message, kind) => {
    expect(chatIssueKind(code, message)).toBe(kind);
  });
});

describe("lỗi tạo ảnh", () => {
  it.each([
    ["Tài khoản kie.ai đã hết credits (Credits insufficient). Hãy nạp thêm rồi bấm Tạo lại.", "tokens", "admin"],
    ["Khóa API kie.ai không hợp lệ hoặc đã bị thu hồi (Unauthorized).", "setup", "admin"],
    ["Prompt dài 21500 ký tự, vượt giới hạn 20000 của kie.ai. Rút gọn prompt ở Quản trị > Prompt hoặc chọn model khác.", "setup", "admin"],
    ["kie.ai đang giới hạn tốc độ, sẽ thử lại (Too many requests). Đã chờ quá lâu, vui lòng bấm Tạo lại.", "busy", "retry"],
    ["Hệ thống đang đông, ảnh đang xếp hàng. Đã chờ quá lâu, vui lòng bấm Tạo lại.", "busy", "retry"],
    ["Quá thời gian chờ nhà cung cấp tạo ảnh.", "busy", "retry"],
    ["Không kết nối được kie.ai: fetch failed", "busy", "retry"],
    ["kie.ai báo lỗi (mã 500) (Internal error).", "busy", "retry"],
    ["Nhà cung cấp báo lỗi.", "busy", "retry"],
    ["kie.ai từ chối yêu cầu (mã 422) (aspect_ratio is invalid).", "rejected", "unknown"],
    ["Your request was flagged by our content policy (mã 501)", "content", "unknown"],
    ["Không xử lý được ảnh kết quả: Input buffer contains unsupported image format", "system", "unknown"],
    ["Một lỗi lạ chưa từng gặp", "system", "unknown"],
  ] as const)('"%s" -> %s', (raw, kind, hintKind) => {
    expect(imageIssueKind(raw)).toBe(kind);
    const hint = hintForError(raw);
    expect(hint.kind).toBe(hintKind);
    expect(hint.message.startsWith(aiNotice(kind))).toBe(true);
    // câu cho người dùng không chép lại câu lỗi gốc
    expect(hint.message).not.toMatch(/kie\.ai|credits|\(mã \d+\)/i);
  });

  it("trên web nhắc nút Tạo lại, trong Zalo thì không (bot tự nói cách làm tiếp)", () => {
    const raw = "kie.ai báo lỗi (mã 500) (Internal error).";
    expect(hintForError(raw).message).toContain('"Tạo lại"');
    expect(hintForError(raw, "zalo").message).toBe(aiNotice("busy", "zalo"));
  });

  it("không có câu lỗi gốc thì báo hệ thống trục trặc", () => {
    expect(hintForError(null).message.startsWith(aiNotice("system"))).toBe(true);
  });

  it("lỗi dữ liệu của hệ thống (thiếu ảnh chất liệu, ảnh Pinterest) giữ câu riêng, không đổ cho máy chủ AI", () => {
    for (const raw of ["Chất liệu ZY-12 chưa có ảnh tham chiếu.", "Ảnh của chất liệu ZY-12 không còn trong kho ảnh.", "Không tải được ảnh phong cách Pinterest."]) {
      expect(imageIssueKind(raw)).toBeNull();
      expect(hintForError(raw).kind).toBe("admin");
      expect(hintForError(raw).message).not.toMatch(/Máy chủ AI|token/);
    }
  });
});

describe("chi tiết kỹ thuật cho quản trị viên", () => {
  it("nối câu lỗi gốc sau câu lịch sự, cắt gọn", () => {
    expect(withTechnicalDetail("Câu lịch sự.", "kie.ai báo lỗi\n(mã 500)")).toBe("Câu lịch sự. Chi tiết kỹ thuật: kie.ai báo lỗi (mã 500)");
    expect(withTechnicalDetail("Câu lịch sự.", "x".repeat(900)).length).toBeLessThan(340);
    expect(withTechnicalDetail("Câu lịch sự.", "  ")).toBe("Câu lịch sự.");
  });
});
