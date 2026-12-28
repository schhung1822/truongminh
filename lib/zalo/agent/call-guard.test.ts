import { describe, expect, it } from "vitest";
import { guardCall, joinStylizeCalls, stylizeLedger } from "./call-guard";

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

describe("một yêu cầu cách điệu là một lệnh (D217)", () => {
  const pick = (so_kieu?: number, over: Record<string, unknown> = {}) => ({ name: "tao_thiet_ke_tu_catalog", args: { chon: [{ anh: null, o: [59] }], ...(so_kieu ? { so_kieu } : {}), ...over } });

  it("AI chia 20 mẫu thành 12 + 8: gộp thành một lời gọi 20 mẫu, lời gọi sau không chạy", () => {
    const [a, b] = joinStylizeCalls([pick(12), pick(8)]);
    expect(a).toEqual({ args: { ...pick().args, so_kieu: 20 } });
    expect(b.into).toBe(0);
  });

  it("gộp cả ba lời gọi; bỏ trống số mẫu tính là 4; phần phân tích và cách viết khác nhau không cản việc gộp", () => {
    const r = joinStylizeCalls([pick(12, { phan_tich: "a" }), pick(8, { phan_tich: "b", chon: [{ o: [59] }] }), pick()]);
    expect(r[0].args.so_kieu).toBe(24);
    expect(r.slice(1).map((x) => x.into)).toEqual([0, 0]);
  });

  it("việc khác nhau thì giữ nguyên: mẫu khác, logo khác, ghi chú khác, đặt lên sản phẩm, lệnh khác", () => {
    const calls = [
      pick(12),
      pick(8, { chon: [{ anh: null, o: [60] }] }),
      pick(8, { logo: "Gió" }),
      pick(8, { ghi_chu: "tối giản" }),
      pick(undefined, { san_pham: "móc khóa" }),
      pick(undefined, { san_pham: "móc khóa" }),
      { name: "tinh_gia", args: { so: 59 } },
    ];
    expect(joinStylizeCalls(calls)).toEqual(calls.map((c) => ({ args: c.args })));
  });

  it("gọi thêm ở bước sau cho cùng logo và chất liệu: quá 20 thì chặn, chưa quá thì chạy, chất liệu khác không tính chung", () => {
    const { check, add } = stylizeLedger();
    const run = (n: number, over?: Record<string, unknown>) => [pick(n, over).name, pick(n, over).args] as const;
    expect(check(...run(30))).toBeNull(); // lệnh đầu xin quá mức: lệnh tự giới hạn và nói rõ
    add(...run(12, { ghi_chu: "tối giản" }));
    expect(check(...run(8, { ghi_chu: "thể thao" }))).toBeNull();
    expect(check(...run(10, { ghi_chu: "khác các mẫu trước" }))).toContain("tối đa 20 mẫu");
    expect(check(...run(20, { chon: [{ anh: null, o: [60] }] }))).toBeNull();
    expect(check("tao_catalog", {})).toBeNull();
  });
});
