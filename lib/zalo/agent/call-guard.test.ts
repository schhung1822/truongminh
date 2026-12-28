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

  it("phát triển từ mẫu đã gửi (D218): chia nhỏ thì gộp, mẫu gốc khác thì để nguyên", () => {
    const dev = (so_kieu: number, mau: number[]) => ({ name: "phat_trien_mau", args: { mau, so_kieu } });
    const r = joinStylizeCalls([dev(10, [1, 8]), dev(10, [1, 8]), dev(4, [3])]);
    expect(r[0].args.so_kieu).toBe(20);
    expect(r[1].into).toBe(0);
    expect(r[2].into).toBeUndefined();
  });

  it("tiếp tục đi không nói số lượng (D220): gọi lặp thì bỏ lời gọi sau, không cộng số; bước sau gọi thêm thì chặn", () => {
    const go = (args: Record<string, unknown> = {}) => ({ name: "phat_trien_mau", args });
    const r = joinStylizeCalls([go(), go()]);
    expect(r[0].args).toEqual({});
    expect(r[1].into).toBe(0);
    expect(joinStylizeCalls([go({ so_kieu: 6 }), go()])[0].args).toEqual({ so_kieu: 6 });
    const { check, add } = stylizeLedger();
    expect(check("phat_trien_mau", {})).toBeNull();
    add("phat_trien_mau", {});
    expect(check("phat_trien_mau", {})).toContain("Chưa chạy");
    expect(check("phat_trien_mau", { mau: [3] })).toBeNull();
  });

  it("sửa mẫu, làm thêm mẫu, và làm thêm mà tránh mẫu bị loại là ba việc khác nhau (D221)", () => {
    const go = (args: Record<string, unknown>) => ({ name: "phat_trien_mau", args });
    const r = joinStylizeCalls([go({ mau: [8] }), go({ mau: [8], sua: true }), go({ tranh: [2, 5] }), go({ mau: [8], sua: "true" })]);
    expect(r.map((x) => x.into)).toEqual([undefined, undefined, undefined, 1]);
  });

  it("kiểu đổi bên trong logo và kiểu tấm quanh logo là hai việc khác nhau (D219)", () => {
    const [a, b] = joinStylizeCalls([pick(8, { cach: "ben_trong" }), pick(4, { cach: "tam_nen" })]);
    expect([a.into, b.into]).toEqual([undefined, undefined]);
    // không nói kiểu nào và "tu_do" là một (D222)
    expect(joinStylizeCalls([pick(8), pick(4, { cach: "tu_do" })])[1].into).toBe(0);
    const same = joinStylizeCalls([pick(12, { cach: "ben_trong", anh_mau: true }), pick(8, { cach: "bên trong", anh_mau: true })]);
    expect(same[0].args.so_kieu).toBe(20);
    expect(same[1].into).toBe(0);
    const { check, add } = stylizeLedger();
    add("tao_thiet_ke_tu_catalog", pick(20).args);
    expect(check("tao_thiet_ke_tu_catalog", pick(8, { cach: "ben_trong" }).args)).toBeNull();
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
