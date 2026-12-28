import { describe, expect, it } from "vitest";
import { guardCall } from "./call-guard";

const said = (command: string, before: string | null = null) => ({ command, before });

describe("guardCall: ba chốt xét lời của chính người ra lệnh", () => {
  it("tin chỉ hỏi giá thì không chạy lệnh tạo ảnh, vẫn chạy tính giá", () => {
    expect(guardCall("tao_thiet_ke", {}, said("tính giá mẫu này 500 cái"))).toHaveProperty("block");
    expect(guardCall("tinh_gia", { cao_cm: 3 }, said("tính giá mẫu này 500 cái"))).toEqual({ args: { cao_cm: 3 } });
    expect(guardCall("tao_catalog", {}, said("làm catalog cho logo này"))).toEqual({ args: {} });
  });

  it("kịch bản: ảnh xưởng đã tạo chỉ dùng khi chính họ nói tới", () => {
    expect(guardCall("len_kich_ban", { anh_da_tao: true, tuan: 1 }, said("lên kịch bản tuần sau"))).toEqual({ args: { anh_da_tao: false, tuan: 1 } });
    expect(guardCall("len_kich_ban", { anh_da_tao: true }, said("lên kịch bản tuần sau, lấy ảnh đã tạo"))).toEqual({ args: { anh_da_tao: true } });
  });

  it('duyệt bài chỉ khi họ nói "duyệt"', () => {
    expect(guardCall("duyet_bai", { bai: ["B1"] }, said("ok em"))).toHaveProperty("block");
    expect(guardCall("duyet_bai", { bai: ["B1"] }, said("duyệt B1"))).toEqual({ args: { bai: ["B1"] } });
  });
});
