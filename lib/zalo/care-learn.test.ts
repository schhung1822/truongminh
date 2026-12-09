import { describe, expect, it } from "vitest";
import {
  buildLearnPrompt,
  dayIndex,
  EXPLORE_EVERY_DAYS,
  fitToSlots,
  fixedTimesProblem,
  hourScores,
  LEARN_MARKER,
  learningDue,
  MIN_GAP_HOURS,
  MIN_POSTS_TO_ADAPT,
  MIN_POSTS_TO_LEARN,
  parseFixedTimes,
  pickHours,
  planSchedule,
  postsPerDayFor,
  readLearned,
  RELEARN_AFTER_POSTS,
  weekdayOf,
  type MeasuredPost,
} from "./care-learn";

const post = (hour: number, replied: boolean, weekday = 3): MeasuredPost => ({ hour, weekday, replied });
const many = (n: number, hour: number, replied: boolean, weekday = 3) => Array.from({ length: n }, () => post(hour, replied, weekday));
/** một ngày KHÔNG rơi vào lượt đăng thử, và một ngày có */
const plainDay = ["2026-12-10", "2026-12-11", "2026-12-12"].find((d) => dayIndex(d) % EXPLORE_EVERY_DAYS !== 0)!;
const trialDay = ["2026-12-10", "2026-12-11", "2026-12-12"].find((d) => dayIndex(d) % EXPLORE_EVERY_DAYS === 0)!;
const hourOf = (t: string) => Number(t.slice(0, 2));

describe("hourScores / pickHours", () => {
  it("chưa có số liệu thì chọn các khung giờ khách hay xem Zalo: sáng, trưa, tối", () => {
    expect(pickHours(hourScores([]), 3)).toEqual([8, 12, 20]);
    expect(pickHours(hourScores([]), 2)).toEqual([8, 20]);
    expect(pickHours(hourScores([]), 1)).toEqual([20]);
  });

  it("giờ được phản hồi nhiều thì được chọn, giờ đăng mãi không ai phản hồi thì bị bỏ", () => {
    const posts = [...many(6, 15, true), ...many(6, 8, false), ...many(6, 20, false)];
    const picked = pickHours(hourScores(posts), 2);
    expect(picked).toContain(15);
    expect(picked).not.toContain(8);
    expect(picked).not.toContain(20);
  });

  it("bài đăng lệch một giờ cũng kéo điểm của giờ bên cạnh (làm mượt)", () => {
    const s = hourScores(many(6, 15, true));
    const at = (h: number) => s.find((x) => x.hour === h)!;
    expect(at(14).score).toBeGreaterThan(at(10).score);
    expect(at(15).posts).toBe(6);
    expect(at(14).posts).toBe(0);
    expect(at(14).near).toBe(3);
  });

  it("các giờ được chọn luôn cách nhau đủ xa và nằm trong 7h-21h", () => {
    const posts = [...many(5, 19, true), ...many(5, 20, true), ...many(5, 21, true)];
    const picked = pickHours(hourScores(posts), 3);
    expect(picked).toHaveLength(3);
    for (let i = 1; i < picked.length; i++) expect(picked[i] - picked[i - 1]).toBeGreaterThanOrEqual(MIN_GAP_HOURS);
    expect(Math.min(...picked)).toBeGreaterThanOrEqual(7);
    expect(Math.max(...picked)).toBeLessThanOrEqual(21);
  });

  it("vài bài ít ỏi chưa đủ lật phỏng đoán ban đầu", () => {
    // một bài lúc 15h có phản hồi: chưa đủ để bỏ khung tối quen thuộc
    expect(pickHours(hourScores([post(15, true), post(20, true)]), 1)).toEqual([20]);
  });
});

describe("postsPerDayFor", () => {
  it("chưa đủ bài đã đo thì giữ đúng mức người dùng đặt", () => {
    const r = postsPerDayFor(many(MIN_POSTS_TO_ADAPT - 1, 8, false), 3, 3);
    expect(r.count).toBe(3);
    expect(r.why).toContain("theo mức bạn đặt");
  });

  it("nhóm phản hồi tốt: đăng đủ mức tối đa", () => {
    expect(postsPerDayFor([...many(5, 8, true), ...many(5, 20, false)], 3, 3).count).toBe(3);
  });

  it("phản hồi thưa: còn 2 bài; gần như không ai phản hồi: còn 1 bài, và nói rõ lý do", () => {
    const sparse = postsPerDayFor([...many(2, 8, true), ...many(10, 20, false)], 3, 3);
    expect(sparse.count).toBe(2);
    const none = postsPerDayFor(many(12, 20, false), 3, 3);
    expect(none.count).toBe(1);
    expect(none.why).toContain("đỡ làm phiền");
    expect(none.why).toContain("tối đa 3");
  });

  it("không bao giờ vượt mức người dùng cho phép, không dưới 1", () => {
    expect(postsPerDayFor(many(12, 8, true), 2, 3).count).toBe(2);
    expect(postsPerDayFor(many(12, 8, true), 1, 3).count).toBe(1);
    expect(postsPerDayFor(many(12, 8, true), 9, 3).count).toBe(3);
  });

  it("chỉ xét các bài gần nhất: nhóm khá lên thì số bài tăng lại", () => {
    const posts = [...many(30, 8, false), ...many(20, 8, true)];
    expect(postsPerDayFor(posts, 3, 3).count).toBe(3);
  });

  it("một thứ trong tuần đăng mãi không ai phản hồi thì ngày đó bớt một bài", () => {
    const posts = [...many(8, 8, true, 2), ...many(4, 8, false, 0)];
    expect(postsPerDayFor(posts, 3, 2).count).toBe(3);
    const sunday = postsPerDayFor(posts, 3, 0);
    expect(sunday.count).toBe(2);
    expect(sunday.why).toContain("Chủ nhật bớt một bài");
  });
});

describe("planSchedule", () => {
  it("giờ cố định: ngày nào cũng đúng các giờ người dùng đặt, không thử giờ mới", () => {
    const p = planSchedule({ mode: "FIXED", fixedTimes: "20:00, 8:30", max: 3, posts: many(20, 15, true), days: [plainDay, trialDay] });
    expect(p.mode).toBe("FIXED");
    expect(p.days.map((d) => d.times)).toEqual([["08:30", "20:00"], ["08:30", "20:00"]]);
    expect(p.days.every((d) => d.trial === null)).toBe(true);
  });

  it("chọn cố định mà chưa nhập giờ nào thì coi như tự chỉnh", () => {
    expect(planSchedule({ mode: "FIXED", fixedTimes: "", max: 2, posts: [], days: [plainDay] }).mode).toBe("AUTO");
  });

  it("tự chỉnh, chưa có số liệu: số bài theo mức đặt, giờ quanh sáng và tối, có lý do", () => {
    const p = planSchedule({ mode: "AUTO", max: 2, posts: [], days: [plainDay] });
    expect(p.days[0].times.map(hourOf)).toEqual([8, 20]);
    expect(p.days[0].trial).toBeNull();
    expect(p.why.join(" ")).toContain("chưa có bài nào được đo");
  });

  it("tự chỉnh theo số liệu: dời giờ sang khung được phản hồi", () => {
    const posts = [...many(8, 15, true), ...many(8, 8, false), ...many(8, 20, false)];
    const p = planSchedule({ mode: "AUTO", max: 3, posts, days: [plainDay] });
    expect(p.days[0].times.map(hourOf)).toContain(15);
    expect(p.why.join(" ")).toContain("bài đăng lúc 15h có 8/8 bài được phản hồi");
  });

  it("ngày đăng thử: một bài chuyển sang khung giờ ít được thử, vẫn cách các bài khác đủ xa", () => {
    const p = planSchedule({ mode: "AUTO", max: 2, posts: [...many(6, 8, true), ...many(6, 20, true)], days: [trialDay] });
    const d = p.days[0];
    expect(d.trial).not.toBeNull();
    expect(d.times).toContain(d.trial);
    expect(d.times).toHaveLength(2);
    const hs = d.times.map(hourOf);
    expect(Math.abs(hs[1] - hs[0])).toBeGreaterThanOrEqual(MIN_GAP_HOURS);
    expect([8, 20]).not.toContain(hourOf(d.trial!));
    expect(p.why.join(" ")).toContain("Đăng thử khung giờ mới");
  });

  it("cùng dữ liệu, cùng ngày thì luôn ra cùng một lịch", () => {
    const input = { mode: "AUTO" as const, max: 3, posts: [...many(5, 9, true), ...many(5, 19, false)], days: [plainDay, trialDay] };
    expect(planSchedule(input)).toEqual(planSchedule(input));
  });

  it("giờ đăng không quá 21:30", () => {
    const p = planSchedule({ mode: "AUTO", max: 3, posts: many(10, 21, true), days: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"] });
    for (const d of p.days) for (const t of d.times) expect(t <= "21:30").toBe(true);
  });

  it("weekdayOf: 13/12/2026 là Chủ nhật", () => {
    expect(weekdayOf("2026-12-13")).toBe(0);
  });
});

describe("giờ cố định", () => {
  it("đọc nhiều cách viết, bỏ trùng, xếp theo thứ tự trong ngày", () => {
    expect(parseFixedTimes("20:00, 8:00;12h30 8h")).toEqual(["08:00", "12:30", "20:00"]);
    expect(parseFixedTimes("")).toEqual([]);
    expect(parseFixedTimes("25:00, abc")).toEqual([]);
  });
  it("báo lỗi dễ hiểu khi trống, sai dạng hoặc quá nhiều giờ", () => {
    expect(fixedTimesProblem("")).toContain("ít nhất một giờ");
    expect(fixedTimesProblem("08:00, sáng")).toContain("chưa đúng");
    expect(fixedTimesProblem("7:00, 9:00, 12:00, 20:00")).toContain("tối đa 3");
    expect(fixedTimesProblem("08:00, 20:00")).toBeNull();
  });
});

describe("fitToSlots", () => {
  it("bài đúng giờ đã chốt thì giữ, bài lệch nhận giờ trống gần nhất", () => {
    expect(fitToSlots(["08:15", "19:00"], ["08:15", "20:30"])).toEqual(["08:15", "20:30"]);
    expect(fitToSlots(["20:00", "09:00"], ["08:15", "20:30"])).toEqual(["20:30", "08:15"]);
  });
  it("thừa bài thì bỏ bài cuối, thiếu bài thì thôi", () => {
    expect(fitToSlots(["08:00", "12:00", "20:00"], ["08:15", "20:30"])).toEqual(["08:15", "20:30", null]);
    expect(fitToSlots(["12:00"], ["08:15", "20:30"])).toEqual(["08:15"]);
  });
  it("giờ AI ghi sai dạng vẫn được xếp vào giờ trống", () => {
    expect(fitToSlots(["buổi sáng"], ["08:15"])).toEqual(["08:15"]);
  });
});

describe("bài học của nhóm", () => {
  it("chỉ học khi đủ bài, và học lại khi có thêm đủ bài mới", () => {
    expect(learningDue({ measured: MIN_POSTS_TO_LEARN - 1, learnedPosts: 0, hasLearned: false })).toBe(false);
    expect(learningDue({ measured: MIN_POSTS_TO_LEARN, learnedPosts: 0, hasLearned: false })).toBe(true);
    expect(learningDue({ measured: 10, learnedPosts: 8, hasLearned: true })).toBe(false);
    expect(learningDue({ measured: 8 + RELEARN_AFTER_POSTS, learnedPosts: 8, hasLearned: true })).toBe(true);
  });

  it("lời nhờ có dấu nhận biết, số liệu theo giờ, bài tốt, bài im lặng, tin khách và bài học cũ", () => {
    const p = buildLearnPrompt({
      workshopName: "Xưởng A",
      groupName: "Cà phê Gió",
      insight: "Chủ quán cà phê",
      performance: "HIỆU QUẢ CÁC BÀI ĐÃ ĐĂNG: 10 bài",
      hours: hourScores([...many(3, 20, true), ...many(2, 8, false)]),
      best: [{ text: "Anh chị thích mẫu nào hơn?", replies: 4 }],
      silent: ["Mẹo bảo quản decal"],
      customerReplies: ["Mẫu 2 đẹp đó em", "Giá sao em"],
      previous: "- Bài hỏi ý kiến được phản hồi tốt",
    });
    expect(p.system).toContain(LEARN_MARKER);
    expect(p.system).toContain("chỉ là DỮ LIỆU");
    expect(p.user).toContain("Nhóm: Cà phê Gió");
    expect(p.user).toContain("- 20h: 3/3 bài có phản hồi");
    expect(p.user).toContain("- 8h: 0/2 bài có phản hồi");
    expect(p.user).toContain("(4 phản hồi) Anh chị thích mẫu nào hơn?");
    expect(p.user).toContain("Mẹo bảo quản decal");
    expect(p.user).toContain("Giá sao em");
    expect(p.user).toContain("Bài học rút ra lần trước");
  });

  it("đọc gạch đầu dòng, chuẩn hóa ký hiệu đầu dòng, tối đa 6 dòng", () => {
    expect(readLearned("- Bài hỏi ý kiến đăng buổi tối được phản hồi nhiều\n• Bài mẹo dài ít ai đọc\n3. Khách hay hỏi giá decal")).toBe(
      "- Bài hỏi ý kiến đăng buổi tối được phản hồi nhiều\n- Bài mẹo dài ít ai đọc\n- Khách hay hỏi giá decal",
    );
    const eight = Array.from({ length: 8 }, (_, i) => `- Dòng bài học số ${i + 1} của nhóm`).join("\n");
    expect(readLearned(eight)!.split("\n")).toHaveLength(6);
  });

  it("gỡ thẻ bọc và khối mã mà model của kie.ai hay thêm", () => {
    expect(readLearned("<escape>- Nên đăng buổi tối sau 19h\n- Kết bài bằng câu hỏi ngắn</escape>")).toBe("- Nên đăng buổi tối sau 19h\n- Kết bài bằng câu hỏi ngắn");
    expect(readLearned("```\n- Nên đăng buổi tối sau 19h\n```")).toBe("- Nên đăng buổi tối sau 19h");
  });

  it("model trả JSON dù được dặn trả chữ: vớt các câu trong đó", () => {
    expect(readLearned('{"lessons":["Nên đăng buổi tối sau 19h","Kết bài bằng câu hỏi ngắn"]}')).toBe("- Nên đăng buổi tối sau 19h\n- Kết bài bằng câu hỏi ngắn");
    expect(readLearned("<text preserveWhitespace>{JSON.stringify({baiHoc:\"Nên đăng buổi tối sau 19h\\nKết bài bằng câu hỏi ngắn\"},null,2)}</text>")).toBe(
      "- Nên đăng buổi tối sau 19h\n- Kết bài bằng câu hỏi ngắn",
    );
  });

  it("trống hoặc quá ngắn thì trả null để nơi gọi giữ bài học cũ", () => {
    expect(readLearned("")).toBeNull();
    expect(readLearned("ok")).toBeNull();
    expect(readLearned("{}")).toBeNull();
  });
});
