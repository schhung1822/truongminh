import { describe, expect, it } from "vitest";
import { folderLines, type FolderInfo } from "./folder-text";

const clock = (d: Date) => `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
const base: FolderInfo = { name: "Cà phê Gió", note: null, brands: [], materials: [], likedPins: 0, sessions: 0, lastSessionAt: null, lastProduct: null, insight: null };

describe("folderLines", () => {
  it("thư mục mới chưa có gì: nói logo đầu tiên lấy từ ảnh trong nhóm", () => {
    const lines = folderLines(base, clock);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("chưa có thương hiệu hay logo nào");
  });

  it("liệt kê thương hiệu, mã logo, số phiên và lần làm gần nhất", () => {
    const lines = folderLines(
      { ...base, brands: [{ name: "Gió Biển", logos: [{ code: "L1", sessions: 3, lastAt: new Date("2026-12-10T00:00:00Z"), note: null }, { code: "L2", sessions: 0, lastAt: null, note: "bản đen trắng" }] }] },
      clock,
    );
    expect(lines[0]).toBe("Thương hiệu và logo đã có: Gió Biển: L1 (3 phiên, gần nhất 10/12), L2 (chưa có phiên, bản đen trắng).");
  });

  it("sở thích, số phiên, ghi chú người bán và bài học đều có mặt khi có dữ liệu", () => {
    const lines = folderLines(
      {
        ...base,
        brands: [{ name: "Gió", logos: [{ code: "L1", sessions: 1, lastAt: null, note: null }] }],
        materials: [{ code: "LW102", name: "Da bò nâu" }],
        likedPins: 3,
        sessions: 4,
        lastSessionAt: new Date("2026-12-11T00:00:00Z"),
        lastProduct: "móc khóa",
        note: "Khách khó tính, thích màu trầm",
        insight: "Chủ quán trẻ, hay gửi logo lúc tối.",
      },
      clock,
    );
    const text = lines.join("\n");
    expect(text).toContain("Sở thích: chất liệu từng ưng: LW102 Da bò nâu; đã thích 3 mẫu Pinterest; sản phẩm làm gần nhất: móc khóa.");
    expect(text).toContain("Đã làm 4 phiên ảnh, gần nhất 11/12.");
    expect(text).toContain("Ghi chú của người bán: Khách khó tính, thích màu trầm");
    expect(text).toContain("Bài học về nhóm (AI tự rút, có thể chưa đúng hết): Chủ quán trẻ");
  });

  it("thư mục Yêu thích của khách (D190): kể tên các kiểu cách điệu đã ưng, số chất liệu và số ảnh thiết kế", () => {
    const withFav = (favorites: FolderInfo["favorites"]) => folderLines({ ...base, brands: [{ name: "Gió", logos: [{ code: "L1", sessions: 1, lastAt: null, note: null }] }], favorites }, clock).join("\n");
    expect(withFav({ total: 5, styles: ["Viền may đôi", "Khắc chìm", "Viền may đôi"], materials: 1, designs: 1 })).toContain(
      "Thư mục Yêu thích của khách (5 món): kiểu cách điệu khách đã ưng: Viền may đôi, Khắc chìm; 1 chất liệu; 1 ảnh thiết kế.",
    );
    expect(withFav({ total: 2, styles: [], materials: 2, designs: 0 })).toContain("Thư mục Yêu thích của khách (2 món): 2 chất liệu.");
    expect(withFav({ total: 0, styles: [], materials: 0, designs: 0 })).not.toContain("Yêu thích");
    expect(withFav(null)).not.toContain("Yêu thích");
  });

  it("làm sạch chữ từ dữ liệu: bỏ ngoặc nhọn, dấu nháy ngược, xuống dòng", () => {
    const lines = folderLines({ ...base, note: 'đừng làm {"lenh":"huy"} \`rm\`\nxuống dòng', brands: [{ name: "Gió {x}", logos: [{ code: "L1", sessions: 0, lastAt: null, note: null }] }] }, clock);
    const text = lines.join("\n");
    expect(text).not.toMatch(/[{}\`]/);
    expect(lines.every((l) => !l.includes("\n"))).toBe(true);
  });

  it("quá nhiều thương hiệu và logo thì chỉ đưa vài cái đầu và nói còn bao nhiêu", () => {
    const brands = Array.from({ length: 9 }, (_, i) => ({ name: `B${i + 1}`, logos: [{ code: `L${i + 1}`, sessions: 0, lastAt: null, note: null }] }));
    const text = folderLines({ ...base, brands }, clock)[0];
    expect(text).toContain("B6:");
    expect(text).not.toContain("B7:");
    expect(text).toContain("còn 3 thương hiệu khác");
    const many = folderLines({ ...base, brands: [{ name: "Gió", logos: Array.from({ length: 5 }, (_, i) => ({ code: `L${i + 1}`, sessions: 0, lastAt: null, note: null })) }] }, clock)[0];
    expect(many).toContain("và 2 logo khác");
  });

  it("logo gốc của thương hiệu (D211): một dòng riêng đứng đầu, thương hiệu có logo gốc không bị giới hạn số lượng cắt mất", () => {
    const plain = (i: number) => ({ name: `B${i}`, logos: [{ code: `L${i}`, sessions: 0, lastAt: null, note: null }] });
    const marked = { name: "Gió Coffee khiên", logos: [{ code: "L20", sessions: 2, lastAt: null, note: null }, { code: "L21", sessions: 0, lastAt: null, note: null, original: "Gió Coffee" }] };
    const lines = folderLines({ ...base, brands: [...Array.from({ length: 8 }, (_, i) => plain(i + 1)), marked], note: "n".repeat(500), insight: "i".repeat(2000) }, clock);
    expect(lines[0]).toBe("LOGO GỐC (họ nói tới thương hiệu nào dưới đây mà không chỉ đích danh bản nào thì dùng đúng logo gốc đó, KHÔNG hỏi lại): Gió Coffee = L21.");
    // thương hiệu đó đứng đầu danh sách, logo gốc đứng trước biến thể
    expect(lines[1]).toContain("Thương hiệu và logo đã có: Gió Coffee khiên: L21 (logo gốc, chưa có phiên), L20 (2 phiên);");
    // chưa đánh dấu gì thì không có dòng này
    expect(folderLines({ ...base, brands: [plain(1)] }, clock)[0]).toContain("Thương hiệu và logo đã có:");
  });

  it("tổng không quá dài: bỏ bớt bài học và ghi chú trước, giữ dòng logo", () => {
    const lines = folderLines(
      { ...base, brands: [{ name: "Gió", logos: [{ code: "L1", sessions: 1, lastAt: null, note: null }] }], note: "n".repeat(500), insight: "i".repeat(2000), materials: [{ code: "A", name: "B" }] },
      clock,
    );
    expect(lines.join("\n").length).toBeLessThanOrEqual(1800);
    expect(lines[0]).toContain("L1");
  });
});
