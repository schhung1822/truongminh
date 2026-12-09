import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARE_WRITE_TOOLS, CREATE_TOOLS, toolAllowed } from "./access";
import { BOT_ROLE_CAPS, BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES, botRoleOf, CAPABILITIES, CAPABILITY_DESC, CAPABILITY_LABEL, DEFAULT_BOT_ROLE, isBotRole, roleAllows, roleCapsText, roleRefusal, TOOL_CAPABILITY } from "./bot-roles";

/** Tên mọi lệnh của trợ lý, đọc thẳng từ mã nguồn (tools.ts chỉ chạy trên máy chủ nên không nhập vào test được). */
function toolNames(): string[] {
  const src = readFileSync(new URL("./agent/tools.ts", import.meta.url), "utf8");
  return [...src.matchAll(/^const \w+: ToolDef<[^=]*= \{\s*name: "([a-z_]+)"/gm)].map((m) => m[1]);
}

describe("vai trò của bot", () => {
  it("vai trò nào cũng có nhãn, mô tả; nhóm việc nào cũng có nhãn, mô tả", () => {
    for (const r of BOT_ROLES) {
      expect(BOT_ROLE_LABEL[r]).toBeTruthy();
      expect(BOT_ROLE_DESC[r].length).toBeGreaterThan(20);
      expect(isBotRole(r)).toBe(true);
    }
    for (const c of CAPABILITIES) {
      expect(CAPABILITY_LABEL[c]).toBeTruthy();
      expect(CAPABILITY_DESC[c]).toBeTruthy();
    }
  });

  it("vai trò mặc định là Đầy đủ; giá trị lạ trong CSDL cũng coi là Đầy đủ (không vô tình khóa bot đang chạy)", () => {
    expect(DEFAULT_BOT_ROLE).toBe("FULL");
    expect(botRoleOf("CARE")).toBe("CARE");
    expect(botRoleOf("ADMIN")).toBe("FULL");
    expect(botRoleOf(null)).toBe("FULL");
    expect(BOT_ROLE_CAPS.FULL).toEqual(CAPABILITIES);
  });

  it("MỌI lệnh của trợ lý đều được xếp vào một nhóm việc (thêm lệnh mới mà quên khai thì test này báo)", () => {
    const names = toolNames();
    expect(names.length).toBeGreaterThan(15);
    for (const n of names.filter((x) => x !== "xac_nhan" && x !== "huy")) expect(TOOL_CAPABILITY[n], n).toBeTruthy();
    // và ngược lại: không khai lệnh không có thật
    for (const n of Object.keys(TOOL_CAPABILITY)) expect(names, n).toContain(n);
  });

  it("mỗi vai trò chỉ chạy lệnh thuộc nhóm việc của nó", () => {
    const names = toolNames().filter((x) => x !== "xac_nhan" && x !== "huy");
    for (const n of names) expect(roleAllows("FULL", n), n).toBe(true);
    // Trợ lý bán hàng: tra cứu, tạo ảnh, báo giá; không đụng kịch bản chăm sóc
    for (const n of ["tim_khach", "tao_catalog", "tao_thiet_ke", "tao_logo_theo_mau", "gan_logo_len_san_pham", "tinh_gia", "luu_bao_gia", "hoi_kien_thuc", "xem_chat_lieu"]) expect(roleAllows("SALES", n), n).toBe(true);
    for (const n of ["xem_kich_ban", "len_kich_ban", "sua_bai", "them_bai", "bo_bai", "dang_bai"]) expect(roleAllows("SALES", n), n).toBe(false);
    // Chăm sóc nhóm: chỉ kịch bản
    for (const n of ["xem_kich_ban", "len_kich_ban", "sua_bai", "them_bai", "bo_bai", "dang_bai"]) expect(roleAllows("CARE", n), n).toBe(true);
    for (const n of ["tim_khach", "xem_lich_su", "tao_catalog", "tao_logo_theo_mau", "gan_logo_len_san_pham", "tinh_gia", "hoi_kien_thuc"]) expect(roleAllows("CARE", n), n).toBe(false);
    // Chỉ tra cứu
    expect(roleAllows("LOOKUP", "tim_khach")).toBe(true);
    for (const n of ["tao_catalog", "tao_logo_theo_mau", "gan_logo_len_san_pham", "tinh_gia", "len_kich_ban"]) expect(roleAllows("LOOKUP", n), n).toBe(false);
    // Chỉ gửi tin: không lệnh nào
    for (const n of [...names, "xac_nhan", "huy"]) expect(roleAllows("SILENT", n), n).toBe(false);
    // lệnh lạ thì từ chối
    expect(roleAllows("FULL", "xoa_het")).toBe(false);
  });

  it("đồng ý việc đang chờ: theo nhóm việc của chính việc đó", () => {
    expect(roleAllows("SALES", "xac_nhan", "IMAGES")).toBe(true);
    expect(roleAllows("SALES", "xac_nhan", "CARE")).toBe(false);
    expect(roleAllows("CARE", "xac_nhan", "CARE")).toBe(true);
    expect(roleAllows("CARE", "xac_nhan", "IMAGES")).toBe(false);
    expect(roleAllows("CARE", "huy")).toBe(true);
  });

  it("câu từ chối nói rõ bot, vai trò, phần việc và chỗ đổi", () => {
    const t = roleRefusal("Bot nhóm sỉ", "SALES", "len_kich_ban");
    expect(t).toContain('Bot "Bot nhóm sỉ" đang ở vai trò "Trợ lý bán hàng" (tra cứu, tạo ảnh, báo giá)');
    expect(t).toContain("không làm phần chăm sóc nhóm");
    expect(t).toContain("Hệ thống > Kết nối > Zalo");
    expect(roleRefusal(null, "SILENT", "")).toContain("chỉ dùng để gửi tin, không nhận lệnh");
    expect(roleCapsText("SILENT")).toBe("không nhận lệnh");
  });
});

describe("quyền của người ra lệnh với lệnh chăm sóc", () => {
  it("Chỉ tra cứu: xem kịch bản được; lên, sửa, thêm, bỏ, đăng thì không", () => {
    expect(toolAllowed("LOOKUP", "xem_kich_ban")).toBe(true);
    for (const n of CARE_WRITE_TOOLS) {
      expect(toolNames(), n).toContain(n);
      expect(toolAllowed("LOOKUP", n), n).toBe(false);
      expect(toolAllowed("FULL", n), n).toBe(true);
      expect(toolAllowed("NONE", n), n).toBe(false);
    }
    // hai danh sách không chồng nhau
    for (const n of CARE_WRITE_TOOLS) expect(CREATE_TOOLS.has(n), n).toBe(false);
  });
});
