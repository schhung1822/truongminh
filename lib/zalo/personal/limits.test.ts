import { describe, expect, it } from "vitest";
import { OncePer, SlidingLimiter } from "./limits";

describe("SlidingLimiter", () => {
  it("cho tới đủ hạn mức, vượt thì chặn", () => {
    const l = new SlidingLimiter(3, 1000);
    expect(l.hit("a", 0).allowed).toBe(true);
    expect(l.hit("a", 100).allowed).toBe(true);
    expect(l.hit("a", 200).allowed).toBe(true);
    expect(l.hit("a", 300).allowed).toBe(false);
  });

  it("chỉ lần chặn đầu tiên được báo, các lần sau trong lúc còn bị chặn thì im", () => {
    const l = new SlidingLimiter(1, 1000);
    l.hit("a", 0);
    expect(l.hit("a", 100)).toEqual({ allowed: false, first: true });
    expect(l.hit("a", 200)).toEqual({ allowed: false, first: false });
    expect(l.hit("a", 900)).toEqual({ allowed: false, first: false });
  });

  it("hết cửa sổ thì dùng lại được, và lần chặn kế tiếp lại được báo", () => {
    const l = new SlidingLimiter(1, 1000);
    l.hit("a", 0);
    expect(l.hit("a", 500).first).toBe(true);
    expect(l.hit("a", 1100).allowed).toBe(true);
    expect(l.hit("a", 1200)).toEqual({ allowed: false, first: true });
  });

  it("các khóa không ảnh hưởng nhau", () => {
    const l = new SlidingLimiter(1, 1000);
    l.hit("a", 0);
    expect(l.hit("b", 10).allowed).toBe(true);
    expect(l.hit("a", 20).allowed).toBe(false);
  });

  it("sweep dọn khóa đã hết hạn", () => {
    const l = new SlidingLimiter(1, 1000);
    l.hit("a", 0);
    l.sweep(5000);
    expect(l.hit("a", 5001).allowed).toBe(true);
  });
});

describe("OncePer", () => {
  it("trong một khoảng thời gian chỉ lấy được một lần cho mỗi khóa", () => {
    const o = new OncePer(1000);
    expect(o.take("x", 0)).toBe(true);
    expect(o.take("x", 500)).toBe(false);
    expect(o.take("y", 500)).toBe(true);
    expect(o.take("x", 1001)).toBe(true);
  });
});
