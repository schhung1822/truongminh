import { describe, expect, it } from "vitest";
import { AGENT_HELP, AGENT_HELP_LINES, agentHelp } from "./group-help";

describe("agentHelp", () => {
  it("nhóm của bot: nguyên văn hướng dẫn cũ", () => {
    expect(agentHelp(false)).toBe(AGENT_HELP);
  });

  it("nhóm của tài khoản cá nhân: bỏ các việc chỉ làm ở chat riêng với bot, và nói đúng quy tắc ảnh", () => {
    const text = agentHelp(true);
    expect(text).not.toContain("Kịch bản chăm sóc");
    expect(text).not.toContain("phải kèm tag em thì em mới thấy");
    expect(text).not.toContain("Nhắn riêng cho em /help");
    expect(text).toContain("Em chỉ dùng ảnh do người ra lệnh, hoặc người đang cùng ra lệnh với em trong nhóm, gửi");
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

  it("nói cỡ logo: họa tiết đúng cỡ thật, tính lượt như ảnh thường (D227)", () => {
    const line = AGENT_HELP_LINES.find((l) => l.includes("rộng 3cm"))!;
    expect(line).toContain("họa tiết giữ đúng cỡ thật");
    expect(line).toContain("tính lượt như ảnh thường");
    expect(line).not.toContain("không tốn lượt");
  });

  it("giữ nguyên các ví dụ lệnh còn dùng được trong nhóm", () => {
    const text = agentHelp(true);
    expect(text).toContain("Em là trợ lý của xưởng");
    expect(text).toContain("Báo giá số 14");
    expect(text).toContain("theo mẫu");
  });
});

describe("agentHelp: nhiều người ra lệnh trong nhóm của Zalo cá nhân (D199)", () => {
  it("nói về mạch việc chung và cách bỏ việc đang dở", () => {
    const text = agentHelp(true);
    expect(text).toContain("nhóm chung một mạch việc");
    expect(text).toContain("/reset");
    expect(text).not.toContain("Ai trong nhóm tag em cũng ra lệnh được");
  });

  it("nói về reply không cần tag, trí nhớ dài hạn và chỗ xóa trên web (D214)", () => {
    const text = agentHelp(true);
    expect(text).toContain("Trả lời (reply) vào tin em gửi thì không cần tag");
    expect(text).toContain("nhớ giúp là");
    expect(text).toContain("Zalo > Trí nhớ nhóm");
    expect(agentHelp(false)).not.toContain("Trí nhớ nhóm");
  });

  it("chỉ nói ai cũng ra lệnh được khi quyền đó đang mở", () => {
    expect(agentHelp(true, false, true)).toContain("Ai trong nhóm tag em cũng ra lệnh được");
    expect(agentHelp(false, false, true)).not.toContain("mạch việc");
  });
});

describe("agentHelp: nhóm bật trò chuyện tự nhiên (D215)", () => {
  it("chỉ nhóm đang bật mới có dòng này; chuyện ngoài công việc chỉ hứa ở nhóm nội bộ", () => {
    expect(agentHelp(true)).not.toContain("Cứ nói chuyện với em");
    expect(agentHelp(true, false, true, true)).toContain("Cứ nói chuyện với em");
    expect(agentHelp(true, false, true, true)).not.toContain("ngoài công việc");
    expect(agentHelp(true, true, true, true)).toContain("ngoài công việc");
  });
});
