import { describe, expect, it } from "vitest";
import { cellLabels, numberCount } from "./cell-labels";

describe("cellLabels", () => {
  it("không có biến thể: số của ô thứ i là firstNumber + i, y như cách đánh cũ", () => {
    expect(cellLabels([{}, {}, {}], 9).map((l) => l.text)).toEqual(["9", "10", "11"]);
    expect(cellLabels([{}, {}], undefined).map((l) => l.text)).toEqual(["1", "2"]);
    expect(cellLabels([{}, {}], 0).map((l) => l.text)).toEqual(["1", "2"]);
  });

  it("biến thể dùng chung một số, kèm chữ cái; ô sau đó tiếp tục số kế tiếp", () => {
    const cells = [{}, { variant: "a" }, { variant: "b" }, { variant: "c" }, { variant: "d" }, {}];
    expect(cellLabels(cells, 13).map((l) => l.text)).toEqual(["13", "14a", "14b", "14c", "14d", "15"]);
    expect(cellLabels(cells, 13).map((l) => l.number)).toEqual([13, 14, 14, 14, 14, 15]);
  });

  it("hai chất liệu biến thể liền nhau vẫn mỗi chất liệu một số", () => {
    const cells = [{ variant: "a" }, { variant: "b" }, { variant: "a" }, { variant: "b" }, { variant: "c" }];
    expect(cellLabels(cells, 1).map((l) => l.text)).toEqual(["1a", "1b", "2a", "2b", "2c"]);
  });

  it("biến thể không phải a ở ô đầu vẫn mở số mới, không ra số 0", () => {
    expect(cellLabels([{ variant: "b" }], 5).map((l) => l.text)).toEqual(["5b"]);
  });

  it("suffix rỗng khi ô không có biến thể", () => {
    expect(cellLabels([{}, { variant: "a" }], 1).map((l) => l.suffix)).toEqual(["", "a"]);
  });
});

describe("numberCount", () => {
  it("bằng số chất liệu chứ không phải số ô", () => {
    expect(numberCount([{}, {}, {}])).toBe(3);
    expect(numberCount([{}, { variant: "a" }, { variant: "b" }, { variant: "c" }, { variant: "d" }, {}])).toBe(3);
    expect(numberCount([])).toBe(0);
  });
});
