import { describe, expect, it, vi } from "vitest";
import { MockChat, text } from "@/lib/ai/chat";
import { renderStylizePrompt } from "@/lib/prompts/stylize";
import { buildStylizeMessages, defaultStyles } from "./stylize";
import { buildLearnStyleMessages, LEARN_STYLE_MARKER, readLearnedStyle } from "./stylize-learn";
import { pickDirections, type LearnedRow } from "./stylize-directions";

vi.mock("server-only", () => ({}));

const RECIPE = "A horizontal rectangle with softly rounded corners. A single dashed line runs just inside the edge. The logo sits centred with generous space.";
const row = (id: string, extra: Partial<LearnedRow> = {}): LearnedRow => ({ id, name: `Gu ${id}`, description: `Mô tả ${id}`, recipe: `${RECIPE} (${id})`, fine: false, ...extra });
const plainSurface = { busy: false, rough: false, shiny: false };

describe("đọc gu AI rút ra từ ảnh mẫu", () => {
  it("đọc JSON chuẩn", () => {
    const raw = JSON.stringify({ usable: true, name: "Mác da viền chỉ", desc: "Mác chữ nhật khâu viền.", recipe: RECIPE, cut: false, fine: true });
    expect(readLearnedStyle(raw)).toEqual({ usable: true, name: "Mác da viền chỉ", description: "Mác chữ nhật khâu viền.", recipe: RECIPE, forCut: false, fine: true });
  });

  it("vớt được đối tượng JavaScript bọc thẻ", () => {
    const raw = `<text preserveWhitespace>{JSON.stringify({usable: true, name: 'Patch tròn', desc: 'Patch tròn viền đôi.', recipe: '${RECIPE}', cut: true},null,2)}</text>`;
    expect(readLearnedStyle(raw)).toMatchObject({ usable: true, name: "Patch tròn", forCut: true, fine: false });
  });

  it("ảnh không học được thì trả lý do", () => {
    expect(readLearnedStyle('{"usable": false, "reason": "Ảnh chụp người mẫu."}')).toEqual({ usable: false, reason: "Ảnh chụp người mẫu." });
    expect(readLearnedStyle("{usable: false}")).toMatchObject({ usable: false });
  });

  it("thiếu công thức hoặc trả lời lan man thì coi như chưa đọc được", () => {
    expect(readLearnedStyle('{"usable": true, "name": "Gu", "recipe": "short"}')).toBeNull();
    expect(readLearnedStyle("Xin lỗi, tôi không xem được ảnh.")).toBeNull();
  });

  it("bỏ ký tự có thể phá lời dặn vẽ ảnh", () => {
    const r = readLearnedStyle(JSON.stringify({ usable: true, name: "Gu", recipe: `${RECIPE} <b>{x}</b>\n\`y\`` }));
    expect(r && r.usable && r.recipe).not.toMatch(/[{}<>`\n]/);
  });

  it("bản giả trả câu đọc được", async () => {
    const { system, user } = buildLearnStyleMessages("Xưởng A");
    expect(system).toContain(LEARN_STYLE_MARKER);
    const reply = await new MockChat().complete({ messages: [{ role: "system", content: [text(system)] }, { role: "user", content: [text(user)] }] });
    expect(readLearnedStyle(reply.text)).toMatchObject({ usable: true, forCut: true });
  });
});

describe("chọn hướng khi xưởng đã có gu", () => {
  const base = { kind: "ENGRAVE" as const, traits: plainSurface, imageId: "img-1", count: 4 };

  it("chưa có gu thì dùng thư viện dựng sẵn như trước", () => {
    const r = pickDirections({ ...base, learned: [] });
    expect(r.curated).toBe(false);
    expect(r.directions.every((d) => !d.id.startsWith("gu-"))).toBe(true);
  });

  it("đủ gu thì chỉ đưa gu của xưởng", () => {
    const r = pickDirections({ ...base, learned: ["a", "b", "c", "d", "e"].map((id) => row(id)) });
    expect(r.curated).toBe(true);
    expect(r.directions).toHaveLength(5);
    expect(r.directions.every((d) => d.id.startsWith("gu-"))).toBe(true);
  });

  it("thiếu gu thì biến tấu từ chính gu đó, không trộn hiệu ứng dựng sẵn", () => {
    const r = pickDirections({ ...base, learned: [row("a")] });
    expect(r.directions.map((d) => d.id)).toEqual(["gu-a", "gu-a-v2", "gu-a-v3", "gu-a-v4"]);
    expect(new Set(r.directions.map((d) => d.name)).size).toBe(4);
    expect(r.directions[1].prompt).toContain("Variation:");
  });

  it("bộ nhiều ảnh: mỗi ảnh đủ số mẫu, không ảnh nào trùng hướng ảnh nào", () => {
    const learned = ["a", "b", "c"].map((id) => row(id));
    const sizes = [4, 3, 3];
    const parts = sizes.map((_, index) => pickDirections({ ...base, learned, count: sizes[index], batch: { seed: "s", sizes, index } }).directions);
    parts.forEach((p, i) => expect(p.length).toBeGreaterThanOrEqual(sizes[i]));
    const all = parts.flat().map((d) => d.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("bề mặt sần thì tránh gu nét mảnh, trừ khi chỉ có gu nét mảnh", () => {
    const rough = { ...plainSurface, rough: true };
    const mixed = pickDirections({ ...base, traits: rough, count: 2, learned: [row("a", { fine: true }), row("b"), row("c")] });
    expect(mixed.directions.map((d) => d.id).sort()).toEqual(["gu-b", "gu-c"]);
    const onlyFine = pickDirections({ ...base, traits: rough, count: 2, learned: [row("a", { fine: true })] });
    expect(onlyFine.curated).toBe(true);
    expect(onlyFine.directions[0].id).toBe("gu-a");
  });
});

describe("lời dặn khi làm theo gu", () => {
  const { directions } = pickDirections({ kind: "ENGRAVE", traits: plainSurface, imageId: "img-1", count: 4, learned: ["a", "b", "c", "d"].map((id) => row(id)) });
  const material = { code: "ZY-1", name: "Da", groupName: "Da", printTech: "Khắc laser" };
  const ask = (curated: boolean) => buildStylizeMessages({ workshopName: "Xưởng A", kind: "ENGRAVE", badge: false, material, count: 4, directions, advice: "", curated }).system;
  const draw = (curated: boolean) => renderStylizePrompt({ material: { printTech: "Khắc laser" }, badge: false, cols: 2, rows: 2, ideas: defaultStyles(directions, 4), note: "", curated });

  it("AI chat được dặn làm đúng gu, không đòi làm cho lạ", () => {
    expect(ask(true)).toContain("GU THIẾT KẾ XƯỞNG ĐÃ CHỌN");
    expect(ask(true)).toContain("gu-a");
    expect(ask(true)).not.toContain("trầm trồ");
    expect(ask(true)).toContain("PHẢI SẢN XUẤT ĐƯỢC");
    expect(ask(false)).toContain("trầm trồ");
  });

  it("AI vẽ được dặn làm như mác thật, công thức nằm trong từng ô", () => {
    expect(draw(true)).toContain("fashion label");
    expect(draw(true)).toContain(RECIPE);
    expect(draw(true)).not.toContain("never simplify it to a plain border");
    expect(draw(false)).toContain("never simplify it to a plain border");
  });
});
