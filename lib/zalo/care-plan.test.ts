import { describe, expect, it } from "vitest";
import { buildPlanPrompt, buildPostPrompt, extractJson, parsePlan, PLAN_MARKER, POST_MARKER, readPostText, summarizeWeather, upcomingHolidays, zonedDateTime } from "./care-plan";

const TZ = "Asia/Ho_Chi_Minh";

describe("upcomingHolidays", () => {
  it("tìm ngày lễ trong vài ngày tới, kèm số ngày còn lại", () => {
    const h = upcomingHolidays("2026-11-18", 3);
    expect(h).toEqual([{ date: "2026-11-20", name: "Ngày Nhà giáo Việt Nam 20/11", inDays: 2 }]);
  });

  it("có Black Friday (thứ Sáu thứ tư tháng 11) và Giáng sinh", () => {
    const names = upcomingHolidays("2026-11-20", 40).map((x) => `${x.date} ${x.name}`);
    expect(names).toContain("2026-11-27 Black Friday");
    expect(names).toContain("2026-12-25 Giáng sinh");
  });

  it("vượt qua năm mới và có Tết âm lịch", () => {
    const names = upcomingHolidays("2026-12-30", 45).map((x) => x.name);
    expect(names).toContain("Tết Dương lịch");
    expect(names).toContain("Tết Nguyên đán (mùng 1)");
  });

  it("không có lễ thì trả mảng rỗng", () => {
    expect(upcomingHolidays("2026-07-10", 2)).toEqual([]);
  });
});

describe("zonedDateTime và thời tiết", () => {
  it("giờ Việt Nam đổi đúng sang UTC", () => {
    expect(zonedDateTime("2026-11-19", "07:30", TZ)?.toISOString()).toBe("2026-11-19T00:30:00.000Z");
    expect(zonedDateTime("2026-11-19", "7:05", TZ)?.toISOString()).toBe("2026-11-19T00:05:00.000Z");
  });
  it("giờ sai định dạng thì null", () => {
    expect(zonedDateTime("2026-11-19", "25:00", TZ)).toBeNull();
    expect(zonedDateTime("2026-11-19", "abc", TZ)).toBeNull();
    expect(zonedDateTime("bad", "10:00", TZ)).toBeNull();
  });
  it("rút gọn dự báo Open-Meteo", () => {
    expect(
      summarizeWeather({ time: ["2026-11-19"], temperature_2m_max: [19.6], temperature_2m_min: [14.2], precipitation_probability_max: [70] }),
    ).toEqual([{ date: "2026-11-19", tMax: 20, tMin: 14, rainProb: 70 }]);
    expect(summarizeWeather(undefined)).toEqual([]);
  });
});

describe("extractJson", () => {
  it("đọc JSON thường, JSON trong khối code và JSON kèm chữ thừa", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJson('Đây là kịch bản: {"a":3} cảm ơn')).toEqual({ a: 3 });
  });
  it("không có JSON thì báo lỗi", () => {
    expect(() => extractJson("không có gì")).toThrow(/kịch bản/);
  });
});

describe("parsePlan", () => {
  const now = new Date("2026-11-18T08:00:00Z"); // 15:00 giờ VN
  const base = { days: ["2026-11-19", "2026-11-20"], postsPerDay: 2, mediaCodes: new Map<string, "IMAGE" | "VIDEO">([["I1", "IMAGE"], ["A1", "VIDEO"]]), now, tz: TZ };
  const post = (o: object) => ({ date: "2026-11-19", time: "08:00", kind: "TEXT", text: "Chào cả nhà", ...o });

  it("nhận bài hợp lệ và sắp xếp theo giờ", () => {
    const r = parsePlan(JSON.stringify({ posts: [post({ time: "19:30" }), post({ time: "08:00" })] }), base);
    expect(r.map((p) => p.scheduledAt.toISOString())).toEqual(["2026-11-19T01:00:00.000Z", "2026-11-19T12:30:00.000Z"]);
  });

  it("bỏ bài sai ngày, sai giờ, quá giới hạn mỗi ngày", () => {
    const r = parsePlan(
      JSON.stringify({ posts: [post({ date: "2026-12-01" }), post({ time: "99:99" }), post({ time: "08:00" }), post({ time: "12:00" }), post({ time: "20:00" })] }),
      base,
    );
    expect(r).toHaveLength(2);
  });

  it("bỏ bài đã qua giờ", () => {
    const r = parsePlan(JSON.stringify({ posts: [post({ date: "2026-11-19", time: "08:00" })] }), { ...base, now: new Date("2026-11-19T01:00:00Z") });
    expect(r).toHaveLength(0);
  });

  it("ảnh/video có mã đúng được giữ, mã không tồn tại thì chuyển thành TEXT", () => {
    const r = parsePlan(JSON.stringify({ posts: [post({ kind: "IMAGE", media: "I1" }), post({ time: "12:00", kind: "VIDEO", media: "ZZ" })] }), base);
    expect(r[0]).toMatchObject({ kind: "IMAGE", mediaCode: "I1" });
    expect(r[1]).toMatchObject({ kind: "TEXT", mediaCode: null });
  });

  it("AI ghi sai loại thì theo loại thật của tư liệu", () => {
    const r = parsePlan(JSON.stringify({ posts: [post({ kind: "IMAGE", media: "A1" })] }), base);
    expect(r[0].kind).toBe("VIDEO");
  });

  it("TEXT mà kèm mã tư liệu hợp lệ thì theo loại tư liệu; thiếu mục bắt buộc thì bỏ bài", () => {
    const r = parsePlan(JSON.stringify({ posts: [post({ media: "I1" }), { date: "2026-11-19", time: "12:00" }] }), base);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "IMAGE", mediaCode: "I1" });
  });
});

describe("buildPlanPrompt", () => {
  it("có dấu hiệu nhận biết, insight, ngày cần lên, thời tiết, ngày lễ và tư liệu", () => {
    const { system, user } = buildPlanPrompt({
      now: "Thứ Tư 18/11/2026 15:00",
      days: ["2026-11-19"],
      postsPerDay: 3,
      groupName: "Nhóm Cafe",
      insight: "Chủ quán cafe, thích ly sứ in logo",
      workshopName: "Xưởng A",
      location: "Hà Nội",
      weather: [{ date: "2026-11-19", tMax: 18, tMin: 13, rainProb: 60 }],
      holidays: [{ date: "2026-11-20", name: "Ngày Nhà giáo", inDays: 2 }],
      recentPosts: ["Bài cũ về mica"],
      recentGroupMessages: [],
      materials: "CÁC CHẤT LIỆU XƯỞNG ĐANG CÓ (1 loại):\nMica trong",
      media: [{ code: "I1", kind: "IMAGE", label: "Nextgency · Ảnh 1" }],
      knowledge: "KIẾN THỨC CỦA XƯỞNG:\n### Thử\nNội dung thử",
    });
    expect(system).toContain(PLAN_MARKER);
    expect(system).toContain("Nội dung thử");
    expect(user).toContain("Mica trong");
    expect(system).not.toMatch(/in UV|in khắc/);
    expect(system).toContain("3 lượt");
    expect(user).toContain("Chủ quán cafe");
    expect(user).toContain("2026-11-19");
    expect(user).toContain("13-18°C");
    expect(user).toContain("Ngày Nhà giáo");
    expect(user).toContain("I1 (ảnh)");
    expect(user).toContain("Bài cũ về mica");
  });

  it("thiếu dữ liệu thì có câu thay thế", () => {
    const { user } = buildPlanPrompt({
      now: "x", days: ["2026-11-19"], postsPerDay: 2, groupName: "N", insight: "", workshopName: "X", location: "HN",
      weather: [], holidays: [], recentPosts: [], recentGroupMessages: [], materials: "", media: [], knowledge: "",
    });
    expect(user).toContain("chưa có mô tả");
    expect(user).toContain("không có, hãy dựa vào mùa");
    expect(user).toContain("chỉ dùng TEXT");
  });
});

describe("yêu cầu riêng của nhân viên khi lên kịch bản (ra lệnh qua Zalo)", () => {
  const base = { now: "Thứ Ba 01/12/2026 15:00", days: ["2026-12-02"], postsPerDay: 2, groupName: "Cà phê Gió", insight: "", workshopName: "Xưởng A", location: "Hà Nội", weather: [], holidays: [], recentPosts: [], recentGroupMessages: [], materials: "", media: [], knowledge: "" };

  it("có yêu cầu thì đưa nguyên văn vào lời nhờ AI, kèm lời dặn vẫn giữ nguyên tắc", () => {
    const { user } = buildPlanPrompt({ ...base, brief: "Chủ đề Giáng sinh, giọng vui vẻ" });
    expect(user).toContain("YÊU CẦU RIÊNG CỦA NHÂN VIÊN CHO ĐỢT NÀY");
    expect(user).toContain("không bịa giá hay khuyến mãi");
    expect(user).toContain("Chủ đề Giáng sinh, giọng vui vẻ");
  });

  it("không có yêu cầu thì lời nhờ AI y như trước", () => {
    expect(buildPlanPrompt({ ...base, brief: "  " }).user).toBe(buildPlanPrompt(base).user);
    expect(buildPlanPrompt(base).user).not.toContain("YÊU CẦU RIÊNG");
  });
});

describe("viết hoặc viết lại một bài theo yêu cầu", () => {
  const input = { workshopName: "Xưởng A", groupName: "Cà phê Gió", insight: "Chủ quán cà phê", knowledge: "", instruction: "ngắn gọn hơn, thêm lời mời nhắn xưởng" };

  it("viết lại: có bài đang có, dặn giữ ý chính; viết mới: không có khối bài đang có", () => {
    const re = buildPostPrompt({ ...input, current: "Bài cũ rất dài..." });
    expect(re.system).toContain(POST_MARKER);
    expect(re.system).toContain("VIẾT LẠI một bài");
    expect(re.system).toContain("Giữ ý chính của bài đang có");
    expect(re.system).toContain('{"text": "nội dung bài"}');
    expect(re.user).toContain("BÀI ĐANG CÓ:\nBài cũ rất dài...");
    expect(re.user).toContain("YÊU CẦU CỦA NHÂN VIÊN:\nngắn gọn hơn, thêm lời mời nhắn xưởng");
    const fresh = buildPostPrompt(input);
    expect(fresh.system).toContain("VIẾT một bài");
    expect(fresh.user).not.toContain("BÀI ĐANG CÓ");
    expect(fresh.system).toContain("Không bịa giá, khuyến mãi");
  });

  it("đọc bài từ JSON chuẩn, kể cả khi bọc thẻ hoặc khối mã", () => {
    expect(readPostText('{"text":"Chào cả nhà!\\nChúc ngày mới vui."}')).toBe("Chào cả nhà!\nChúc ngày mới vui.");
    expect(readPostText('<escape>{"text":"Chào cả nhà!"}</escape>')).toBe("Chào cả nhà!");
    expect(readPostText('```json\n{"text": "Chào cả nhà!"}\n```')).toBe("Chào cả nhà!");
  });

  it("đọc được dạng JSON.stringify với tên khóa không nháy mà model của kie.ai hay viết", () => {
    expect(readPostText('<text preserveWhitespace>{JSON.stringify({text:"Chào cả nhà! \\"Gió\\" có mẫu mới."})}</text>')).toBe('Chào cả nhà! "Gió" có mẫu mới.');
    expect(readPostText('{JSON.stringify({ text: "Dòng 1\\nDòng 2" }, null, 2)}')).toBe("Dòng 1\nDòng 2");
  });

  it("model quên JSON, trả thẳng bài viết: vẫn dùng; rỗng hoặc JSON không có text thì null", () => {
    expect(readPostText("Chào cả nhà, cuối tuần vui vẻ nhé!")).toBe("Chào cả nhà, cuối tuần vui vẻ nhé!");
    expect(readPostText('"Chào cả nhà!"')).toBe("Chào cả nhà!");
    expect(readPostText("   ")).toBeNull();
    expect(readPostText('{"noi_dung":"x"}')).toBeNull();
    expect(readPostText('{"text":""}')).toBeNull();
  });
});


describe("extractJson chịu được kiểu trả lời của model kie.ai", () => {
  it("bọc thẻ <escape> quanh JSON chuẩn", () => {
    expect(extractJson('<escape>{"posts":[{"date":"2026-12-01","time":"08:15","kind":"TEXT","text":"Chào!"}]}</escape>')).toEqual({ posts: [{ date: "2026-12-01", time: "08:15", kind: "TEXT", text: "Chào!" }] });
  });

  it("kiểu JSON.stringify với tên khóa không nháy, có tham số thụt lề", () => {
    const raw = '<text preserveWhitespace>{JSON.stringify({posts:[{date:"2026-12-01",time:"08:15",kind:"TEXT",text:"Chào cả nhà, lưu ý: nghỉ lễ nhé",media:null,reason:"Buổi sáng"}]}, null, 2)}</text>';
    expect(extractJson(raw)).toEqual({ posts: [{ date: "2026-12-01", time: "08:15", kind: "TEXT", text: "Chào cả nhà, lưu ý: nghỉ lễ nhé", media: null, reason: "Buổi sáng" }] });
  });

  it("khối hỏng thật thì vẫn báo lỗi để nơi gọi hỏi lại AI", () => {
    expect(() => extractJson('{"posts":[{"date":"2026-12-01","time":')).toThrow();
    expect(() => extractJson("Em chưa lên được kịch bản.")).toThrow("AI không trả về dữ liệu kịch bản.");
  });
});
