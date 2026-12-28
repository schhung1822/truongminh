import { describe, expect, it, vi } from "vitest";
import { ChatError } from "@/lib/ai/chat-error";
import type { ChatInput, ChatResult } from "@/lib/ai/chat";
import { joinStylizeCalls } from "../call-guard";
import { DODGE_FALLBACK } from "../protocol";
import { PRICE_FALLBACK } from "./guards";
import { talk, TALK_MAX_CALLS, TALK_MAX_STEPS, type TalkInput, type ToolReply } from "./talk";

const say = (text: string): ChatResult => ({ text, promptTokens: 1, completionTokens: 1, raw: [{ type: "text", text }] });
const use = (...calls: [string, Record<string, unknown>?][]): ChatResult => ({
  text: "",
  promptTokens: 1,
  completionTokens: 1,
  raw: [{ type: "thinking", thinking: "", signature: "s" }],
  toolCalls: calls.map(([name, input = {}], i) => ({ name, input, id: `t${i}` })),
});

/** `seen` = các tin AI nhận ở từng bước (chép lại, vì vòng nói chuyện nối thêm vào đúng một mảng). */
function run(script: (ChatResult | Error)[], exec: (n: string, a: Record<string, unknown>) => ToolReply = () => ({ kind: "data", text: "{}" }), over: Partial<TalkInput> = {}) {
  const seen: ChatInput["messages"][] = [];
  const inputs: ChatInput[] = [];
  const complete = vi.fn(async (i: ChatInput) => {
    seen.push(structuredClone(i.messages));
    inputs.push(i);
    const next = script.shift();
    if (!next) throw new Error("hết kịch bản");
    if (next instanceof Error) throw next;
    return next;
  });
  const calls: [string, Record<string, unknown>][] = [];
  const result = talk({
    complete,
    model: "claude-x",
    system: "S",
    tools: [],
    first: [{ type: "text", text: "BỐI CẢNH ngân sách 3 triệu" }],
    exec: async (n, a) => {
      calls.push([n, a]);
      return exec(n, a);
    },
    guarded: true,
    timeoutMs: 1000,
    sleep: async () => {},
    ...over,
  });
  return { result, seen, inputs, calls, complete };
}

describe("vòng nói chuyện", () => {
  it("trả lời thẳng, không công cụ: gọi AI đúng một lần, gọi thẳng model và có lưu đệm", async () => {
    const r = run([say("Theo em nên chọn YYB-047.")]);
    expect(await r.result).toEqual({ ok: true, text: "Theo em nên chọn YYB-047.", finals: [] });
    expect(r.inputs[0]).toMatchObject({ direct: true, cacheSystem: "1h", cacheMessages: true });
  });

  it("gọi công cụ lấy dữ liệu rồi trả lời; câu trước của AI gửi lại nguyên văn, kết quả nằm chung một tin", async () => {
    const r = run([use(["tien_do"], ["han_muc"]), say("Còn 12 lượt, catalog đang vẽ.")], (n) => ({ kind: "data", text: n === "han_muc" ? "12 lượt" : "đang vẽ" }));
    expect(await r.result).toMatchObject({ ok: true, text: "Còn 12 lượt, catalog đang vẽ." });
    const second = r.seen[1];
    expect(second).toHaveLength(4);
    expect(second[2]).toMatchObject({ role: "assistant", raw: [{ type: "thinking" }] });
    expect(second[3].toolOutputs?.map((o) => o.id)).toEqual(["t0", "t1"]);
    // chỉ nối thêm, không sửa tin cũ
    expect(second.slice(0, 2)).toEqual(r.seen[0]);
  });

  it("công cụ tự viết câu trả lời thì dừng ngay, khỏi hỏi AI thêm; noi_tiep = true thì AI được nói tiếp và tham số này không tới công cụ", async () => {
    const a = run([use(["tinh_gia", { cao_cm: 3 }])], () => ({ kind: "final", text: "Báo giá: 4.082 đ/cái" }));
    expect(await a.result).toEqual({ ok: true, text: "", finals: [{ tool: "tinh_gia", text: "Báo giá: 4.082 đ/cái" }] });
    expect(a.complete).toHaveBeenCalledTimes(1);

    const b = run([use(["tinh_gia", { cao_cm: 3, noi_tiep: true }]), say("Em nghiêng về mức 4.082 đ vì số lượng ít.")], () => ({ kind: "final", text: "Báo giá: 4.082 đ/cái" }));
    expect(await b.result).toMatchObject({ ok: true, text: "Em nghiêng về mức 4.082 đ vì số lượng ít.", finals: [{ tool: "tinh_gia" }] });
    expect(b.calls).toEqual([["tinh_gia", { cao_cm: 3 }]]);
  });

  it("một dấu chấm = không còn gì để nói", async () => {
    const r = run([use(["tinh_gia", { noi_tiep: true }]), say(".")], () => ({ kind: "final", text: "Bảng giá" }));
    expect(await r.result).toEqual({ ok: true, text: "", finals: [{ tool: "tinh_gia", text: "Bảng giá" }] });
  });

  it("một lượt gọi quá nhiều công cụ: phần dư không chạy và được báo lại cho AI", async () => {
    const r = run([use(...Array.from({ length: TALK_MAX_CALLS + 2 }, (): [string] => ["xem_lich_su"])), say("Xong.")]);
    await r.result;
    expect(r.calls).toHaveLength(TALK_MAX_CALLS);
    const out = r.seen[1][3].toolOutputs!;
    expect(out).toHaveLength(TALK_MAX_CALLS + 2);
    expect(out.at(-1)).toMatchObject({ isError: true });
  });

  it("công cụ báo lỗi thì AI được biết để sửa, chưa tính là đã làm việc", async () => {
    const r = run([use(["tao_catalog"]), say("Em đang làm catalog cho mình ạ."), say("Mình gửi lại ảnh logo giúp em ạ.")], () => ({ kind: "error", text: "không có ảnh" }));
    expect(await r.result).toMatchObject({ ok: true, text: "Mình gửi lại ảnh logo giúp em ạ." });
    expect(r.seen[1][3].toolOutputs![0]).toMatchObject({ isError: true });
    expect(r.seen[2].at(-1)!.content[0]).toMatchObject({ text: expect.stringContaining("[HỆ THỐNG]") });
  });

  it("chạy mãi không trả lời thì dừng sau số bước tối đa", async () => {
    const r = run(Array.from({ length: TALK_MAX_STEPS + 3 }, () => use(["xem_lich_su"])));
    expect(await r.result).toMatchObject({ ok: false });
    expect(r.complete).toHaveBeenCalledTimes(TALK_MAX_STEPS);
  });
});

describe("chốt chặn câu trả lời", () => {
  it("giá không có nguồn: nhắc một lần; sửa đúng thì gửi", async () => {
    const faults: string[] = [];
    const r = run([say("Khoảng 5.000 đ/cái ạ."), use(["tinh_gia"]), say("4.082 đ/cái ạ.")], () => ({ kind: "data", text: "don_gia 4082" }), { onFault: (f) => void faults.push(f.kind) });
    expect(await r.result).toMatchObject({ ok: true, text: "4.082 đ/cái ạ." });
    expect(faults).toEqual(["price"]);
  });

  it("nhắc rồi vẫn tự nghĩ giá: nhóm có khách nhận câu xin thông tin thay vào, nhóm nội bộ thì được gửi", async () => {
    const guest = run([say("5.000 đ/cái"), say("Dạ 5.000 đ/cái")]);
    expect(await guest.result).toEqual({ ok: true, text: PRICE_FALLBACK, finals: [], forget: true });
    const internal = run([say("5.000 đ/cái"), say("Em ước chừng 5.000 đ/cái")], undefined, { guarded: false });
    expect(await internal.result).toMatchObject({ ok: true, text: "Em ước chừng 5.000 đ/cái" });
  });

  it("số tiền người trong nhóm vừa nói thì nhắc lại được", async () => {
    expect(await run([say("Ngân sách 3 triệu thì đủ ạ.")]).result).toMatchObject({ ok: true, text: "Ngân sách 3 triệu thì đủ ạ." });
  });

  it("hứa suông hai lần thì máy chủ nói thay, không để người ta chờ một việc không ai làm", async () => {
    const r = run([say("Để em kiểm tra rồi báo lại ạ."), say("Dạ để em kiểm tra ngay ạ.")]);
    expect(await r.result).toMatchObject({ ok: true, text: DODGE_FALLBACK, forget: true });
  });

  it("vẫn viết lệnh bằng chữ thì trả về cho vòng lệnh cũ", async () => {
    const cmd = '{"lenh":"tinh_gia","args":{}}';
    expect(await run([say(cmd), say(cmd)]).result).toMatchObject({ ok: false });
  });
});

describe("AI hỏng", () => {
  it("lỗi tạm thời thì thử lại một lần", async () => {
    const r = run([new ChatError("quá tải", 529, true), say("Dạ có ạ.")]);
    expect(await r.result).toMatchObject({ ok: true, text: "Dạ có ạ." });
  });

  it("hết tiền thì không thử lại; việc đã làm được trả về để không làm trùng", async () => {
    const r = run([use(["gui_lai_anh", { noi_tiep: true }]), new ChatError("hết tiền", 402)], () => ({ kind: "final", text: "" }));
    expect(await r.result).toEqual({ ok: false, detail: "hết tiền", finals: [{ tool: "gui_lai_anh", text: "" }] });
    expect(r.complete).toHaveBeenCalledTimes(2);
  });

  it("trả lời rỗng thì không gửi tin trống", async () => {
    expect(await run([say("  ")]).result).toMatchObject({ ok: false });
  });
});

describe("gộp việc bị chia nhỏ (D217)", () => {
  const pick = (so_kieu: number, more?: boolean): [string, Record<string, unknown>] => ["tao_thiet_ke_tu_catalog", { chon: [{ anh: null, o: [59] }], so_kieu, ...(more ? { noi_tiep: true } : {}) }];

  it("20 mẫu gọi thành 12 + 8: chạy đúng một lệnh 20 mẫu, nhắn đúng một câu", async () => {
    const r = run([use(pick(12), pick(8))], () => ({ kind: "final", text: "Đang làm 20 mẫu." }), { join: joinStylizeCalls });
    expect(await r.result).toEqual({ ok: true, text: "", finals: [{ tool: "tao_thiet_ke_tu_catalog", text: "Đang làm 20 mẫu." }] });
    expect(r.calls).toEqual([["tao_thiet_ke_tu_catalog", { chon: [{ anh: null, o: [59] }], so_kieu: 20 }]]);
  });

  it("AI xin viết tiếp: lời gọi đã gộp vẫn có kết quả trả lại, đủ một kết quả cho mỗi lời gọi", async () => {
    const r = run([use(pick(12), pick(8, true)), say(".")], () => ({ kind: "final", text: "Đang làm 20 mẫu." }), { join: joinStylizeCalls });
    expect(await r.result).toMatchObject({ ok: true, text: "" });
    expect(r.seen[1].at(-1)!.toolOutputs!.map((o) => o.id)).toEqual(["t0", "t1"]);
  });
});
