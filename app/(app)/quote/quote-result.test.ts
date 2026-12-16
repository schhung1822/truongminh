import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseQuoteConfig, starterComplexityTable, STARTER_MINUTE_RATES } from "@/lib/quoting/config";
import { computeQuote } from "@/lib/quoting/quote";
import type { QuoteResponse } from "@/lib/quoting/store";
import type { MaterialStock } from "@/lib/quoting/types";
import { toAdminView, toSaleView } from "@/lib/quoting/view";
import { QuoteResultView } from "./quote-result";

// Dữ liệu giả chỉ để kiểm tra giao diện (giá vật liệu là số giả định của tài liệu, không phải số của xưởng).
const config = { ...parseQuoteConfig(null), lastSheetPolicy: "WHOLE_SHEET" as const, roundTo: 10 };
const roll: MaterialStock = {
  form: "ROLL",
  stockWidthMm: null,
  stockHeightMm: null,
  stockPrice: null,
  rollWidths: [
    { widthMm: 450, pricePerMeter: 123_456 },
    { widthMm: 670, pricePerMeter: 150_000 },
  ],
  edgeMarginMm: 5,
  gapMm: 5,
  allowRotate: true,
  wastePct: 0,
  processes: ["CUT"],
  technique: "cat-laser",
};
const sheet: MaterialStock = { ...roll, form: "SHEET", stockWidthMm: 600, stockHeightMm: 400, stockPrice: 777_777, rollWidths: [], processes: ["ENGRAVE", "CUT"] };
const measure = (w: number, h: number) => ({ widthMm: w, heightMm: h, perimeterMm: 2 * (w + h), areaMm2: w * h });
const compute = (material: MaterialStock, w: number, h: number, quantities: number[]) => computeQuote({ material, config, rates: STARTER_MINUTE_RATES, complexityTable: starterComplexityTable(), logo: measure(w, h), complexity: "VUA", quantities });

const logo = { widthMm: 50, heightMm: 50, ratio: 1, perimeterMm: 200, areaMm2: 2500, fallbackRect: true, backgroundRemoved: false, warnings: ["Logo chưa tách nền, đang tính theo khung chữ nhật"] };

const render = (view: QuoteResponse["view"], suggestions: QuoteResponse["suggestions"] = []) =>
  renderToStaticMarkup(
    createElement(QuoteResultView, {
      data: { view, logo, suggestions, materialLabel: "M01 · Decal thử", configVersion: 1, engine: { state: "none" } },
      brandName: "Thương hiệu thử",
      logoUrl: "/api/files/logos/x/normalized.png",
      stale: false,
      rollChoice: null,
      onApplySuggestion: () => {},
      onChooseRoll: () => {},
    }),
  );

describe("QuoteResultView", () => {
  it("vật liệu cuộn, giá tạm tính: bảng giá có phí cắt, nhãn Tạm tính, thời gian máy và bảng phương án khổ", () => {
    const html = render(toSaleView(compute({ ...roll, rollWidths: [{ widthMm: 450, pricePerMeter: 100_000 }, { widthMm: 670, pricePerMeter: 150_000 }] }, 50, 50, [1000])));
    expect(html).toContain("Bảng giá theo số lượng");
    expect(html).toContain("3.860 đ"); // đơn giá B1
    expect(html).toContain("3.860.000 đ");
    expect(html).toContain("688.000 đ"); // tiền vật liệu
    expect(html).toContain("Phí cắt");
    expect(html).toContain("Tạm tính");
    expect(html).toContain("Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%");
    expect(html).toContain("Bảng mức phức tạp"); // nguồn thời gian
    expect(html).toContain("Phương án khổ cuộn");
    expect(html).toContain("rộng hơn vùng máy"); // khổ 670
    expect(html).toContain("Dùng khổ này");
    expect(html).toContain("145 logo/mét");
    expect(html).toContain("Sao chép bảng giá gửi khách");
    expect(html).toContain("Logo chưa tách nền, đang tính theo khung chữ nhật");
    expect(html).not.toContain("Bố cục xếp logo trên tấm");
    expect(html).not.toContain("Thông số đã dùng lúc tính");
  });

  it("hình to: chờ đo, không có đơn giá, báo sẽ tự tạo yêu cầu đo", () => {
    const html = render(toSaleView(compute(roll, 150, 120, [100])));
    expect(html).toContain("Chờ đo");
    expect(html).toContain("hệ thống tự tạo yêu cầu đo");
    expect(html).toContain("chờ đo"); // ô phí cắt
    expect(html).not.toMatch(/đ\/cái/);
  });

  it("vật liệu tấm: có bố cục, chi tiết xếp tấm và nút tải SVG", () => {
    const html = render(toSaleView(compute(sheet, 50, 50, [1000])));
    expect(html).toContain("Bố cục xếp logo trên tấm");
    expect(html).toContain("Chi tiết xếp tấm");
    expect(html).toContain("Tải SVG");
    expect(html).toContain("15 tấm");
    expect(html).toContain("Phí khắc");
    expect(html).not.toContain("Phương án khổ cuộn");
  });

  it("sale không thấy bảng thông số đã dùng; admin thấy (gập, không có thuộc tính open)", () => {
    const sale = render(toSaleView(compute(sheet, 50, 50, [100])));
    expect(sale).not.toContain("Thông số đã dùng lúc tính");
    expect(sale).not.toContain("777.777");
    const admin = render(toAdminView(compute(sheet, 50, 50, [100])));
    expect(admin).toContain("Thông số đã dùng lúc tính");
    expect(admin).toContain("777.777 đ");
    expect(admin).not.toMatch(/<details[^>]*\sopen/);
  });

  it("thiếu thông số: hiện hộp cảnh báo và từng mục thiếu, KHÔNG có số giá nào", () => {
    const html = render({
      ok: false,
      reason: "MISSING",
      message: "Thiếu thông số, chưa tính được giá",
      missing: [
        { code: "rollPrice:450", label: "Giá 1 mét của khổ 450 mm", scope: "material", hint: "Quản trị > Báo giá > Vật liệu" },
        { code: "rate:CUT:LOGO", label: "Đơn giá 1 phút: Cắt laser, nhóm Logo", scope: "rate", hint: "Quản trị > Báo giá > Đơn giá và mức phức tạp" },
      ],
    });
    expect(html).toContain("Thiếu thông số, chưa tính được giá");
    expect(html).toContain("Giá 1 mét của khổ 450 mm");
    expect(html).toContain("Quản trị &gt; Báo giá &gt; Vật liệu");
    expect(html).toContain("Đơn giá 1 phút: Cắt laser, nhóm Logo");
    expect(html).not.toContain("Bảng giá theo số lượng");
    expect(html).not.toMatch(/\d\s?đ/);
    expect(html).not.toContain("Sao chép bảng giá");
  });

  it("logo không lọt khổ và thông tin sai: hiện lời lỗi, không có bảng giá", () => {
    const nest = render({ ok: false, reason: "NESTING", error: "Logo không lọt khổ: thử." });
    expect(nest).toContain("Không xếp được logo lên vật liệu");
    expect(nest).toContain("Logo không lọt khổ: thử.");
    expect(nest).not.toContain("Bảng giá theo số lượng");
    const bad = render({ ok: false, reason: "INVALID", error: "Số lượng phải là số nguyên lớn hơn 0." });
    expect(bad).toContain("Thông tin chưa hợp lệ");
    expect(bad).toContain("Số lượng phải là số nguyên lớn hơn 0.");
  });

  it("gợi ý đổi kích thước: chỉ hiện gợi ý xếp được nhiều hơn kết quả đang xem (vật liệu tấm)", () => {
    const view = toSaleView(compute(sheet, 50, 50, [100]));
    if (!view.ok) throw new Error();
    const html = render(view, [
      { widthMm: 48, heightMm: 48, perSheet: view.perSheet + 10, changePct: -4, gainPct: 14.3 },
      { widthMm: 49, heightMm: 49, perSheet: view.perSheet, changePct: -2, gainPct: 0 },
    ]);
    expect(html).toContain(`giảm logo từ 5,0 cm xuống 4,8 cm có thể xếp ${view.perSheet + 10} logo/tấm (+14%) thay vì ${view.perSheet}`);
    expect((html.match(/Thử kích thước này/g) ?? []).length).toBe(1);
  });
});
