import { describe, expect, it } from "vitest";
import { AGENT_HELP, agentHelp } from "./group-help";

describe("agentHelp", () => {
  it("nhóm của bot: nguyên văn hướng dẫn cũ", () => {
    expect(agentHelp(false)).toBe(AGENT_HELP);
  });

  it("nhóm của tài khoản cá nhân: bỏ các việc chỉ làm ở chat riêng với bot, và nói đúng quy tắc ảnh", () => {
    const text = agentHelp(true);
    expect(text).not.toContain("Kịch bản chăm sóc");
    expect(text).not.toContain("phải kèm tag em thì em mới thấy");
    expect(text).not.toContain("Nhắn riêng cho em /help");
    expect(text).toContain("chính người ra lệnh gửi");
    expect(text).toContain("bot trợ lý của xưởng");
  });

  it("nhóm của tài khoản cá nhân: hướng dẫn cách chỉ đúng một ảnh hay tin bằng cách trả lời (reply) (D168)", () => {
    expect(agentHelp(true)).toContain("bấm trả lời (reply) vào tin đó");
    expect(agentHelp(false)).not.toContain("reply");
  });

  it("nhóm của tài khoản cá nhân: nói về thư mục khách, không cần nêu tên khách và thương hiệu (D171)", () => {
    const text = agentHelp(true);
    expect(text).toContain("thư mục khách mang tên nhóm");
    expect(text).toContain("không cần nói tên khách hay thương hiệu");
    expect(agentHelp(false)).not.toContain("thư mục khách");
  });

  it("nhóm nội bộ của Zalo cá nhân: làm được kịch bản chăm sóc ngay tại đó (D180)", () => {
    const text = agentHelp(true, true);
    expect(text).toContain("Kịch bản chăm sóc");
    expect(text).toContain("duyệt B1 B2");
    expect(text).not.toContain("Việc nhắn riêng (kịch bản chăm sóc");
  });

  it("giữ nguyên các ví dụ lệnh còn dùng được trong nhóm", () => {
    const text = agentHelp(true);
    expect(text).toContain("Em là trợ lý của xưởng");
    expect(text).toContain("Báo giá số 14");
    expect(text).toContain("theo mẫu");
  });
});
